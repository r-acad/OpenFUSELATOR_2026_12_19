include("Guides.jl")

struct Profiles
    guides::NTuple{3,NURBSCurve}
    maxwidth::Union{Nothing,NURBSCurve}
    stations::Vector{SectionStation}
    breaks::Vector{Float64}
    nx::Int
    ntheta::Int
    start::Float64
    stop::Float64
    nose_blend::Float64
    seconds::Dict{Int,Matrix{Float64}}
end

function ordered(data, key, min_count, max_count)
    a = get(data, key, nothing)
    a isa AbstractVector && min_count <= length(a) <= max_count &&
        all(p -> p isa AbstractDict, a) || throw(ArgumentError("Expected $min_count to $max_count $key entries."))
    xs = [number(p, "x", -50, 250) for p in a]
    all(diff(xs) .>= 0.049999) || throw(ArgumentError("Keep $key entries at least 0.05 m apart."))
    a
end

function profiles(data)
    breaks = Float64[]
    ends=map(k->ordered(data,k,2,32),("crown","keel","width"))
    for i in (first,last)
        all(g->i(g)["x"]==i(ends[1])["x"],ends) || throw(ArgumentError("Match the X coordinates at each end."))
    end
    top,bottom,half=first.(ends)
    joined=top["y"]==bottom["y"] && half["y"]==0
    nose_k=(abs(number(top,"curvR",-100,100))+abs(number(bottom,"curvR",-100,100)))/2
    function readguide(key)
        anchors=ordered(data, key, 2, 32)
        nodes = map(anchors) do p
            x = number(p, "x", -50, 250)
            y = number(p, "y", key == "width" ? 0 : -20, 20)
            a, b = number(p,"tanL",-90,90), number(p,"tanR",-90,90)
            if key=="maxWidth" && p===first(anchors)
                a=b=0.
            end
            l, r = number(p,"curvL",-100,100), number(p,"curvR",-100,100)
            level=get(p,"continuity",get(p,"locked",false)===true ? 2 : 0)
            level in (0,1,2,3) || throw(ArgumentError("Invalid continuity"))
            side=get(p,"adapt","both")
            side in ("left","right","both") || throw(ArgumentError("Invalid adapting side"))
            level>=1 && (side=="right" ? (b=a) : (a=b))
            level>=2 && (side=="right" ? (r=l) : (l=r))
            if joined && p===first(anchors) && key!="maxWidth"
                a=b=key=="keel" ? -90. : 90.
                l=r=key=="width" ? -abs(r) : key=="keel" ? nose_k : -nose_k
            end
            a != b && push!(breaks,x)
            ControlNode(x,y,a,b,l,r)
        end
        modes=map(anchors) do p
            if joined && p===first(anchors) && key!="maxWidth"
                return get(key=="width" ? half : top,"continuity",2)==3 ? "nose" : "both"
            end
            get(p,"continuity",0)==3 || return "both"
            mode=get(p,"adapt","both")
            mode=="both" && get(p,"radiusFixed",false)===true ? "balanced" : mode
        end
        # Exact Bézier subspans retained up to the two cutting planes.
        pieces=Dict{Int,Vector{Tuple{Float64,Float64}}}()
        for (i,p) in enumerate(anchors)
            haskey(p,"piece") || continue
            q=get(p["piece"],"poles",nothing)
            i<length(nodes) && q isa AbstractVector && length(q)==8 || throw(ArgumentError("Invalid split span."))
            pts=[(number(v,"x",-50,250),number(v,"y",-1000,1000)) for v in q]
            first(pts)==(nodes[i].x,nodes[i].y) && last(pts)==(nodes[i+1].x,nodes[i+1].y) &&
                all(diff(first.(pts)).>=-1e-8) || throw(ArgumentError("Split guide does not match the endpoints."))
            pieces[i]=pts
        end
        build_profile_nurbs(nodes,modes,pieces)
    end
    guides=map(readguide,("crown","keel","width"))
    maxwidth=haskey(data,"maxWidth") && get(data,"autoWidth",false)!==true ? readguide("maxWidth") : nothing
    x0 = maximum(g -> first(g.anchor_x),guides)
    x1 = minimum(g -> last(g.anchor_x),guides)
    x1-x0 >= 1 || throw(ArgumentError("The three guides need at least 1 m of common X range."))
    stations = map(ordered(data,"sections",1,24)) do s
        w = number(s,"nWidth",0.6,6)
        u,l = number(s,"nUpper",0.6,6), number(s,"nLower",0.6,6)
        sym = get(s,"sym",false) === true
        SectionStation(s["x"],w,sym ? w : u,sym ? w : l)
    end
    params = get(data,"params",nothing)
    params isa AbstractDict || throw(ArgumentError("Missing loft parameters."))
    nx, nt = number(params,"nx",24,140), number(params,"ntheta",24,96)
    isinteger(nx) && nt % 4 == 0 || throw(ArgumentError("Use an integer slice count and a multiple of four around the section."))
    seconds=Dict{Int,Matrix{Float64}}()
    for (i,s) in enumerate(data["sections"])
        haskey(s,"seconds") || continue
        v=s["seconds"]
        length(v)==3 && all(t->length(t)==2 && all(x->x isa Real && abs(x)<=1e6,t),v) ||
            throw(ArgumentError("Invalid section interpolation."))
        seconds[i]=[Float64(v[j][k]) for j=1:3,k=1:2]
    end
    blend=haskey(data,"noseBlendLength") ? number(data,"noseBlendLength",.01,300) : (x1-x0)/20
    Profiles(guides,maxwidth,stations,sort!(unique!(breaks)),Int(nx),Int(nt),x0,x1,blend,seconds)
