# From the project root: julia examples/adjoint.jl
include("../setup.jl")
include("../server.jl")
using JSON, Printf
const Opt=CFD.Optimization

function verify(folder,data,report)
    # Check the two shapes again on a separately generated finer grid.
    p=deepcopy(data)
    p["size"]=.4
    spec=Opt.settings(p)
    base=Opt.baseline(p,spec)
    trial=Opt.propose(base,p,spec,report["values"]-report["initial"])
    @assert isapprox(trial.volume,last(report["history"])["volume"];rtol=1e-8)
    dir=joinpath(folder,"verification")
    job=Opt.Study(dir,spec,p)
    job.report["threads"]=Sys.isapple() ? 1 : min(2,Sys.CPU_THREADS)
    checks=NamedTuple[]
    for (name,grid,volume,ratio) in (("initial",base.grid,base.volume,1.),("final",trial.grid,trial.volume,trial.ratio))
        sub=joinpath(dir,name)
        Opt.prepare(sub,spec,grid)
        flow=Opt.solve(job,sub)
        push!(checks,(;name,cells=length(grid.tets)÷4,size=spec.size,volume,ratio,flow...))
        @printf("Finer grid · %s · CD %.8f · volume %.4f m³\n",name,flow.value,volume)
    end
    write(joinpath(dir,"comparison.json"),JSON.json(checks))
end

function main()
    root=normpath(@__DIR__,"..")
    folder=mktempdir(mkpath(joinpath(root,"exports"));prefix="Adjoint-M088-",cleanup=false)
    println("Study folder · ",folder)
    p=JSON.parsefile(joinpath(root,"web","presets.json");dicttype=Dict{String,Any})["transport"]
    variables=[Dict("guide"=>key,"point"=>i) for key in Opt.guides for i=2:length(p[key])-1]
    p["size"]=.62
    p["symmetry"]=true
    p["optimization"]=Dict("mach"=>.88,"alpha"=>0.,"beta"=>0.,"variables"=>variables,
        "direct"=>400,"adjoint"=>650,"area"=>12.4,"step"=>.1,"travel"=>.25,
        "minVolume"=>100.,"cycles"=>2,"check"=>true)
    report=Opt.execute(Opt.Study(folder,Opt.settings(p),p),p)
    report["state"]=="complete" || error(report["phase"])
    for row in report["history"]
        @printf("Step %d · CD %.8f · volume %.4f m³\n",row["step"],row["cd"],row["volume"])
    end
    println(report["phase"])
    length(report["history"])>1 || return
    verify(folder,p,report)
end

if abspath(PROGRAM_FILE)==@__FILE__
    main()
end
