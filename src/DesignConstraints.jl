# Optimizer coordinates use the editor's local guide axes. Y is the ordinate
# (height in side elevation, half-breadth in plan). The aft base has
# one optional translation, carried on the last crown point.
const Variable=Tuple{String,Int,String}
manual_keys(d)=haskey(d,"maxWidth") && !get(d,"autoWidth",false) ? (guides...,"maxWidth") : guides
base_size(d)=(width=2last(d["width"])["y"],height=last(d["crown"])["y"]-last(d["keel"])["y"])
base_z(d)=(last(d["crown"])["y"]+last(d["keel"])["y"])/2
base_guides(d)=filter(!=("width"),manual_keys(d))
function free_base(d)
    all(base_guides(d)) do k
        pts=d[k]
        motion(last(pts)) in ("vertical","free") &&
            !haskey(last(pts),"piece") && !haskey(pts[end-1],"piece")
    end
end
level(p)=get(p,"continuity",get(p,"locked",false)===true ? 2 : 0)
motion(p)=get(p,"motion","free")
isjet(ax)=ax in ("tanL","tanR","curvL","curvR")
shared(p,ax)=level(p)>=(startswith(ax,"tan") ? 1 : 2)

# Only the driving side of a linked pair is an independent variable.
# G3 can consume curvature itself, and a fixed radius must never be refit.
function free_jet(data,k,i,ax)
    pts=data[k]
    p=pts[i]
    motion(p)=="fixed" && return false
    curvature=startswith(ax,"curv")
    curvature && get(p,"radiusFixed",false)===true && return false
    if i==1
        curvature && ax=="curvR" && k!="keel" || return false
        if k=="crown"
            bottom=data["keel"][1]
            return motion(bottom)!="fixed" && !get(bottom,"radiusFixed",false) && !haskey(bottom,"piece")
        end
        return true
    end
    i==length(pts) && return endswith(ax,"L")
    adapt=get(p,"adapt","both")
    curvature && level(p)==3 && adapt=="both" && return false
    !shared(p,ax) || endswith(ax,adapt=="right" ? "L" : "R")
end

function design_variables(data,selected)
    selected isa AbstractVector && !isempty(selected) || reject("Select at least one design variable.")
    vars=Variable[]
    for v in selected
        v isa AbstractDict || reject("Invalid design point.")
        k=get(v,"guide","")
        k in manual_keys(data) || reject("Choose a manual longitudinal guide.")
        pts=data[k]
        axis=get(v,"axis","y")
        i=isjet(axis) || axis=="baseZ" ? number(v,"point",1,length(pts)) : number(v,"point",2,length(pts)-1)
        isinteger(i) || reject("Invalid design point.")
        i=Int(i)
        mode=motion(pts[i])
        allowed=axis=="baseZ" ? k=="crown" && i==length(pts) && free_base(data) :
            isjet(axis) ? free_jet(data,k,i,axis) : axis=="x" ? mode in ("horizontal","free","previous","next") :
            axis=="y" && mode in ("vertical","free")
        allowed && (i==1 || !haskey(pts[i-1],"piece")) && !haskey(pts[i],"piece") ||
            reject("Point $k P$i cannot vary $axis.")
        # An aligned chain may end on an immutable endpoint or split span.
        if axis=="y"
            for (stride,link) in ((1,"previous"),(-1,"next"))
                j=i+stride
                while checkbounds(Bool,pts,j) && motion(pts[j])==link
                    (j in (1,length(pts)) || haskey(pts[j-1],"piece") || haskey(pts[j],"piece")) &&
                        reject("Point $k P$i is linked to a fixed endpoint or split span.")
                    j+=stride
                end
            end
        end
        (k,i,axis) in vars && reject("Repeated design point.")
        push!(vars,(k,i,axis))
    end
    vars
end

values_at(data,vars)=Float64[ax=="baseZ" ? base_z(data) : data[k][i][ax] for (k,i,ax) in vars]

# Evaluate the actual degree-five/seven Bezier endpoint jets. Curvature
# rate is dκ/ds and accounts for unequal speeds on either side of a join.
function jet(g,i,side)
    n=g.degree
    p(j)=Tuple(g.ctrl_pts[:,1+(i-1)*n+j*side])
    v=(n*side) .* (p(1) .- p(0))
    a=(n*(n-1)) .* (p(2) .- 2 .* p(1) .+ p(0))
    j=(side*n*(n-1)*(n-2)) .* (p(3) .- 3 .* p(2) .+ 3 .* p(1) .- p(0))
    s=sum(abs2,v)
    cross2(w)=v[1]*w[2]-v[2]*w[1]
    (atan(v[2],v[1]),cross2(a)/s^1.5,cross2(j)/s^2-3cross2(a)*sum(v .* a)/s^3)
end

