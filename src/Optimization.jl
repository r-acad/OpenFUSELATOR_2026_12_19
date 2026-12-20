module Optimization

using ...Loft
using ...Loft: SU2, MeshResources, number
using LinearAlgebra, Random, Printf, JSON, ZipFile
include("WallLayers.jl")

const guides=("crown","keel","width")
const names=("body","inlet","outlet","farfield","symmetry")
reject(s)=throw(ArgumentError(s))
include("Tailstrike.jl")
include("DesignConstraints.jl")

# The objective and reference area are fixed throughout the study.
function configuration(spec,grid;adj=false,lift=false)
    far=join(filter(n->haskey(grid.patches,n),("inlet","outlet","farfield")),", ")
    half=haskey(grid.patches,"symmetry")
    it=adj ? spec.adjoint : spec.direct
    physics=spec.viscous ? """
    SOLVER= RANS
    KIND_TURB_MODEL= $(spec.physics)
    FROZEN_VISC_CONT= YES
    INIT_OPTION= TD_CONDITIONS
    FREESTREAM_PRESSURE= $(spec.pressure)
    FREESTREAM_TEMPERATURE= $(spec.temperature)
    VISCOSITY_MODEL= SUTHERLAND
    MUSCL_TURB= NO
    MARKER_HEATFLUX= ( body, 0.0 )
    """ : "SOLVER= EULER\nMARKER_EULER= ( body )"
    """
    $physics
    MATH_PROBLEM= $(adj ? "CONTINUOUS_ADJOINT" : "DIRECT")
    OBJECTIVE_FUNCTION= $(lift ? "LIFT" : "DRAG")
    MESH_FILENAME= fuselage.su2
    MESH_FORMAT= SU2
    REF_DIMENSIONALIZATION= FREESTREAM_VEL_EQ_MACH
    MACH_NUMBER= $(spec.mach)
    AOA= $(spec.alpha)
    SIDESLIP_ANGLE= $(spec.beta)
    REF_AREA= $(half ? spec.area/2 : spec.area)
    REF_LENGTH= $(spec.length)
    WRT_FORCES_BREAKDOWN= $(adj ? "NO" : "YES")
    BREAKDOWN_FILENAME= forces.txt
    MARKER_FAR= ( $far )
    $(half ? "MARKER_SYM= ( symmetry )" : "")
    MARKER_MONITORING= ( body )
    MARKER_DESIGNING= ( body )
    MARKER_PLOTTING= ( body )
    ITER= $it
    CFL_NUMBER= $(spec.viscous ? 4.0 : 5.0)
    CFL_REDUCTION_ADJFLOW= $(spec.viscous ? spec.adjointCfl/4 : 0.5)
    MGLEVEL= 0
    TIME_DISCRE_FLOW= EULER_IMPLICIT
    TIME_DISCRE_ADJFLOW= EULER_IMPLICIT
    CONV_NUM_METHOD_FLOW= ROE
    CONV_NUM_METHOD_ADJFLOW= ROE
    MUSCL_FLOW= NO
    MUSCL_ADJFLOW= NO
    CONV_FIELD= $(adj ? "RMS_ADJ_DENSITY" : "RMS_DENSITY")
    CONV_RESIDUAL_MINVAL= -8
    CONV_STARTITER= 20
    HISTORY_OUTPUT= ( ITER, RMS_RES, $(adj ? "SENSITIVITY" : "AERO_COEFF") )
    TABULAR_FORMAT= CSV
    CONV_FILENAME= $(lift ? "lifthistory" : adj ? "adjhistory" : "history")
    WRT_RESTART_COMPACT= NO
    VOLUME_OUTPUT= ( COORDINATES, SOLUTION, $(adj ? "SENSITIVITY" : "PRIMITIVE") )
    OUTPUT_FILES= ( $(adj ? "SURFACE_CSV" : "RESTART") )
    OUTPUT_WRT_FREQ= $it
    RESTART_FILENAME= restart
    SOLUTION_FILENAME= restart
    SURFACE_ADJ_FILENAME= $(lift ? "surface_lift" : "surface_adjoint")
    """
end

function prepare(folder,spec,grid)
    if spec.layers>0
        faces=length(grid.patches["body"])÷3
        cells=length(grid.tets)÷4+faces*spec.layers
        budget=MeshResources.report(cells,faces,true)
        isempty(budget["warning"]) || reject(budget["warning"])
    end
    grid=layered(grid,spec.layers,spec.firstHeight,spec.growth)
    mkpath(folder)
    open(joinpath(folder,"fuselage.su2"),"w") do io
        SU2.write_mesh(io,grid,Loft.patch_names(grid.patches))
    end
    for (name,adj) in (("direct",false),("adjoint",true))
        write(joinpath(folder,name*".cfg"),configuration(spec,grid;adj))
    end
    spec.minLift===nothing || write(joinpath(folder,"lift.cfg"),configuration(spec,grid;adj=true,lift=true))
end

# Node normals point out of the fluid, into the body. SU2's continuous
# Surface_Sensitivity already contains each vertex's dual surface area.
function normals(grid)
    normal=zeros(size(grid.xyz))
    for (a,b,c) in eachcol(reshape(grid.patches["body"],3,:))
        x=grid.xyz[:,a]
        n=cross(grid.xyz[:,b]-x,grid.xyz[:,c]-x)
        for i in (a,b,c)
            normal[:,i] .+= n
        end
    end
    for i in unique(grid.patches["body"])
        norm(view(normal,:,i))>0 || reject("Degenerate body normal.")
        normalize!(view(normal,:,i))
    end
    normal
