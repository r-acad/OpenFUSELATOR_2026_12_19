@testset "Launcher readiness and solver environment" begin
    pf=Preflight
    mktempdir() do root
        @test_throws ErrorException pf.check_project(root)
        file=joinpath(root,"runner")
        touch(file)
        @test_throws ErrorException pf.check_files(root,["runner"])
        write(file,"included")
        @test isnothing(pf.check_files(root,["runner"]))
        withenv("XCALIBRE_PATH"=>root) do
            @test_throws ArgumentError CFD.xcalibre_environment()
            mkpath(joinpath(root,"src"))
            touch(joinpath(root,"src","XCALibre.jl"))
            touch(joinpath(root,"Project.toml"))
            config=CFD.xcalibre_environment()
            @test config.source==root
            @test startswith(basename(config.env),"fuselator-cfd-checkout-")
            setup=CFD.xcalibre_command(root,1;setup=true)
            solve=CFD.xcalibre_command(root,2)
            @test last(setup.exec)=="--setup" && !("--setup" in solve.exec)
            @test last(solve.exec)==joinpath(root,"run.jl")
            for cmd in (setup,solve)
                @test "FUSELATOR_CFD_ENV="*config.env in cmd.env
                @test "XCALIBRE_PATH="*root in cmd.env
            end
        end
        withenv("FUSELATOR_SU2_CFD"=>joinpath(root,"missing")) do
            @test_throws ArgumentError Loft.SU2.binary()
        end
    end

    banner="SU2 v8.6.0 \"Harrier\""
    @test pf.check_help(banner,"8.6.0";threaded=false)==v"8.6.0"
    @test pf.check_help(banner*" --threads","8.6.0";threaded=true)==v"8.6.0"
    @test_throws ErrorException pf.check_help("unrelated program","8.6.0")
    @test_throws ErrorException pf.check_help("SU2 v7.5.1","8.6.0";threaded=false)
    @test_throws ErrorException pf.check_help(banner,"8.6.0";threaded=true)
    # Check every component even when the first one fails. No network is needed here.
    seen=Symbol[]
    mktemp() do _,log
        redirect_stderr(log) do
            @test !pf.check_solvers(:su2,:xc;native=x->(push!(seen,x);error("missing native solver")),
                julia=x->(push!(seen,x);error("missing Julia solver")))
        end
        seekstart(log)
        detail=read(log,String)
        @test occursin("FUSELATOR_SU2_CFD",detail) && occursin("XCALIBRE_PATH",detail)
        @test seen==[:su2,:xc]
    end
    @test pf.check_solvers(:su2,:xc;native=identity,julia=identity)
    @test_throws InterruptException pf.check_solvers(:su2,:xc;native=x->throw(InterruptException()),julia=identity)
    @test pf.check_kernel(Loft)
end
