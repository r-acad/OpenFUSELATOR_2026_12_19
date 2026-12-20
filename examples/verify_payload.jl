# julia examples/verify_payload.jl exports/Payload-M070-...
include("payload.jl")

"""Rebuild each accepted CAD loft and verify its original constraints."""
function verify_payload(folder;source=example_path)
    load(file)=JSON.parsefile(file;dicttype=Dict{String,Any})
    raw=load(source)
    design=load(joinpath(folder,"baseline.json"))
    report=load(joinpath(folder,"study.json"))
    vars=Opt.design_variables(design,report["input"]["variables"])
    spheres=Opt.payload_spheres(report["input"])
    @assert report["half"] && report["input"]["beta"]==0
    @assert raw["wings"]==design["wings"] && raw["sections"]==design["sections"]
    @assert all(raw[k]==design[k] for k in Opt.manual_keys(raw))
    size=Opt.base_size(raw)
    previous=Inf
    rows=Any[]
    for (i,row) in enumerate(report["history"])
        if i>1
            design=Opt.positioned(design,vars,row["points"])
        end
        @assert Opt.values_at(design,vars)≈row["points"]
        @assert Opt.base_size(design)==size
        for k in Opt.manual_keys(raw)
            for (j,(old,current)) in enumerate(zip(raw[k],design[k]))
                @assert Opt.motion(old)==Opt.motion(current)
                @assert Opt.level(old)==Opt.level(current)
                if j==1 || j==length(raw[k])
                    @assert old==current
                end
                for axis in ("x","y")
                    if !((k,j,axis) in vars) && !(axis=="y" && Opt.motion(old) in ("previous","next"))
                        @assert old[axis]==current[axis]
                    end
                end
                if Opt.level(old)!=3 || get(old,"radiusFixed",false)
                    @assert old["curvL"]==current["curvL"] && old["curvR"]==current["curvR"]
                end
                @assert old["tanL"]==current["tanL"] && old["tanR"]==current["tanR"]
            end
        end
        pr=Loft.profiles(design)
        g3=Opt.check_guides(design,pr)
        gaps=Loft.with_model() do
            body=Loft.loft(pr)
            @assert isapprox(body.volume,row["volume"];rtol=1e-8)
            # Independently measure the actual OCC aft ring at its four extrema.
            a,b=Loft.model.getParametrizationBounds(2,body.side)
            uv=[v for u in range(a[1],b[1],length=5) for v in (u,b[2])]
            xyz=reshape(Loft.model.getValue(2,body.side,uv),3,:)
            @assert isapprox(maximum(xyz[2,:])-minimum(xyz[2,:]),size.width;atol=1e-7)
            @assert isapprox(maximum(xyz[3,:])-minimum(xyz[3,:]),size.height;atol=1e-7)
            Opt.clearances(body,spheres)
        end
        @assert minimum(gaps)>=0 && isapprox(gaps,Float64.(row["gaps"]);atol=1e-7)
        @assert row["cd"]<previous
        previous=row["cd"]
        push!(rows,merge(row,Dict("gaps"=>gaps,"base"=>size,"g3Error"=>g3)))
        @printf("Step %d · CD %.8f · min gap %.5f mm · G3 error %.4g · base %.4f × %.4f m\n",
            row["step"],row["cd"],1000minimum(gaps),g3,size.width,size.height)
    end
    if report["state"]=="complete"
        name=get(get(report,"verification",Dict()),"passed",true) ? "optimized" : "unconfirmed"
        final=load(joinpath(folder,name*".json"))
        @assert all(final[k]==design[k] for k in Opt.manual_keys(raw))
        Opt.export_constraints(folder,rows)
    end
    movie=Opt.replay(load(joinpath(folder,"baseline.json")),report)
    xyz=reshape(reinterpret(Float32,movie["samples"]),3,movie["cols"]*movie["rows"],2,:)
    @assert maximum(abs.(xyz[1,:,1,:].-xyz[1,:,1,1]))<1e-5
    normal=xyz[:,:,2,1]
    shift=vec(sum((xyz[:,:,1,end]-xyz[:,:,1,1]).*normal;dims=1))
    peak=argmax(abs.(shift))
    @printf("Maximum sampled normal shift %.2f mm at x %.3f m\n",1000abs(shift[peak]),xyz[1,peak,1,1])
end

if abspath(PROGRAM_FILE)==@__FILE__
    verify_payload(only(ARGS))
end