end

function sensitivities(io,grid)
    cols=SU2.columns(io)
    coords=map(k->cols[k],("x","y","z"))
    sensitivity=fill(NaN,size(grid.xyz,2))
    for line in eachline(io)
        row=split(line,',')
        i=parse(Int,row[cols["PointID"]])+1
        1<=i<=length(sensitivity) && isnan(sensitivity[i]) || reject("Invalid SU2 adjoint node ID.")
        all(j->isapprox(grid.xyz[j,i],SU2.value(row,coords[j]);atol=1e-8,rtol=1e-10),1:3) ||
            reject("SU2 sensitivity coordinates do not match the mesh.")
        sensitivity[i]=SU2.value(row,cols["Surface_Sensitivity"])
    end
    all(isfinite,sensitivity[grid.patches["body"]]) || reject("Incomplete SU2 sensitivities.")
    sensitivity[grid.skin]
end

# Intersect each fixed airfoil ruling with the displaced loft. Sliding along
# the span holds the planform and section exactly at the wing/body junction.
function join_wall!(side,wall,uv,joins,reference)
    isempty(joins) && return
    ids=first.(joins)
    u=reshape(uv,2,:)[:,ids]
    original=reference[:,ids]
    x=wall[:,ids]
    t=zeros(length(ids))
    for pass=1:10
        deriv=reshape(Loft.model.getDerivative(2,side,vec(u)),6,:)
        err=0.
        for (i,(_,v)) in enumerate(joins)
            gap=original[:,i]+t[i]*v-x[:,i]
            err=max(err,norm(gap))
            norm(gap)<1e-8 && continue
            A=hcat(deriv[1:3,i],deriv[4:6,i],-v)
            abs(det(A))>1e-10 || reject("Tangent wing intersection. Reduce the step.")
            du=A\gap
            u[:,i].+=du[1:2]
            t[i]+=du[3]
        end
        if err<1e-8
            wall[:,ids].=x
            return
        end
        x=reshape(Loft.model.getValue(2,side,vec(u)),3,:)
    end
    reject("Wing intersection moved too far. Reduce the step.")
end

function shape(data,uv;track=nothing,spheres=(),tail=nothing)
    d=Loft.profiles(data)
    Loft.with_model() do
        body=Loft.loft(d)
        wall=reshape(Loft.model.getValue(2,body.side,uv),3,:)
        isnothing(track) || join_wall!(body.side,wall,uv,track.joins,track.wall)
        all(isfinite,wall) || reject("Invalid loft surface.")
        (;wall,volume=body.volume,gaps=clearances(body,spheres),tailGaps=tail_gaps(body,tail))
    end
end



# Perturb only the CAD map. The flow derivative comes from one adjoint
# solve for all control points, independent of the number of variables.
function gradient(data,base,grid,variables,sensitivity; spheres=(),tail=nothing,dg=nothing)
    direction=normals(grid)[:,grid.skin]
    dc=zeros(length(variables))
    dv=similar(dc)
    centre=nothing
    for (j,var) in enumerate(variables)
        delta=startswith(var[3],"tan") ? 1e-3 : 1e-4
        # A horizontal coordinate may be at its minimum station spacing,
        # or a G3 refit may only exist to one side. Use a one-sided CAD
        # derivative there, keeping all flow solves on feasible shapes.
        function perturb(dx)
            try
                shape(adjusted(data,(var,),(dx,)),base.uv;track=base,spheres,tail)
            catch e
                e isa ArgumentError || rethrow()
                nothing
            end
        end
        plus,minus=perturb(delta),perturb(-delta)
        if isnothing(plus) && isnothing(minus)
            dc[j]=dv[j]=0.
            continue
        end
        denom=2delta
        if isnothing(plus) || isnothing(minus)
            isnothing(centre) && (centre=shape(data,base.uv;track=base,spheres,tail))
            isnothing(plus) ? (plus=centre) : (minus=centre)
            denom=delta
        end
        isnothing(dg) || (dg[:,j]=(vcat(plus.gaps,plus.tailGaps)-vcat(minus.gaps,minus.tailGaps))/denom)
        velocity=(plus.wall-minus.wall)/denom
        dc[j]=dot(sensitivity,vec(sum(velocity.*direction;dims=1)))
        dv[j]=(plus.volume-minus.volume)/denom
    end
    all(isfinite,dc) && all(isfinite,dv) || reject("Invalid projected gradient.")
    dc,dv
end

