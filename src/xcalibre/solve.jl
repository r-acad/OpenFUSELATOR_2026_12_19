using XCALibre, LinearAlgebra, TOML, Printf

function angles(flow,half)
    alpha,beta = get(flow,"alpha",0.),get(flow,"beta",0.)
    all(a->a isa Real && !(a isa Bool) && abs(a)<90,(alpha,beta)) ||
        error("Flow angles must be strictly between -90° and 90°.")
    half && !iszero(beta) && error("XZ symmetry requires zero sideslip. Generate a full mesh.")
    Float64(alpha),Float64(beta)
end

function check_mesh(mesh,info,flow)
    length(mesh.cells)==info["cells"] && length(mesh.nodes)==info["nodes"] || error("Unexpected mesh dimensions.")
    bcs=Dict(b.name=>b.IDs_range for b in mesh.boundaries)
    half=haskey(info["patches"],"symmetry")
    alpha,beta=angles(flow,half)
    expected=Set((:body,:inlet,:outlet))
    half && push!(expected,:symmetry)
    (iszero(alpha)||iszero(beta)) && push!(expected,:farfield)
    Set(keys(bcs))==expected || error("Mesh patches do not match the flow angles. Regenerate the mesh.")
    for (name,ids) in bcs
        length(ids)==info["patches"][string(name)] || error("Invalid $name face count.")
    end
    nboundary=sum(length,values(bcs))
    2length(mesh.faces)==4length(mesh.cells)+nboundary || error("Incomplete tetrahedral connectivity.")
    all(c->isfinite(c.volume)&&c.volume>0,mesh.cells) || error("Non-positive cell volume.")
    vol=sum(c.volume for c in mesh.cells)
    isapprox(vol,info["volume"];rtol=1e-8) || error("Cell volume differs from the exported volume.")
    # Check each face from both owner cells and test normal orientation.
    for (i,f) in enumerate(mesh.faces)
        a,b=f.ownerCells
        1<=a<=length(mesh.cells) && 1<=b<=length(mesh.cells) || error("Invalid owner on face $i.")
        (a==b)==(i<=nboundary) || error("Invalid boundary assignment.")
        f.area>0 && isfinite(f.area) && isapprox(norm(f.normal),1;atol=1e-8) || error("Invalid face geometry.")
        if a==b
            mesh.boundary_cellsID[i]==a || error("Missing boundary owner.")
        else
            for owner in (a,b)
                i in view(mesh.cell_faces,mesh.cells[owner].faces_range) || error("Missing cell face.")
            end
        end
        dot(f.normal,f.centre-mesh.cells[a].centre)>0 || error("Reversed face $i.")
        a==b || dot(f.normal,mesh.cells[b].centre-f.centre)>0 || error("Invalid neighbour on face $i.")
    end
    if half
        all(n->n.coords[2]>=-1e-8,mesh.nodes) || error("Half mesh crosses Y = 0.")
        all(i->abs(mesh.faces[i].centre[2])<1e-8 && mesh.faces[i].normal[2]<-0.99999,bcs[:symmetry]) ||
            error("Invalid XZ symmetry plane.")
    end
    # Box faces are axis-aligned. Check the upstream/downstream assignment
    # even if a saved case was edited after meshing.
    direction=(1.,sign(beta),sign(alpha))
    for (name,sgn) in ((:inlet,-1),(:outlet,1),(:farfield,0))
        haskey(bcs,name) || continue
        for i in bcs[name]
            normal=mesh.faces[i].normal
            axis=argmax(abs.(normal))
            abs(normal[axis])>0.99999 && sign(normal[axis])*direction[axis]==sgn ||
                error("Incorrect $name orientation for these flow angles. Regenerate the mesh.")
        end
    end
    @info "XCALibre verified all cell owners, volumes and patch normals" cells=length(mesh.cells) faces=length(mesh.faces) volume_m3=vol
    bcs
end

function flow_boundaries(domain,bcs,conditions)
    for list in conditions
        haskey(bcs,:farfield) || filter!(bc->bc.ID!=:farfield,list)
        # Slip projects U onto the XZ plane and sets zero normal gradients
        # for pressure, energy and turbulence scalars.
        haskey(bcs,:symmetry) && push!(list,Slip(:symmetry))
    end
    assign(conditions;region=domain)
