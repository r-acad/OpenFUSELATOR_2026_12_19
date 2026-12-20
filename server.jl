const SERVER_CLI = abspath(PROGRAM_FILE) == @__FILE__
if SERVER_CLI && !(v"1.10" <= VERSION < v"2")
    println(stderr,"Julia $VERSION is incompatible. Install Julia 1.10 or later (1.x) from https://julialang.org/downloads/ and update JULIA_EXE.")
    exit(1)
end
include("src/Preflight.jl")
using FileWatching.Pidfile: mkpidlock
try
    if SERVER_CLI
        Preflight.check_project(@__DIR__)
        println("Checking Fuselator packages with Julia $VERSION…")
        include("setup.jl")
    end
    using HTTP, MsgPack
    include("src/Loft.jl")
    include("src/StudyFiles.jl")
    include("src/SolidCraft.jl")
    include("src/CFD.jl")
    include("build.jl")
catch err
    SERVER_CLI || rethrow()
    Preflight.report("the application packages",err,Preflight.project_help)
    exit(1)
end

const WEB_ROOT = WebBuild.DIST
const API_REVISION = "20"
const TYPES = Dict(".html"=>"text/html; charset=utf-8", ".js"=>"text/javascript",
                   ".css"=>"text/css", ".woff2"=>"font/woff2", ".svg"=>"image/svg+xml")
const PACK = "application/msgpack"
struct BinaryFile
    bytes::Vector{UInt8}
end
MsgPack.msgpack_type(::Type{BinaryFile}) = MsgPack.BinaryType()
MsgPack.to_msgpack(::MsgPack.BinaryType, f::BinaryFile) = f.bytes

function packed(status, data)
    if any(v->v isa Vector{UInt8},values(data))
        # MsgPack.jl otherwise sends a byte vector as an array of individual integers.
        data = Dict{String,Any}(data)
        for (key,value) in data
            value isa Vector{UInt8} && (data[key] = BinaryFile(value))
        end
    end
    HTTP.Response(status, ["Content-Type"=>PACK, "Cache-Control"=>"no-store"], MsgPack.pack(data))
end
failure(status, msg) = packed(status, Dict("error"=>msg))

function handle(req)
    path = first(split(req.target, '?'))
    if req.method == "GET"
        path == "/health" && return HTTP.Response(200, ["X-Fuselator"=>"1","X-Fuselator-Import"=>"step","X-Fuselator-Width"=>API_REVISION], "ok")
        name = path == "/" ? "index.html" : chop(path, head=1, tail=0)
        if occursin(r"^[A-Za-z0-9_-]+\.(js|css|html|woff2|svg)$", name)
            file = joinpath(WEB_ROOT, name)
            isfile(file) && return HTTP.Response(200, ["Content-Type"=>TYPES[splitext(name)[2]],
                "Cache-Control"=>"no-cache", "X-Content-Type-Options"=>"nosniff"], read(file))
        end
        return HTTP.Response(404)
    end
    if req.method=="POST" && path=="/api/save-study"
        return StudyFiles.save(req)
    end
    if req.method=="POST" && path=="/api/import-step"
        HTTP.header(req,"Content-Type")=="application/octet-stream" || return failure(415,"Expected STEP bytes.")
        length(req.body)<=64*1024^2 || return failure(413,"STEP limit is 64 MiB.")
        try
            return packed(200,Loft.import_step(req.body))
        catch err
            err isa InterruptException && rethrow()
            return failure(422,err isa ArgumentError ? err.msg : "OpenCASCADE could not read or triangulate the STEP surfaces.")
        end
    end
    if req.method=="POST" && path in ("/api/cfd/open","/api/cfd/opt-open")
        HTTP.header(req,"Content-Type")=="application/octet-stream" || return failure(415,"Expected a ZIP file.")
        length(req.body)<=Loft.MeshResources.zip_limit(Loft.MeshResources.resources()) ||
            return failure(413,"Solved ZIP exceeds the current memory budget or ZIP32 format.")
        try
            return packed(200,path=="/api/cfd/opt-open" ? CFD.Optimization.open_replay(req.body) : CFD.open_results(req.body))
        catch err
            err isa InterruptException && rethrow()
            return failure(422,err isa ArgumentError ? err.msg : "Could not read the CFD results.")
        end
    end
    cfd = startswith(path,"/api/cfd/")
    req.method == "POST" && (cfd || path in ("/api/preview", "/api/mesh", "/api/mesh-plan", "/api/step", "/api/aft-step", "/api/solidcraft", "/api/stl")) || return HTTP.Response(404)
    HTTP.header(req, "Content-Type") == PACK || return failure(415, "Expected MessagePack.")
    length(req.body) <= 65_536 || return failure(413, "Design is too large.")
    data = try
        MsgPack.unpack(req.body)
    catch
        return failure(400, "Invalid MessagePack.")
    end
    try
        operation=last(split(path, '/'))
        if cfd
            data isa AbstractDict || return failure(400,"Expected a CFD case ID.")
            return packed(200,CFD.api(operation,data))
        end
        result=Loft.compute(operation, data)
        operation=="mesh" && haskey(result,"casefile") && (result["caseId"]=CFD.remember(result["casefile"]))
        return packed(200, path=="/api/solidcraft" ? SolidCraft.convert(result) : result)
    catch err
        err isa ArgumentError && return failure(422, err.msg)
        @error "Fuselator request failed" exception=(err,catch_backtrace())
        cfd && return failure(422,"Could not process this CFD run. Check the solver log.")
        path == "/api/aft-step" && return failure(422, "OpenCASCADE could not trim the aft skin. Check the envelope and separation plane for tangencies.")
        return failure(422, "Gmsh could not build this shape. Adjust the radii, spacing or mesh size.")
    end