function check_guides(d,pr=Loft.profiles(d))
    curves=(pr.guides...,pr.maxwidth)
    maxgap=0.
    for (k,g) in zip(manual_keys(d),curves)
        pts=d[k]
        for (i,p) in enumerate(pts)
            m=motion(p)
            if m in ("previous","next")
                j=i+(m=="previous" ? -1 : 1)
                checkbounds(Bool,pts,j) && motion(pts[j])!=(m=="previous" ? "next" : "previous") &&
                    p["y"]==pts[j]["y"] || reject("Broken alignment at $k P$i.")
            end
            n=level(p)
            (n==0 || i==length(pts)) && continue
            right=jet(g,i,1)
            if i==1
                if k!="maxWidth" && d["crown"][1]["y"]==d["keel"][1]["y"] && d["width"][1]["y"]==0
                    abs(abs(right[1])-pi/2)<1e-7 || reject("The nose tangent must remain vertical.")
                    n==3 && abs(right[3])>=1e-5 && reject("G3 nose constraint failed at $k.")
                end
                continue
            end
            left=jet(g,i,-1)
            for order=1:n
                gap=abs(left[order]-right[order])
                gap<(order==3 ? 1e-5 : 1e-7) || reject("G$order continuity failed at $k P$i.")
                order==3 && (maxgap=max(maxgap,gap))
            end
            get(p,"radiusFixed",false) && abs(right[2]-p["curvR"])>1e-7 && reject("Fixed radius changed at $k P$i.")
        end
    end
    maxgap
end

# Mirror constrain() in profiles.ts for automatic two-sided G3 joins.
# One-sided and fixed-radius G3 are constructed directly by Loft.profiles.
function refit!(data)
    for (idx,k) in enumerate(manual_keys(data))
        pts=data[k]
        for (indices,link,dir) in ((eachindex(pts),"previous",-1),(reverse(eachindex(pts)),"next",1))
            for i in indices
                motion(pts[i])==link && (pts[i]["y"]=pts[i+dir]["y"])
            end
        end
        auto=[i for i=2:length(pts)-1 if level(pts[i])==3 && get(pts[i],"adapt","both")=="both" && !get(pts[i],"radiusFixed",false)]
        isempty(auto) && continue
        for pass=1:18
            done=true
            for i in auto
                p=pts[i]
                function gap(c)
                    p["curvL"]=p["curvR"]=c
                    pr=Loft.profiles(data)
                    g=idx==4 ? pr.maxwidth : pr.guides[idx]
                    jet(g,i,-1)[3]-jet(g,i,1)[3]
                end
                c=p["curvR"]
                f=gap(c)
                abs(f)<1e-7 && continue
                done=false
                h=1e-5*(1+abs(c))
                slope=(gap(min(100.,c+h))-gap(max(-100.,c-h)))/(min(100.,c+h)-max(-100.,c-h))
                p["curvL"]=p["curvR"]=c
                abs(slope)>1e-12 || continue
                step=clamp(-f/slope,-100-c,100-c)
                for j=0:9
                    abs(gap(c+step*0.5^j))<abs(f) && break
                    p["curvL"]=p["curvR"]=c
                end
            end
            done && break
        end
    end
    check_guides(data)
    data
end

function positioned(data,vars,values)
    candidate=deepcopy(data)
    for ((k,i,axis),v) in zip(vars,values)
        if axis=="baseZ"
            dz=v-base_z(data)
            for guide in base_guides(data)
                last(candidate[guide])["y"]+=dz
            end
            continue
        end
        p=candidate[k][i]
        p[axis]=v
        isjet(axis) || continue
        if i==1 && k!="maxWidth"
            v<=0 || reject("The upper nose curvature must be nonpositive.")
            p["curvL"]=p["curvR"]=v
            if k=="crown"
                q=candidate["keel"][1]
                q["curvL"]=q["curvR"]=-v
            end
        elseif shared(p,axis)
            prefix=startswith(axis,"tan") ? "tan" : "curv"
            p[prefix*"L"]=p[prefix*"R"]=v
        end
    end
    refit!(candidate)
    before,after=base_size(data),base_size(candidate)
    after.width==before.width && abs(after.height-before.height)<1e-12 || reject("Base width or height changed.")
    candidate
end
adjusted(data,vars,step)=positioned(data,vars,values_at(data,vars).+step)

function payload_spheres(spec)
    raw=get(spec,"spheres",Any[])
    raw isa AbstractVector && length(raw)<=256 || reject("Expected up to 256 payload spheres.")
    map(raw) do s
        s isa AbstractDict || reject("Invalid payload sphere.")
        symmetric=get(s,"symmetric",false)
        symmetric isa Bool || reject("Invalid sphere symmetry.")
        (;x=number(s,"x",-50,250),y=number(s,"y",-20,20),z=number(s,"z",-20,20),r=number(s,"r",.001,20),symmetric)
    end
end

