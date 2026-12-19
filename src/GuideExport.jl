# Add independent construction edges only to CAD STEP exports. The CFD
# domain and the SolidCraft solid never contain the construction geometry.
function label_guides(step,names)
    isempty(names) && return step
    # Gmsh omits entity names when writing AP214. Label only the standalone
    # wireframe sets, in insertion order, never edges bounding a face.
    set = r"GEOMETRIC_CURVE_SET\('',\(#\d+\)\);"
    count(set,step)==length(names) || return step
    i=0
    step=replace(step,set => s->replace(s,"''"=>"'"*names[i+=1]*"'"))
    product = r"PRODUCT\('Open CASCADE STEP translator [^']+',\s*'Open CASCADE STEP translator [^']+'"
    labels=["Fuselator","Fuselage",names...]
    if count(product,step)==length(labels)
        i=0
        step=replace(step,product => _->begin
            name=labels[i+=1]
            "PRODUCT('$name','$name'"
        end)
    end
    step
end

function guide_edge(points,degree,weights,knots,mult)
    tags=[occ.addPoint((1000 .* p)...) for p in points]
    edge=occ.addBSpline(tags,-1,degree,weights,knots,mult)
    occ.remove([(0,p) for p in tags])
    edge
end

function guide_edges(d::Profiles)
    names=String[]
    function projected(name,g,axis,sign=1)
        local knots=unique(g.knots)
        local mult=[count(==(k),g.knots) for k in knots]
        pts=[axis==2 ? (x,sign*y,0.) : (x,0.,y) for (x,y) in eachcol(g.ctrl_pts)]
        guide_edge(pts,g.degree,g.weights,knots,mult)
        push!(names,name)
    end
    crown,keel,width=d.guides
    projected("Crown",crown,3)
    projected("Keel",keel,3)
    projected("Half-breadth left",width,2,-1)
    projected("Half-breadth right",width,2)
    # At a periodic cubic knot the three adjacent U poles contribute
    # 1/6, 4/6, 1/6. The V knots, including creases, stay unchanged.
    P,knots,mult=skin_poles(d)
    rail(j)=(P[:,j,:]+4P[:,j+1,:]+P[:,j+2,:])/6
    right=rail(1)
    if isnothing(d.maxwidth)
        center=copy(right);center[2,:].=0
        guide_edge(eachcol(center),3,Float64[],knots,mult)
        push!(names,"Max width")
    else
        projected("Max width",d.maxwidth,3)
    end
    for (name,q) in (("Skin rail left",rail(d.ntheta÷2+1)),("Skin rail right",right))
        guide_edge(eachcol(q),3,Float64[],knots,mult)
        push!(names,name)
    end
    names
end

function guide_edges(d::Design)
    n=length(d.points);p=d.degree
    knots=Float64.(0:n-p)
    mult=[p+1;ones(Int,n-p-1);p+1]
    names=String[]
    for (name,dy,dz) in (("Crown",0,1),("Keel",0,-1),("Skin rail left",-1,0),
                         ("Skin rail right",1,0),("Centreline",0,0))
        pts=[(a.x,a.y+dy*a.r,a.z+dz*a.r) for a in d.points]
        guide_edge(pts,p,[a.w for a in d.points],knots,mult)
        push!(names,name)
    end
    names
end
