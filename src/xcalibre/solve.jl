using XCALibre, LinearAlgebra, TOML, Printf

function check_mesh(mesh,info)
    length(mesh.cells)==info["cells"] && length(mesh.nodes)==info["nodes"] || error("Unexpected mesh dimensions.")
    bcs=Dict(b.name=>b.IDs_range for b in mesh.boundaries)
    Set(keys(bcs))==Set((:body,:inlet,:outlet,:farfield)) || error("Missing or unexpected patch.")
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
    for (name,sgn) in ((:inlet,-1),(:outlet,1))
        all(i->mesh.faces[i].normal[1]*sgn>0.99999,bcs[name]) || error("Incorrect $name orientation.")
    end
    @info "XCALibre verified all cell owners, volumes and patch normals" cells=length(mesh.cells) faces=length(mesh.faces) volume_m3=vol
    bcs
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
    0<u<=100 && nu>0 && rho>0 && it>0 || error("Invalid case.toml flow conditions.")
    velocity=[u,0.,0.]
    k=1.5*(0.01u)^2
    omega=k/(10nu)
    model=Physics(time=Steady(),fluid=Fluid{Incompressible}(nu=nu,rho=rho),
        turbulence=RANS{KOmega}(),energy=Energy{Isothermal}(),domain=domain)
    scalar(v,bc)=[Dirichlet(:inlet,v),Zerogradient(:outlet),Zerogradient(:farfield),bc]
    boundaries=assign(region=domain,(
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
    runtime=Runtime(iterations=it,time_step=1,write_interval=it)
    config=Configuration(;solvers,schemes,runtime,hardware,boundaries)
    initialise!(model.momentum.U,velocity)
    initialise!(model.momentum.p,0.)
    initialise!(model.turbulence.k,k)
    initialise!(model.turbulence.omega,omega)
    initialise!(model.turbulence.nut,k/omega)
    @info "Steady incompressible k-omega, zero incidence" speed_m_s=u Reynolds=u*info["length"]/nu iterations=it
    residuals=run!(model,config;ncorrectors=1,progress=false)
    last_iter=findlast(i->any(v->!iszero(v[i]),residuals),1:it)
    n=something(last_iter,it)
    all(v->all(isfinite,v),residuals) || error("Solver returned non-finite residuals.")
    open("residuals.csv","w") do io
        println(io,"iteration,Ux,Uy,Uz,p")
        for i in 1:n
            println(io,join((i,residuals.Ux[i],residuals.Uy[i],residuals.Uz[i],residuals.p[i]),','))
        end
    end
    force_p=pressure_force(:body,model,config)
    force_v=viscous_force(:body,model,config)
    all(isfinite,force_p+force_v) || error("Invalid forces.")
    open("wall.csv","w") do io
        println(io,"x_m,y_m,z_m,area_m2,Cp")
        for i in bcs[:body]
            f=mesh.faces[i]
            cp=2*model.momentum.p[mesh.boundary_cellsID[i]]/u^2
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
    write("report.html",replace(template,"/*CASE_DATA*/"=>String(take!(numbers))))
end

function main()
    data=TOML.parsefile(joinpath(@__DIR__,"case.toml"))
    mesh=UNV3D_mesh(joinpath(@__DIR__,"fuselage.unv"),scale=1.0)
    bcs=check_mesh(mesh,data["mesh"])
    "--check" in ARGS && return
    out=joinpath(@__DIR__,"results")
    mkpath(out)
    cd(out) do
        "--report" in ARGS || solve(mesh,data["flow"],data["mesh"],bcs)
        report(mesh,bcs[:body],data["flow"],data["mesh"])
    end
end
main()