end

bodylength(d::Profiles) = d.stop-d.start
origin(d::Profiles) = d.start

# Resample each Lamé quadrant by arc length. With high exponents uniform
# angle samples leave large gaps near the axes and crowd the corners.
function section_points(width, halfheight, center, exponents, up, down, count)
    nw,nu,nl = exponents
    n = count÷4
    yz = zeros(count,2)
    m = 128
    for (half,nz) in enumerate((nu,nl))
        height = half==1 ? up : down
        y = [width * cospi(i/(2m))^(2/nw) for i in 0:m]
        z = [height * sinpi(i/(2m))^(2/nz) for i in 0:m]
        dist = [0.; cumsum(hypot.(diff(y),diff(z)))]
        for i in 0:n
            t = dist[end]*i/n
            j = clamp(searchsortedlast(dist,t),1,m)
            f = clamp((t-dist[j])/max(dist[j+1]-dist[j],1e-14),0.,1.)
            yi = (1-f)*y[j]+f*y[j+1]
            zi = center + (half==1 ? 1 : -1)*((1-f)*z[j]+f*z[j+1])
            k = half==1 ? i : -i
            yz[mod(k,count)+1,:] .= (yi,zi)
            yz[mod(2n-k,count)+1,:] .= (-yi,zi)
        end
    end
    yz
end

function dimensions(d::Profiles, interp, x)
    tmp = (zeros(8),zeros(7),zeros(7))
    high,low,w = map(g -> eval_at_x(g,x,tmp...),d.guides)
    h = (high-low)/2
    if h < -1e-7 || w < -1e-7
        throw(ArgumentError("Guides cross near X = $(round(x,digits=3)) m. Keep the crown above the keel and half-breadth positive."))
    end
    tip = (abs(x-d.start)<1e-7 || abs(x-d.stop)<1e-7) && max(w,h)<1e-7
    if !tip && min(w,h)<1e-6
        throw(ArgumentError("Section collapses near X = $(round(x,digits=3)) m. Close both dimensions at a tip or give both a positive size."))
    end
    exp = eval_lame_exponents(interp,x,tmp...)
    if !isempty(d.seconds)
        i=findlast(s->s.x<=x,d.stations)
        if i!==nothing && i<length(d.stations) && haskey(d.seconds,i)
            s,t=d.stations[i],d.stations[i+1]
            hspan=t.x-s.x
            u=(x-s.x)/hspan; v=1-u
            exp=ntuple(3) do j
                term=((v^3-v)*d.seconds[i][j,1]+(u^3-u)*d.seconds[i][j,2])*hspan^2/6
                clamp(v*getfield(s,j+1)+u*getfield(t,j+1)+term,.35,12.)
            end
        end
    end
    mid=(high+low)/2
    tip && return (0.,0.,mid,exp,0.,0.)
    # Keep one percent of total height on each side of the breadth line.
    # The crown, keel and half-breadth remain the three envelope constraints.
    if isnothing(d.maxwidth)
        t=clamp((x-d.start)/d.nose_blend,0.,1.)
        z=mid
        if t<1
            nose=(eval_at_x(d.guides[1],d.start,tmp...)+eval_at_x(d.guides[2],d.start,tmp...))/2
            z=nose+(mid-nose)*t^3*(10+t*(-15+6t))
        end
    else
        z=eval_at_x(d.maxwidth,x,tmp...)
    end
    z=clamp(z,mid-.98h,mid+.98h)
    (w,h,z,exp,high-z,z-low)
end

