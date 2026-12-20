module Loft

using Gmsh
include("MeshResources.jl")

const model = gmsh.model
const occ = model.occ
const mesh = model.mesh
const kernel_lock = ReentrantLock()

struct Control
    x::Float64
    y::Float64
    z::Float64
    r::Float64
    w::Float64
end

struct Design
    points::Vector{Control}
    degree::Int
    sections::Int
end

bodylength(d::Design) = last(d.points).x
origin(::Design) = 0.
include("Profiles.jl")

function number(data, key, lo, hi)
    v = get(data, key, nothing)
    v isa Real && !(v isa Bool) && lo <= v <= hi ||
        throw(ArgumentError("$key must be between $lo and $hi."))
    Float64(v)
end

function design(data)
    raw = get(data, "points", nothing)
    raw isa AbstractVector && 4 <= length(raw) <= 24 ||
        throw(ArgumentError("Use 4 to 24 control points."))
    points = Control[]
    for p in raw
        p isa AbstractDict || throw(ArgumentError("Expected control point coordinates."))
        x = number(p, "x", 0, 40)
        if isempty(points) ? x != 0 : x - last(points).x < 0.049999
            throw(ArgumentError("Start at X = 0 and space points at least 0.05 m apart."))
        end
        push!(points, Control(x, number(p, "y", -5, 5), number(p, "z", -5, 5),
                              number(p, "r", 0.04, 4), number(p, "w", 0.2, 4)))
    end
    last(points).x >= 2 || throw(ArgumentError("The body must be at least 2 m long."))
    degree = number(data, "degree", 2, 3)
    count = number(data, "sections", 9, 49)
    isinteger(degree) && isinteger(count) || throw(ArgumentError("Use whole numbers for degree and sections."))
    Design(points, Int(degree), Int(count))
end

# Open uniform knots. Interpolate center and radius together in homogeneous
# coordinates so all four silhouette guides share a parameter and weights.
function guide(d::Design, t)
    p = d.degree
    spans = length(d.points) - p
    u = t * spans
    i = min(floor(Int, u), spans - 1)
    q = [(a.w*a.x, a.w*a.y, a.w*a.z, a.w*a.r, a.w) for a in d.points[i+1:i+p+1]]
    for k in 1:p, j in p:-1:k
        lo = max(0, i+j-p)
        hi = min(spans, i+j-k+1)
        f = (u - lo) / (hi - lo)
        q[j+1] = (1-f) .* q[j] .+ f .* q[j+1]
    end
    x, y, z, r, w = last(q)
    (x/w, y/w, z/w, r/w)
end

# An exact rational tensor product for native surface editing. The same
# longitudinal basis drives centre and radius. Elevating the four rational
# quarter arcs to cubic keeps the net editable in SolidCraft.
function circular_patch(d::Design)
    tags=Int[]
    weights=Float64[]
    k=2-sqrt(2)
    w=(1+sqrt(2))/3
    for a in d.points
        start=length(tags)+1
        for j in 0:3
            u,v=cospi(j/2),sinpi(j/2)
            for (s,t,b) in ((1.,0.,1.),(1.,k,w),(k,1.,w))
                push!(tags,occ.addPoint(a.x,a.y+a.r*(s*u-t*v),a.z+a.r*(s*v+t*u)))
                push!(weights,a.w*b)
            end
        end
        push!(tags,tags[start])
        push!(weights,a.w)
    end
    p=d.degree
    spans=length(d.points)-p
    side=occ.addBSplineSurface(tags,13,-1,3,p,weights,collect(0:4),collect(0:spans),
        fill(3,5),[p+1;ones(Int,spans-1);p+1])
    closed_skin(side,tags)
end

