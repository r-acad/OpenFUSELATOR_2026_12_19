module SolidCraft
using JSON

function executable()
    exe=Sys.iswindows() ? "solidcraft-cli.exe" : "solidcraft-cli"
    paths=[get(ENV,"SOLIDCRAFT_CLI",""),something(Sys.which(exe),"")]
    if Sys.iswindows()
        push!(paths,joinpath(get(ENV,"ProgramFiles",raw"C:\Program Files"),"SolidCraft",exe),
              joinpath(get(ENV,"LOCALAPPDATA",""),"Programs","SolidCraft",exe))
    elseif Sys.isapple()
        push!(paths,joinpath("/Applications/SolidCraft.app/Contents/MacOS",exe))
    else
        push!(paths,joinpath("/opt/SolidCraft",exe))
    end
    for p in paths
        isabspath(p) && isfile(p) && return p
    end
    nothing
end

# Reopen the standalone native file after removing the interchange file.
# Face count alone is insufficient. Verify the one full-length spline net.
function verify(cli,file,info,source)
    run(pipeline(`$cli eval $file --json-out $info`,stdout=devnull))
    result=JSON.parsefile(info)
    bodies=result["bodies"]
    length(bodies)==1 || throw(ArgumentError("SolidCraft did not create a single body."))
    body=only(bodies)
    body["closed"] && body["faces"]==source.faces ||
        throw(ArgumentError("SolidCraft split the skin or left the body open. Try smoothing sharp joins."))
    box=body["bbox"]
    span=box["max"][1]-box["min"][1]
    isapprox(span,source.length_mm;atol=0.1) ||
        throw(ArgumentError("The SolidCraft body length did not match the loft."))
    for entry in result["timeline"]
        isnothing(get(entry,"error",nothing)) || throw(ArgumentError("SolidCraft reported an invalid base feature."))
    end
    for index in 0:body["faces"]-1
        query=JSON.json(Dict("body"=>body["name"],"face"=>Dict("index"=>index)))
        p=ignorestatus(`$cli exec --in $file model.control_net $query`)
        io=IOBuffer()
        success(run(pipeline(p,stdout=io,stderr=devnull))) || continue
        net=JSON.parse(String(take!(io)))
        get(net,"surface","") in ("spline","rational_spline") || continue
        lo,hi=extrema(pt[1] for row in net["control_points"] for pt in row)
        hi-lo>=span-0.1 || continue
        warnings=String[e["warning"] for e in result["timeline"] if !isnothing(get(e,"warning",nothing))]
        get(net["editable"],"ok",false) || push!(warnings,"SolidCraft marked the surface control net as read-only.")
        return Dict("file"=>read(file),"faces"=>body["faces"],"warning"=>join(warnings," "))
    end
    throw(ArgumentError("SolidCraft could not verify a single full-length B-spline face."))
end

function convert(source)
    cli=executable()
    isnothing(cli) && throw(ArgumentError("Install SolidCraft on the Julia server or set SOLIDCRAFT_CLI to the full path of solidcraft-cli and restart Fuselator."))
    mktempdir() do dir
        # Only the server-generated, guide-free OCC body goes into the CLI.
        step=joinpath(dir,"Fuselator.step")
        file=joinpath(dir,"Fuselator.sc")
        write(step,source.file)
        try
            run(pipeline(`$cli run $step --save $file --quiet`,stdout=devnull))
            rm(step)
            verify(cli,file,joinpath(dir,"body.json"),source)
        catch err
            (err isa InterruptException || err isa ArgumentError) && rethrow()
            @warn "Native export failed" exception=(err,catch_backtrace())
            throw(ArgumentError("SolidCraft could not create or verify the native file. Check solidcraft-cli and the guide joins."))
        end
    end
end
end
