if abspath(PROGRAM_FILE) == @__FILE__
    include("../setup.jl")
end

using Test, LinearAlgebra, Gmsh
include("../server.jl")
include("preflight.jl")

@testset "Browser launch after server startup" begin
    opened = String[]
    function check_browser(url)
        response = HTTP.get(url*"health")
        @test String(response.body) == "ok"
        push!(opened,url)
    end
    server = start_server(0; browser=check_browser)
    try
        port = HTTP.Servers.port(server)
        url = "http://127.0.0.1:$port/"
        @test opened == [url]
        @test isnothing(start_server(port; browser=check_browser))
        @test isnothing(start_server(port; browser=nothing))
        @test opened == [url,url]
        @test isopen(server)
    finally
        close(server)
    end
    server = start_server(0; browser=nothing)
    try
        @test isopen(server)
    finally
        close(server)
    end
end

@testset "Occupied ports and repeated launches" begin
    @test preferred_port(" 8585 ") == 8585
    @test preferred_port("0") == 0
    for bad in ("", "8080x", "-1", "65536")
        @test_logs (:warn, r"Invalid PORT") @test preferred_port(bad) == 8080
    end
    other = HTTP.serve!(req -> HTTP.Response(200,"ok"), "127.0.0.1", 0; listenany=true)
    try
        port = HTTP.Servers.port(other)
        mktempdir() do dir
            opened = String[]
            browser = url->push!(opened,url)
            launches = [@async(start_server(port; browser,dir)) for _ in 1:2]
            servers = filter(!isnothing, fetch.(launches))
            try
                @test length(servers) == 1
                @test length(opened) == 2
                @test all(==("http://127.0.0.1:$(HTTP.Servers.port(first(servers)))/"),opened)
                @test isopen(other)
            finally
                foreach(close,servers)
            end
        end
        mktempdir() do dir
            opened = String[]
            browser = url->push!(opened,url)
            # A stale record pointing at a different application must not be trusted.
            hint = joinpath(dir,".fallback-$port")
            write(hint,string(port))
            server = start_server(port; browser,dir)
            try
                actual = HTTP.Servers.port(server)
                @test actual != port
                url = "http://127.0.0.1:$actual/"
                @test opened == [url]
                @test fuselator_running(actual)
                @test isopen(other)
                @test isnothing(start_server(port; browser,dir))
                @test opened == [url,url]
                @test isopen(server)
                @test !isfile(joinpath(dir,".startup.pid"))
            finally
                close(server)
            end
            close(other)
            # A closed fallback must not prevent the preferred port being used again.
            fresh = start_server(port; browser=nothing,dir)
            try
                @test HTTP.Servers.port(fresh) == port
                @test !isfile(hint)
            finally
                close(fresh)
            end
        end
    finally
        isopen(other) && close(other)
    end
end

@testset "Browser assets from a clean build" begin
    mktempdir() do dir
        WebBuild.build(dir; checks=true)
        @test Set(readdir(dir)) == Set(["app.js","app.css","index.html","logo.svg","inter.woff2","plex.woff2","checks.js","checks.html","movie.html"])
        movie=read(joinpath(dir,"movie.html"),String)
        @test count("<!--FUSELATOR_MOVIE_DATA-->",movie)==1
        @test occursin("data:font/woff2;base64,",movie)
        for file in readdir(dir)
            @test filesize(joinpath(dir,file)) > 0
        end
        page = read(joinpath(dir,"index.html"),String)
        @test occursin("/app.js",page) && occursin("/app.css",page)
        css = read(joinpath(dir,"app.css"),String)
        @test occursin("inter.woff2",css) && occursin("plex.woff2",css)
    end
end