function loft(d::Design)
    wires = Int[]
    for t in range(0., 1., length=d.sections)
        x, y, z, r = guide(d, t)
        circle = occ.addCircle(x, y, z, r, -1, 0., 2π, [1.,0.,0.], [0.,1.,0.])
        push!(wires, occ.addWire([circle], -1, true))
    end
    solid = only(occ.addThruSections(wires, -1, true, false, 5, "C2", "IsoParametric"))
    occ.synchronize()
    # Gmsh also keeps the original construction wires. Do not mesh or export them.
    unused = [e for e in model.getEntities(1) if isempty(first(model.getAdjacencies(e...)))]
    occ.remove(unused, true)
    occ.synchronize()
    faces = last.(model.getBoundary([solid], false, false))
    side = only(s for s in faces if model.getType(2, s) != "Plane")
    volume = occ.getMass(solid...)
    volume > 0 || throw(ArgumentError("Invalid loft. Check the guide spacing and radii."))
    (;solid, faces, side, volume, area=sum(s -> occ.getMass(2,s), faces))
end

# Sample the actual OCC face to give the viewport smooth normals and isolines.
function sample_skin(body, d; stations=nothing)
    cols, rows = 97, 161
    a, b = model.getParametrizationBounds(2, body.side)
    uv = Float64[]
    vs=collect(range(a[2],b[2],length=rows))
    if !isnothing(stations)
        # A longitudinal design variable changes the interpolation knots.
        # Invert the monotone X(v) once per ring so comparisons stay at
        # the same physical station on all accepted lofts.
        lo=fill(a[2],rows)
        hi=fill(b[2],rows)
        for _=1:38
            coords=model.getValue(2,body.side,vec(permutedims(hcat(fill(a[1],rows),vs))))
            for i=2:rows-1
                coords[3i-2]<stations[i] ? (lo[i]=vs[i]) : (hi[i]=vs[i])
                vs[i]=(lo[i]+hi[i])/2
            end
        end
    end
    for v in vs, u in range(a[1], b[1], length=cols)
        push!(uv, u, v)
    end
    xyz = model.getValue(2, body.side, uv)
    all(diff(xyz[1:3cols:end]) .> 0) || throw(ArgumentError("Loft folds along X. Increase the section count or spread out the controls."))
    # A pointed end is a singular parameter row. Evaluate the limiting
    # normals just inside the skin, and omit that pole from the K scale.
    if d isa Profiles
        uv[2:2:2cols] .= a[2]+1e-5
        uv[end-2cols+2:2:end] .= b[2]-1e-5
    end
    normals = model.getNormal(body.side, uv)
    all(isfinite, normals) || throw(ArgumentError("Degenerate surface. Adjust the controls."))
    (;rows,cols,xyz,normals,uv)
end

function preview(body, d)
    (;rows,cols,xyz,normals,uv)=sample_skin(body,d)
    k1,k2,_,_ = model.getPrincipalCurvatures(body.side,uv)
    gaussian = clamp.(k1 .* k2,-1e12,1e12)
    replace!(gaussian, NaN => 0.)
    magnitudes = sort!(abs.(gaussian[2cols+1:end-2cols]))
    scale = max(0.002,magnitudes[round(Int,0.93length(magnitudes))])
    Dict("cols"=>cols, "rows"=>rows, "positions"=>Float32.(xyz), "normals"=>Float32.(normals),
         "gaussian"=>Float32.(gaussian),"scale"=>scale,
         "volume"=>body.volume, "area"=>body.area, "length"=>bodylength(d),"origin"=>origin(d))
end

function domain_bounds(body, d, box)
    len = bodylength(d)
    bounds = model.getBoundingBox(body.solid...)
    half = max(len,2maximum(abs,bounds[[2,3,5,6]]))
    if isnothing(box)
        return [origin(d)-len, -half, -half, origin(d)+3len, half, half]
    end
    box isa AbstractDict || throw(ArgumentError("Expected external box dimensions."))
    upstream = number(box,"upstream",0.01,100len)
    downstream = number(box,"downstream",0.01,100len)
    y = number(box,"width",0.02,200len)/2
    z = number(box,"height",0.02,200len)/2
    y > maximum(abs,bounds[[2,5]]) + 1e-5 ||
        throw(ArgumentError("Increase domain width to enclose the fuselage in Y."))
    z > maximum(abs,bounds[[3,6]]) + 1e-5 ||
        throw(ArgumentError("Increase domain height to enclose the fuselage in Z."))
    bounds[1]>origin(d)-upstream && bounds[4]<origin(d)+len+downstream ||
        throw(ArgumentError("Increase upstream or downstream clearance to enclose the aircraft."))
    [origin(d)-upstream, -y, -z, origin(d)+len+downstream, y, z]
