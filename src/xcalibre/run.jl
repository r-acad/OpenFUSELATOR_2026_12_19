# Run from the unzipped case using julia run.jl [path/to/XCALibre.jl-main].
import Pkg
const folder=@__DIR__
const env=joinpath(folder,".julia-env")
function prepare()
    candidates=[get(ENV,"XCALIBRE_PATH",""),
                joinpath(folder,"XCALibre.jl-main"),
                joinpath(folder,"..","XCALibre.jl-main"),
                joinpath(folder,"..","..","XCALibre.jl-main")]
    explicit=filter(x->!startswith(x,"--"),ARGS)
    if !isempty(explicit)
        pushfirst!(candidates,abspath(only(explicit)))
    end
    Pkg.activate(env)
    if !isfile(joinpath(env,"Project.toml")) || !isempty(explicit)
        loc=findfirst(p->!isempty(p)&&isfile(joinpath(p,"src","XCALibre.jl")),candidates)
        if !isempty(explicit) && loc!=1
            error("Provide the root of the local XCALibre.jl checkout.")
        elseif loc!==nothing
            Pkg.develop(path=abspath(candidates[loc]))
        else
            Pkg.add(Pkg.PackageSpec(name="XCALibre",version=v"0.7.0"))
        end
    end
    Pkg.instantiate()
end
prepare()
include(joinpath(folder,"solve.jl"))
