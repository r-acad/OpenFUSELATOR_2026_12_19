module MeshResources

const GiB = 1024^3
const KiB = 1024

# Use a worker per pair of logical CPUs on larger SMT machines. Keep Julia's
# server thread independent from the mesher and the XCALibre worker process.
function workers(logical=Sys.CPU_THREADS)
    default = logical > 4 ? cld(logical,2) : max(1,logical-1)
    requested = tryparse(Int,get(ENV,"FUSELATOR_THREADS",""))
    clamp(something(requested,default),1,max(1,logical))
end
cell_workers(cells) = min(workers(),max(1,ceil(Int,cells/75000)))

function resources(;free=Sys.free_memory(),total=Sys.total_memory(),disk=Sys.diskstat(tempdir()).available)
    # Keep headroom for the OS, other apps, the browser and allocator overhead.
    ram = floor(Int,0.65*min(total,free))
    scratch = floor(Int,0.7*disk)
    (;ram,scratch,free=Int(free),total=Int(total),disk=Int(disk),threads=workers())
end

# Classic ZIP uses unsigned 32-bit file sizes and archive offsets. Budget
# space for the compressed input as well as decoded fields, geometry and copies.
zip_limit(r) = min(Int(typemax(UInt32)),r.ram÷10)
function footprint(cells,faces,solve)
    # Conservative planning allowances, not a prediction of resident memory.
    # Includes Gmsh, connectivity checks, XCALibre operators, and text I/O.
    ram = (solve ? 8KiB : 2KiB)*Float64(cells) + 2KiB*Float64(faces)
    disk = (solve ? 1024 : 160)*Float64(cells) + 256*Float64(faces)
    (;ram,disk)
end

function check(size,r;estimate=false)
    reason = size.ram>r.ram ? "RAM" : size.disk>r.scratch ? "temporary disk space" : ""
    isempty(reason) && return ""
    amount,budget = reason=="RAM" ? (size.ram,r.ram) : (size.disk,r.scratch)
    showgb(n) = isfinite(n) ? string(round(n/GiB;sigdigits=3))*" GiB" : "more than available"
    text = "Estimated $reason requirement ($(showgb(amount))) exceeds the current $(showgb(budget)) budget. Use a larger element size or free resources."
    estimate && return text
    throw(ArgumentError(text))
end

function target(data)
    h = get(data,"size",nothing)
    h isa Real && !(h isa Bool) && isfinite(h) && h>0 ||
        throw(ArgumentError("Target wall element size must be a positive, finite distance in metres."))
    Float64(h)
end

function estimate(area,len,h,hull,bounds,wake)
    # Approximate equilateral wall triangles and a graded shell of tetrahedra.
    # Uniform refinement of the aft wake adds a volume term proportional to h^-3.
    faces = max(1.,ceil(2.6area/h^2))
    cells = 0.
    if !isnothing(bounds)
        dx,dy,dz = bounds[4:6] .- bounds[1:3]
        far = max(h,len/5,max(dx,dy,dz)/20)
        cells = 8faces + 12*(dx*dy*dz)/far^3
        if wake
            aft = min(0.85len,bounds[4]-hull[1]-0.9len)
            wy = min(dy,hull[5]-hull[2]+2h)
            wz = min(dz,hull[6]-hull[3]+2h)
            cells += 6max(0.,aft)*wy*wz/min(far,1.5h)^3
        end
        cells = ceil(cells)
    end
    cells,faces
end

function plan(area,len,h,hull,bounds,wake,solve,r=resources())
    counts(t) = estimate(area,len,t,hull,bounds,wake)
    usage = report(counts(h)...,solve,r)
    if !isnothing(bounds)
        # Find the finest target in the current planning budget. The actual
        # mesh is still checked after generation and again at solver launch.
        function feasible(t)
            size=footprint(counts(t)...,solve)
            size.ram<=r.ram && size.disk<=r.scratch
        end
        lo,hi=0.,len
        if feasible(hi)
            for _ in 1:40
                mid=(lo+hi)/2
                if feasible(mid)
                    hi=mid
                else
                    lo=mid
                end
            end
            usage["finest"]=round(hi,RoundUp;sigdigits=2)
        end
    end
    if !isempty(usage["warning"]) && h<len
        # Give an actionable size with 20% slack when an estimate exceeds
        # capacity. This is a suggestion only. Never change the entered target.
        function fits(t)
            size=footprint(counts(t)...,solve)
            size.ram<=0.8r.ram && size.disk<=0.8r.scratch
        end
        lo,hi = h,len
        if fits(hi)
            for _ in 1:32
                mid = (lo+hi)/2
                if fits(mid)
                    hi=mid
                else
                    lo=mid
                end
            end
            usage["suggested"] = round(hi,RoundUp;sigdigits=2)
        end
    end
    usage
end

function report(cells,faces,solve,r=resources())
    size = footprint(cells,faces,solve)
    warning = check(size,r;estimate=true)
    # Avoid converting impossible inputs (including underflow of h^3) to Int.
    count(v) = isfinite(v) && 0<=v<typemax(Int) ? Int(ceil(v)) : nothing
    Dict{String,Any}("triangles"=>count(faces),"cells"=>count(cells),
        "bytes"=>count(size.ram),"diskBytes"=>count(size.disk),
        "ram"=>r.ram,"scratch"=>r.scratch,"available"=>r.free,"total"=>r.total,
        "workers"=>r.threads,"solverThreads"=>solve ? cell_workers(something(count(cells),typemax(Int))) : 0,
        "warning"=>warning)
end

end