end

function external_domain(body, bounds, alpha, beta)
    xmin,ymin,zmin,xmax,ymax,zmax = bounds
    half = iszero(ymin)
    # Lateral faces carrying crossflow need the same conditions as the nose
    # and tail of the box. Only faces parallel to the flow can be slip walls.
    lateral(v) = v<0 ? "inlet" : v>0 ? "outlet" : "farfield"
    box = occ.addBox(xmin, ymin, zmin, xmax-xmin, ymax-ymin, zmax-zmin)
    fluid, _ = occ.cut([(3,box)], [body.solid])
    occ.synchronize()
    model.addPhysicalGroup(3, [last(only(fluid))], 5, "fluid")
    groups = Dict(k => Int[] for k in ("body", "inlet", "outlet"))
    (iszero(alpha)||iszero(beta)) && (groups["farfield"]=Int[])
    half && (groups["symmetry"]=Int[])
    for (_, tag) in model.getBoundary(fluid, false, false)
        x, y, z = occ.getCenterOfMass(2, tag)
        name = abs(x-xmin) < 1e-5 ? "inlet" : abs(x-xmax) < 1e-5 ? "outlet" :
               abs(y-ymin)<1e-5 && model.getType(2,tag)=="Plane" ? (half ? "symmetry" : lateral(-beta)) :
               abs(y-ymax)<1e-5 ? lateral(beta) :
               abs(z-zmin)<1e-5 ? lateral(-alpha) : abs(z-zmax)<1e-5 ? lateral(alpha) : "body"
        push!(groups[name], tag)
    end
    for (id, name) in enumerate(patch_names(groups))
        isempty(groups[name]) && error("Could not identify $name boundary")
        model.addPhysicalGroup(2, groups[name], id, name)
    end
    groups
end

function filebytes(ext)
    mktempdir() do dir
        path = joinpath(dir, "fuselage.$ext")
        gmsh.write(path)
        read(path)
    end
end

include("GuideExport.jl")

function stepfile(entities;guides=nothing)
    # The OCC STEP writer declares millimetres. Keep mesh and API values in metres.
    occ.dilate(entities, 0, 0, 0, 1000, 1000, 1000)
    occ.synchronize()
    names=isnothing(guides) ? String[] : guide_edges(guides)
    occ.synchronize()
    step = String(filebytes("step"))
    # The bundled OCCT 7.9 writer can emit an empty schema and reversed header
    # records. Only repair that specific AP214 header, leaving the B-rep intact.
    if occursin("'automotive_design',2000,", step) && occursin("FILE_SCHEMA((''))", step)
        step = replace(step, r"(FILE_NAME\(.*?\);\s*)(FILE_DESCRIPTION\(.*?\);\s*)"s => s"\2\1", count=1)
        step = replace(step, "FILE_SCHEMA((''))" =>
            "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'))", count=1)
    end
    Vector{UInt8}(codeunits(label_guides(step,names)))
end

include("Aft.jl")
include("Wings.jl")
include("su2/SU2.jl")
include("XCALibreMesh.jl")

