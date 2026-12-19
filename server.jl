if abspath(PROGRAM_FILE) == @__FILE__
    include("setup.jl")
end

using HTTP, MsgPack
using FileWatching.Pidfile: mkpidlock
include("src/Loft.jl")
include("src/StudyFiles.jl")
include("src/SolidCraft.jl")
include("build.jl")

const WEB_ROOT = WebBuild.DIST
const TYPES = Dict(".html"=>"text/html; charset=utf-8", ".js"=>"text/javascript",
                   ".css"=>"text/css", ".woff2"=>"font/woff2", ".svg"=>"image/svg+xml")
const PACK = "application/msgpack"
struct BinaryFile
    bytes::Vector{UInt8}
end
MsgPack.msgpack_type(::Type{BinaryFile}) = MsgPack.BinaryType()
MsgPack.to_msgpack(::MsgPack.BinaryType, f::BinaryFile) = f.bytes

function packed(status, data)
    if haskey(data, "file")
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
        path == "/health" && return HTTP.Response(200, ["X-Fuselator"=>"1","X-Fuselator-Import"=>"step","X-Fuselator-Width"=>"5"], "ok")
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
    req.method == "POST" && path in ("/api/preview", "/api/mesh", "/api/step", "/api/aft-step", "/api/solidcraft", "/api/stl") || return HTTP.Response(404)
    HTTP.header(req, "Content-Type") == PACK || return failure(415, "Expected MessagePack.")
    length(req.body) <= 65_536 || return failure(413, "Design is too large.")
    data = try
        MsgPack.unpack(req.body)
    catch
        return failure(400, "Invalid MessagePack.")
    end
    try
        result=Loft.compute(last(split(path, '/')), data)
        return packed(200, path=="/api/solidcraft" ? SolidCraft.convert(result) : result)
    catch err
        err isa ArgumentError && return failure(422, err.msg)
        @error "Geometry request failed" exception=(err,catch_backtrace())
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
        # Require the same CAD export and study support.
        return HTTP.header(health,"X-Fuselator")=="1" && HTTP.header(health,"X-Fuselator-Width")=="5"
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
            @warn "Could not launch the browser. Open $url manually." exception=err
        end
    end
    server
end

if abspath(PROGRAM_FILE) == @__FILE__
    port = preferred_port(get(ENV, "PORT", "8080"))
    server = start_server(port; browser="--no-browser" in ARGS ? nothing : open_browser,
                          build=true, checks="--checks" in ARGS)
    if !isnothing(server)
        try
            wait(server)
        finally
            close(server)
        end
    end
end
