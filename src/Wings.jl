# Airfoil coordinates are in the aircraft frame (+X aft, +Z up). Each
# surface has a symmetric closed trailing edge NACA 00xx section.
function wing_specs(data)
    raw=get(data,"wings",nothing)
    isnothing(raw) && return NamedTuple[]
    raw isa AbstractDict || throw(ArgumentError("Expected wing and tail settings."))
    specs=NamedTuple[]
    for name in ("wing","tail","fin")
        haskey(raw,name) || continue
        w=raw[name]
        w isa AbstractDict && get(w,"enabled",false) isa Bool || throw(ArgumentError("Invalid $name settings."))
        get(w,"enabled",false) || continue
        fin=name=="fin"
        push!(specs,(;name,fin,x=number(w,"x",-300,300),z=number(w,"z",-100,100),
            span=number(w,"span",0.1,300),root=number(w,"root",0.05,100),tip=number(w,"tip",0.05,100),
            sweep=number(w,"sweep",-65,75),thick=number(w,"thick",5,30),
            dihedral=fin ? 0. : number(w,"dihedral",-35,45),
            incidence=fin ? 0. : number(w,"incidence",-20,20)))
    end
    specs
end

function airfoil(w,side)
    d=abs(side)*w.span/(w.fin ? 1 : 2)
    c=side==0 ? w.root : w.tip
    x=w.x+d*tand(w.sweep)
    z=w.z+d*tand(w.dihedral)
    function point(t,sign)
        h=sign*5*w.thick/100*(0.2969sqrt(t)-0.126t-0.3516t^2+0.2843t^3-0.1036t^4)
        w.fin && return occ.addPoint(x+c*t,c*h,z+d)
        s,b=sincosd(w.incidence)
        occ.addPoint(x+c*(t*b+h*s),side*d,z+c*(h*b-t*s))
    end
    nose=point(0.,0)
    aft=point(1.,0)
    edge(sign)=[nose;[point(sinpi(i/64)^2,sign) for i in 1:31];aft]
    upper=occ.addSpline(edge(1))
    lower=occ.addSpline(reverse(edge(-1)))
    occ.addWire([upper,lower],-1,true)
end

function aircraft(body,specs)
    isempty(specs) && return body
    solid=body.solid
    for w in specs
        wires=[airfoil(w,j) for j in (w.fin ? (0,1) : (-1,0,1))]
        part=only(occ.addThruSections(wires,-1,true,true))
        joined,_=occ.fuse([solid],[part])
        length(joined)==1 && first(only(joined))==3 ||
            throw(ArgumentError("The $(w.name) must intersect the aircraft. Check the root X and Z."))
        solid=only(joined)
    end
    occ.synchronize()
    # Discard the construction splines and interpolation nodes.
    for dim in (1,0)
        unused=[e for e in model.getEntities(dim) if isempty(first(model.getAdjacencies(e...)))]
        isempty(unused) || occ.remove(unused,true)
        occ.synchronize()
    end
    faces=last.(model.getBoundary([solid],false,false))
    volume=occ.getMass(solid...)
    volume>body.volume || throw(ArgumentError("Wing and tail geometry is invalid or entirely inside the fuselage."))
    (;solid,faces,volume,area=sum(s->occ.getMass(2,s),faces))
end