function generate(body, d, data; stl=false, planning=false, optimization=false)
    kind = get(data, "domain", "")
    kind in ("surface", "external") || throw(ArgumentError("Choose surface or external meshing."))
    external = kind == "external"
    solver=get(data,"solver","XCALibre")
    solver in ("XCALibre","SU2") || throw(ArgumentError("Choose SU2 or XCALibre."))
    # Legacy clients send the shared flow table under xcalibre.
    key=haskey(data,"flow") ? "flow" : "xcalibre"
    settings=haskey(data,key) ? case_settings(data[key]) : nothing
    alpha,beta=isnothing(settings) ? flow_angles(data) : (settings.alpha,settings.beta)
    half=get(data,"symmetry",false)
    half isa Bool || throw(ArgumentError("Expected a boolean for XZ symmetry."))
    half && !external && throw(ArgumentError("XZ symmetry requires an external flow mesh."))
    half && !iszero(beta) &&
        throw(ArgumentError("XZ symmetry requires zero sideslip. Use the full model."))
    half && d isa Design && any(p->!iszero(p.y),d.points) &&
        throw(ArgumentError("XZ symmetry requires a centreline at Y = 0. Use the full model."))
    wake=get(data,"wake",false)===true
    !external && (!isnothing(settings)||wake) && throw(ArgumentError("CFD and wake refinement require an external flow mesh."))
    len = bodylength(d)
    h = MeshResources.target(data)
    bounds = external ? domain_bounds(body,d,get(data,"box",nothing)) : nothing
    hull = model.getBoundingBox(body.solid...)
    if half
        bounds[2]=0.
        hull=Base.setindex(hull,0.,2)
    end
    area = half ? body.area/2 : body.area
    plan = MeshResources.plan(area,len,h,hull,bounds,wake,optimization || !isnothing(settings))
    if get(data,"maxResolution",false)===true && external
        h=get(plan,"finest",nothing)
        isnothing(h) && throw(ArgumentError("Insufficient resources even at the coarsest target."))
        plan=MeshResources.plan(area,len,h,hull,bounds,wake,!isnothing(settings))
    end
    # HXT can parallelize a single volume when bundled with Gmsh. Retain the
    # standard Delaunay path for small meshes and builds without HXT.
    parallel = external && MeshResources.cell_workers(something(plan["cells"],0))>1 &&
        occursin(r"\bHxt\b"i,gmsh.option.getString("General.BuildOptions"))
    plan["parallel"] = parallel
    planning && return plan
    isempty(plan["warning"]) || throw(ArgumentError(plan["warning"]))
    if external
        groups = external_domain(body,bounds,alpha,beta)
        walls = groups["body"]
    else
        walls = body.faces
        model.addPhysicalGroup(2, walls, 1, "body")
    end
    gmsh.option.setNumber("Mesh.MeshSizeExtendFromBoundary", 0)
    gmsh.option.setNumber("Mesh.MeshSizeFromPoints", 0)
    gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", 18)
    # A coarse target must still allow smaller elements around tight curvature.
    gmsh.option.setNumber("Mesh.MeshSizeMin", min(h/3,len/100))
    # Keep distant boundaries coarse for large user-defined domains.
    far = external ? max(h,len/5,maximum(bounds[4:6] .- bounds[1:3])/20) : h
    gmsh.option.setNumber("Mesh.MeshSizeMax",far)
    if external
        # Grade away from the body instead of filling the box at wall resolution.
        field = mesh.field
        dist = field.add("Distance")
        field.setNumbers(dist, "FacesList", walls)
        field.setNumber(dist, "Sampling", max(2,ceil(len/h)*2))
        ramp = field.add("Threshold")
        for (key, value) in (("InField",dist), ("SizeMin",h), ("SizeMax",far),
                             ("DistMin",h), ("DistMax",2.5far))
            field.setNumber(ramp, key, value)
        end
        if wake
            # Extend fine cells past the tail without refining the full box.
            box=field.add("Box")
            for (key,value) in (("XMin",origin(d)+0.9len),("XMax",min(bounds[4],origin(d)+1.75len)),
                                ("YMin",hull[2]-h),("YMax",hull[5]+h),("ZMin",hull[3]-h),("ZMax",hull[6]+h),
                                ("VIn",min(far,1.5h)),("VOut",far),("Thickness",far))
                field.setNumber(box,key,value)
            end
            combined=field.add("Min")
            field.setNumbers(combined,"FieldsList",[ramp,box])
            field.setAsBackgroundMesh(combined)
        else
            field.setAsBackgroundMesh(ramp)
        end
    end
    mesh.setOutwardOrientation(last(only(model.getEntities(3))))
    if parallel
        # Delaunay avoids an expensive Frontal-Delaunay to MeshAdapt retry
        # on fine, strongly curved nose panels. HXT fills the fluid volume.
        original2d = gmsh.option.getNumber("Mesh.Algorithm")
        original3d = gmsh.option.getNumber("Mesh.Algorithm3D")
        try
            gmsh.option.setNumber("Mesh.Algorithm",5)
            gmsh.option.setNumber("Mesh.Algorithm3D",10)
            mesh.generate(3)
        finally
            gmsh.option.setNumber("Mesh.Algorithm",original2d)
            gmsh.option.setNumber("Mesh.Algorithm3D",original3d)
        end
    else
        mesh.generate(external ? 3 : 2)
    end
    stl && return Dict("file"=>filebytes("stl"))
    tags, coords, _ = mesh.getNodes(-1, -1, false, false)
    cells, cellnodes = external ? mesh.getElementsByType(4) : (UInt[], UInt[])
    external && isempty(cells) && error("No fluid elements were generated")
    # Keep the wall compact for smooth shading. The volume uses separate,
    # zero-based connectivity into the full Gmsh node table.
    lookup = Dict(id => i for (i,id) in enumerate(tags))
    if external && half
        # Snap OCC intersection roundoff so a Y=0 field cut meets these
        # triangles exactly, including their common edges with the aircraft.
        for tag in groups["symmetry"], id in first(mesh.getNodes(2,tag,true,false))
            coords[3lookup[id]-1]=0.
        end
    end
    if optimization
        # Retain OCC parameters on the original loft. The optimizer evaluates
        # the same (u,v) on each modified surface, keeping cell connectivity.
        skin=UInt[]
        uv=Float64[]
        seen=Set{UInt}()
        span=Dict{UInt,Vector{Float64}}()
        for side in walls
            model.getType(2,side)=="Plane" && continue
            ids,_,params=mesh.getNodes(2,side,true,true)
            length(params)==2length(ids) || error("Missing loft coordinates.")
            if get(data,"lifting",false)
                # Only the periodic fuselage surface spans both ends. Wing
                # and tail skins are ruled along their second parameter.
                box=model.getBoundingBox(2,side)
                lo,hi=model.getParametrizationBounds(2,side)
                if !(box[1]<=origin(d)+1e-5 && box[4]>=origin(d)+len-1e-5 &&
                     abs(lo[2])<1e-6 && abs(hi[2]-1)<1e-6)
                    tangents=reshape(model.getDerivative(2,side,params),6,:)
                    for (j,id) in enumerate(ids)
                        v=tangents[4:6,j]
                        span[id]=v/sqrt(sum(abs2,v))
                    end
                    continue
                end
            end
            for (j,id) in enumerate(ids)
                id in seen && continue
                push!(seen,id)
                push!(skin,id)
                push!(uv,params[2j-1],params[2j])
            end
        end
        boundary=Dict(group=>reduce(vcat,[last(mesh.getElementsByType(2,t)) for t in groups[group]])
                      for group in patch_names(groups))
        usage=MeshResources.report(length(cells),length(boundary["body"])÷3,true)
        isempty(usage["warning"]) || throw(ArgumentError(usage["warning"]))
        grid=exchange_mesh(coords,cellnodes,boundary,lookup;skin)
        joins=[(j,span[id]) for (j,id) in enumerate(skin) if haskey(span,id)]
        return (;grid,uv,joins,volume=body.volume,bounds)
    end
    compact = Dict{UInt,Int}()
    xyz = Float32[]
    indices = Int[]
    for s in walls
        _, nodes = mesh.getElementsByType(2, s)
        for id in nodes
            index = get!(compact, id) do
                i = 3lookup[id]
                append!(xyz, @view coords[i-2:i])
                length(compact)
            end
            push!(indices, index)
        end
    end
    isempty(indices) && error("No wall triangles were generated")
    usage = MeshResources.report(length(cells),length(indices)÷3,!isnothing(settings))
    usage["parallel"] = parallel
    isempty(usage["warning"]) || throw(ArgumentError(usage["warning"]))
    result = Dict{String,Any}("positions"=>xyz, "indices"=>indices, "nodes"=>length(tags),
        "cells"=>length(cells), "triangles"=>length(indices)÷3, "file"=>filebytes("msh"),"resources"=>usage)
    if external
        result["bounds"] = bounds
        result["alpha"] = alpha
        result["beta"] = beta
        result["vertices"] = collect(reinterpret(UInt8,Float32.(coords)))
        packed_indices(nodes) = collect(reinterpret(UInt8,UInt32[lookup[id]-1 for id in nodes]))
        result["tetrahedra"] = packed_indices(cellnodes)
        boundary=Dict(group=>reduce(vcat,[last(mesh.getElementsByType(2,tag)) for tag in groups[group]])
                      for group in patch_names(groups) if group!="body" || !isnothing(settings))
        for group in patch_names(boundary)
            group=="body" && continue
            result[group] = packed_indices(boundary[group])
        end
        if !isnothing(settings)
            grid=exchange_mesh(coords,cellnodes,boundary,lookup)
            result["casefile"],result["quality"]=solver_case(grid,cells,settings,bounds,len,h,wake,solver)
            result["solver"]=solver
        end
    end
    result