end

function compressible_setup(domain,flow,velocity,k,omega,nu,runtime,hardware,bcs)
    gamma=1.4
    cp=287.05*gamma/(gamma-1)
    T,p=flow["temperature"],flow["pressure"]
    0<flow["mach"]<1 && 150<=T<=400 && 1000<=p<=200000 &&
        isapprox(norm(velocity),flow["mach"]*sqrt(gamma*287.05*T)) &&
        isapprox(flow["rho"],p/(287.05*T)) || error("Inconsistent Mach number or static conditions.")
    model=Physics(time=Steady(),fluid=Fluid{Compressible}(nu=nu,cp=cp,gamma=gamma,Pr=0.71),
        turbulence=RANS{KOmega}(),energy=Energy{SensibleEnthalpy}(Tref=0.),domain=domain)
    # Specify the freestream state upstream and extrapolate downstream.
    scalar(v,bc)=[Dirichlet(:inlet,v),Zerogradient(:outlet),Slip(:farfield),bc]
    boundaries=flow_boundaries(domain,bcs,(
        U=scalar(velocity,Wall(:body,zeros(3))),
        p=[Dirichlet(:inlet,p),Zerogradient(:outlet),Zerogradient(:farfield),Wall(:body)],
        he=[FixedTemperature(:inlet,T=T,Enthalpy(cp=cp,Tref=0.)),Zerogradient(:outlet),
            Slip(:farfield),Zerogradient(:body)],
        k=scalar(k,KWallFunction(:body)),omega=scalar(omega,OmegaWallFunction(:body)),
        nut=scalar(k/omega,NutWallFunction(:body))))
    scheme=Schemes(divergence=Upwind,gradient=Gauss,time=SteadyState)
    schemes=(U=scheme,p=scheme,he=scheme,k=scheme,omega=scheme)
    linear(relax;kw...)=SolverSetup(;solver=Bicgstab(),itmax=60,preconditioner=Jacobi(),convergence=1e-6,
        relax=relax,rtol=0.005,atol=1e-10,kw...)
    solvers=(U=linear(0.65),p=linear(0.65;limit=(0.05p,5p)),
        he=linear(0.3;limit=(50.,1500.)),k=linear(.25),omega=linear(.25))
    config=Configuration(;solvers,schemes,runtime,hardware,boundaries)
    initialise!(model.energy.T,T)
    model,config
end

function incompressible_setup(domain,flow,velocity,k,omega,nu,runtime,hardware,bcs)
    rho=flow["rho"]
    model=Physics(time=Steady(),fluid=Fluid{Incompressible}(nu=nu,rho=rho),
        turbulence=RANS{KOmega}(),energy=Energy{Isothermal}(),domain=domain)
    scalar(v,bc)=[Dirichlet(:inlet,v),Zerogradient(:outlet),Zerogradient(:farfield),bc]
    boundaries=flow_boundaries(domain,bcs,(
        U=[Dirichlet(:inlet,velocity),Zerogradient(:outlet),Slip(:farfield),Wall(:body,zeros(3))],
        p=[Zerogradient(:inlet),Dirichlet(:outlet,0.),Slip(:farfield),Wall(:body)],
        k=scalar(k,KWallFunction(:body)),
        omega=scalar(omega,OmegaWallFunction(:body)),
        nut=scalar(k/omega,NutWallFunction(:body))))
    scheme=Schemes(divergence=Upwind,gradient=Gauss)
    schemes=(U=Schemes(divergence=Upwind,gradient=Gauss,limiter=MFaceBased(domain)),
        p=Schemes(gradient=Gauss),k=scheme,omega=scheme)
    linear(method,relax)=SolverSetup(solver=method,preconditioner=Jacobi(),convergence=1e-6,
        relax=relax,rtol=0.002,atol=1e-10)
    solvers=(U=linear(Bicgstab(),0.4),p=linear(Cg(),0.10),
        k=linear(Bicgstab(),0.35),omega=linear(Bicgstab(),0.35))
    model,Configuration(;solvers,schemes,runtime,hardware,boundaries)
