# Offline entry point for an extracted Fuselator case.
if isnothing(Base.find_package("ZipFile"))
    import Pkg
    Pkg.activate(joinpath(first(DEPOT_PATH),"environments","fuselator-su2"))
    isnothing(Base.find_package("ZipFile")) && Pkg.add(Pkg.PackageSpec(name="ZipFile",version="0.10"))
end
include("SU2.jl")
threads=Sys.isapple() ? 1 : Threads.nthreads()
println("Starting SU2 with ",threads," thread(s). See solver.log for progress.")
result=SU2.direct(@__DIR__;threads)
println("Iterations = ",result.iterations,", peak final RMS = ",result.peak)
println("Full aircraft force XYZ in N = ", result.force)
println("Open flow.vtu and surface.vtu in ParaView or zip the case files to open in Fuselator.")