end

"""Read a local STEP assembly as a triangulated reference, with coordinates in metres."""
function import_step(bytes)
    occursin("ISO-10303-21",String(bytes[1:min(end,256)])) || throw(ArgumentError("Expected an ISO 10303-21 STEP file."))
    lock(kernel_lock) do
        Gmsh.initialize(["-v","1","-nopopup"])
        model.add("Reference")
        opts=["Mesh.MeshSizeMin","Mesh.MeshSizeMax","Mesh.MeshSizeFromCurvature","Mesh.MeshSizeFromPoints","Mesh.MeshSizeExtendFromBoundary"]
        saved=gmsh.option.getNumber.(opts)
        try
            mktempdir() do dir
                file=joinpath(dir,"reference.step")
                write(file,bytes)
                occ.importShapes(file,false,"step")
                occ.synchronize()
            end
            isempty(model.getEntities(2)) && throw(ArgumentError("No surfaces in STEP file."))
            box=model.getBoundingBox(-1,-1)
            span=maximum(box[i+3]-box[i] for i in 1:3)
            isfinite(span)&&span>0 || throw(ArgumentError("Invalid STEP bounds."))
            gmsh.option.setNumber.(opts,[span/800,span/75,24,0,0])
            mesh.generate(2)
            tags,coords,_=mesh.getNodes(-1,-1,false,false)
            _,ids=mesh.getElementsByType(2)
            0<length(ids)<=3_000_000 || throw(ArgumentError("Expected 1 to 1,000,000 triangles."))
            # Standalone construction curves have nodes but no faces.
            used=unique(ids)
            rows=Dict(id=>i for (i,id) in enumerate(tags))
            lookup=Dict(id=>i-1 for (i,id) in enumerate(used))
            # OCCT reads STEP using its declared length unit into millimetres.
            xyz=Float32[coords[3rows[id]-j]/1000 for id in used for j in 2:-1:0]
            Dict("positions"=>xyz,"indices"=>[lookup[id] for id in ids])
        finally
            gmsh.option.setNumber.(opts,saved)
            gmsh.clear()
        end
    end
