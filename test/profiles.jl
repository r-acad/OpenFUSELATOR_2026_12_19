using JSON

function profile_fixtures()
    # The browser checks the same sections against its own evaluator.
    presets = JSON.parsefile(joinpath(@__DIR__, "..", "web", "presets.json"); dicttype=Dict{String,Any})
    samples = JSON.parsefile(joinpath(@__DIR__, "profile_samples.json"))
    @test Set(keys(samples)) == Set(keys(presets))
    [(design=presets[k], samples=samples[k]) for k in ("transport","bizjet","cargo")]
end
fixtures = profile_fixtures()

@testset "Paired side and plan nose radii" begin
    for level in (2,3)
        data=deepcopy(fixtures[2].design)
        for key in ("crown","keel","width")
            p=first(data[key])
            p["continuity"]=level
            p["curvR"]=key=="width" ? -1.25 : key=="keel" ? 2. : -2.
        end
        d=Loft.profiles(data)
        for (i,g) in enumerate(d.guides)
            n=g.degree
            a=g.ctrl_pts[:,1:4]
            v=n*(a[:,2]-a[:,1])
            acc=n*(n-1)*(a[:,3]-2a[:,2]+a[:,1])
            @test abs(v[1])<1e-10
            @test sign(v[2])==(i==2 ? -1 : 1)
            @test acc[1]/v[2]^2 ≈ (i==3 ? 1.25 : 2.) atol=1e-9
            if level==3
                @test n==7
                @test abs(a[1,4]-3a[1,3]+3a[1,2]-a[1,1])<1e-10
                @test abs(acc[2])<1e-10
            end
        end
        @test all(isfinite,post("preview",data)["positions"])
        last(data["width"])["x"]-=.1
        @test_throws ArgumentError Loft.profiles(data)
    end
end

@testset "Horizontal maximum-breadth tangent at the nose" begin
    for fixture in fixtures
        data=deepcopy(fixture.design)
        for custom in (false,true)
            if custom
                data["maxWidth"]=deepcopy(data["crown"])
                data["maxWidth"][1]["tanR"]=41.
            end
            d=Loft.profiles(data)
            law=Loft.build_section_interpolator(d.stations)
            z(x)=Loft.dimensions(d,law,x)[3]
            @test abs(z(d.start+1e-5)-z(d.start))<1e-8
        end
    end
end

@testset "Maximum width elevation and prescribed G3 radius" begin
    data=deepcopy(first(fixtures).design)
    node(x,z)=Dict("x"=>x,"y"=>z,"tanL"=>0.,"tanR"=>0.,"curvL"=>0.,"curvR"=>0.)
    data["maxWidth"]=[node(0.,-.4),node(7.,.55),node(19.5,.55),node(26.,.55),node(37.6,.975)]
    d=Loft.profiles(data)
    law=Loft.build_section_interpolator(d.stations)
    w,h,z,_,up,down=Loft.dimensions(d,law,19.5)
    @test [w,h,z,up,down] ≈ [1.98,2.,.55,1.5,2.5] atol=1e-8
    section=Loft.section_points(Loft.dimensions(d,law,19.5)...,56)
    @test section[[1,15,29,43],2] ≈ [.55,2.05,.55,-1.95] atol=1e-8
    @test section[[1,29],1] ≈ [1.98,-1.98] atol=1e-8
    @test Loft.dimensions(d,law,0.)[5:6]==(0.,0.)
    a=data["crown"][3]
    a["continuity"]=3;a["radiusFixed"]=true;a["curvR"]=-.025
    @test Loft.profiles(data).guides[1].degree==7
    skin=post("preview",data)
    @test all(isfinite,skin["positions"]) && skin["volume"]>0
    xyz=reshape(Float64.(skin["positions"]),3,Int(skin["cols"]),:)
    # Inspect the actual OCC face across the constant-breadth region.
    for j in findall(x->10<x<21,xyz[1,1,:])
        @test xyz[2,[1,49],j] ≈ [1.98,-1.98] atol=1e-4
        @test xyz[3,[1,49],j] ≈ [.55,.55] atol=1e-4
    end
    @test length(post("step",data)["file"])>10000
    data["domain"]="surface";data["size"]=.55
    @test check_wall(post("mesh",data)) ≈ skin["volume"] rtol=.03
    data["autoWidth"]=true
    @test isnothing(Loft.profiles(data).maxwidth)
    @test abs(post("preview",data)["volume"]-skin["volume"])>.001
    data["autoWidth"]=false;data["maxWidth"][2]["x"]=0.
    @test haskey(post("preview",data;expected=422),"error")
end