function settings(data)
    haskey(data,"crown") || reject("Choose a fuselage with crown, keel and half-breadth guides.")
    profile=Loft.profiles(data)
    spec=get(data,"optimization",nothing)
    spec isa AbstractDict || reject("Missing optimization settings.")
    function countof(key,lo,hi)
        n=number(spec,key,lo,hi)
        isinteger(n) || reject("Use a whole iteration count.")
        Int(n)
    end
    variables=design_variables(data,get(spec,"variables",nothing))
    check_guides(data,profile)
    spheres=payload_spheres(spec)
    gapLimits=if haskey(spec,"minGap") || haskey(spec,"maxGap")
        isempty(spheres) && reject("Add a payload sphere before limiting clearance.")
        lo=number(spec,"minGap",0.,40.)
        hi=number(spec,"maxGap",0.,40.)
        hi>lo || reject("Maximum payload clearance must exceed the minimum.")
        (;lo,hi)
    end
    tail=tailstrike(spec)
    xscale=haskey(spec,"xScale") ? number(spec,"xScale",.1,20.) : 1.
    baseScale=haskey(spec,"baseScale") ? number(spec,"baseScale",.1,20.) : 1.
    half=get(data,"symmetry",false)
    half isa Bool || reject("Expected boolean XZ symmetry.")
    mach=number(spec,"mach",0.05,0.99)
    alpha,beta=Loft.flow_angles(spec)
    half && !iszero(beta) && reject("XZ symmetry requires zero sideslip.")
    step=number(spec,"step",0.0001,2.)
    travel=number(spec,"travel",step,5.)
    function limits(prefix,step0,travel0,maxval)
        a=get(spec,prefix*"Step",step0)
        b=get(spec,prefix*"Travel",travel0)
        a isa Real && b isa Real && !(a isa Bool || b isa Bool) && 0<a<=b<=maxval ||
            reject("Set a positive $prefix step no larger than its total travel ($maxval maximum).")
        (step=Float64(a),travel=Float64(b))
    end
    angle=limits("angle",1.,8.,180.)
    curvature=limits("curvature",.01,.08,200.)
    floor=number(spec,"minVolume",1.,100.)/100
    area=number(spec,"area",.001,1e6)
    cycles=countof("cycles",1,100)
    direct=countof("direct",20,100000)
    adjoint=countof("adjoint",20,100000)
    physics=get(spec,"physics","Euler")
    physics in ("Euler","SA","SST") || reject("Choose Euler, RANS SA or RANS SST.")
    viscous=physics!="Euler"
    pressure=haskey(spec,"pressure") ? number(spec,"pressure",1000,200000) : 101325.
    temperature=haskey(spec,"temperature") ? number(spec,"temperature",150,400) : 288.15
    lifting=get(spec,"lifting",false)===true
    lifting && isempty(Loft.wing_specs(data)) && reject("Enable at least one lifting surface on Wings & tails.")
    minLift=isnothing(get(spec,"minLift",nothing)) ? nothing : number(spec,"minLift",-100,100)
    hybrid=viscous && get(spec,"hybrid",false)===true
    adjointCfl=haskey(spec,"adjointCfl") ? number(spec,"adjointCfl",.001,100.) : 2.
    half && viscous && reject("Use a full grid for viscous studies.")
    check=get(spec,"check",false)===true || viscous
    size=MeshResources.target(data)
    layers=haskey(spec,"layers") ? countof("layers",0,50) : 0
    layers>0 && !viscous && reject("Prism layers require RANS.")
    firstHeight=layers>0 ? number(spec,"firstHeight",1e-8,1.) : 0.
    growth=layers>0 ? number(spec,"growth",1.,2.) : 1.
    firstHeight*sum(growth^i for i=0:max(0,layers-1))<size || reject("Reduce the total layer thickness below the wall size.")
    refine=get(spec,"verify",false)===true ? number(spec,"fineSize",eps(Float64),prevfloat(size)) : nothing
    conditions=[(;mach,alpha,beta,weight=1.)]
    if get(spec,"multipoint",false)===true
        get(spec,"second",nothing) isa AbstractDict || reject("Missing second flight condition.")
        w=number(spec,"secondWeight",.01,99.99)/100.
        a,b=Loft.flow_angles(spec["second"])
        half && b!=0 && reject("XZ symmetry requires zero sideslip at both conditions.")
        conditions[1]=(;mach,alpha,beta,weight=1-w)
        push!(conditions,(mach=number(spec["second"],"mach",.05,.99),alpha=a,beta=b,weight=w))
    end
    clearance=nothing
    if get(spec,"protect",false)===true
        start=number(spec,"start",profile.start,profile.stop)
        stop=number(spec,"stop",nextfloat(start),profile.stop)
        clearance=(;start,stop,width=number(spec,"width",0.,40.),height=number(spec,"height",0.,40.))
    end
    (;variables,spheres,gapLimits,tail,xscale,baseScale,angle,curvature,mach,alpha,beta,step,travel,floor,area,cycles,direct,adjoint,check,physics,viscous,hybrid,adjointCfl,
      pressure,temperature,lifting,minLift,length=Loft.bodylength(profile),half,size,conditions,refine,clearance,layers,firstHeight,growth)
end