# A ball is contained iff its centre is inside the closed fuselage and the
# closest boundary (including flat caps) is at least one radius away.
function clearances(body,spheres)
    gaps=Float64[]
    for s in spheres
        # A pair has one identifier and one worst-case signed clearance.
        ys=s.symmetric && s.y!=0 ? (s.y,-s.y) : (s.y,)
        margin=minimum(ys) do y
            centre=[s.x,y,s.z]
            inside=Loft.model.isInside(body.solid...,centre)==1
            tag=Loft.occ.addPoint(centre...)
            gap=minimum(first(Loft.occ.getDistance(0,tag,2,face)) for face in body.faces)
            isfinite(gap) && gap>=0 || reject("Cannot determine payload clearance.")
            (inside ? gap : -gap)-s.r
        end
        push!(gaps,margin)
    end
    gaps
end
function require_clearance(gaps,limits=nothing)
    isempty(gaps) && return
    gap,i=findmin(gaps)
    gap>=0 || reject("Payload sphere $i violates the skin by $(round(-1000gap;digits=3)) mm.")
    isnothing(limits) && return
    gap>=limits.lo || reject("Payload sphere $i has only $(round(1000gap;digits=3)) mm clearance. The minimum is $(1000limits.lo) mm.")
    gap,i=findmax(gaps)
    gap<=limits.hi || reject("Payload sphere $i has $(round(1000gap;digits=3)) mm clearance. The maximum is $(1000limits.hi) mm.")
end
function inspect_payload(data)
    spec=get(data,"optimization",nothing)
    spec isa AbstractDict || reject("Missing payload settings.")
    spheres=payload_spheres(spec)
    limit=tailstrike(spec)
    profile=Loft.profiles(data)
    check_guides(data,profile)
    gaps,tail=Loft.with_model() do
        body=Loft.loft(profile)
        clearances(body,spheres),tail_gaps(body,limit)
    end
    Dict("gaps"=>gaps,"tailGaps"=>tail,"base"=>base_size(data))
end

# Diagonally scaled least-squares projection onto intersecting half-spaces.
# Dykstra corrections retain active constraints as other ones are projected.
# The linearization only proposes a step. OCC checks the actual trial again.
function payload_move(dc,dv,dl,dg,offset,spec,current,minvol,cl,data)
    # Work in scaled coordinates so degrees, inverse metres and metres
    # have comparable steps. Each family also has its own travel budget.
    units=[startswith(ax,"tan") ? spec.angle.step/spec.step :
        startswith(ax,"curv") ? spec.curvature.step/spec.step :
        ax=="x" ? spec.xscale : ax=="baseZ" ? spec.baseScale : 1. for (_,_,ax) in spec.variables]
    slope=dc .* units
    norm(slope,Inf)>1e-14 || return zero(dc)
    lo=max.(-spec.step,-spec.travel .- offset./units)
    hi=min.(spec.step,spec.travel .- offset./units)
    for (j,(k,i,ax)) in enumerate(spec.variables)
        isjet(ax) || continue
        angle=startswith(ax,"tan")
        travel=(angle ? spec.angle : spec.curvature).travel
        limit=angle ? 90. : 100.
        cap=i==1 && k!="maxWidth" ? 0. : limit
        v=data[k][i][ax]
        lo[j]=max(-spec.step,(-travel-offset[j])/units[j],(-limit-v)/units[j])
        hi[j]=min(spec.step,(travel-offset[j])/units[j],(cap-v)/units[j])
    end
    planes=Tuple{Vector{Float64},Float64}[]
    function plane(v,bound)
        a=v .* units
        h=norm(a)
        h>1e-13 && push!(planes,(a/h,bound/h))
    end
    volume=current["volume"]
    plane(dv,minvol-volume+min(.0002volume,.01spec.step*norm(dv.*units)))
    isnothing(dl) || plane(dl,spec.minLift-cl)
    for (i,gap) in enumerate(vcat(current["gaps"],get(current,"tailGaps",Float64[])))
        # Leave room for nonlinear curvature terms, relaxing near contact.
        if i<=length(spec.spheres) && !isnothing(spec.gapLimits)
            room=spec.gapLimits.hi-gap
            plane(-dg[i,:],-room+min(.003,.12room))
            gap-=spec.gapLimits.lo
        end
        plane(dg[i,:],-gap+min(.003,.12gap))
    end
    for (j,(k,i,axis)) in enumerate(spec.variables)
        axis=="x" || continue
        pts=data[k]
        for side in (-1,1)
            row=zeros(length(dc))
            row[j]=-side
            neighbor=findfirst(==((k,i+side,"x")),spec.variables)
            isnothing(neighbor) || (row[neighbor]=side)
            plane(row,.05-side*(pts[i+side]["x"]-pts[i]["x"]))
        end
    end
    v=-spec.step .* slope ./ norm(slope,Inf)
    box=zero(v)
    corr=zeros(length(planes))
    for _=1:300
        before=copy(v)
        v .+= box
        box .= v .- clamp.(v,lo,hi)
        v .-= box
        for (i,(a,b)) in enumerate(planes)
            v .+= corr[i].*a
            corr[i]=min(0.,dot(a,v)-b)
            v .-= corr[i].*a
        end
        norm(v-before,Inf)<1e-10 && break
    end
    move=clamp.(v,lo,hi).*units
    dot(dc,move)<0 ? move : zero(dc)
end