function sample_parameters(d::Profiles)
    # Cosine spacing keeps resolution at the ends. Include defining stations
    # and guide anchors exactly, replacing nearly coincident sampling rings.
    to_t(x) = acos(clamp(1-2*(x-d.start)/bodylength(d),-1,1))/π
    nodes = sort!(unique!([d.start;d.stop;[s.x for s in d.stations];(g.anchor_x for g in d.guides)...]))
    isnothing(d.maxwidth) || sort!(unique!(append!(nodes,d.maxwidth.anchor_x)))
    ts = [to_t(x) for x in nodes if d.start<=x<=d.stop]
    filter!(t -> 1e-7<t<1-1e-7,ts)
    for t in range(0.,1.,length=d.nx)[2:end-1]
        all(a->abs(t-a)>0.32/(d.nx-1),ts) && push!(ts,t)
    end
    sort!(append!(ts,[0.,1.]))
    cuts = sort!(unique!([1;[argmin(abs.(ts .- to_t(x))) for x in d.breaks if d.start<x<d.stop];length(ts)]))
    ts,cuts
end

# Tensor product interpolation. Periodic cubic in U, natural cubic along V.
# A full interior multiplicity at a split tangent preserves the guide crease.
function skin_poles(d::Profiles)
    n = d.ntheta
    ts,cuts = sample_parameters(d)
    interp = build_section_interpolator(d.stations)
    samples = zeros(length(ts),3n)
    for (i,t) in enumerate(ts)
        x = d.start+bodylength(d)*sinpi(t/2)^2
        yz = section_points(dimensions(d,interp,x)...,n)
        samples[i,1:3:end] .= x
        samples[i,2:3:end] .= yz[:,1]
        samples[i,3:3:end] .= yz[:,2]
    end
    circum = zeros(n,n)
    for j in 1:n
        circum[j,j] = 4/6
        circum[j,mod1(j-1,n)] = circum[j,mod1(j+1,n)] = 1/6
    end
    # OCC's first periodic knot evaluates at the second pole.
    targets = reshape(permutedims(reshape(samples,length(ts),3,n),(3,2,1)),n,:)
    periodic = circshift(circum \ targets,(1,0))
    values = reshape(permutedims(reshape(periodic,n,3,:), (3,2,1)),length(ts),:)
    blocks = Matrix{Float64}[]
    for (a,b) in zip(cuts,cuts[2:end])
        knots = (ts[a:b].-ts[a])./(ts[b]-ts[a])
        spl = solve_c2_cubic_bspline(knots,values[a:b,:])
        push!(blocks,a==1 ? spl.ctrl : spl.ctrl[:,2:end])
    end
    mult = ones(Int,length(ts))
    mult[cuts] .= 3
    mult[1] = mult[end] = 4
    reshape(hcat(blocks...),3,n,:), ts, mult
end

function loft(d::Profiles; smooth_kinks=false)
    poles, knots, mult = skin_poles(d)
    if smooth_kinks && 3 in mult
        # SolidCraft rejects G0 breaks inside a single face. Spread each
        # triple knot into three simple knots without changing the pole net.
        refined = Float64[]
        for (i,t) in enumerate(knots)
            if mult[i]==3
                h = min(0.0003/bodylength(d), (t-knots[i-1])/8, (knots[i+1]-t)/8)
                append!(refined,(t-h,t,t+h))
            else
                push!(refined,t)
            end
        end
        knots=refined
        mult=ones(Int,length(knots))
        mult[1]=mult[end]=4
    end
    n = d.ntheta
    tags = Int[]
    for ring in eachslice(poles,dims=3)
        start = length(tags)+1
        for p in eachcol(ring)
            push!(tags,occ.addPoint(p...))
        end
        push!(tags,tags[start])
    end
    side = occ.addBSplineSurface(tags,n+1,-1,3,3,Float64[],collect(0:n),knots,ones(Int,n+1),mult)
    (;closed_skin(side,tags)...,net=(;poles,knots,mult))
end

function closed_skin(side,tags)
    occ.remove([(0,p) for p in unique(tags)])
    occ.synchronize()
    faces = [side]
    for e in model.getBoundary([(2,side)])
        occ.getMass(e...) > 1e-7 || continue # collapsed nose or tail
        push!(faces,occ.addPlaneSurface([occ.addWire([last(e)],-1,true)]))
    end
    solid = (3,occ.addVolume([occ.addSurfaceLoop(faces,-1,true)]))
    occ.synchronize()
    volume = occ.getMass(solid...)
    volume > 0 || throw(ArgumentError("Invalid loft. Check the three profiles and section shapes."))
    (;solid,faces,side,volume,area=sum(s -> occ.getMass(2,s),faces))
end
