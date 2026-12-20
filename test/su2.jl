using .Loft: SU2
import Random

@testset "Solver selection survives repeated random seeds" begin
    Random.seed!(27)
    a=CFD.remember(UInt8[1])
    Random.seed!(27)
    b=CFD.remember(UInt8[2])
    @test a!=b
end

@testset "Native SU2 case and Julia driver" begin
    data=example()
    data["domain"]="external"
    data["size"]=.42
    data["solver"]="unknown"
    gas=Dict{String,Any}("compressible"=>true,"mach"=>0.7,"temperature"=>288.15,
        "pressure"=>101325.,"alpha"=>4.25,"beta"=>0.,"nu"=>1.46e-5,"iterations"=>6)
    data["flow"]=gas
    @test occursin("SU2",post("mesh-plan",data;expected=422)["error"])
    data["solver"]="SU2"
    data["symmetry"]=true
    bad=merge(data,Dict("flow"=>merge(gas,Dict("beta"=>-1e-10))))
    @test occursin("sideslip",post("mesh-plan",bad;expected=422)["error"])
    hasbinary=isfile(SU2.cache()) || haskey(ENV,"FUSELATOR_SU2_CFD") || haskey(ENV,"SU2_RUN")
    for half in (true,false)
        data["symmetry"]=half
        if !half
            data["flow"]=Dict("speed"=>25.,"rho"=>1.2,"nu"=>1.5e-5,"iterations"=>6.,"alpha"=>-3.,"beta"=>2.)
        end
        out=post("mesh",data)
        @test out["solver"]=="SU2"
        @test only(last(p) for p in CFD.cases if first(p)==out["caseId"])==out["casefile"]
        archive=ZipFile.Reader(IOBuffer(out["casefile"]))
        files=try
            Dict(f.name=>read(f,String) for f in archive.files)
        finally
            close(archive)
        end
        @test Set(keys(files))==Set((SU2.inputs...,SU2.scripts...))
        cfg=files["case.cfg"]
        c=TOML.parse(files["case.toml"])
        @test c["solver"]=="SU2" && c["mesh"]==out["quality"]
        @test cfg==SU2.config(c)
        @test occursin("KIND_TURB_MODEL= SST",cfg)
        @test occursin("MARKER_HEATFLUX= ( body, 0.0 )",cfg)
        @test occursin("MARKER_SYM",cfg)==half
        @test occursin("MARKER_TAG= symmetry",files["fuselage.su2"])==half
        @test occursin("MARKER_FAR",cfg)
        @test occursin(half ? "SOLVER= RANS" : "SOLVER= INC_RANS",cfg)
        @test occursin(half ? "AOA= 4.25" : "INC_VELOCITY_INIT= ( ",cfg)
        mesh=SU2.geometry(IOBuffer(files["fuselage.su2"]),c["mesh"])
        @test size(mesh.xyz)==(3,c["mesh"]["nodes"])
        @test length(mesh.tet)==4out["cells"]
        @test length(mesh.wall)==3out["triangles"]
        @test minimum(mesh.tet)==0 && maximum(mesh.tet)==size(mesh.xyz,2)-1
        @test half==(minimum(mesh.xyz[2,:])==0)
        @test_throws ErrorException SU2.geometry(IOBuffer(replace(files["fuselage.su2"],"NDIME= 3"=>"NDIME= 2")),c["mesh"])
        if hasbinary
            # No network access is required by the test suite. Exercise the
            # real executable once the user has installed or selected it.
            job=CFD.start(out["caseId"])
            state()=CFD.api("status",job)["state"]
            @test timedwait(()->state()!="running",90.)==:ok
            @test state()=="complete"
            result=CFD.api("result",job)
            @test result["summary"]["solver"]=="SU2"
            @test result["summary"]["symmetry"]==half
            @test result["summary"]["iterations"]==6
            @test length(result["history"])==4*6*(half ? 7 : 6)
            @test length(result["U"])==12out["cells"]
            @test length(result["cp"])==4out["triangles"]
            @test all(isfinite,reinterpret(Float32,result["cp"]))
            @test haskey(result,"T")==half
            @test !half || result["summary"]["force"][2]==0
            saved=CFD.api("download",job)["file"]
            @test CFD.open_results(saved)==result
        end
    end
end

@testset "SU2 vertex fields, coefficients and matching" begin
    # Deliberately shuffled rows test PointID alignment independent of file order.
    grid=(xyz=Float64[0 1 0 0;0 0 1 0;0 0 0 1],tet=UInt32[0,1,2,3],wall=UInt32[0,1,2])
    c=Dict("flow"=>Dict("rho"=>2.,"speed"=>3.,"iterations"=>1.),"mesh"=>Dict("patches"=>Dict("body"=>1)))
    row="""PointID,x,y,z,Velocity_x,Velocity_y,Velocity_z,Pressure,Pressure_Coefficient,Density,Turb_Kin_Energy,Omega,Eddy_Viscosity
    2,0,1,0,0,0,0,18,2,2,2,10,0.2
    0,0,0,0,0,0,0,0,0,2,2,10,0.2
    1,1,0,0,0,0,0,9,1,2,2,10,0.2
    3,0,0,1,4,8,12,45,5,2,2,10,0.2
    """
    fields=SU2.fields(IOBuffer(row),grid,c)
    @test fields["cp"]==[1]
    @test fields["U"]==[1,2,3]
    @test fields["p"]==[9]
    @test fields["nut"]==[0.1f0]
    @test_throws ErrorException SU2.fields(IOBuffer(replace(row,"2,0,1,0"=>"2,0,2,0")),grid,c)
    @test_throws ErrorException SU2.fields(IOBuffer(replace(row,"3,0,0,1"=>"2,0,0,1")),grid,c)
    hist="""Inner_Iter,rms[U],rms[V],rms[W],rms[P],rms[k],rms[w],CD,CL,CSF,CFx,CFy,CFz,RefForce
    0,-3,-5,-4,-1,-5,-4,2,3,1,2,1,3,9
    """
    h=SU2.history(IOBuffer(hist),c)
    @test h.peak≈0.1
    @test h.force==[18,9,27]
    @test h.residuals[1]≈1e-3
    c["mesh"]["patches"]["symmetry"]=1
    @test SU2.history(IOBuffer(hist),c).force==[36,0,54]
    @test_throws ErrorException SU2.history(IOBuffer(replace(hist,"0,-3"=>"0,NaN")),c)
end
