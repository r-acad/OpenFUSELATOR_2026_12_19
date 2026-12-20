# Rebuild the accepted CAD shapes in order, preserving the previous G3
# solution as the starting point for the next constrained refit.
# No solver, run directory or current editor state is needed for an archive.
function replay(data,report)
    history=report["history"]
    history isa AbstractVector && 2<=length(history)<=101 ||
        reject("Playback needs an initial shape and at least one accepted step.")
    keys=design_variables(data,report["input"]["variables"])
    spheres=payload_spheres(report["input"])
    tail=tailstrike(report["input"])
    check_guides(data)
    model=deepcopy(data)
    original=values_at(model,keys)
    frames=Any[]
    samples=IOBuffer()
    rows=cols=0
    stations=nothing
    for (i,s) in enumerate(history)
        s["step"]==i-1 || reject("Missing optimization step.")
        points=s["points"]
        points isa AbstractVector && length(points)==length(keys) && all(x->x isa Real && isfinite(x),points) ||
            reject("Missing guide positions in the study.")
        i==1 && !isapprox(original,Float64.(points);atol=1e-8) && reject("Study and baseline do not match.")
        i>1 && (model=positioned(model,keys,points))
        profile=Loft.profiles(model)
        skin,gaps,clearance=Loft.with_model() do
            body=Loft.loft(profile)
            isapprox(body.volume,s["volume"];rtol=1e-5,atol=1e-6) ||
                reject("Stored volume does not match the reconstructed loft at step $(i-1).")
            gaps=clearances(body,spheres)
            require_clearance(gaps)
            clearance=tail_gaps(body,tail)
            require_tail(clearance)
            Loft.sample_skin(body,profile;stations),gaps,clearance
        end
        rows,cols=skin.rows,skin.cols
        if i==1 && any(v->v[3]=="x",keys)
            stations=skin.xyz[1:3cols:end]
        end
        # Binary Float32 buffers keep even a 100-step movie under 40 MB.
        write(samples,Float32.(skin.xyz),Float32.(skin.normals))
        push!(frames,Dict{String,Any}("step"=>i-1,"cd"=>number(s,"cd",0.,Inf),
            "cl"=>isnothing(get(s,"cl",nothing)) ? nothing : number(s,"cl",-1e9,1e9),
            "gaps"=>gaps,"tailGaps"=>clearance,"baseZ"=>base_z(model),"volume"=>s["volume"]))
        yield()
    end
    wings=get(report["input"],"lifting",false)===true ? data["wings"] : nothing
    isnothing(wings) || Loft.wing_specs(data)
    Dict{String,Any}("rows"=>rows,"cols"=>cols,"frames"=>frames,"wings"=>wings,"samples"=>take!(samples),
        "spheres"=>get(report["input"],"spheres",Any[]),
        "tailstrike"=>get(report["input"],"tailstrike",nothing),
        "confirmed"=>get(get(report,"verification",Dict()),"passed",nothing),
        "complete"=>get(report,"state","")=="complete")
end

function live_replay(id)
    job=live[]
    !isnothing(job) && job.id==id || reject("Study expired. Open its saved study ZIP.")
    active() && reject("Wait until optimization has stopped.")
    file=joinpath(job.folder,"baseline.json")
    isfile(file) || reject("No baseline to play.")
    data=JSON.parsefile(file;dicttype=Dict{String,Any})
    replay(data,job.report)
end

function open_replay(bytes)
    try
        # Only read the two named JSON members, in memory. Never unpack mesh
        # files, use a supplied path or run solver configurations from a ZIP.
        archive=ZipFile.Reader(IOBuffer(bytes))
        data,report=try
            function entry(name,limit)
                file=only(f for f in archive.files if f.name==name)
                file.uncompressedsize<=limit || reject("Study metadata is too large.")
                JSON.parse(String(read(file));dicttype=Dict{String,Any})
            end
            entry("baseline.json",256*1024),entry("study.json",8*1024^2)
        finally
            close(archive)
        end
        replay(data,report)
    catch e
        e isa InterruptException && rethrow()
        e isa ArgumentError && rethrow()
        reject("Choose an optimization study ZIP containing baseline.json and study.json.")
    end
end