@testset "Directional continuity" begin
    data=deepcopy(first(fixtures).design)
    a=data["crown"][3]
    a["continuity"]=3;a["adapt"]="left";a["tanL"]=9.;a["curvL"]=.22
    a["tanR"]=0.;a["curvR"]=0.
    g=Loft.profiles(data).guides[1]
    @test g.degree==7
    @test g.ctrl_pts[2,15:18] ≈ fill(a["y"],4)
    @test all(isfinite,post("preview",data)["positions"])
    a["adapt"]="right";a["tanL"]=a["curvL"]=0.;a["tanR"]=4.
    @test all(isfinite,post("preview",data)["positions"])
end

@testset "Reference guide and station controls" begin
    for fixture in fixtures
        data = fixture.design
        d = Loft.profiles(data)
        interp = Loft.build_section_interpolator(d.stations)
        for sample in fixture.samples
            x = Float64(sample[1])
            w,h,z,exp = Loft.dimensions(d,interp,x)
            @test [w,h,z,exp...] ≈ Float64.(sample[2:end]) atol=1e-8
        end
        skin = post("preview",data)
        @test skin["length"] ≈ data["crown"][end]["x"]
        @test skin["volume"]>0
        @test all(isfinite,skin["normals"])
        @test length(skin["gaussian"])==length(skin["positions"])÷3
        @test all(isfinite,skin["gaussian"])
        @test minimum(skin["gaussian"])<0<maximum(skin["gaussian"])
        @test skin["scale"]>0
        cols = Int(skin["cols"])
        xyz = reshape(Float64.(skin["positions"]),3,cols,:)
        @test xyz[:,1,:] ≈ xyz[:,end,:] atol=1e-5
        @test all(diff(xyz[1,1,:]).>0)
        @test maximum(abs.(xyz[2,:,1]))<1e-6
        @test minimum(xyz[3,:,1]) ≈ maximum(xyz[3,:,1]) atol=1e-5
    end
    data = fixtures[1].design
    base = post("preview",data)
    changed = deepcopy(data)
    changed["sections"][3]["nLower"]=4.25
    modified = post("preview",changed)
    @test modified["volume"]>base["volume"]
    @test modified["gaussian"]!=base["gaussian"]
    changed["crown"][2]["locked"]=true
    lockcurve = Loft.profiles(changed).guides[1]
    @test lockcurve.ctrl_pts != Loft.profiles(data).guides[1].ctrl_pts
    changed["crown"][2]["y"]=-5.
    @test haskey(post("preview",changed;expected=422),"error")
    changed = deepcopy(data)
    changed["sections"][2]["x"]=changed["sections"][1]["x"]
    @test haskey(post("preview",changed;expected=422),"error")
    changed = deepcopy(data)
    changed["sections"]=[changed["sections"][1]]
    changed["params"]["nx"]=24
    @test post("preview",changed)["volume"]>0
    changed["params"]["nx"]=140
    @test post("preview",changed)["volume"]>0
end

@testset "Curvature and exports of shaped bodies" begin
    # A straight cylinder has K=0 even though its transverse curvature is nonzero.
    cyl=example()
    for p in cyl["points"]
        p["r"]=1.
        p["z"]=0.
    end
    @test maximum(abs,post("preview",cyl)["gaussian"]) < 1e-5
    data=deepcopy(fixtures[3].design)
    data["size"]=.55
    solid=post("preview",data)
    for mode in ("surface","external")
        data["domain"]=mode
        out=post("mesh",data)
        @test check_wall(out) ≈ solid["volume"]*(mode=="external" ? -1 : 1) rtol=.03
        @test (out["cells"]>0)==(mode=="external")
    end
    @test length(post("stl",data)["file"])>10000
    mktempdir() do dir
        path=joinpath(dir,"cargo.step")
        bytes=post("step",data)["file"]
        for label in ("Crown","Keel","Half-breadth left","Half-breadth right","Max width","Skin rail left","Skin rail right")
            @test occursin("GEOMETRIC_CURVE_SET('$label'",String(copy(bytes)))
        end
        write(path,bytes)
        gmsh.open(path)
        m=gmsh.model
        loose=[e for e in m.getEntities(1) if isempty(first(m.getAdjacencies(e...)))]
        @test length(loose)==7
        @test all(e->m.getType(e...)=="BSpline" && m.occ.getMass(e...)>1000*solid["length"]*.999,loose)
        @test gmsh.model.occ.getMass(only(gmsh.model.getEntities(3))...)/1e9 ≈ solid["volume"] rtol=1e-5
        gmsh.clear()
    end
end

@testset "Native SolidCraft exchange" begin
    data=fixtures[1].design
    clean=post("step",merge(data,Dict("guides"=>false)))["file"]
    @test !occursin("GEOMETRIC_CURVE_SET",String(clean))
    if isnothing(SolidCraft.executable())
        @test occursin("SOLIDCRAFT_CLI",post("solidcraft",data;expected=422)["error"])
    else
        for (design,count) in ((data,2),(example(),3))
            sc=post("solidcraft",design)
            @test sc["faces"]==count
            @test isempty(sc["warning"])
            @test sc["file"] isa Vector{UInt8} && length(sc["file"])>1000
        end
    end
end