end

function solve(mesh,flow,info,bcs)
    backend=CPU()
    activate_multithread(backend)
    hardware=Hardware(backend=backend,workgroup=256)
    domain=adapt(backend,mesh)
    u=Float64(flow["speed"])
    nu=Float64(flow["nu"])
    rho=Float64(flow["rho"])
    it=Int(flow["iterations"])
    gas=haskey(flow,"mach")
    (gas || 0<u<=100) && nu>0 && rho>0 && it>0 || error("Invalid case.toml flow conditions.")
    half=haskey(bcs,:symmetry)
    alpha,beta=angles(flow,half)
    velocity=u.*[cosd(alpha)*cosd(beta),sind(beta),sind(alpha)*cosd(beta)]
    k=1.5*(0.01u)^2
    omega=k/(10nu)
    runtime=Runtime(iterations=it,time_step=1,write_interval=it)
    setup=gas ? compressible_setup : incompressible_setup
    model,config=setup(domain,flow,velocity,k,omega,nu,runtime,hardware,bcs)
    reference=gas ? flow["pressure"] : 0.
    initialise!(model.momentum.U,velocity)
    initialise!(model.momentum.p,reference)
    initialise!(model.turbulence.k,k)
    initialise!(model.turbulence.omega,omega)
    initialise!(model.turbulence.nut,k/omega)
    mode=gas ? "compressible" : "incompressible"
    @info "Steady $mode k-omega" speed_m_s=u alpha_deg=alpha beta_deg=beta symmetry=half velocity Reynolds=u*info["length"]/nu iterations=it
    flush(stderr)
    progress=haskey(ENV,"FUSELATOR_CFD_ENV")
    # Isolate output from any previous run of this saved case.
    mktempdir(pwd()) do work
        cd(work) do
            raw=gas ? run!(model,config;consistent=true,progress) : run!(model,config;ncorrectors=1,progress)
            save_solution(model,config,mesh,flow,info,bcs,raw)
        end
        for file in readdir(work)
            mv(joinpath(work,file),file;force=true)
        end
    end
end

function save_solution(model,config,mesh,flow,info,bcs,raw)
    gas=haskey(flow,"mach")
    u,nu,rho,it=flow["speed"],flow["nu"],flow["rho"],Int(flow["iterations"])
    reference=gas ? flow["pressure"] : 0.
    # CSIMPLE can leave unused residual entries at one. Use the actual final
    # output index and report only momentum and pressure in the shared history.
    residuals=(Ux=raw.Ux,Uy=raw.Uy,Uz=raw.Uz,p=raw.p)
    n=parse(Int,only(m.captures[1] for file in readdir() for m in eachmatch(r"^iteration_(\d+)\.vtu$",file)))
    1<=n<=it || error("Invalid output iteration.")
    if gas
        @info "Static conditions" pressure_Pa=extrema(model.momentum.p.values) temperature_K=extrema(model.energy.T.values)
        minimum(model.energy.T.values)>51 && maximum(model.energy.T.values)<1499 &&
            minimum(model.momentum.p.values)>0.051reference && maximum(model.momentum.p.values)<4.99reference ||
            error("Compressible solution reached a stability limit. Check mesh and freestream settings.")
    end
    all(v->all(isfinite,v),residuals) || error("Solver returned non-finite residuals.")
    open("residuals.csv","w") do io
        println(io,"iteration,Ux,Uy,Uz,p")
        for i in 1:n
            println(io,join((i,residuals.Ux[i],residuals.Uy[i],residuals.Uz[i],residuals.p[i]),','))
        end
    end
    force_p=pressure_force(:body,model,config)
    force_v=viscous_force(:body,model,config)
    if haskey(bcs,:symmetry)
        # Reflect the load on the simulated half into aircraft coordinates.
        reflect_sum(f)=[2*f[1],0.,2*f[3]]
        force_p,force_v=reflect_sum(force_p),reflect_sum(force_v)
    end
    all(isfinite,force_p+force_v) || error("Invalid forces.")
    open("wall.csv","w") do io
        println(io,"x_m,y_m,z_m,area_m2,Cp")
        for i in bcs[:body]
            f=mesh.faces[i]
            cp=2*(model.momentum.p[mesh.boundary_cellsID[i]]-reference)/((gas ? rho : 1.)*u^2)
            println(io,join((f.centre...,f.area,cp),','))
        end
    end
    result=Dict("iterations"=>n,"Re_L"=>u*info["length"]/nu,
        "iteration_limit_reached"=>n==it,"max_residual_Up"=>maximum(v[n] for v in residuals),
        "pressure_N"=>force_p,"viscous_N"=>force_v,"total_N"=>force_p+force_v,
        "final_residuals"=>Dict(string(key)=>v[n] for (key,v) in pairs(residuals)))
    if hasproperty(model.momentum,:mdotf)
        flux=model.momentum.mdotf.values
        inflow=abs(sum(view(flux,bcs[:inlet])))
        balance=sum(sum(view(flux,ids)) for ids in values(bcs))
        inflow>0 && (result["relative_flux_imbalance"]=abs(balance)/inflow)
    end
    open("results.toml","w") do io
        TOML.print(io,result;sorted=true)
    end
    n==it && @warn "Iteration limit reached. Verify convergence before interpreting results."
    @info "Finished. Check residuals and grid sensitivity before interpreting loads." iterations=n residuals=result["final_residuals"]