function example()
    controls = [(0.,-0.1,0.12),(0.28,0.,0.74),(1.2,0.06,1.18),(3.25,0.10,1.38),
                (5.8,0.12,1.37),(8.15,0.16,1.13),(10.1,0.32,0.68),(11.6,0.56,0.27),(12.,0.63,0.09)]
    points = [Dict("x"=>x,"y"=>0.,"z"=>z,"r"=>r,"w"=>1.) for (x,z,r) in controls]
    Dict{String,Any}("points"=>points,"degree"=>3,"sections"=>17)
end

function post(action, data; expected=200)
    req = HTTP.Request("POST", "/api/"*action, ["Content-Type"=>PACK], MsgPack.pack(data))
    response = handle(req)
    @test response.status == expected
    @test HTTP.header(response, "Content-Type") == PACK
    MsgPack.unpack(response.body)
end

@testset "Local Save As" begin
    header=["Host"=>"127.0.0.1:8080","Origin"=>"http://127.0.0.1:8080","Content-Type"=>"application/json"]
    body="""{"points":[],"name":"First/Plane","studio":{"version":1}}"""
    req=HTTP.Request("POST","/api/save-study",header,body)
    @test handle(HTTP.Request("POST","/api/save-study",header[2:end],body)).status==403
    @test StudyFiles.save(req;choose=name->nothing).status==204
    @test StudyFiles.save(req;choose=name->missing).status==501
    @test StudyFiles.save(req;choose=name->"relative.json").status==422
    if Sys.iswindows()
        @test sizeof(StudyFiles.OpenFileName)==(Sys.WORD_SIZE==64 ? 152 : 88)
    end
    mktempdir() do dir
        path=joinpath(dir,"My aircraft.studio.json")
        write(path,"old")
        function picker(name)
            @test name=="First_Plane.studio.json"
            path
        end
        @test StudyFiles.save(req;choose=picker).status==200
        @test read(path,String)==body
        @test length(readdir(dir))==1
    end
end

@testset "Weighted guides" begin
    data = example()
    data["points"] = data["points"][1:4]
    data["points"][2]["w"] = 2.
    data["points"][2]["y"] = -0.75
    d = Loft.design(data)
    @test Loft.guide(d,0.) == (0.,0.,-0.1,0.12)
    @test Loft.guide(d,1.) == (3.25,0.,0.1,1.38)
    # A clamped cubic with four poles is a rational Bezier segment.
    @test Loft.guide(d,0.5)[2] ≈ -0.75*6/11
    data["degree"] = 2
    @test Loft.guide(Loft.design(data),0.5)[2] ≈ -0.5
end

@testset "Protocol and bad inputs" begin
    @test handle(HTTP.Request("GET","/health")).status == 200
    @test handle(HTTP.Request("GET","/../server.jl")).status == 404
    @test handle(HTTP.Request("POST","/api/mesh")).status == 415
    for (field,val) in [("r",0.),("w",NaN),("x",0.02),("y",Inf)]
        data = example()
        data["points"][2][field] = val
        @test haskey(post("preview",data;expected=422),"error")
    end
    @test haskey(post("mesh",merge(example(),Dict("domain"=>"external","size"=>0.));expected=422),"error")
    @test haskey(post("preview",merge(example(),Dict("sections"=>8));expected=422),"error")
end