function baseline(data,spec)
    d=Loft.profiles(data)
    request=Dict{String,Any}("domain"=>"external","size"=>spec.size,"box"=>get(data,"box",nothing),
        "symmetry"=>spec.half,"alpha"=>spec.alpha,"beta"=>spec.beta,"lifting"=>spec.lifting)
    base=Loft.with_model() do
        loft=Loft.loft(d)
        body=spec.lifting ? Loft.aircraft(loft,Loft.wing_specs(data)) : loft
        merge(Loft.generate(body,d,request;optimization=true),(volume=loft.volume,))
    end
    isempty(base.grid.skin) && reject("No fuselage skin on this grid.")
    spec.lifting && isempty(base.joins) && reject("Unable to track wing junctions.")
    surface=shape(data,base.uv)
    maximum(abs,base.grid.xyz[:,base.grid.skin]-surface.wall)<max(0.001,0.001spec.size) ||
        reject("Cannot track the OCC skin on this mesh. Change the wall size.")
    # Flat-cap interior nodes have no loft UV. They follow the rigid
    # translation at the rim instead of remaining pinned to the old cap.
    grid=base.grid
    at_end(i)=abs(grid.xyz[1,i]-d.stop)<1e-7
    cap=setdiff(filter(at_end,grid.patches["body"]),grid.skin)
    rim=findfirst(at_end,grid.skin)
    (;base...,wall=surface.wall,cap,rim)
end

# Project steepest descent onto box bounds and the linearized volume
# constraint by solving for a single nonnegative multiplier.
function search_step(dc,dv,offset,spec,volume,minimum_volume;scale=maximum(abs,dc))
    maximum(abs,dc)>1e-14 || return zeros(length(dc))
    free=-spec.step .* dc ./ scale
    lo=max.(-spec.step,-spec.travel .- offset)
    hi=min.(spec.step,spec.travel .- offset)
    projected(lambda)=clamp.(free .+ lambda .* dv,lo,hi)
    margin=min(0.001*volume,0.015*spec.step*norm(dv))
    for fraction in (1.,.1,.01,0.)
        # A safety margin can consume the whole descent direction when
        # drag and volume gradients are almost parallel. Relax only the
        # linearized margin. The exact trial still has to meet the floor.
        target=minimum_volume-volume+fraction*margin
        move=projected(0.)
        if dot(move,dv)>=target || norm(dv)<=1e-14
            return dot(dc,move)<0 ? move : zero(move)
        end
        a,b=0.,1.
        while dot(projected(b),dv)<target && b<1e10
            b*=2
        end
        for _=1:50
            m=(a+b)/2
            if dot(projected(m),dv)<target
                a=m
            else
                b=m
            end
        end
        move=projected(b)
        dot(dc,move)<0 && dot(move,dv)>=target-1e-9 && return move
    end
    zeros(length(dc))
end

@inline function jacobian(p,a,b,c,d)
    i,j,k=p[1,b]-p[1,a],p[2,b]-p[2,a],p[3,b]-p[3,a]
    l,m,n=p[1,c]-p[1,a],p[2,c]-p[2,a],p[3,c]-p[3,a]
    x,y,z=p[1,d]-p[1,a],p[2,d]-p[2,a],p[3,d]-p[3,a]
    (j*n-k*m)*x+(k*l-i*n)*y+(i*m-j*l)*z
end

# Propagate exact wall displacement through a weighted spring network.
# Recompute every proposal from the original mesh to avoid accumulated drift.
function try_deform(base,wall)
    g=base.grid
    p=g.xyz
    fixed=falses(size(p,2))
    for (name,faces) in g.patches
        name=="symmetry" || (fixed[faces].=true)
    end
    displacement=zeros(size(p))
    displacement[:,g.skin].=wall-base.wall
    if hasproperty(base,:cap) && !isempty(base.cap) && !isnothing(base.rim)
        displacement[3,base.cap].=displacement[3,g.skin[base.rim]]
    end
    symmetry=get(g.patches,"symmetry",Int32[])
    displacement[2,symmetry].=0
    scratch=similar(displacement)
    weights=zeros(size(p,2))
    cells=reshape(g.tets,4,:)
    for pass=1:24
        fill!(scratch,0.)
        for cell in eachcol(cells), j=2:4, k=1:j-1
            a,b=cell[j],cell[k]
            w=1/((p[1,b]-p[1,a])^2+(p[2,b]-p[2,a])^2+(p[3,b]-p[3,a])^2)
            if pass==1
                weights[a]+=w
                weights[b]+=w
            end
            for r=1:3
                scratch[r,a]+=w*displacement[r,b]
                scratch[r,b]+=w*displacement[r,a]
            end
        end
        for i in eachindex(fixed)
            fixed[i] && continue
            for r=1:3
                displacement[r,i]=scratch[r,i]/weights[i]
            end
        end
        displacement[2,symmetry].=0
    end
    xyz=p+displacement
    ratio=Inf
    for (a,b,c,d) in eachcol(cells)
        ratio=min(ratio,jacobian(xyz,a,b,c,d)/jacobian(p,a,b,c,d))
    end
    isfinite(ratio) && ratio>0.15 && (isempty(symmetry)||minimum(view(xyz,2,:))>=-1e-8) || return nothing
    merge(g,(;xyz)),ratio
end

function deform(base,wall)
    result=try_deform(base,wall)
    isnothing(result) && reject("Trial would collapse mesh cells.")
    result
end

mutable struct Study
    id::String
    folder::String
    spec::NamedTuple
    report::Dict{String,Any}
    process::Union{Nothing,Base.Process}
    current::String
    started::Float64
end
function Study(folder,spec,data)
    initial=values_at(data,spec.variables)
    report=Dict{String,Any}("phase"=>"Preparing aerodynamic study","state"=>"running",
        "history"=>Any[],"trials"=>Any[],"initial"=>initial,"values"=>initial,
        "input"=>data["optimization"],"half"=>spec.half,"size"=>spec.size)
    Study(randstring(RandomDevice(),32),folder,spec,report,nothing,"",time())
