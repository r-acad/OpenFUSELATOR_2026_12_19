# julia examples/payload.jl [path/to/transonic.json]
include("../setup.jl")
include("../server.jl")
using JSON, Printf
const Opt=CFD.Optimization
const example_path=normpath(@__DIR__,"..","Studies","single_aisle","transonic.json")

function payload_example(path=example_path)
    p=JSON.parsefile(path;dicttype=Dict{String,Any})
    vars=[Dict("guide"=>key,"point"=>i,"axis"=>axis) for key in Opt.manual_keys(p)
        for i=2:length(p[key])-1 for axis in ("x","y")
        if get(p[key][i],"motion","free") in ("free",axis=="x" ? "horizontal" : "vertical")]
    sphere(x,y,z,r)=Dict("x"=>x,"y"=>y,"z"=>z,"r"=>r)
    spheres=[sphere(2.5,0.,1.1,.18),sphere(3.,1.41,.2,.17),sphere(7.,-1.70,.57,.16),
        sphere(19.,1.76,.10,.18),sphere(25.,0.,1.8,.18),sphere(29.,-1.57,.57,.16),
        sphere(31.,-.7,-.85,.19)]
    p["symmetry"]=true
    p["size"]=.93
    p["optimization"]=Dict{String,Any}("mach"=>p["mesh"]["xcalibre"]["mach"],"alpha"=>0.,"beta"=>0.,
        "variables"=>vars,"physics"=>"Euler","lifting"=>true,"direct"=>540,"adjoint"=>900,"area"=>130.,
        "step"=>.25,"travel"=>1.,"xScale"=>4.,"minVolume"=>80.,"cycles"=>6,"check"=>false,
        "verify"=>true,"fineSize"=>.70,"spheres"=>spheres)
    p
end

function run_payload(path=example_path)
    p=payload_example(path)
    parent=mkpath(normpath(@__DIR__,"..","exports"))
    dir=mktempdir(parent;prefix="Payload-M070-",cleanup=false)
    println("Study folder · ",dir)
    flush(stdout)
    job=Opt.Study(dir,Opt.settings(p),p)
    r=Opt.execute(job,p)
    for row in r["history"]
        @printf("Step %d · CD %.8f · min clearance %.3f mm · G3 error %.3g\n",
            row["step"],row["cd"],1000minimum(row["gaps"]),row["g3Error"])
    end
    r["state"]=="complete" || error(r["phase"])
    println(r["phase"])
    write(dir*".zip",Opt.download(job)["file"])
end

if abspath(PROGRAM_FILE)==@__FILE__
    run_payload(isempty(ARGS) ? example_path : only(ARGS))
end