@testset "Hardware-aware mesh planning" begin
    M=Loft.MeshResources
    low=M.resources(free=2^30,total=8*2^30,disk=80*2^30)
    high=M.resources(free=80*2^30,total=128*2^30,disk=200*2^30)
    full=M.resources(free=80*2^30,total=128*2^30,disk=1024)
    @test M.workers(1)==1
    @test 1<=M.cell_workers(1200000)<=Sys.CPU_THREADS
    @test M.cell_workers(1000)==1
    @test M.zip_limit(low)<M.zip_limit(high)
    @test M.zip_limit(high)>128*1024^2
    @test isempty(M.report(1500000,90000,true,high)["warning"])
    @test occursin("RAM",M.report(1500000,90000,true,low)["warning"])
    @test occursin("disk",M.report(1500000,90000,true,full)["warning"])
    for bad in (false,0,-1.,NaN,Inf)
        @test_throws ArgumentError M.target(Dict("size"=>bad))
    end
    other=merge(example(),Dict("domain"=>"external","size"=>.05))
    coarse=post("mesh-plan",merge(other,Dict("size"=>3.5)))
    fine=post("mesh-plan",other)
    wake=post("mesh-plan",merge(other,Dict("wake"=>true)))
    @test coarse["cells"]<fine["cells"]<wake["cells"]
    @test coarse["bytes"]<fine["bytes"]<wake["bytes"]
    @test fine["total"]>=fine["available"]>=fine["ram"]>0
    warning=post("mesh-plan",merge(other,Dict("size"=>1.e-90)))
    @test !isempty(warning["warning"]) && warning["suggested"]>0
    @test isempty(post("mesh-plan",merge(other,Dict("size"=>warning["suggested"])))["warning"])
    @test occursin("RAM",post("mesh",merge(other,Dict("size"=>1.e-90));expected=422)["error"])
    # Exercise both sides of the old 0.06–2 m interval, not just the planner.
    for size in (0.055,3.0)
        surface=post("mesh",merge(example(),Dict("domain"=>"surface","size"=>size)))
        @test surface["resources"]["triangles"]==surface["triangles"]>0
    end
    before=gmsh.option.getNumber.(["Mesh.Algorithm","Mesh.Algorithm3D"])
    volume=post("mesh",merge(other,Dict("size"=>.13)))
    @test volume["resources"]["cells"]==volume["cells"]>0
    @test volume["resources"]["parallel"]==(M.workers()>1 && occursin(r"\bHxt\b"i,gmsh.option.getString("General.BuildOptions")))
    @test gmsh.option.getNumber.(["Mesh.Algorithm","Mesh.Algorithm3D"])==before
end

@testset "OCC loft and STEP round trip" begin
    data = example()
    preview = post("preview",data)
    @test preview["area"] > 0
    @test preview["volume"] > 0
    @test length(preview["positions"]) == 3*Int(preview["cols"])*Int(preview["rows"])
    @test all(isfinite,preview["normals"])
    d = Loft.design(data)
    for (i,t) in enumerate(range(0.,1.,length=d.sections))
        x,y,z,r = Loft.guide(d,t)
        first = 3*Int(preview["cols"])*10*(i-1)+1
        @test preview["positions"][first:first+2] ≈ [x,y+r,z] atol=1e-5
    end
    data["points"][5]["y"]=0.7
    data["points"][5]["w"]=1.5
    changed = post("preview",data)
    @test changed["positions"] != preview["positions"]
    step = post("step",data)["file"]
    @test step isa Vector{UInt8}
    @test count("GEOMETRIC_CURVE_SET",String(copy(step)))==5
    imported=Loft.import_step(step)
    @test maximum(imported["positions"][1:3:end]) ≈ 12 atol=.01
    @test minimum(imported["indices"])>=0
    @test maximum(imported["indices"])<length(imported["positions"])÷3
    @test handle(HTTP.Request("POST","/api/import-step",["Content-Type"=>"application/octet-stream"],UInt8[0])).status==422
    @test occursin(r"HEADER;\s*FILE_DESCRIPTION\(.*?\);\s*FILE_NAME\(.*?\);\s*FILE_SCHEMA\(\('[^']+'"s, String(copy(step)))
    mktempdir() do dir
        file=joinpath(dir,"body.step")
        write(file,step)
        gmsh.open(file)
        m=gmsh.model
        solid=only(m.getEntities(3))
        loose=[e for e in m.getEntities(1) if isempty(m.getAdjacencies(e...)[1])]
        @test length(loose)==5
        @test all(e->m.getType(e...)=="BSpline",loose)
        @test m.getBoundingBox(solid...)[4] ≈ 12000. atol=0.01
        @test m.occ.getMass(solid...)/1e9 ≈ changed["volume"] rtol=1e-5
        gmsh.clear()
    end