end

# Bundle the actual wall triangles with their adjacent-cell Cp and the
# solver history so the report opens offline without a web server.
function report(mesh,body,flow,info)
    template=read(joinpath(@__DIR__,"report.template"),String)
    rows(file)=[parse.(Float64,split(line,',')) for line in Iterators.drop(readlines(file),1)]
    wall=rows("wall.csv")
    residuals=rows("residuals.csv")
    length(wall)==length(body) || error("Wall data and mesh do not match.")
    numbers=IOBuffer()
    print(numbers,"[[",info["length"],",",flow["speed"],",",flow["speed"]*info["length"]/flow["nu"],
        ",",length(mesh.cells),",",flow["iterations"],"],[")
    for (n,id) in enumerate(body)
        f=mesh.faces[id]
        all(j->isapprox(f.centre[j],wall[n][j];atol=1e-8),1:3) || error("Wall coordinates and mesh do not match.")
        print(numbers,"[")
        for i in f.nodes_range
            x,y,z=mesh.nodes[mesh.face_nodes[i]].coords
            @printf(numbers,"%.8g,%.8g,%.8g,",x,y,z)
        end
        @printf(numbers,"%.8g],",wall[n][5])
    end
    print(numbers,"],[")
    for row in residuals
        print(numbers,"[",join(row,','),"],")
    end
    print(numbers,"]]")
    half=haskey(info["patches"],"symmetry")
    alpha,beta=angles(flow,half)
    mode=haskey(flow,"mach") ? "Experimental compressible k–ω, Mach $(flow["mach"])" : "Steady incompressible k–ω"
    extent=half ? "XZ symmetry, Y ≥ 0" : "Full model"
    template=replace(template,"/*FLOW_DESCRIPTION*/"=>"$mode. $extent. Angle of attack $(alpha)°, sideslip $(beta)°.")
    haskey(flow,"mach") && (template=replace(template,"relative to the outlet"=>"relative to freestream static pressure"))
    write("report.html",replace(template,"/*CASE_DATA*/"=>String(take!(numbers))))
end

function main()
    data=TOML.parsefile(joinpath(@__DIR__,"case.toml"))
    mesh=UNV3D_mesh(joinpath(@__DIR__,"fuselage.unv"),scale=1.0)
    bcs=check_mesh(mesh,data["mesh"],data["flow"])
    flush(stderr)
    "--check" in ARGS && return
    out=joinpath(@__DIR__,"results")
    mkpath(out)
    cd(out) do
        "--report" in ARGS || solve(mesh,data["flow"],data["mesh"],bcs)
        report(mesh,bcs[:body],data["flow"],data["mesh"])
    end
end
get(ENV,"FUSELATOR_SOLVER_LIBRARY","")=="1" || main()
