# Trim in the loft's native metres, matching web/aft.ts. Scaling before
# fragmentation can change how OCC resolves near-tangent intersections.
function aft_parameters(data)
    part = get(data, "part", "assembly")
    part in ("assembly", "skin", "ramp", "door") || throw(ArgumentError("Unknown aft STEP part."))
    a = get(data, "aft", nothing)
    a isa AbstractDict || throw(ArgumentError("Define the aft cargo door before exporting it."))
    position(d,key) = number(d,key,-1000,1000)
    function hinge(key)
        p = get(a,key,nothing)
        p isa AbstractDict || throw(ArgumentError("Missing $key hinge."))
        (x=position(p,"x"), z=position(p,"z"), angle=deg2rad(number(p,"angle",-180,180)))
    end
    (part=part, x=position(a,"x"), y=position(a,"y"), z=position(a,"z"),
     length=number(a,"l",.05,300), width=number(a,"w",.05,50)+2*number(a,"side",0,20),
     height=number(a,"h",.05,50)+number(a,"top",0,20), split=position(a,"split"),
     pitch=deg2rad(number(a,"tilt",-89,89)), ramp=hinge("ramp"), door=hinge("door"))
end

# Split only the clearance box. Extending the plane across the whole aircraft
# would introduce extra seams in the remaining skin.
function aft_tools(a)
    box = (3,occ.addBox(a.x,a.y-a.width/2,a.z,a.length,a.width,a.height))
    mid = a.x+a.length/2
    dz = abs(tan(a.pitch))*a.length/2
    if a.split-dz >= a.z+a.height || a.split+dz <= a.z
        halves = [box]
    else
        r = hypot(a.length/2,max(abs(a.z-a.split),abs(a.z+a.height-a.split)))+1
        plane = (2,occ.addRectangle(mid-r,a.y-a.width,a.split,2r,2*a.width))
        # A positive angle in the side drawing turns +X towards +Z.
        occ.rotate([plane],mid,a.y,a.split,0,-1,0,a.pitch)
        _, mapping = occ.fragment([box],[plane])
        halves = mapping[1]
        occ.remove(mapping[2],true) # The shared face stays bound to its volumes.
        length(halves)==2 || throw(ArgumentError("Adjust the plane to split the clearance box cleanly."))
    end
    # Each box fragment is convex, so its centroid determines its side.
    labels = map(halves) do half
        x,_,z = occ.getCenterOfMass(half...)
        z < a.split+(x-mid)*tan(a.pitch) ? "ramp" : "door"
    end
    allunique(labels) || throw(ArgumentError("Move the plane away from the edge of the clearance box."))
    halves,labels
end

function aft_surfaces(body, data)
    a = aft_parameters(data)
    tools,labels = aft_tools(a)
    _, mapping = occ.fragment([body.solid], tools)
    occ.synchronize()

    # The combined boundary cancels internal faces. Intersecting face tags
    # with it excludes the walls of the cutter and the separation plane.
    volumes = mapping[1]
    boundary(v) = model.getBoundary(v, true, false)
    skin = boundary(volumes)
    panels = Dict("ramp"=>empty(skin),"door"=>empty(skin))
    for (label,fragments) in zip(labels,mapping[2:end])
        inside = intersect(volumes,fragments)
        isempty(inside) && continue
        panels[label] = intersect(skin,boundary(inside))
    end
    ramp,door = panels["ramp"],panels["door"]
    isempty(ramp) && isempty(door) && throw(ArgumentError("The clearance envelope misses the exterior skin."))
    panels["skin"] = setdiff(skin,ramp,door)
    selected = a.part=="assembly" ? ("skin","ramp","door") : (a.part,)
    for label in selected
        isempty(panels[label]) && throw(ArgumentError("No $label surface remains. Adjust the envelope or separation plane."))
    end

    # Each component needs independent edges for rigid motion. Retain only
    # copies of the requested trimmed faces and discard all construction solids.
    copies = Dict(k=>occ.copy(panels[k]) for k in selected)
    occ.remove(occ.getEntities(3),true)
    for (k,h) in (("ramp",a.ramp),("door",a.door))
        if haskey(copies,k) && !iszero(h.angle)
            occ.rotate(copies[k],h.x,0,h.z,0,-1,0,h.angle)
        end
    end
    occ.synchronize()
    surfaces = model.getEntities(2)
    isempty(model.getEntities(3)) && length(surfaces)==sum(length,values(copies)) ||
        throw(ArgumentError("Could not isolate the selected STEP surfaces. Adjust the cut."))
    surfaces
end