end

function with_model(fn)
    # The Gmsh API has process-wide mutable state, including the current model.
    lock(kernel_lock) do
        Gmsh.initialize(["-v", "1", "-nopopup"])
        gmsh.option.setNumber("General.NumThreads", MeshResources.workers())
        model.add("Fuselator")
        try
            fn()
        finally
            gmsh.clear()
        end
    end
end

function compute(action, data)
    data isa AbstractDict || throw(ArgumentError("Expected a design."))
    d = haskey(data,"crown") ? profiles(data) : design(data)
    with_model() do
        native = action=="solidcraft"
        body = if !native
            loft(d)
        elseif d isa Profiles
            loft(d;smooth_kinks=get(data,"smoothKinks",true)===true)
        else
            circular_patch(d)
        end
        action == "preview" && return preview(body,d)
        if action in ("step","mesh","mesh-plan","stl")
            body=aircraft(body,wing_specs(data))
        end
        native && return (file=stepfile([body.solid]),faces=length(body.faces),length_mm=1000bodylength(d))
        guides=get(data,"guides",action=="step")===true ? d : nothing
        action == "step" && return Dict("file"=>stepfile([body.solid];guides))
        action == "aft-step" && return Dict("file"=>stepfile(aft_surfaces(body,data);guides))
        action in ("mesh","mesh-plan") && return generate(body,d,data;planning=action=="mesh-plan")
        action == "stl" && return generate(body,d,Dict("domain"=>"surface","size"=>max(.06,bodylength(d)/120));stl=true)
        throw(ArgumentError("Unknown operation."))
    end
end
end
