# Aircraft axes are X aft, Y lateral, Z up. A positive pitch limit raises
# the aft ground. Rotate the ground normal about +X, then about -Y, using
# fixed aircraft axes through the same landing gear contact in both cases.
function tailstrike(spec)
    t=get(spec,"tailstrike",nothing)
    isnothing(t) && return nothing
    t isa AbstractDict && get(t,"enabled",true) isa Bool || reject("Invalid tailstrike definition.")
    get(t,"enabled",true) || return nothing
    origin=(number(t,"x",-50,250),number(t,"y",-100,100),number(t,"z",-100,30))
    normal(p,b)=(-sind(p)*cosd(b),-sind(b),cosd(p)*cosd(b))
    pitch=number(t,"pitch",0,89)
    bank=number(t,"bank",-89,89)
    tilted=number(t,"bankPitch",0,89)
    (;origin,normals=(normal(pitch,0.),normal(tilted,bank)))
end

# Cubic blossom over a non-empty B-spline span. Repeating the left/right
# knots in all four combinations extracts its exact Bezier control values.
function span_controls(p,k,i)
    a,b=k[i],k[i+1]
    function blossom(s,t,u)
        mix(v,w,x,l,r)=v+(w-v)*((x-k[l])/(k[r]-k[l]))
        q1=mix(p[1],p[2],s,i-2,i+1)
        q2=mix(p[2],p[3],s,i-1,i+2)
        q3=mix(p[3],p[4],s,i,i+3)
        r1=mix(q1,q2,t,i-1,i+1)
        r2=mix(q2,q3,t,i,i+2)
        mix(r1,r2,u,i,i+1)
    end
    (blossom(a,a,a),blossom(a,a,b),blossom(a,b,b),blossom(b,b,b))
end

# Signed distance is affine, so the minimum projected pole bounds the
# minimum distance from below. Subdivide only patches which can improve
# the best surface point. Return a conservative bound within 0.1 microns.
const TAIL_TOL=1e-7
function minimum_patch(p,best,depth=0)
    lower=minimum(p)
    lower>=best-TAIL_TOL && return best
    best=min(best,p[1],p[4],p[13],p[16])
    lower>=best-TAIL_TOL && return best
    depth<64 || reject("Could not bound the tailstrike clearance.")
    # Split the direction with greater second differences. This avoids
    # exponential subdivision along straight or nearly constant contours.
    du=maximum(abs(p[i]-2p[i+1]+p[i+2]) for i in (1,2,5,6,9,10,13,14))
    dv=maximum(abs(p[i]-2p[i+4]+p[i+8]) for i in 1:8)
    q=du>=dv ? p : ntuple(i->p[1+4*((i-1)%4)+(i-1)÷4],16)
    function half(right)
        ntuple(16) do i
            j=(i-1)÷4*4
            a,b,c,d=q[j+1],q[j+2],q[j+3],q[j+4]
            mid=(a+3b+3c+d)/8
            f=right ? (mid,(b+2c+d)/4,(c+d)/2,d) : (a,(a+b)/2,(a+2b+c)/4,mid)
            f[i-j]
        end
    end
    left,right=half(false),half(true)
    if minimum(left)>minimum(right)
        left,right=right,left
    end
    minimum_patch(right,minimum_patch(left,best,depth+1),depth+1)
end

function plane_gap(net,origin,normal)
    poles=net.poles
    n,m=size(poles,2),size(poles,3)
    k=Float64[t for (t,r) in zip(net.knots,net.mult) for _ in 1:r]
    vals=[sum((poles[c,u,v]-origin[c])*normal[c] for c in 1:3) for u in 1:n,v in 1:m]
    all(isfinite,vals) || reject("Invalid tailstrike geometry.")
    # Uniform periodic cubic around the fuselage, clamped cubic along X.
    # A flat end cap also attains its minimum on its boundary.
    best=Inf
    rows=Vector{NTuple{4,Float64}}(undef,n)
    for i in 4:m
        k[i]<k[i+1] || continue
        for u in 1:n
            rows[u]=span_controls(ntuple(j->vals[u,i+j-4],4),k,i)
        end
        for u in 1:n
            a,b,c,d=ntuple(j->rows[mod1(u+j-1,n)],4)
            min(minimum(a),minimum(b),minimum(c),minimum(d))>=best && continue
            patch=ntuple(16) do j
                v=1+(j-1)÷4
                x,y,z,w=a[v],b[v],c[v],d[v]
                ((x+4y+z)/6,(2y+z)/3,(y+2z)/3,(y+4z+w)/6)[1+(j-1)%4]
            end
            best=minimum_patch(patch,best)
        end
    end
    isfinite(best) || reject("Missing tailstrike surface.")
    best-TAIL_TOL
end
tail_gaps(body,limit)=isnothing(limit) ? Float64[] :
    [plane_gap(body.net,limit.origin,n) for n in limit.normals]

function require_tail(gaps)
    for (name,g) in zip(("Pitch","Banked"),gaps)
        g>=-TAIL_TOL || reject("$name tailstrike plane intersects the fuselage by $(round(-1000g;digits=3)) mm. Adjust the gear reference, angle or starting shape.")
    end
end