end

function check_wall(result)
    xyz=reshape(Float64.(result["positions"]),3,:)
    idx=reshape(Int.(result["indices"]).+1,3,:)
    @test size(idx,2) == result["triangles"]
    @test extrema(idx) == (1,size(xyz,2))
    edges = Dict{Tuple{Int,Int},Int}()
    volume = 0.
    for (a,b,c) in eachcol(idx)
        for pair in ((a,b),(b,c),(c,a))
            edges[pair] = get(edges,pair,0)+1
        end
        volume += dot(xyz[:,a],cross(xyz[:,b],xyz[:,c]))/6
    end
    @test all(==(1),values(edges))
    @test all(pair->haskey(edges,reverse(pair)),keys(edges))
    volume
end

@testset "Gmsh exports and fluid domain" begin
    for domain in ("surface","external")
        result=post("mesh",merge(example(),Dict("domain"=>domain,"size"=>0.24)))
        external = domain == "external"
        @test result["nodes"] > 100
        @test result["triangles"] > 100
        @test (result["cells"] > 0) == external
        wall_volume = check_wall(result)
        @test wall_volume ≈ (external ? -44.4 : 44.4) rtol=0.02
        mktempdir() do dir
            file=joinpath(dir,"case.msh")
            write(file,result["file"])
            gmsh.open(file)
            m=gmsh.model
            names=Set(m.getPhysicalName(e...) for e in m.getPhysicalGroups())
            expected=external ? ["body","fluid","inlet","outlet","farfield"] : ["body"]
            @test names == Set(expected)
            cells=first(m.mesh.getElementsByType(4))
            @test length(cells)==result["cells"]
            if external
                volumes=m.mesh.getElementQualities(cells,"volume")
                @test minimum(volumes)>0
                @test sum(volumes) ≈ 48*24*24+wall_volume atol=1e-3
            end
            gmsh.clear()
        end
    end
end

include("profiles.jl")
include("aft.jl")
include("xcalibre.jl")
include("su2.jl")
include("optimization.jl")

@testset "Custom flow box and viewport connectivity" begin
    data = example()
    data["domain"]="external"
    data["size"]=.32
    box=Dict("upstream"=>3., "downstream"=>7., "width"=>9., "height"=>6.)
    data["box"]=box
    data["xcalibre"]=Dict("speed"=>25.,"rho"=>1.225,"nu"=>1.5e-5,"iterations"=>50)
    data["wake"]=true
    out=post("mesh",data)
    check_case(out)
    @test out["bounds"] == [-3.,-4.5,-3.,19.,4.5,3.]
    xyz=reshape(reinterpret(Float32,out["vertices"]),3,:)
    @test size(xyz,2)==out["nodes"]
    for (group,x) in [("inlet",-3.),("outlet",19.),("farfield",nothing)]
        idx=Int.(reinterpret(UInt32,out[group])).+1
        @test !isempty(idx) && length(idx)%3==0
        @test all(i->isnothing(x) ? (abs(xyz[2,i])≈4.5 || abs(xyz[3,i])≈3.) : xyz[1,i]≈x,idx)
    end
    tet=reshape(Int.(reinterpret(UInt32,out["tetrahedra"])).+1,4,:)
    @test size(tet,2)==out["cells"]
    function volume((i,j,k,l))
        a,b,c,d=map(t->Float64.(xyz[:,t]),(i,j,k,l))
        dot(b-a,cross(c-a,d-a))/6
    end
    @test sum(volume,eachcol(tet)) ≈ 22*9*6+check_wall(out) rtol=1e-5
    for key in keys(box)
        old=box[key]
        box[key]=key in ("height","width") ? 1. : -1.
        @test haskey(post("mesh",data;expected=422),"error")
        box[key]=old
    end
end
