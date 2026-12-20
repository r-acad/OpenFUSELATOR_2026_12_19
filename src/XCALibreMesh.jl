# XCALibre's UNV3 reader uses file order as the node and element index.
# Gmsh's native tags may have gaps, and body display vertices use a separate
# compact index, so build the exchange mesh from the full volume node table.
using Printf
import ZipFile, TOML

# Body must come first for the wall pressure reader. With both flow angles
# nonzero every outer face is either upstream or downstream.
patch_names(groups) = filter(k->haskey(groups,k),("body","inlet","outlet","farfield","symmetry"))

# ZipFile 0.10 forwards unsafe_write to its deflater, which only specializes
# write(pointer, length). Bridge the two for this entry so Base doesn't fall
# back to allocating a compression buffer per byte on large UNV/VTU files.
struct BlockDeflater{T} <: IO
    stream::T
end
Base.unsafe_write(z::BlockDeflater,p::Ptr{UInt8},n::UInt) = write(z.stream,p,n)
Base.close(z::BlockDeflater) = close(z.stream)
function case_entry(writer,name)
    item = ZipFile.addfile(writer,name;method=ZipFile.Deflate)
    if hasproperty(item,:_zio) && applicable(write,item._zio,Ptr{UInt8}(0),UInt(0))
        item._zio = BlockDeflater(item._zio)
    end
    item
end

function flow_angles(spec)
    alpha=haskey(spec,"alpha") ? number(spec,"alpha",-90,90) : 0.
    beta=haskey(spec,"beta") ? number(spec,"beta",-90,90) : 0.
    max(abs(alpha),abs(beta))<90 || throw(ArgumentError("Flow angles must be strictly between -90° and 90° for forward flow."))
    alpha,beta
end

function case_settings(spec)
    spec isa AbstractDict || throw(ArgumentError("Expected CFD flow settings."))
    nu=number(spec,"nu",1e-9,1.)
    iterations=number(spec,"iterations",1,100000)
    isinteger(iterations) || throw(ArgumentError("Enter a whole number of CFD iterations."))
    alpha,beta=flow_angles(spec)
    if get(spec,"compressible",false)===true
        mach=number(spec,"mach",0.01,0.99)
        temperature=number(spec,"temperature",150,400)
        pressure=number(spec,"pressure",1000,200000)
        speed=mach*sqrt(1.4*287.05*temperature)
        rho=pressure/(287.05*temperature)
        return (;mach,temperature,pressure,speed,rho,nu,alpha,beta,iterations=Int(iterations))
    end
    speed=number(spec,"speed",0.001,100)
    rho=number(spec,"rho",0.001,1000.)
    (;speed,nu,rho,alpha,beta,iterations=Int(iterations))
end

# Signed canonical triangle. A fluid boundary has one owner and an internal
# face has two opposite incidences. Use the owner's outward winding for UNV.
@inline function canonical(a,b,c)
    s=Int8(1)
    if a>b; a,b=b,a; s=-s; end
    if b>c; b,c=c,b; s=-s; end
    if a>b; a,b=b,a; s=-s; end
    (a,b,c),s
end

function check_faces(tets,patches)
    faces=Dict{NTuple{3,Int32},Int8}()
    sizehint!(faces,length(tets)÷2)
    for i in 1:4:length(tets)
        a,b,c,d=tets[i],tets[i+1],tets[i+2],tets[i+3]
        for tri in ((b,c,d),(a,d,c),(a,b,d),(a,c,b))
            key,s=canonical(tri...)
            prev=get(faces,key,Int8(2))
            prev==2 || prev == -s || throw(ArgumentError("Invalid tetrahedron orientation or non-manifold face."))
            faces[key]=prev==2 ? s : Int8(0)
        end
    end
    for name in patch_names(patches)
        tri=patches[name]
        !isempty(tri) && length(tri)%3==0 || throw(ArgumentError("Missing or incomplete $name triangles."))
        for j in 1:3:length(tri)
            key,s=canonical(tri[j],tri[j+1],tri[j+2])
            side=pop!(faces,key,Int8(0))
            side!=0 || throw(ArgumentError("A $name triangle is repeated or has no unique fluid owner."))
            if side!=s
                tri[j+1],tri[j+2]=tri[j+2],tri[j+1]
            end
        end
    end
    all(iszero,values(faces)) || throw(ArgumentError("The fluid mesh has an unassigned boundary face."))
