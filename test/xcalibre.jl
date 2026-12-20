using ZipFile, TOML

@testset "CFD viewer and job boundary" begin
    @test haskey(post("cfd/start",Dict("id"=>"not-a-case");expected=422),"error")
    @test haskey(post("cfd/status",Dict("id"=>"missing");expected=422),"error")
    @test haskey(post("cfd/start",Dict("file"=>[0]);expected=422),"error")
    function upload(bytes)
        handle(HTTP.Request("POST","/api/cfd/open",["Content-Type"=>"application/octet-stream"],bytes))
    end
    @test upload(UInt8[0]).status==422
    function archive(cp;gas=false)
        buf=IOBuffer()
        z=ZipFile.Writer(buf)
        entry(name,text)=write(ZipFile.addfile(z,name;method=ZipFile.Deflate),text)
        entry("case.toml","""
            [flow]
            iterations=1
            speed=$(gas ? 0.7sqrt(1.4*287.05*288.15) : 4.)
            rho=$(gas ? 101325/(287.05*288.15) : 1.5)
            $(gas ? "mach=0.7\ntemperature=288.15\npressure=101325.0" : "")
            [mesh]
            nodes=4
            cells=1
            [mesh.patches]
            body=1
            """)
        entry("fuselage.unv","  2412\n 1 41 1 1 1 3\n 1 2 3\n")
        entry("run.jl","error(\"An uploaded script must never run\")")
        entry("results/results.toml","""
            iterations=1
            Re_L=100.0
            max_residual_Up=0.1
            total_N=[4.0,5.0,6.0]
            """)
        entry("results/wall.csv","x_m,y_m,z_m,area_m2,Cp\n1,1,0,4.5,$cp\n")
        entry("results/residuals.csv","iteration,Ux,Uy,Uz,p\n1,0.1,0.02,0.04,0.001\n")
        entry("results/iteration_1.vtu","<DataArray>0 0 0 3 0 0 0 3 0 0 0 3</DataArray>"*
            join("<DataArray Name=\"$key\">$v</DataArray>" for (key,v) in
                ("connectivity"=>"0 1 2 3","U"=>"3 -4 0","p"=>(gas ? "102325" : "2"),"T"=>"280","k"=>"1","omega"=>"2","nut"=>"3")))
        close(z)
        take!(buf)
    end
    @test upload(archive("NaN")).status==422
    response=upload(archive("0.25"))
    @test response.status==200
    data=MsgPack.unpack(response.body)
    @test data["summary"]["force"]==[4.,5.,6.]
    @test reinterpret(UInt32,data["wall"])==[0,1,2]
    @test reinterpret(UInt32,data["tet"])==[0,1,2,3]
    @test reinterpret(Float32,data["cp"])==[.25]
    @test reinterpret(Float32,data["U"])==[3.,-4.,0.]
    @test !haskey(data,"caseId") && !haskey(data,"run.jl")
    response=upload(archive("0.25";gas=true))
    @test response.status==200
    data=MsgPack.unpack(response.body)
    @test data["summary"]["mach"]==0.7
    @test only(reinterpret(Float32,data["T"]))==280
    @test only(reinterpret(Float32,data["p"]))*data["summary"]["rho"]≈1000 rtol=1e-6
end