end
const live=Ref{Union{Nothing,Study}}(nothing)
active()=!isnothing(live[]) && live[].report["state"] in ("running","cancelling")
function cancel(job)
    job.report["state"]=="running" || return
    job.report["state"]="cancelling"
    !isnothing(job.process) && process_running(job.process) && kill(job.process,Base.SIGKILL)
end
function stage(job,phase)
    job.report["phase"]=phase
    yield()
    job.report["state"]=="cancelling" && throw(InterruptException())
    @info "Shape optimization" phase
end

function read_history(io,adj)
    cols=SU2.columns(io)
    rms=[v for (k,v) in cols if startswith(k,"rms[")]
    5<=length(rms)<=7 || reject("Missing SU2 flow residuals.")
    samples=Float64[]
    lifts=Float64[]
    residual=Inf
    for line in eachline(io)
        isempty(strip(line)) && continue
        row=split(line,',')
        parse(Int,row[cols["Inner_Iter"]])==length(samples) || reject("Incomplete SU2 history.")
        push!(samples,SU2.value(row,cols[adj ? "Sens_Geo" : "CD"]))
        adj || push!(lifts,SU2.value(row,cols["CL"]))
        residual=10.0^maximum(i->SU2.value(row,i),rms)
    end
    isempty(samples) && reject("Missing SU2 solution.")
    lastvals=samples[max(1,end-19):end]
    isfinite(residual) || reject("Invalid SU2 residual.")
    (;value=last(samples),spread=maximum(lastvals)-minimum(lastvals),residual,n=length(samples),
      cl=adj ? 0. : last(lifts))
end

function solve(job,dir;adj=false,lift=false)
    runname=lift ? "lift" : adj ? "adjoint" : "direct"
    log=joinpath(dir,runname*".log")
    job.current=joinpath(dir,lift ? "lifthistory.csv" : adj ? "adjhistory.csv" : "history.csv")
    cmd=SU2.command(dir,job.report["threads"];cfg=runname*".cfg")
    process=open(log,"w") do io
        run(pipeline(cmd,stdout=io,stderr=io);wait=false)
    end
    job.process=process
    wait(process)
    job.process=nothing
    job.report["state"]=="cancelling" && throw(InterruptException())
    success(process) || reject(SU2.failure(read(log,String)))
    result=open(io->read_history(io,adj),job.current)
    job.current=""
    if result.residual>1e-4
        reason=adj && job.spec.viscous && !job.spec.hybrid ?
            "Check the wall grid and adjoint CFL, or select Euler directions with RANS verification." :
            "Increase iterations or refine the mesh."
        reject("The $runname residual exceeds 1e-4. "*reason)
    end
    !adj && result.value<=0 && reject("Nonpositive drag. Refine the mesh and increase flow iterations.")
    if !adj && isfile(joinpath(dir,"forces.txt.dat"))
        row=match(r"Total CD:\s+\S+\s+\| Pressure [^:]+:\s+(\S+)\s+\| Friction [^:]+:\s+(\S+)",read(joinpath(dir,"forces.txt.dat"),String))
        if !isnothing(row)
            pressureDrag,frictionDrag=parse.(Float64,row.captures)
            isfinite(pressureDrag+frictionDrag) || reject("Non-finite drag breakdown.")
            return merge(result,(;pressureDrag,frictionDrag))
        end
    end
    result
end

function record(step,dir,flow,volume,ratio,points)
    Dict{String,Any}("step"=>step,"folder"=>basename(dir),"cd"=>flow.value,"spread"=>flow.spread,
        "volume"=>volume,"minJacobianRatio"=>ratio,"directRMS"=>flow.residual,
        "flowIterations"=>flow.n,"points"=>points,"cl"=>flow.cl,"conditions"=>flow.cases)
end

function project(file,data,spec,title)
    output=Dict{String,Any}(k=>v for (k,v) in data if k in
        ("crown","keel","width","maxWidth","autoWidth","noseBlendLength","sections","params","baseWidth","baseHeight"))
    output["name"]=title
    output["optimization"]=data["optimization"]
    spec.lifting && (output["wings"]=data["wings"])
    output["mesh"]=Dict{String,Any}("domain"=>"external","solver"=>"SU2","size"=>spec.size,"symmetry"=>spec.half,
        "box"=>get(data,"box",nothing),"xcalibre"=>Dict{String,Any}("alpha"=>spec.alpha,"beta"=>spec.beta,
            "compressible"=>true,"mach"=>spec.mach,"temperature"=>spec.temperature,"pressure"=>spec.pressure,"iterations"=>spec.direct))
    write(file,JSON.json(output))
end

function propose(base,data,spec,delta)
    candidate=adjusted(data,spec.variables,delta)
    surface=shape(candidate,base.uv;track=base,spheres=spec.spheres,tail=spec.tail)
    require_clearance(surface.gaps,spec.gapLimits)
    require_tail(surface.tailGaps)
    grid,ratio=deform(base,surface.wall)
    (;candidate,volume=surface.volume,grid,ratio,gaps=surface.gaps,tailGaps=surface.tailGaps)
end

