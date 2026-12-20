# julia examples/aircraft_optimization.jl [aircraft|viscous|rans]
include("../setup.jl")
include("../server.jl")
using JSON, Printf
const Opt=CFD.Optimization

function example_design(mode)
    path=joinpath(@__DIR__,"..","web","presets.json")
    p=JSON.parsefile(path;dicttype=Dict{String,Any})["transport"]
    variables=[Dict("guide"=>key,"point"=>i) for key in Opt.guides for i=2:length(p[key])-1]
    if mode=="aircraft"
        plan(x,z,span,root,tip,sweep,thick,incidence,dihedral)=Dict{String,Any}(
            "enabled"=>true,"x"=>x,"z"=>z,"span"=>span,"root"=>root,"tip"=>tip,
            "sweep"=>sweep,"thick"=>thick,"incidence"=>incidence,"dihedral"=>dihedral)
        p["wings"]=Dict("wing"=>plan(12.3,-.85,34,6.25,1.55,28,12,2,5),
            "tail"=>plan(30.8,.85,12.8,3.85,1.3,31,10,0,6),"fin"=>plan(28.9,1,7.8,5.6,1.65,36,11,0,0))
        p["size"]=.93
        p["symmetry"]=true
        p["optimization"]=Dict("mach"=>.77,"alpha"=>2.,"beta"=>0.,"variables"=>variables,
            "physics"=>"Euler","lifting"=>true,"direct"=>510,"adjoint"=>850,"area"=>130.,
            "step"=>.045,"travel"=>.15,"minVolume"=>100.,"cycles"=>1,"check"=>false,"minLift"=>.035,
            "protect"=>true,"start"=>8.,"stop"=>24.,"width"=>3.7,"height"=>3.7,"verify"=>true,"fineSize"=>.70)
    elseif mode in ("viscous","rans")
        p["size"]=1.05
        p["symmetry"]=false
        p["optimization"]=Dict("mach"=>.70,"alpha"=>0.,"beta"=>0.,"variables"=>variables,
            "physics"=>"SA","lifting"=>false,"direct"=>360,"adjoint"=>720,"area"=>12.4,
            "step"=>.055,"travel"=>.15,"minVolume"=>100.,"cycles"=>1,"check"=>true,
            "layers"=>3,"firstHeight"=>.00002,"growth"=>1.3,"hybrid"=>true)
        if mode=="rans"
            merge!(p["optimization"],Dict{String,Any}("hybrid"=>false,"layers"=>0,"adjointCfl"=>3.,"minVolume"=>99.))
        end
    else
        error("Choose aircraft, viscous or rans.")
    end
    p
end

function main(mode)
    p=example_design(mode)
    parent=mkpath(normpath(@__DIR__,"..","exports"))
    dir=mktempdir(parent;prefix=mode*"-",cleanup=false)
    println("Study folder · ",dir)
    job=Opt.Study(dir,Opt.settings(p),p)
    r=Opt.execute(job,p)
    for s in r["history"]
        @printf("Step %d · CD %.8f · CL %.8f · volume %.4f m³\n",s["step"],s["cd"],s["cl"],s["volume"])
    end
    r["state"]=="complete" || error(r["phase"])
    if haskey(r,"verification")
        v=r["verification"]
        @printf("Finer-grid CD %.8f → %.8f\n",v["initial"],v["final"])
    end
    println(r["phase"])
    write(dir*".zip",Opt.download(job)["file"])
end

if abspath(PROGRAM_FILE)==@__FILE__
    main(isempty(ARGS) ? "aircraft" : only(ARGS))
end
