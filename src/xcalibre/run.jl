# Run from the unzipped case using julia run.jl [path/to/XCALibre.jl-main].
import Pkg, TOML
const folder=@__DIR__
const env=get(ENV,"FUSELATOR_CFD_ENV",joinpath(folder,".julia-env"))
function prepare()
    candidates=[get(ENV,"XCALIBRE_PATH","")]
    haskey(ENV,"FUSELATOR_CFD_ENV") || append!(candidates,[
                joinpath(folder,"XCALibre.jl-main"),
                joinpath(folder,"..","XCALibre.jl-main"),
                joinpath(folder,"..","..","XCALibre.jl-main")])
    explicit=filter(x->!startswith(x,"--"),ARGS)
    if !isempty(explicit)
        pushfirst!(candidates,abspath(only(explicit)))
    end
    Pkg.activate(env;io=stdout)
    project=joinpath(env,"Project.toml")
    deps=isfile(project) ? get(TOML.parsefile(project),"deps",Dict()) : Dict()
    if !haskey(deps,"XCALibre") || !isfile(joinpath(env,"Manifest.toml")) || !isempty(explicit)
        loc=findfirst(p->!isempty(p)&&isfile(joinpath(p,"src","XCALibre.jl")),candidates)
        if !isempty(explicit) && loc!=1
            error("Provide the root of the local XCALibre.jl checkout.")
        elseif loc!==nothing
            Pkg.develop(path=abspath(candidates[loc]))
        else
            Pkg.add(Pkg.PackageSpec(name="XCALibre",version=v"0.7.0"))
        end
    end
    Pkg.instantiate(;allow_autoprecomp=false)
end
prepare()
println("Loading XCALibre with $(Threads.nthreads()) Julia thread(s)…")
flush(stdout)
if "--setup" in ARGS
    # Load the actual driver without opening a mesh or running a case.
    ENV["FUSELATOR_SOLVER_LIBRARY"]="1"
end
include(joinpath(folder,"solve.jl"))
if "--setup" in ARGS
    version=pkgversion(XCALibre)
    v"0.7.0" <= version < v"0.8.0" || error("XCALibre $version is incompatible. Select a 0.7.x checkout or unset XCALIBRE_PATH.")
    source=get(ENV,"XCALIBRE_PATH","")
    isempty(source) || samefile(source,pkgdir(XCALibre)) || error("XCALibre was loaded from the wrong checkout. Check $env.")
    for symbol in (:UNV3D_mesh,:Physics,:KOmega,:Steady,:SensibleEnthalpy)
        isdefined(@__MODULE__,symbol) || error("XCALibre $version is missing $symbol.")
    end
    println("XCALibre $version ready.")
end