pointdir(dir,i)=i==1 ? dir : joinpath(dir,"condition-$i")
function evaluate(job,dir,spec,grid,phase)
    cases=map(enumerate(spec.conditions)) do (i,c)
        path=pointdir(dir,i)
        stage(job,"$phase · M $(c.mach) · α $(c.alpha)°")
        prepare(path,merge(spec,c),grid)
        result=solve(job,path)
        Dict{String,Any}(String(k)=>v for (k,v) in pairs(merge(c,result)))
    end
    weighted(k)=sum(r["weight"]*r[k] for r in cases)
    (;cases,value=weighted("value"),cl=weighted("cl"),spread=weighted("spread"),
        residual=maximum(r["residual"] for r in cases),n=sum(r["n"] for r in cases))
end

function derivatives(job,dir,base,data,grid,step,current;lift=false,dg=nothing)
    spec=job.spec
    sensitivity=zeros(length(grid.skin))
    name=lift ? "lift" : "drag"
    residual=0.
    iterations=0
    for (i,c) in enumerate(spec.conditions)
        stage(job,"Step $step · $name adjoint · M $(c.mach)")
        path=pointdir(dir,i)
        if spec.hybrid
            path=joinpath(path,"euler-direction")
            if !lift
                stage(job,"Step $step · Euler flow for search direction · M $(c.mach)")
                prepare(path,merge(spec,c,(physics="Euler",viscous=false,layers=0)),grid)
                solve(job,path)
                stage(job,"Step $step · Euler drag adjoint · M $(c.mach)")
            end
        end
        adj=solve(job,path;adj=true,lift)
        residual=max(residual,adj.residual)
        iterations+=adj.n
        file=lift ? "surface_lift.csv" : "surface_adjoint.csv"
        sensitivity .+= c.weight .* open(io->sensitivities(io,grid),joinpath(path,file))
    end
    current[lift ? "liftRMS" : "adjointRMS"]=residual
    current[lift ? "liftIterations" : "adjointIterations"]=iterations
    stage(job,"Step $step · projecting $name sensitivities")
    gradient(data,base,grid,spec.variables,sensitivity;dg,spheres=isnothing(dg) ? () : spec.spheres,
        tail=isnothing(dg) ? nothing : spec.tail)
end

function envelope(data,spec)
    c=spec.clearance
    isnothing(c) && return true
    d=Loft.profiles(data)
    interp=Loft.build_section_interpolator(d.stations)
    all(range(c.start,c.stop;length=201)) do x
        w,h=Loft.dimensions(d,interp,x)
        2w>=c.width && 2h>=c.height
    end
end

# Add the lift half-space to the box and volume projection. The multiplier
# search uses the same step normalization at every dual iterate.
function constrained_move(dc,dv,dl,offset,spec,volume,minimum_volume,cl)
    move=search_step(dc,dv,offset,spec,volume,minimum_volume)
    isnothing(dl) && return move
    target=spec.minLift-cl
    dot(dl,move)>=target && return move
    n=maximum(abs,dc)
    n>1e-14 && norm(dl)>1e-16 || return zero(move)
    a,b=0.,n/norm(dl)
    project(lambda)=search_step(dc-lambda*dl,dv,offset,spec,volume,minimum_volume;scale=n)
    for _=1:50
        dot(dl,project(b))>=target && break
        b*=2
    end
    for _=1:50
        m=(a+b)/2
        if dot(dl,project(m))<target
            a=m
        else
            b=m
        end
    end
    move=project(b)
    dot(move,dc)<0 && dot(move,dl)>=target-1e-10 ? move : zero(move)
end

function check_direction(job,base,data,move,dc)
    spec=job.spec
    # Find a feasible pair before spending either direct solve. A payload
    # near contact can rule out the full reverse-direction probe.
    pair=nothing
    scale=.25
    for _=1:9
        stage(job,"Checking perturbation clearances")
        try
            pair=map(sign->propose(base,data,spec,sign*scale*move),(1.,-1.))
            break
        catch e
            e isa ArgumentError || rethrow()
            scale/=2
        end
    end
    isnothing(pair) && reject("No feasible two-sided probe. Check guide constraints, payload and tailstrike clearance.")
    probes=map(pair,("plus","minus")) do probe,label
        dir=joinpath(job.folder,"check-"*label)
        evaluate(job,dir,spec,probe.grid,"Direction check · "*label)
    end
    predicted=dot(dc,move)
    measured=(probes[1].value-probes[2].value)/(2scale)
    job.report["check"]=Dict("adjoint"=>predicted,"central"=>measured,"scale"=>scale,
        "plus"=>probes[1].value,"minus"=>probes[2].value)
    measured<0 && abs(measured)*2scale>sum(p.spread for p in probes)
end

