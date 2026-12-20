if abspath(PROGRAM_FILE) == @__FILE__
    include("setup.jl")
end

module WebBuild

using esbuild_jll: esbuild
using Base64: base64encode

const ROOT = @__DIR__
const DIST = joinpath(ROOT, "dist")

# Bundle the same viewer for a double-clickable, self-contained movie.
# The browser inserts only its sampled geometry and result metadata.
function movie_player(dir)
    index=read(joinpath(dir,"index.html"),String)
    dialog=only(eachmatch(r"<dialog id=\"shapeReplay\".*?</dialog>"s,index)).match
    css=read(joinpath(dir,"app.css"),String)
    for font in ("inter.woff2","plex.woff2")
        src="data:font/woff2;base64,"*base64encode(read(joinpath(dir,font)))
        css=replace(css,"./"*font=>src,font=>src)
    end
    script=mktempdir() do tmp
        out=joinpath(tmp,"movie.js")
        run(Cmd(`$(esbuild()) web/movie.ts --bundle --platform=browser --target=es2022 --format=iife --minify --legal-comments=inline --log-level=warning --outfile=$out`;dir=ROOT))
        read(out,String)
    end
    write(joinpath(dir,"movie.html"),"""
    <!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Fuselator · Shape movie</title>
    <style>$css
    body {display:grid;grid-template-rows:1fr;place-items:center}
    #replaySave {display:none}
    </style></head>
    <body><button id="startMovie" class="primary">Open shape movie</button>
    $dialog
    <script type="application/octet-stream" id="movieData"><!--FUSELATOR_MOVIE_DATA--></script>
    <script>$script</script></body></html>
    """)
end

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
    movie_player(dir)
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
