module CFD

using Random, TOML, SHA
using ..Loft: MeshResources, case_entry, SU2
import ZipFile
include("Optimization.jl")

const scripts = ("run.jl","solve.jl","report.template","README.md")
const inputs = ("case.toml","fuselage.unv")
const cases = Pair{String,Vector{UInt8}}[]
const guard = ReentrantLock()

# Case and job IDs must remain unique even if a caller resets Julia's
# task-local random stream between otherwise independent requests.
new_id() = randstring(RandomDevice(),32)

# Only the server can mint a runnable case. Results opened by a user go through
# read_results and never enter this queue or the Julia package environment.
function remember(bytes)
    lock(guard) do
        id = new_id()
        push!(cases,id=>bytes)
        cache = MeshResources.resources().ram÷16
        while length(cases)>3 || (length(cases)>1 && sum(p->length(last(p)),cases)>cache)
            popfirst!(cases)
        end
        id
    end
end

mutable struct Job
    id::String
    solver::String
    folder::String
    started::Float64
    process::Base.Process
    state::String
    elapsed::Int
    threads::Int
end
const jobs = Job[]
reject(s) = throw(ArgumentError(s))
function findjob(id)
    i = findfirst(j->j.id==id,jobs)
    isnothing(i) && reject("CFD run expired. Open a saved results ZIP or generate a new mesh.")
    jobs[i]
end
function launch(bytes)
    folder = mktempdir()
    archive = ZipFile.Reader(IOBuffer(bytes))
    local threads,solver
    try
        extract(name) = read(only(f for f in archive.files if f.name==name))
        config = String(extract("case.toml"))
        case = TOML.parse(config)
        solver = get(case,"solver","XCALibre")
        info = case["mesh"]
        counts = MeshResources.footprint(info["cells"],info["patches"]["body"],true)
        MeshResources.check(counts,MeshResources.resources())
        threads = MeshResources.cell_workers(info["cells"])
        for name in (solver=="SU2" ? SU2.inputs : inputs)
            write(joinpath(folder,name),name=="case.toml" ? config : extract(name))
        end
    finally
        close(archive)
    end
    for name in (solver=="SU2" ? SU2.scripts : scripts)
        cp(joinpath(@__DIR__,lowercase(solver),name),joinpath(folder,name))
    end
    if solver=="SU2"
        Sys.isapple() && (threads=1)
        # Track the actual process so Cancel stops computation immediately.
        proc=SU2.launch(folder,threads)
    else
        proc=launch_xcalibre(folder,threads)
    end
    Job(new_id(),solver,folder,time(),proc,"running",0,threads)
end

function xcalibre_environment()
    override=get(ENV,"XCALIBRE_PATH","")
    localdir=abspath(isempty(override) ? joinpath(@__DIR__,"..","XCALibre.jl-main") : override)
    localpkg=isfile(joinpath(localdir,"src","XCALibre.jl")) && isfile(joinpath(localdir,"Project.toml"))
    !localpkg && !isempty(override) && reject("XCALIBRE_PATH must point to a checkout containing Project.toml and src/XCALibre.jl. Correct it or unset it to use automatic installation.")
    # Reuse precompilation between runs without adding solver deps to Fuselator.
    key = localpkg ? "checkout-"*bytes2hex(sha1(localdir))[1:12] : "0.7.0"
    env = joinpath(first(DEPOT_PATH),"environments","fuselator-cfd-"*key)
    (;env,source=localpkg ? localdir : "")
end

# Setup must exercise the same runner, package source and depot as a real case.
function xcalibre_command(folder,threads; setup=false, config=xcalibre_environment())
    file=joinpath(folder,"run.jl")
    flags=setup ? ["--setup"] : String[]
    addenv(`$(Base.julia_cmd()) --threads=$threads --startup-file=no --color=no $file $flags`,
        "OPENBLAS_NUM_THREADS"=>"1", "JULIA_NUM_PRECOMPILE_TASKS"=>"3",
        "JULIA_LOAD_PATH"=>(Sys.iswindows() ? "@;@stdlib" : "@:@stdlib"),
        "XCALIBRE_PATH"=>config.source, "FUSELATOR_CFD_ENV"=>config.env)
end

function launch_xcalibre(folder,threads)
    cmd=xcalibre_command(folder,threads)
    open(joinpath(folder,"solver.log"),"w") do log
        run(pipeline(cmd,stdout=log,stderr=log);wait=false)
    end
end