function optimize(job,input)
    spec=job.spec
    report=job.report
    envelope(input,spec) || reject("The original fuselage violates the protected dimensions.")
    ngaps=length(spec.spheres)+(isnothing(spec.tail) ? 0 : 2)
    limits=ngaps>0 ? inspect_payload(input) : nothing
    initial_gaps=isnothing(limits) ? Float64[] : limits["gaps"]
    initial_tail=isnothing(limits) ? Float64[] : limits["tailGaps"]
    require_clearance(initial_gaps,spec.gapLimits)
    require_tail(initial_tail)
    stage(job,spec.lifting ? "Building aircraft mesh" : "Building fuselage mesh")
    base=baseline(input,spec)
    grid=base.grid
    report["prisms"]=spec.layers*(length(grid.patches["body"])÷3)
    cells=length(grid.tets)÷4+report["prisms"]
    report["junctionNodes"]=length(base.joins)
    report["cells"]=cells
    report["threads"]=Sys.isapple() ? 1 : MeshResources.cell_workers(cells)
    report["directionModel"]=spec.hybrid ? "Euler" : spec.physics
    report["minVolume"]=minimum_volume=spec.floor*base.volume
    dir=joinpath(job.folder,"baseline")
    data=input
    project(joinpath(job.folder,"baseline.json"),data,spec,"Baseline fuselage")
    flow=evaluate(job,dir,spec,grid,"Baseline")
    history=report["history"]
    firstrow=record(0,dir,flow,base.volume,1.,report["initial"])
    firstrow["gaps"]=initial_gaps
    firstrow["tailGaps"]=initial_tail
    firstrow["base"]=base_size(data)
    firstrow["baseZ"]=base_z(data)
    firstrow["g3Error"]=check_guides(data)
    push!(history,firstrow)
    !isnothing(spec.minLift) && flow.cl<spec.minLift && reject("Original lift is below the minimum. Adjust attack or the lift floor.")
    for step in 1:spec.cycles
        current=last(history)
        dg=zeros(ngaps,length(spec.variables))
        dc,dv=derivatives(job,dir,base,data,grid,step,current;dg)
        dl=nothing
        if !isnothing(spec.minLift)
            dl,_=derivatives(job,dir,base,data,grid,step,current;lift=true)
            current["liftGradient"]=dl
        end
        current["gradient"]=dc
        current["volumeGradient"]=dv
        offset=report["values"]-report["initial"]
        move=if ngaps>0 || any(v->v[3]!="y",spec.variables)
            payload_move(dc,dv,dl,dg,offset,spec,current,minimum_volume,flow.cl,data)
        else
            constrained_move(dc,dv,dl,offset,spec,current["volume"],minimum_volume,flow.cl)
        end
        maximum(abs,move)>1e-6 || return "No feasible descent within the limits"
        if spec.check && step==1 && !check_direction(job,base,data,move,dc)
            return "Direction check failed. Refine the mesh or increase iterations."
        end
        accepted=false
        for attempt=1:5
            stage(job,"Step $step · trial $attempt")
            delta=move*(0.5^(attempt-1))
            trial=try
                propose(base,data,spec,delta)
            catch e
                e isa ArgumentError || rethrow()
                push!(report["trials"],Dict("step"=>step,"attempt"=>attempt,"reason"=>e.msg))
                continue
            end
            if trial.volume<minimum_volume || !envelope(trial.candidate,spec)
                reason=trial.volume<minimum_volume ? "Minimum volume" : "Protected dimensions"
                push!(report["trials"],Dict("step"=>step,"attempt"=>attempt,"reason"=>reason))
                continue
            end
            path=joinpath(job.folder,"step-$step-$attempt")
            test=evaluate(job,path,spec,trial.grid,"Step $step · trial $attempt")
            points=values_at(trial.candidate,spec.variables)
            row=record(step,path,test,trial.volume,trial.ratio,points)
            row["predictedChange"]=dot(dc,delta)
            row["gaps"]=trial.gaps
            row["tailGaps"]=trial.tailGaps
            row["base"]=base_size(trial.candidate)
            row["baseZ"]=base_z(trial.candidate)
            row["g3Error"]=check_guides(trial.candidate)
            # A change smaller than the recent variation in either flow
            # history is inconclusive, even when the last value is lower.
            liftfail=!isnothing(spec.minLift) && test.cl<spec.minLift
            if liftfail || flow.value-test.value<=max(flow.spread+test.spread,1e-8)
                row["reason"]=liftfail ? "Minimum lift" : "No resolved decrease"
                push!(report["trials"],row)
                continue
            end
            push!(history,row)
            data,grid,dir,flow=trial.candidate,trial.grid,path,test
            report["values"]=points
            report["bestGuides"]=Dict(k=>data[k] for k in manual_keys(data))
            write(joinpath(job.folder,"study.json"),JSON.json(report))
            accepted=true
            break
        end
        accepted || return "No verified improvement after line search"
    end
    "Requested steps completed"
end

# Only the final comparison can use a new grid. Design iterations and
# direction probes require the original node correspondence.
function verification_grid(base,best,spec)
    check_guides(best)
    surface=shape(best,base.uv;track=base,spheres=spec.spheres,tail=spec.tail)
    require_clearance(surface.gaps,spec.gapLimits)
    require_tail(surface.tailGaps)
    moved=try_deform(base,surface.wall)
    isnothing(moved) && return (grid=baseline(best,spec).grid,remeshed=true)
    (grid=first(moved),remeshed=false)
end