end

function write_unv(io,xyz,tets,patches)
    println(io,"    -1\n  2411")
    for (i,p) in enumerate(eachcol(reshape(xyz,3,:)))
        @printf(io,"%10d%10d%10d%10d\n",i,1,1,1)
        @printf(io,"%25.16E%25.16E%25.16E\n",p[1],p[2],p[3])
    end
    println(io,"    -1\n    -1\n  2412")
    id=0
    for name in patch_names(patches)
        tri=patches[name]
        for i in 1:3:length(tri)
            id+=1
            @printf(io,"%10d        41         1         1         1         3\n%10d%10d%10d\n",id,tri[i],tri[i+1],tri[i+2])
        end
    end
    for i in 1:4:length(tets)
        id+=1
        @printf(io,"%10d       111         1         1         1         4\n%10d%10d%10d%10d\n",id,tets[i],tets[i+1],tets[i+2],tets[i+3])
    end
    println(io,"    -1\n    -1\n  2467")
    first_id=1
    for (group,name) in enumerate(patch_names(patches))
        n=length(patches[name])÷3
        @printf(io,"%10d         0         0         0         0         0         0%10d\n",group,n)
        println(io,name)
        for j in 1:n
            @printf(io,"         8%10d         0         0",first_id+j-1)
            (iseven(j)||j==n) && println(io)
        end
        first_id+=n
    end
    println(io,"    -1")
end

function exchange_mesh(coords,cellnodes,boundary,lookup;skin=nothing)
    used=falses(length(coords)÷3)
    for tag in cellnodes
        used[lookup[tag]]=true
    end
    lut=cumsum(used)
    function compact(ids)
        ns=Int32[]
        sizehint!(ns,length(ids))
        for tag in ids
            row=lookup[tag]
            used[row] || throw(ArgumentError("Patch node outside the volume mesh."))
            push!(ns,Int32(lut[row]))
        end
        ns
    end
    tets=compact(cellnodes)
    patches=Dict(name=>compact(boundary[name]) for name in patch_names(boundary))
    xyz=reshape(coords,3,:)[:,used]
    all(isfinite,xyz) || throw(ArgumentError("Non-finite volume coordinates."))
    check_faces(tets,patches)
    isnothing(skin) ? (;xyz,tets,patches) : (;xyz,tets,patches,skin=compact(skin))
end

function solver_case(grid,cells,settings,bounds,len,h,wake,solver)
    (;xyz,tets,patches)=grid
    q=mesh.getElementQualities(cells,"minSICN")
    volumes=mesh.getElementQualities(cells,"volume")
    minimum(q)>0 && minimum(volumes)>0 || throw(ArgumentError("Degenerate or inverted tetrahedron. Change the mesh size."))
    counts=Dict(name=>length(patches[name])÷3 for name in patch_names(patches))
    report=Dict("nodes"=>size(xyz,2),"cells"=>length(cells),"volume"=>sum(volumes),
        "min_volume"=>minimum(volumes),"min_sicn"=>minimum(q),"patches"=>counts,
        "bounds"=>bounds,"length"=>len,"wall_size"=>h,"wake"=>wake)
    options=Dict("solver"=>solver,"mesh"=>report,"flow"=>Dict(string(k)=>v for (k,v) in pairs(settings)))
    buf=IOBuffer()
    writer=ZipFile.Writer(buf)
    try
        entry(name)=case_entry(writer,name)
        # Both solvers use the same validated volume and boundary ownership.
        io=IOBuffer()
        if solver=="SU2"
            SU2.write_mesh(io,grid,patch_names(patches))
            write(entry("fuselage.su2"),take!(io))
            write(entry("case.cfg"),SU2.config(options))
        else
            write_unv(io,xyz,tets,patches)
            write(entry("fuselage.unv"),take!(io))
        end
        write(entry("case.toml"),sprint(io->TOML.print(io,options;sorted=true)))
        for file in (solver=="SU2" ? SU2.scripts : ("run.jl","solve.jl","report.template","README.md"))
            write(entry(file),read(joinpath(@__DIR__,lowercase(solver),file)))
        end
    finally
        close(writer)
    end
    take!(buf),report
end
