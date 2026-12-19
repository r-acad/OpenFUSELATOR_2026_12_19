if abspath(PROGRAM_FILE) == @__FILE__
    include("setup.jl")
end

module WebBuild

using esbuild_jll: esbuild

const ROOT = @__DIR__
const DIST = joinpath(ROOT, "dist")

"""Bundle local browser sources with the native compiler installed by Julia's package manager."""
function build(out=DIST; checks=false)
    dir = abspath(out)
    mkpath(dir)
    compiler = `$(esbuild()) --bundle --platform=browser --target=es2022 --format=esm --legal-comments=inline --log-level=warning`
    # Resolve relative imports from the project, even when started from another directory.
    run(Cmd(`$compiler web/app.ts --minify --loader:.woff2=file "--asset-names=[name]" --outdir=$dir`; dir=ROOT))
    for file in ("index.html", "logo.svg")
        cp(joinpath(ROOT, "web", file), joinpath(dir, file); force=true)
    end
    if checks
        bundle = joinpath(dir, "checks.js")
        run(Cmd(`$compiler test/aircraft.js --outfile=$bundle`; dir=ROOT))
        cp(joinpath(ROOT, "test", "checks.html"), joinpath(dir, "checks.html"); force=true)
    end
    dir
end

end

if abspath(PROGRAM_FILE) == @__FILE__
    println("Built Fuselator in ", WebBuild.build(; checks="--checks" in ARGS))
end
