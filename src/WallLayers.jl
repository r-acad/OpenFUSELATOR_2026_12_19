# Inflate the wall into the flow, leaving all original body node IDs on the
# innermost face. Each triangular wall patch becomes a stack of SU2 wedges.
function layered(grid,count,first,growth)
    count==0 && return grid
    haskey(grid.patches,"symmetry") && reject("Prism layers require the full model.")
    triangles=reshape(grid.patches["body"],3,:)
    ids=unique(vec(triangles))
    n=length(ids)
    xyz=grid.xyz
    dirs=-normals(grid)
    faces=[Vector{Float64}[] for i in axes(xyz,2)]
    for (a,b,c) in eachcol(triangles)
        f=normalize(cross(xyz[:,c]-xyz[:,a],xyz[:,b]-xyz[:,a]))
        for i in (a,b,c)
            push!(faces[i],f)
        end
    end
    # Stay in the outward half space of every incident triangle including
    # sharp trailing edges. A negative projection folds the first layer.
    for i in ids
        d=dirs[:,i]
        for pass=1:150
            for f in faces[i]
                d .+= max(0.,0.015-dot(d,f)).*f
            end
            normalize!(d)
            minimum(f->dot(d,f),faces[i])>.014 && break
        end
        minimum(f->dot(d,f),faces[i])>0 || reject("Cannot extrude this sharp corner. Refine the wall mesh.")
        dirs[:,i].=d
    end
    heights=cumsum(first .* growth .^ (0:count-1))
    # Taper columns at acute intersections before growing the stack. A
    # column follows a straight line, so the determinant along it is quadratic.
    for pass=1:18
        shorten=Set{Int}()
        for (a,c,b) in eachcol(triangles)
            x=xyz[:,b]-xyz[:,a]
            y=xyz[:,c]-xyz[:,a]
            dx=last(heights)*(dirs[:,b]-dirs[:,a])
            dy=last(heights)*(dirs[:,c]-dirs[:,a])
            for i in (a,b,c)
                v=dirs[:,i]
                q=dot(cross(dx,dy),v)
                r=dot(cross(dx,y)+cross(x,dy),v)
                s=dot(cross(x,y),v)
                z=q>0 ? clamp(-r/(2q),0.,1.) : 0.
                if min(q+r+s,q*z*z+r*z+s)<.15s
                    union!(shorten,(a,b,c))
                    break
                end
            end
        end
        isempty(shorten) && break
        for i in shorten
            dirs[:,i].*=.5
        end
    end
    pos=xyz[:,ids]
    extruded=pos+last(heights).*dirs[:,ids]
    core,_=deform((grid=merge(grid,(skin=ids,)),wall=pos),extruded)
    nodes=hcat(core.xyz,zeros(3,n*count))
    nodes[:,ids].=pos
    layers=Matrix{Int32}(undef,6,count*size(triangles,2))
    offset=size(xyz,2)
    old=collect(Int32,1:offset)
    new=copy(old)
    k=0
    for h in heights
        new[ids].=offset .+ (1:n)
        nodes[:,new[ids]].=pos+h.*dirs[:,ids]
        offset+=n
        for (a,c,b) in eachcol(triangles)
            k+=1
            layers[:,k].=(old[a],old[b],old[c],new[a],new[b],new[c])
            # Wedge Jacobian is affine across each triangular slice and
            # quadratic through its thickness. Check its minimum exactly.
            for i in (a,b,c)
                v=nodes[:,new[i]]-nodes[:,old[i]]
                x=nodes[:,old[b]]-nodes[:,old[a]]
                y=nodes[:,old[c]]-nodes[:,old[a]]
                dx=nodes[:,new[b]]-nodes[:,new[a]]-x
                dy=nodes[:,new[c]]-nodes[:,new[a]]-y
                q=dot(cross(dx,dy),v)
                r=dot(cross(dx,y)+cross(x,dy),v)
                s=dot(cross(x,y),v)
                z=q>0 ? clamp(-r/(2q),0.,1.) : 0.
                min(s,q+r+s,q*z*z+r*z+s)>0 || reject("Folded prism. Reduce layer height or growth.")
            end
        end
        old[ids].=new[ids]
    end
    merge(grid,(xyz=nodes,tets=new[grid.tets],prisms=layers))
end
