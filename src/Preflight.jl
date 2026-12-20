module Preflight

using FileWatching.Pidfile: mkpidlock

const project_help = "Extract the complete Fuselator repository to a writable folder. Check internet access and free space in the Julia depot, then run julia server.jl --check-setup."
const su2_help = "Install native SU2 8.6 from https://github.com/su2code/SU2/releases/tag/v8.6.0 and set FUSELATOR_SU2_CFD to the executable or SU2_RUN to its bin directory. Clear incorrect overrides to use automatic installation on supported x86-64 systems."
const xc_help = "Check access to the Julia package registry and the depot. Set XCALIBRE_PATH to an XCALibre 0.7.x checkout, or unset it to use XCALibre.jl-main or the registered package."

function report(component, err, help)
    err isa InterruptException && throw(err)
    println(stderr, "\nFuselator could not prepare $component.")
    showerror(stderr,err)
    println(stderr,"\n",help)
end

function check_project(root)
    for path in ("Project.toml","setup.jl","build.jl","web/index.html","web/app.ts",
                 "src/Loft.jl","src/CFD.jl","src/Optimization.jl")
        isfile(joinpath(root,path)) || error("Missing $path in $root.")
    end
    mkpath(joinpath(root,"dist"))
end

function check_files(dir,names)
    for name in names
        path=joinpath(dir,name)
        isfile(path) && filesize(path)>0 || error("Missing or empty file $path. Extract the complete repository.")
    end
end

function check_kernel(loft)
    loft.with_model() do
        box=loft.occ.addBox(0.,0.,0.,1.,1.,1.)
        loft.occ.synchronize()
        loft.occ.getMass(3,box) ≈ 1.0 || error("OpenCASCADE failed to create a test solid.")
    end
    true
end

function check_help(text,release; threaded=!Sys.isapple())
    ver=match(r"\bSU2\s+v?(\d+\.\d+\.\d+)",text)
    isnothing(ver) && error("The selected program did not identify itself as SU2_CFD.")
    actual=VersionNumber(ver[1])
    target=VersionNumber(release)
    (actual.major,actual.minor)==(target.major,target.minor) ||
        error("Found SU2 $actual. This solver driver targets SU2 $release.")
    threaded && !occursin("--threads",text) && error("Use the OpenMP build of SU2_CFD with --threads support.")
    actual
end

function check_su2(su2)
    check_files(joinpath(@__DIR__,"su2"),su2.scripts)
    # Use the same overrides, verified release cache and installer as the optimizer.
    exe=su2.binary()
    mktempdir() do dir
        log=joinpath(dir,"help.txt")
        open(log,"w") do io
            p=run(pipeline(Cmd(`$exe --help`;dir),stdin=devnull,stdout=io,stderr=io);wait=false)
            try
                timedwait(()->process_exited(p),20;pollint=.05)==:ok ||
                    error("Timed out running $exe --help.")
            finally
                process_exited(p) || kill(p,Base.SIGKILL)
                wait(p)
            end
            if !success(p)
                flush(io)
                detail=first(strip(read(log,String)),500)
                error("Cannot run $exe --help (exit $(p.exitcode)). Check executable permissions, architecture and runtime libraries. $detail")
            end
        end
        version=check_help(read(log,String),su2.release)
        println("SU2 $version ready for CFD and optimization ($exe).")
    end
end

function check_xcalibre(cfd)
    config=cfd.xcalibre_environment()
    dir=joinpath(@__DIR__,"xcalibre")
    check_files(dir,cfd.scripts)
    cmd=cfd.xcalibre_command(dir,1;setup=true,config)
    mkpath(dirname(config.env))
    # A second launch must not modify the same solver environment during setup.
    mkpidlock(config.env*".pid";stale_age=30,poll_interval=.25) do
        success(run(ignorestatus(cmd))) || error("XCALibre could not load in $(config.env). See the Julia error above.")
    end
end

function desktop_notes(solidcraft)
    if Sys.islinux() && isnothing(Sys.which("xdg-open"))
        println("Install xdg-utils to open the browser automatically, or open the printed URL manually.")
    end
    if isnothing(solidcraft.executable())
        println("Optional SolidCraft export is unavailable. For native export, install SolidCraft and set SOLIDCRAFT_CLI to solidcraft-cli.")
    end
end

function check_solvers(su2, cfd; native=check_su2, julia=check_xcalibre)
    ready=true
    for (name,check,driver,help) in (("SU2",native,su2,su2_help),("XCALibre",julia,cfd,xc_help))
        println("Checking $name and installing missing dependencies if needed…")
        try
            check(driver)
        catch err
            report(name,err,help)
            ready=false
        end
    end
    ready
end

end