@testset "Wing and tail union for compressible CFD" begin
    data=deepcopy(fixtures[1].design)
    surface(x,z,span,root,tip,sweep,thick,incidence=0,dihedral=0)=Dict{String,Any}(
        "enabled"=>true,"x"=>x,"z"=>z,"span"=>span,"root"=>root,"tip"=>tip,"sweep"=>sweep,
        "thick"=>thick,"incidence"=>incidence,"dihedral"=>dihedral)
    data["wings"]=Dict("wing"=>surface(12.3,-.85,34,6.25,1.55,28,12,2,5),
        "tail"=>surface(30.8,.85,12.8,3.85,1.3,31,10,0,6),"fin"=>surface(28.9,1,7.8,5.6,1.65,36,11))
    gas=Dict{String,Any}("compressible"=>true,"mach"=>0.7,"temperature"=>288.15,"pressure"=>101325.,
        "nu"=>1.46e-5,"iterations"=>100)
    data["xcalibre"]=gas
    data["domain"]="external"
    data["size"]=.55
    plan=post("mesh-plan",data)
    @test 0<plan["finest"]<37.6
    out=post("mesh",data)
    @test out["cells"]>0
    xyz=reshape(out["positions"],3,:)
    @test extrema(xyz[2,:])==(-17,17)
    @test maximum(xyz[3,:])≈8.8 rtol=1e-5
    @test check_wall(out)<0
    zip=ZipFile.Reader(IOBuffer(out["casefile"]))
    flow=TOML.parse(read(only(f for f in zip.files if f.name=="case.toml"),String))["flow"]
    close(zip)
    @test flow["mach"]==.7
    @test flow["alpha"]==flow["beta"]==0.
    @test flow["speed"]≈238.2046 rtol=1e-6
    @test flow["rho"]≈1.225012 rtol=1e-6
    data["symmetry"]=true
    gas["alpha"]=4.25
    half=post("mesh",data)
    @test half["cells"]<out["cells"]
    @test half["alpha"]==4.25 && half["beta"]==0
    @test half["quality"]["volume"]≈out["quality"]["volume"]/2 rtol=1e-5
    @test half["bounds"][2]==0 && half["bounds"][5]==out["bounds"][5]
    @test half["quality"]["patches"]["symmetry"]==length(half["symmetry"])÷12>0
    vertices=reshape(reinterpret(Float32,half["vertices"]),3,:)
    @test minimum(vertices[2,:])==0
    @test all(i->iszero(vertices[2,i+1]),reinterpret(UInt32,half["symmetry"]))
    @test extrema(reshape(half["positions"],3,:)[2,:])==(0,17)
    zip=ZipFile.Reader(IOBuffer(half["casefile"]))
    opts=TOML.parse(read(only(f for f in zip.files if f.name=="case.toml"),String))
    close(zip)
    @test opts["flow"]["alpha"]==4.25 && opts["flow"]["beta"]==0
    @test opts["mesh"]==half["quality"]
    @test_throws ArgumentError Loft.case_settings(merge(gas,Dict("mach"=>1.01)))
    @test_throws ArgumentError Loft.case_settings(merge(gas,Dict("temperature"=>-1)))
    data["wings"]["wing"]["tip"]=0
    @test_throws ArgumentError Loft.wing_specs(data)
end

@testset "Flow direction and XZ symmetry" begin
    data=example()
    opts=Dict("speed"=>25.,"rho"=>1.225,"nu"=>1.5e-5,"iterations"=>50.,"alpha"=>-5.,"beta"=>3.)
    merge!(data,Dict("domain"=>"external","size"=>.45,"xcalibre"=>opts,"symmetry"=>true))
    for (action,beta) in (("mesh-plan",3.),("mesh",-1e-10))
        opts["beta"]=beta
        @test occursin("sideslip",post(action,data;expected=422)["error"])
    end
    opts["beta"]=0.
    data["points"][3]["y"]=.03
    @test occursin("centreline",post("mesh-plan",data;expected=422)["error"])
    data["points"][3]["y"]=0.
    data["symmetry"]=false
    opts["beta"]=3.
    out=post("mesh",data)
    @test !haskey(out,"symmetry") && !haskey(out,"farfield")
    @test out["alpha"]==-5 && out["beta"]==3
    xyz=reshape(reinterpret(Float32,out["vertices"]),3,:)
    for (group,x,y,z) in (("inlet",-12.,-12.,12.),("outlet",36.,12.,-12.))
        ids=Int.(reinterpret(UInt32,out[group])).+1
        @test all(i->xyz[1,i]==x || xyz[2,i]==y || xyz[3,i]==z,ids)
        @test all(j->any(i->xyz[j,i]==(x,y,z)[j] && all(k->k==j || abs(xyz[k,i])<12,1:3),ids),1:3)
    end
    for (k,v) in (("alpha",Inf),("beta",90.),("alpha",-90.))
        @test_throws ArgumentError Loft.case_settings(merge(opts,Dict(k=>v)))
    end
end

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
    @test length(out["caseId"])==32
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
    for name in Loft.patch_names(counts)
        n=nums()[end]
        @test n==counts[name] && strip(readline(io))==name
        for _ in 1:cld(n,2)
            append!(ids,nums()[2:4:end])
        end
    end
    @test ids==1:nf && nums()==[-1] && eof(io)
end