function start(id)
    lock(guard) do
        Optimization.active() && reject("Finish or cancel the current optimization first.")
        any(j->j.state in ("running","cancelling"),jobs) && reject("A CFD run is already active. Wait for it or cancel it first.")
        i = findfirst(p->first(p)==id,cases)
        isnothing(i) && reject("CFD mesh expired. Generate the mesh again.")
        job = launch(last(cases[i]))
        push!(jobs,job)
        if length(jobs)>3
            old = popfirst!(jobs)
            rm(old.folder;recursive=true,force=true)
        end
        @async begin
            wait(job.process)
            lock(guard) do
                job.elapsed = round(Int,time()-job.started)
                files=job.solver=="SU2" ? SU2.outputs : ("results/results.toml",)
                ready=success(job.process) && all(f->filesize(joinpath(job.folder,f))>0,files)
                job.state = job.state=="cancelling" ? "cancelled" :
                    ready ? "complete" : "failed"
            end
        end
        Dict("id"=>job.id)
    end
end

function phase(job)
    job.state=="complete" && return "Solved"
    job.state=="cancelled" && return "Cancelled"
    job.state=="cancelling" && return "Stopping "*job.solver
    job.solver=="SU2" && job.state=="running" && return SU2.progress(job.folder)
    log = open(joinpath(job.folder,"solver.log")) do io
        seek(io,max(0,filesize(io)-16384))
        read(io,String)
    end
    if job.state=="failed"
        job.solver=="SU2" && return SU2.failure(log)
        reason = match(r"ERROR:[^\r\n]*",log)
        return isnothing(reason) ? "XCALibre stopped unexpectedly. Check the solver log." : first(reason.match,240)
    end
    occursin("Finished.",log) && return "Writing CFD results"
    progress = collect(eachmatch(r"(\d+)%",log))
    isempty(progress) || return "Solving · "*last(progress).match*" of iteration limit"
    occursin("Steady compressible",log) && return "Solving compressible flow"
    occursin("Steady incompressible",log) && return "Solving steady flow"
    occursin("verified all",log) && return "Compiling flow equations"
    occursin("Loading XCALibre",log) && return "Loading XCALibre and checking the mesh"
    "Preparing Julia packages"
end

function download(job)
    buf = IOBuffer()
    writer = ZipFile.Writer(buf)
    try
        function add(name)
            path = joinpath(job.folder,name)
            filesize(path)<=typemax(UInt32) || reject("Result file exceeds the ZIP32 format.")
            entry = case_entry(writer,name)
            open(path) do input
                block = Vector{UInt8}(undef,min(filesize(path),4*1024^2))
                while !eof(input)
                    n = readbytes!(input,block)
                    write(entry,view(block,1:n))
                end
            end
        end
        if job.solver=="SU2"
            foreach(add,(SU2.inputs...,SU2.scripts...,SU2.outputs...,"solver.log"))
        else
            foreach(add,(inputs...,scripts...,"solver.log"))
            for file in readdir(joinpath(job.folder,"results"))
                endswith(file,".vtu") || file in ("report.html","results.toml","wall.csv","residuals.csv") || continue
                add("results/"*file)
            end
        end
    finally
        close(writer)
    end
    take!(buf)
end

function api(op,data)
    op=="opt-clearance" && return Optimization.inspect_payload(data)
    if op=="optimize"
        return lock(guard) do
            any(j->j.state in ("running","cancelling"),jobs) && reject("Finish or cancel the current CFD solve first.")
            Optimization.start(data)
        end
    end
    id = get(data,"id",nothing)
    id isa String || reject("Expected a CFD case ID.")
    op=="start" && return start(id)
    op=="opt-replay" && return Optimization.live_replay(id)
    lock(guard) do
        op in ("opt-status","opt-cancel","opt-download") && return Optimization.api(op,id)
        job = findjob(id)
        if op=="cancel" && job.state=="running"
            job.state = "cancelling"
            process_running(job.process) && kill(job.process,Base.SIGKILL)
        end
        if op in ("status","cancel")
            seconds = job.state in ("running","cancelling") ? round(Int,time()-job.started) : job.elapsed
            return Dict("state"=>job.state,"solver"=>job.solver,"elapsed"=>seconds,"phase"=>phase(job),"threads"=>job.threads)
        end
        op=="log" && return Dict("file"=>read(joinpath(job.folder,"solver.log")))
        job.state=="complete" || reject("CFD results are not ready.")
        op=="download" && return Dict("file"=>download(job))
        op=="result" || reject("Unknown CFD action.")
        read_results() do name,limit
            path = joinpath(job.folder,name)
            filesize(path)<=limit || reject("Result file exceeds the current memory budget.")
            read(path)
        end
    end
end

atexit() do
    Optimization.active() && Optimization.cancel(Optimization.live[])
    for job in jobs
        process_running(job.process) && kill(job.process,Base.SIGKILL)
    end
end

include("CFDResults.jl")
end
