@testset "Continuous adjoint design and mesh constraints" begin
    opt=CFD.Optimization
    p=deepcopy(fixtures[1].design)
    p["symmetry"]=true
    p["size"]=.75
    p["optimization"]=Dict{String,Any}("variables"=>[Dict("guide"=>"crown","point"=>2),Dict("guide"=>"width","point"=>2)],
        "alpha"=>1.,"beta"=>0.,"mach"=>.88,"area"=>12.4,"step"=>.1,"travel"=>.15,"minVolume"=>100.,
        "cycles"=>2,"direct"=>400,"adjoint"=>650,"check"=>true)
    s=opt.settings(p)
    @test s.half && s.check && s.variables==[("crown",2,"y"),("width",2,"y")]
    @test_throws ArgumentError opt.settings(example())
    for (field,val) in (("mach",1.),("beta",.01),("step",.16),("cycles",1.5),("minVolume",101.),
                        ("variables",[]),("variables",[Dict("guide"=>"crown","point"=>1)]))
        bad=deepcopy(p)
        bad["optimization"][field]=val
        @test_throws ArgumentError opt.settings(bad)
    end
    bad=deepcopy(p)
    bad["crown"][2]["motion"]="fixed"
    @test haskey(post("cfd/optimize",bad;expected=422),"error")
    @test haskey(post("cfd/opt-status",Dict("id"=>"expired");expected=422),"error")
    move=opt.search_step([1.,-2.],[1.,1.],[0.,.11],s,300.,300.)
    @test sum(move)>0 && -s.step<=move[1]<0 && 0<move[2]<=.04
    @test opt.search_step([1.],[1.],[0.],s,300.,300.)==[0.]

    base=opt.baseline(p,s)
    g=base.grid
    direct=opt.configuration(s,g)
    adj=opt.configuration(s,g;adj=true)
    @test occursin("MATH_PROBLEM= DIRECT",direct)
    @test occursin("CONTINUOUS_ADJOINT",adj) && occursin("REF_AREA= 6.2",adj)
    @test occursin("MARKER_SYM",adj) && occursin("SURFACE_CSV",adj)
    @test length(g.skin)>50 && length(base.uv)==2length(g.skin)
    @test all(i->norm(opt.normals(g)[:,i])≈1,g.skin[1:3])
    trial=opt.propose(base,p,s,[.005,.005])
    @test trial.volume>base.volume && trial.ratio>.8
    @test trial.grid.xyz[:,g.patches["farfield"]]==g.xyz[:,g.patches["farfield"]]
    @test all(iszero,trial.grid.xyz[2,g.patches["symmetry"]])
    @test opt.values_at(trial.candidate,s.variables)≈opt.values_at(p,s.variables).+.005
    @testset "Aft base vertical translation" begin
        data=deepcopy(p)
        i=length(data["crown"])
        spec=data["optimization"]
        spec["variables"]=[Dict("guide"=>"crown","point"=>i,"axis"=>"baseZ")]
        spec["baseScale"]=2.
        z=opt.settings(data)
        @test opt.values_at(data,z.variables)==[opt.base_z(p)]
        @test opt.payload_move([-1.],[0.],nothing,zeros(0,1),[0.],z,
            Dict("volume"=>300.,"gaps"=>Float64[]),250.,0.,data)≈[2s.step]
        lifted=opt.propose(base,data,z,[.003])
        @test opt.base_z(lifted.candidate)≈opt.base_z(data)+.003
        @test opt.base_size(lifted.candidate).height≈opt.base_size(data).height
        @test lifted.candidate["width"]==data["width"]
        aft=filter(j->abs(g.xyz[1,j]-last(p["crown"])["x"])<1e-7,g.patches["body"])
        @test !isempty(aft) && all(j->isapprox(lifted.grid.xyz[3,j]-g.xyz[3,j],.003;atol=1e-6),aft)
        node(x,z)=Dict{String,Any}("x"=>x,"y"=>z,"tanL"=>0.,"tanR"=>0.,"curvL"=>0.,"curvR"=>0.)
        data["maxWidth"]=[node(0.,-.4),node(7.,.55),node(19.5,.55),node(26.,.55),node(37.6,.975)]
        lower=opt.adjusted(data,z.variables,[-.075])
        for key in ("crown","keel","maxWidth")
            @test last(lower[key])["y"]≈last(data[key])["y"]-.075
            @test last(lower[key])["x"]==last(data[key])["x"]
        end
        for key in ("crown","keel","maxWidth"), motion in ("horizontal","previous","fixed")
            bad=deepcopy(data)
            last(bad[key])["motion"]=motion
            @test_throws ArgumentError opt.settings(bad)
        end
        for key in ("crown","keel","maxWidth")
            bad=deepcopy(data)
            bad[key][end-1]["piece"]=Dict("poles"=>[])
            @test_throws ArgumentError opt.design_variables(bad,spec["variables"])
        end
        spec["baseScale"]=0.
        @test_throws ArgumentError opt.settings(data)
        spec["baseScale"]=1.
        first(spec["variables"])["point"]=i-1
        @test_throws ArgumentError opt.settings(data)
    end
    @testset "Finer-grid validation can remesh without relaxing trial quality" begin
        matched=opt.verification_grid(base,trial.candidate,s)
        @test !matched.remeshed && matched.grid.xyz≈trial.grid.xyz
        # A deliberately excessive skin displacement invalidates the transfer.
        badbase=merge(base,(wall=base.wall .+ 1000.,))
        @test_throws ArgumentError opt.propose(badbase,p,s,[.005,.005])
        fresh=opt.verification_grid(badbase,trial.candidate,s)
        @test fresh.remeshed && !isempty(fresh.grid.tets)
        @test all(iszero,fresh.grid.xyz[2,fresh.grid.patches["symmetry"]])
        protected=merge(s,(spheres=[(x=-50.,y=0.,z=0.,r=.1,symmetric=false)],))
        @test_throws ArgumentError opt.verification_grid(badbase,trial.candidate,protected)
    end
    io=IOBuffer()
    println(io,"PointID,x,y,z,Surface_Sensitivity")
    for i in reverse(unique(g.patches["body"]))
        println(io,join((i-1,g.xyz[:,i]...,1.),','))
    end
    seekstart(io)
    sens=opt.sensitivities(io,g)
    @test sens==ones(length(g.skin))
    @test_throws ArgumentError opt.sensitivities(IOBuffer("PointID,x,y,z,Surface_Sensitivity\n"),g)
    dc,dv=opt.gradient(p,base,g,s.variables,sens)
    @test all(isfinite,dc) && norm(dc)>0
    @test sum(dv)*.005≈trial.volume-base.volume rtol=.01
    @testset "Payload containment, end caps and fixed geometry" begin
        data=deepcopy(p)
        sphere(x,y,z,r)=Dict("x"=>x,"y"=>y,"z"=>z,"r"=>r)
        setup=data["optimization"]
        setup["spheres"]=[sphere(12.,1.7,0.,.1),sphere(12.,-1.7,0.,.1),
            sphere(12.,0.,0.,2.2),sphere(12.,3.,0.,.1),
            sphere(last(data["width"])["x"]-.01,0.,.975,.025)]
        gaps=post("cfd/opt-clearance",data)["gaps"]
        @test gaps[1]>0 && isapprox(gaps[1],gaps[2];atol=1e-6)
        @test gaps[3]<0 && gaps[4]<0
        @test gaps[5]≈-.015 atol=1e-6
        pair=merge(Dict{String,Any}(first(setup["spheres"])),Dict("symmetric"=>true))
        mirrored=deepcopy(data)
        mirrored["optimization"]["spheres"]=[pair,merge(pair,Dict("y"=>0.))]
        paired=post("cfd/opt-clearance",mirrored)["gaps"]
        @test length(paired)==2 && paired[1]≈min(gaps[1],gaps[2]) && paired[2]>paired[1]
        pair["symmetric"]=1
        @test_throws ArgumentError opt.settings(mirrored)
        @test_throws ArgumentError opt.require_clearance(gaps)
        @test_throws ArgumentError opt.propose(base,data,opt.settings(data),[.005,.005])
        setup["spheres"]=[sphere(0.,0.,0.,-.1)]
        @test_throws ArgumentError opt.settings(data)
        setup["spheres"]=[sphere(12.,1.7,0.,.1)]
        sp=opt.settings(data)
        m=opt.payload_move([1.,-1.],zeros(2),nothing,[1. 0.],zeros(2),sp,
            Dict("volume"=>300.,"gaps"=>[.02]),240.,0.,data)
        @test -.02<=m[1]<0 && m[2]>0
        @test isnothing(sp.gapLimits)
        setup["minGap"]=.01
        @test_throws ArgumentError opt.settings(data)
        setup["maxGap"]=.009
        @test_throws ArgumentError opt.settings(data)
        setup["maxGap"]=.016
        limited=opt.settings(data)
        @test limited.gapLimits==(lo=.01,hi=.016)
        @test opt.require_clearance([.010,.012,.016],limited.gapLimits)
        @test_throws ArgumentError opt.require_clearance([.009,.012],limited.gapLimits)
        @test_throws ArgumentError opt.require_clearance([.012,.017],limited.gapLimits)
        for sign in (-1.,1.)
            move=opt.payload_move([sign,-1.],zeros(2),nothing,[1. 0.],zeros(2),limited,
                Dict("volume"=>300.,"gaps"=>[.012]),240.,0.,data)
            @test .010<=.012+move[1]<=.016 && sign*move[1]<0
        end
        @test_throws ArgumentError opt.propose(base,data,limited,[.005,.005])
        delete!(setup,"minGap")
        delete!(setup,"maxGap")
        # A chain follows its parent. Linked ordinates and endpoints cannot
        # themselves be chosen as independent vertical degrees of freedom.
        data["width"][3]["motion"]="previous"
        @test opt.adjusted(data,sp.variables,[0.,.03])["width"][3]["y"]≈data["width"][2]["y"]+.03
        data["width"][3]["y"]+=.01
        @test_throws ArgumentError opt.settings(data)
        data["width"][3]["y"]=data["width"][2]["y"]
        setup["variables"][2]["point"]=3
        @test_throws ArgumentError opt.settings(data)
    end
    @testset "Tailstrike planes and continuous loft clearance" begin
        data=deepcopy(p)
        input=data["optimization"]
        t=input["tailstrike"]=Dict{String,Any}("x"=>21.,"y"=>.8,"z"=>-3.5,
            "pitch"=>10.,"bank"=>7.,"bankPitch"=>11.,"enabled"=>true)
        spec=opt.settings(data)
        pitch,banked=spec.tail.normals
        @test norm(collect(banked))≈1
        @test isapprox(pitch[1],-sind(10)) && pitch[2]==0
        @test banked[2]≈-sind(7)
        @test banked[1]≈-sind(11)*cosd(7)
        @test banked[3]≈cosd(11)*cosd(7)
        result=post("cfd/opt-clearance",data)
        gaps=result["tailGaps"]
        @test isempty(result["gaps"]) && length(gaps)==2 && all(>(0),gaps)
        # Compare the conservative spline extrema with independent OCC samples.
        xyz=reshape(Loft.compute("preview",data)["positions"],3,:)
        for (i,n) in enumerate(spec.tail.normals)
            samples=minimum(dot(collect(n),q.-collect(spec.tail.origin)) for q in eachcol(xyz))
            @test -1e-5<=samples-gaps[i]<.01
        end
        t["y"]=-.8
        t["bank"]=-7.
        @test opt.inspect_payload(data)["tailGaps"]≈gaps atol=1e-6
        t["y"]=.8
        t["bank"]=0.
        t["bankPitch"]=10.
        same=opt.inspect_payload(data)["tailGaps"]
        @test same[1]≈same[2]≈gaps[1]
        t["bankPitch"]=30.
        tilted=opt.inspect_payload(data)["tailGaps"]
        @test tilted[1]>0 && tilted[2]<0
        @test_throws ArgumentError opt.require_tail(tilted)
        @test_throws ArgumentError opt.propose(base,data,opt.settings(data),[.005,.005])
        m=opt.payload_move([0.,1.],zeros(2),nothing,[0. 0.;0. 1.],zeros(2),spec,
            Dict("volume"=>300.,"gaps"=>Float64[],"tailGaps"=>[.4,.01]),240.,0.,data)
        @test -.01<=m[2]<0
        t["bank"]=90.
        @test_throws ArgumentError opt.settings(data)
        t["enabled"]=false
        @test isnothing(opt.settings(data).tail) && isempty(opt.inspect_payload(data)["tailGaps"])
        # Interior minima cannot be found by testing control points alone.
        patch=ntuple(i->begin
            u=(i-1)%4; v=(i-1)÷4
            u*(u-1)/6-2*.31*u/3+.31^2+v*(v-1)/6-2*.62*v/3+.62^2
        end,16)
        @test abs(opt.minimum_patch(patch,Inf))<=opt.TAIL_TOL
    end
    @testset "Independent guide angles and signed curvatures" begin
        data=deepcopy(p)
        setup=data["optimization"]
        var(i,ax,k="crown")=Dict("guide"=>k,"point"=>i,"axis"=>ax)
        point=data["crown"][2]
        merge!(point,Dict("continuity"=>2,"tanL"=>30.,"tanR"=>30.,"curvL"=>-.05,"curvR"=>-.05))
        setup["variables"]=[var(2,"tanR"),var(2,"curvR"),var(1,"curvR"),var(length(data["width"]),"tanL","width")]
        sp=opt.settings(data)
        updated=opt.adjusted(data,sp.variables,[.15,.003,-.002,.1])
        a=updated["crown"][2]
        @test a["tanL"]==a["tanR"]==30.15
        @test a["curvL"]==a["curvR"]≈-.047
        @test updated["keel"][1]["curvR"]==-updated["crown"][1]["curvR"]
        @test opt.check_guides(updated)<1e-5 && opt.base_size(updated)==opt.base_size(data)
        for invalid in [var(2,"tanL"),var(2,"curvL"),var(1,"tanR"),var(1,"curvR","keel"),var(length(data["width"]),"tanR","width")]
            @test_throws ArgumentError opt.design_variables(data,[invalid])
        end
        point["adapt"]="right"
        @test opt.design_variables(data,[var(2,"tanL")])==[("crown",2,"tanL")]
        @test_throws ArgumentError opt.design_variables(data,[var(2,"tanR")])
        point["adapt"]="both"
        point["continuity"]=3
        @test_throws ArgumentError opt.design_variables(data,[var(2,"curvR")])
        point["continuity"]=0
        unlinked=opt.adjusted(data,opt.design_variables(data,[var(2,"tanL"),var(2,"curvL")]),[.1,.003])
        @test unlinked["crown"][2]["tanR"]==30 && unlinked["crown"][2]["curvR"]==-.05
        point["radiusFixed"]=true
        @test_throws ArgumentError opt.design_variables(data,[var(2,"curvR")])
        point["radiusFixed"]=false
        setup["angleTravel"]=.5
        @test_throws ArgumentError opt.settings(data)
        setup["angleStep"]=.25
        setup["curvatureStep"]=.002
        sp=opt.settings(data)
        step=opt.payload_move([1.,125.,0.,0.],zeros(4),nothing,zeros(0,4),[-.4,0.,0.,0.],sp,
            Dict("volume"=>300.,"gaps"=>Float64[]),240.,0.,data)
        @test step[1]≈-.1 && step[2]≈-.002
    end
    @testset "Longitudinal motion and curvature constraints" begin
        data=deepcopy(p)
        data["crown"][3]["motion"]="horizontal"
        setup=data["optimization"]
        setup["variables"]=[Dict("guide"=>"crown","point"=>3,"axis"=>"y")]
        @test_throws ArgumentError opt.settings(data)
        setup["variables"][1]["axis"]="x"
        data["width"][1]["continuity"]=3
        anchor=data["crown"][2]
        merge!(anchor,Dict("continuity"=>3,"tanL"=>30.,"tanR"=>30.,"curvL"=>-.05,"curvR"=>-.05))
        opt.refit!(data)
        sp=opt.settings(data)
        updated=opt.adjusted(data,sp.variables,[.15])
        @test updated["crown"][3]["x"]≈data["crown"][3]["x"]+.15
        @test updated["crown"][3]["y"]==data["crown"][3]["y"]
        @test opt.check_guides(updated)<1e-5
        @test opt.base_size(updated)==opt.base_size(data)
        @test abs(opt.jet(Loft.profiles(updated).guides[3],1,1)[3])<1e-5
        # A changed knot vector must still compare at fixed physical X.
        original=Loft.compute("preview",data)
        stations=original["positions"][1:3original["cols"]:end]
        Loft.with_model() do
            pr=Loft.profiles(updated)
            skin=Loft.sample_skin(Loft.loft(pr),pr;stations)
            @test maximum(abs.(skin.xyz[1:3skin.cols:end]-stations))<1e-5
        end
        mktempdir() do folder
            opt.export_constraints(folder,[Dict("step"=>0,"gaps"=>[.07,.15],
                "g3Error"=>opt.check_guides(data),"base"=>opt.base_size(data))])
            csv=readlines(joinpath(folder,"constraints.csv"))
            @test occursin("sphere_2_gap_mm",first(csv)) && endswith(last(csv),"70.0,150.0")
        end
        anchor["radiusFixed"]=true
        locked=opt.adjusted(data,sp.variables,[.12])
        @test locked["crown"][2]["curvR"]==anchor["curvR"]
        @test opt.check_guides(locked)<1e-5
        for side in ("left","right")
            anchor["adapt"]=side
            @test opt.check_guides(opt.adjusted(data,sp.variables,[.05]))<1e-5
        end
    end
    @testset "Shape movie from accepted steps and saved ZIP" begin
        mktempdir() do folder
            job=opt.Study(folder,s,p)
            r=job.report
            r["state"]="complete"
            for (step,design,volume) in ((0,p,base.volume),(1,trial.candidate,trial.volume))
                push!(r["history"],Dict{String,Any}("step"=>step,"points"=>opt.values_at(design,s.variables),
                    "cd"=>.2-.001step,"volume"=>volume))
            end
            push!(r["trials"],Dict("step"=>1,"reason"=>"Minimum volume"))
            opt.project(joinpath(folder,"baseline.json"),p,s,"Baseline")
            write(joinpath(folder,"study.json"),JSON.json(r))
            previous=opt.live[]
            local raw
            try
                opt.live[]=job
                raw=post("cfd/opt-replay",Dict("id"=>job.id))
                @test length(raw["frames"])==2
                @test isnothing(first(raw["frames"])["cl"])
                @test last(raw["frames"])["volume"]≈trial.volume
                @test last(raw["frames"])["baseZ"]≈opt.base_z(trial.candidate)
                @test haskey(post("cfd/opt-replay",Dict("id"=>"expired");expected=422),"error")
            finally
                opt.live[]=previous
            end
            archive=opt.download(job)["file"]
            req=HTTP.Request("POST","/api/cfd/opt-open",["Content-Type"=>"application/octet-stream"],archive)
            response=handle(req)
            @test response.status==200
            saved=MsgPack.unpack(response.body)
            @test saved["frames"]==raw["frames"]
            n=Int(raw["rows"])*Int(raw["cols"])*3
            samples=reinterpret(Float32,saved["samples"])
            @test length(samples)==4n
            @test samples[1:n]≈Loft.compute("preview",p)["positions"]
            @test samples[2n+1:3n]≈Loft.compute("preview",trial.candidate)["positions"]
            @test_throws ArgumentError opt.open_replay(UInt8[1,2,3])
            r["history"][1]["points"][1]+=.1
            @test_throws ArgumentError opt.replay(p,r)
        end
    end
    @testset "Weighted flight conditions, cabin bounds and lift" begin
        data=deepcopy(p)
        optdata=data["optimization"]
        merge!(optdata,Dict("multipoint"=>true,"secondWeight"=>40.,
            "second"=>Dict("alpha"=>3.,"beta"=>0.,"mach"=>.72),
            "protect"=>true,"start"=>8.,"stop"=>24.,"width"=>3.7,"height"=>3.7,
            "verify"=>true,"fineSize"=>.5,"minLift"=>.05))
        sp=opt.settings(data)
        @test last(sp.conditions).weight≈.4
        @test sp.refine==.5 && opt.envelope(data,sp)
        optdata["width"]=5.
        @test !opt.envelope(data,opt.settings(data))
        optdata["second"]["beta"]=2.
        @test_throws ArgumentError opt.settings(data)
        @test occursin("OBJECTIVE_FUNCTION= LIFT",opt.configuration(sp,g;adj=true,lift=true))
        dx=opt.constrained_move([1.,-1.],[0.,0.],[1.,0.],zeros(2),sp,310.,300.,.06)
        @test -.010001<=dx[1]<=0 && dx[2]>0
        optdata["fineSize"]=1.5
        data["symmetry"]=false
        @test_throws ArgumentError opt.settings(data)
    end
    @testset "Aircraft junctions, RANS layers and sensitivity output" begin
        data=deepcopy(p)
        optdata=data["optimization"]
        optdata["physics"]="SA"
        @test_throws ArgumentError opt.settings(data)
        data["symmetry"]=false
        optdata["lifting"]=true
        @test_throws ArgumentError opt.settings(data)
        data["wings"]=Dict("wing"=>Dict{String,Any}("enabled"=>true,"x"=>12.3,"z"=>-.85,"span"=>34.,
            "root"=>6.25,"tip"=>1.55,"sweep"=>28.,"thick"=>12.,"incidence"=>2.,"dihedral"=>5.))
        merge!(optdata,Dict("layers"=>2,"firstHeight"=>.00001,"growth"=>1.2))
        sp=opt.settings(data)
        model=opt.baseline(data,sp)
        @test !isempty(model.joins)
        curved=opt.propose(model,data,sp,[.001,.002])
        @test curved.ratio>.15
        for (i,v) in model.joins
            j=model.grid.skin[i]
            @test norm(cross(curved.grid.xyz[:,j]-model.grid.xyz[:,j],v))<2e-8
        end
        cfg=opt.configuration(sp,model.grid;adj=true)
        @test occursin("SOLVER= RANS",cfg) && occursin("FROZEN_VISC_CONT= YES",cfg)
        optdata["physics"]="SST"
        @test occursin("KIND_TURB_MODEL= SST",opt.configuration(opt.settings(data),model.grid))
        layered=opt.layered(model.grid,sp.layers,sp.firstHeight,sp.growth)
        @test size(layered.prisms,2)==2length(model.grid.patches["body"])÷3
        @test layered.xyz[:,model.grid.skin]==model.grid.xyz[:,model.grid.skin]
        io=IOBuffer()
        Loft.SU2.write_mesh(io,layered,Loft.patch_names(layered.patches))
        elements=first(split(String(take!(io)),"NPOIN="))
        @test count(startswith("13 "),split(elements,'\n'))==size(layered.prisms,2)
        optdata["layers"]=55
        @test_throws ArgumentError opt.settings(data)
    end
    mktempdir() do folder
        job=opt.Study(folder,s,p)
        opt.cancel(job)
        @test opt.execute(job,p)["state"]=="cancelled"
        @test JSON.parsefile(joinpath(folder,"study.json"))["state"]=="cancelled"
        @test length(opt.download(job)["file"])>100
    end
end
