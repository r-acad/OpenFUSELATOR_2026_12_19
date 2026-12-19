using ZipFile, TOML

@testset "XCALibre patch and input validation" begin
    tets=Int32[1,2,3,4]
    faces=Dict("inlet"=>Int32[1,2,3],"outlet"=>Int32[2,3,4],"body"=>Int32[1,2,4],"farfield"=>Int32[1,3,4])
    Loft.check_faces(tets,faces)
    @test faces["inlet"]==[1,3,2]
    @test_throws ArgumentError Loft.check_faces(tets,merge(faces,Dict("body"=>Int32[1,2,3])))
    @test_throws ArgumentError Loft.check_faces([tets;tets],faces)
    @test_throws ArgumentError Loft.check_faces(tets,merge(faces,Dict("body"=>Int32[])))
    @test_throws ArgumentError Loft.check_faces([tets;Int32[1,3,2,5]],faces)
    opts=Dict("speed"=>30.,"rho"=>1.2,"nu"=>1.5e-5,"iterations"=>100.)
    for (key,v) in (("speed",Inf),("nu",0.),("rho",-1.),("iterations",1.01))
        @test_throws ArgumentError Loft.case_settings(merge(opts,Dict(key=>v)))
    end
    data=example()
    data["domain"]="surface"
    data["size"]=.5
    data["xcalibre"]=opts
    @test haskey(post("mesh",data;expected=422),"error")
end

function check_case(out)
    archive=ZipFile.Reader(IOBuffer(out["casefile"]))
    files=try
        Dict(f.name=>read(f,String) for f in archive.files)
    finally
        close(archive)
    end
    @test Set(keys(files))==Set(["fuselage.unv","run.jl","solve.jl","case.toml","report.template","README.md"])
    settings=TOML.parse(files["case.toml"])
    @test settings["flow"]["speed"]==25
    @test settings["mesh"]==out["quality"]
    @test settings["mesh"]["wake"]
    q=out["quality"]
    @test q["min_volume"]>0 && q["min_sicn"]>0
    @test q["volume"]≈22*9*6+check_wall(out) rtol=1e-5
    counts=q["patches"]
    @test counts["body"]==out["triangles"]
    @test all(counts[k]==length(out[k])÷12 for k in ("inlet","outlet","farfield"))
    # Read the file independently. Require sequential node, face and cell
    # numbers and exact coverage of the boundary face IDs in dataset 2467.
    io=IOBuffer(files["fuselage.unv"])
    nums()=parse.(Int,split(readline(io)))
    @test nums()==[-1] && nums()==[2411]
    nodes=[(nums()[1],parse.(Float64,split(readline(io)))) for _ in 1:q["nodes"]]
    @test first.(nodes)==1:length(nodes)
    @test nums()==[-1] && nums()==[-1] && nums()==[2412]
    nf=sum(values(counts))
    types=Int[]
    vols=0.
    for i in 1:nf+out["cells"]
        h=nums()
        h[1]==i || error("Non-sequential element")
        push!(types,h[2])
        ids=nums()
        length(ids)==h[end] || error("Invalid connectivity")
        if i>nf
            a,b,c,d=map(id->nodes[id][2],ids)
            volume=dot(b-a,cross(c-a,d-a))/6
            volume>0 || error("Inverted cell")
            vols+=volume
        end
    end
    @test vols≈q["volume"] rtol=1e-9
    @test all(==(41),types[1:nf]) && all(==(111),types[nf+1:end])
    @test nums()==[-1] && nums()==[-1] && nums()==[2467]
    ids=Int[]
    for name in Loft.patch_names
        n=nums()[end]
        @test n==counts[name] && strip(readline(io))==name
        for _ in 1:cld(n,2)
            append!(ids,nums()[2:4:end])
        end
    end
    @test ids==1:nf && nums()==[-1] && eof(io)
end