function verify(job,data)
    r=job.report
    spec=merge(job.spec,(size=job.spec.refine,))
    stage(job,"Rebuilding finer mesh")
    base=baseline(data,spec)
    best=merge(data,r["bestGuides"])
    final=verification_grid(base,best,spec)
    dir=joinpath(job.folder,"verification")
    before=evaluate(job,joinpath(dir,"baseline"),spec,base.grid,"Finer mesh · original")
    after=evaluate(job,joinpath(dir,"optimized"),spec,final.grid,"Finer mesh · best")
    passed=before.value-after.value>before.spread+after.spread && (isnothing(spec.minLift)||after.cl>=spec.minLift)
    r["verification"]=Dict("remeshed"=>final.remeshed,"initial"=>before.value,"final"=>after.value,"initialCL"=>before.cl,
        "finalCL"=>after.cl,"size"=>spec.size,"passed"=>passed,"baseline"=>before.cases,"optimized"=>after.cases)
    passed
end

function export_constraints(folder,history)
    isempty(history) && return
    open(joinpath(folder,"constraints.csv"),"w") do io
        names=["step","base_width_mm","base_height_mm","max_G3_gap_per_m2","base_center_z_mm"]
        append!(names,["sphere_$(i)_gap_mm" for i in eachindex(first(history)["gaps"])])
        isempty(get(first(history),"tailGaps",[])) || append!(names,["tailstrike_pitch_mm","tailstrike_banked_mm"])
        println(io,join(names,','))
        for row in history
            b=row["base"]
            z=haskey(row,"baseZ") ? 1000row["baseZ"] : ""
            println(io,join((row["step"],1000b.width,1000b.height,row["g3Error"],z,(1000 .* vcat(row["gaps"],get(row,"tailGaps",Float64[])))...),','))
        end
    end
end

function export_design(folder,data,report)
    history=report["history"]
    isempty(history) && return
    export_constraints(folder,history)
    open(joinpath(folder,"convergence.csv"),"w") do io
        println(io,"step,CD,CL,volume_m3,flow_rms,drag_adjoint_rms,lift_adjoint_rms,min_tet_ratio")
        for r in history
            println(io,join((r["step"],r["cd"],r["cl"],r["volume"],r["directRMS"],
                get(r,"adjointRMS",""),get(r,"liftRMS",""),r["minJacobianRatio"]),','))
        end
    end
    length(history)>1 || return
    confirmed=get(get(report,"verification",Dict()),"passed",true)
    # Keep an inconclusive finer-grid result clearly separate from a verified shape.
    filename=confirmed ? "optimized.step" : "unconfirmed.step"
    model=copy(data)
    if !get(report["input"],"lifting",false)
        pop!(model,"wings",nothing)
    end
    write(joinpath(folder,filename),Loft.compute("step",model)["file"])
end

function execute(job,data)
    try
        phase=optimize(job,data)
        if length(job.report["history"])>1 && !isnothing(job.spec.refine) && !verify(job,data)
            phase="Finer mesh did not confirm the improvement and constraints"
        end
        updated=merge(data,get(job.report,"bestGuides",Dict()))
        confirmed=get(get(job.report,"verification",Dict()),"passed",true)
        title=confirmed ? "Optimized fuselage" : "Unconfirmed candidate"
        project(joinpath(job.folder,confirmed ? "optimized.json" : "unconfirmed.json"),updated,job.spec,title)
        stage(job,"Writing design and convergence files")
        export_design(job.folder,updated,job.report)
        job.report["phase"]=phase
        job.report["state"]="complete"
    catch e
        if e isa InterruptException || job.report["state"]=="cancelling"
            job.report["state"]="cancelled"
            job.report["phase"]="Cancelled"
        else
            job.report["state"]="failed"
            job.report["phase"]=e isa ArgumentError ? e.msg : "Optimization failed. Inspect the solver log."
            @error "Shape optimization failed" exception=(e,catch_backtrace())
        end
    finally
        job.report["elapsed"]=round(Int,time()-job.started)
        write(joinpath(job.folder,"study.json"),JSON.json(job.report))
    end
    job.report
end

function start(data)
    active() && reject("An optimization is already active.")
    spec=settings(data)
    old=live[]
    job=Study(mktempdir(),spec,data)
    live[]=job
    @async execute(job,data)
    isnothing(old) || rm(old.folder;recursive=true,force=true)
    Dict("id"=>job.id)
end

function download(job)
    active() && reject("Wait until optimization has stopped.")
    buf=IOBuffer()
    zip=ZipFile.Writer(buf)
    limit=MeshResources.zip_limit(MeshResources.resources())
    try
        for (dir,_,files) in walkdir(job.folder), file in files
            # Direct restarts are regenerable from the included meshes and configs.
            file=="restart.dat" && continue
            path=joinpath(dir,file)
            filesize(path)+position(buf)<=limit || reject("Study archive exceeds the memory budget.")
            entry=Loft.case_entry(zip,replace(relpath(path,job.folder),'\\'=>'/'))
            write(entry,read(path))
        end
    finally
        close(zip)
    end
    Dict("file"=>take!(buf))
end

include("ShapeReplay.jl")

function api(op,id)
    job=live[]
    !isnothing(job) && job.id==id || reject("Optimization expired. Start a new study.")
    op=="opt-download" && return download(job)
    op=="opt-cancel" && cancel(job)
    result=copy(job.report)
    if active()
        result["elapsed"]=round(Int,time()-job.started)
        if !isempty(job.current) && isfile(job.current)
            result["phase"]*=" · "*SU2.progress(dirname(job.current);file=job.current)
        end
    end
    result
end

end