end

function open_browser(url)
    if Sys.iswindows()
        # Ask Windows to use the registered HTTP handler without starting a shell.
        result = ccall((:ShellExecuteW, "shell32.dll"), stdcall, Int,
                       (Ptr{Cvoid}, Cwstring, Cwstring, Ptr{Cvoid}, Ptr{Cvoid}, Cint),
                       C_NULL, "open", url, C_NULL, C_NULL, 1)
        result > 32 || error("Windows could not open the browser (code $result)")
    elseif Sys.isapple()
        run(`open $url`)
    else
        run(`xdg-open $url`)
    end
end

function fuselator_running(port; timeout=2)
    probe(path) = HTTP.get("http://127.0.0.1:$port/$path"; redirect=false, retry=false,
                           status_exception=false, connect_timeout=1, readtimeout=timeout, proxy=nothing)
    try
        health = probe("health")
        health.status == 200 && String(health.body) == "ok" || return false
        # A previous server may not support the selected solver or mesh settings.
        return HTTP.header(health,"X-Fuselator")=="1" && HTTP.header(health,"X-Fuselator-Width")==API_REVISION
    catch err
        err isa InterruptException && rethrow()
        return false
    end
end

function preferred_port(value)
    port = tryparse(Int,strip(value))
    !isnothing(port) && 0 <= port <= 65535 && return port
    @warn "Invalid PORT. Using 8080."
    8080
end

function bind_or_reuse(port, dir)
    # A fallback port is only a hint. It may now belong to another application.
    hint = joinpath(dir, ".fallback-$port")
    if port != 0 && isfile(hint)
        previous = tryparse(Int,strip(read(hint,String)))
        if !isnothing(previous) && 1 <= previous <= 65535 && fuselator_running(previous)
            return nothing,previous
        end
        rm(hint;force=true)
    end
    server = try
        HTTP.serve!(handle, "127.0.0.1", port; listenany=port == 0)
    catch err
        # Windows can also report an exclusive or reserved port as EACCES.
        err isa Base.IOError && err.code in (Base.UV_EADDRINUSE,Base.UV_EACCES) && port != 0 || rethrow()
        fuselator_running(port) && return nothing,port
        println("Port $port is unavailable. Choosing a free local port.")
        HTTP.serve!(handle, "127.0.0.1", 0; listenany=true)
    end
    actual = HTTP.Servers.port(server)
    try
        # Compiling the first request can take longer than a second launch's probe.
        # Keep the startup lock until the new server has answered that request.
        fuselator_running(actual; timeout=30) || error("Fuselator did not respond on port $actual.")
        if port != 0 && actual != port
            write(hint,string(actual))
        end
    catch
        close(server)
        rethrow()
    end
    server,actual
end

function start_server(port; browser=open_browser, dir=WEB_ROOT, build=false, checks=false)
    # Serialize double-clicks only during startup. The running app never holds this lock.
    mkpath(dir)
    server,actual_port = mkpidlock(joinpath(dir,".startup.pid"); stale_age=15, poll_interval=0.25) do
        build && WebBuild.build(dir; checks)
        bind_or_reuse(port,dir)
    end
    url = "http://127.0.0.1:$actual_port/"
    println(isnothing(server) ? "Fuselator is already running at $url" : "Fuselator at $url")
    if !isnothing(browser)
        try
            browser(url)
        catch err
            hint=Sys.islinux() ? "Install xdg-utils and select a default browser." : "Select a default web browser."
            @warn "Could not launch the browser. Open $url manually in a WebGL-enabled browser. $hint" exception=err
        end
    end
    server
end

function launch_app(args)
    check_only="--check-setup" in args
    try
        Preflight.check_kernel(Loft)
        mkpath(WEB_ROOT)
        mkpidlock(joinpath(WEB_ROOT,".startup.pid");stale_age=15,poll_interval=.25) do
            WebBuild.build(;checks="--checks" in args)
        end
    catch err
        Preflight.report("Gmsh, OpenCASCADE or the browser bundle",err,Preflight.project_help)
        return 1
    end
    println("Gmsh, OpenCASCADE and the browser bundle are ready.")
    if check_only || !("--app-only" in args)
        if !Preflight.check_solvers(Loft.SU2,CFD)
            println(stderr,"Correct the errors above and relaunch. To use the modeller without solver checks, run julia server.jl --app-only.")
            return 1
        end
    end
    if check_only
        Preflight.desktop_notes(SolidCraft)
        println("Setup checks passed. Use a WebGL-enabled browser. No server was started.")
        return 0
    end
    port = preferred_port(get(ENV, "PORT", "8080"))
    server = start_server(port; browser="--no-browser" in args ? nothing : open_browser)
    if !isnothing(server)
        try
            wait(server)
        finally
            close(server)
        end
    end
    0
end

if SERVER_CLI
    exit(launch_app(ARGS))
end
