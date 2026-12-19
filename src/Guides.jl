# Quintic profiles and natural cubic section interpolation from references/v1/server.jl.
struct ControlNode
    x::Float64
    y::Float64
    tanL::Float64   # degrees in [-90, 90]
    tanR::Float64   # degrees in [-90, 90]
    curvL::Float64  # signed planar curvature (1/m)
    curvR::Float64  # signed planar curvature (1/m)
end

struct SectionStation
    x::Float64
    nWidth::Float64
    nUpper::Float64
    nLower::Float64
end

struct NURBSCurve
    degree::Int
    knots::Vector{Float64}
    ctrl_pts::Matrix{Float64} # dim x N
    weights::Vector{Float64}  # N
    anchor_x::Vector{Float64} # user station x-coordinates
end

"""Find 1-based knot span `span` in `(p+1):n` such that `U[span] <= u < U[span+1]`."""
function find_span(n::Int, p::Int, u::Float64, U::Vector{Float64})::Int
    u >= U[n + 1] && return n
    u <= U[p + 1] && return p + 1
    low = p + 1
    high = n + 1
    mid = (low + high) ÷ 2
    while u < U[mid] || u >= U[mid + 1]
        if u < U[mid]
            high = mid
        else
            low = mid
        end
        mid = (low + high) ÷ 2
    end
    return mid
end

"""Cox-de Boor non-vanishing basis functions `N[1..p+1]` at parameter `u`."""
function basis_functions!(N::Vector{Float64}, left::Vector{Float64}, right::Vector{Float64},
                          span::Int, u::Float64, p::Int, U::Vector{Float64})
    N[1] = 1.0
    @inbounds for j in 1:p
        left[j]  = u - U[span + 1 - j]
        right[j] = U[span + j] - u
        saved = 0.0
        for r in 0:(j - 1)
            denom = right[r + 1] + left[j - r]
            temp = denom == 0.0 ? 0.0 : N[r + 1] / denom
            N[r + 1] = saved + right[r + 1] * temp
            saved = left[j - r] * temp
        end
        N[j + 1] = saved
    end
    return nothing
end

"""Evaluate 2D rational NURBS curve C(u) = (x(u), y(u))."""
function eval_nurbs_2d(curve::NURBSCurve, u::Float64,
                       N::Vector{Float64}, left::Vector{Float64}, right::Vector{Float64})
    p = curve.degree
    n = size(curve.ctrl_pts, 2)
    u_clamped = clamp(u, curve.knots[p + 1], curve.knots[n + 1])
    span = find_span(n, p, u_clamped, curve.knots)
    basis_functions!(N, left, right, span, u_clamped, p, curve.knots)

    wx = 0.0
    wy = 0.0
    wsum = 0.0
    @inbounds for k in 0:p
        idx = span - p + k
        bw = N[k + 1] * curve.weights[idx]
        wx += bw * curve.ctrl_pts[1, idx]
        wy += bw * curve.ctrl_pts[2, idx]
        wsum += bw
    end
    return (wx / wsum, wy / wsum)
end

"""
Solve exact C2 Natural Cubic (p = 3) B-Spline / NURBS interpolation for `K >= 2`
data rows `Y` (size K x dim) at normalized parameters `0 = u[1] < ... < u[K] = 1`.
"""
function solve_c2_cubic_bspline(u_nodes::Vector{Float64}, Y::Matrix{Float64})
    K, dim = size(Y)
    p = 3
    n = K + 2

    U = Float64[]
    append!(U, fill(0.0, p + 1))
    for k in 2:(K - 1)
        push!(U, u_nodes[k])
    end
    append!(U, fill(1.0, p + 1))

    A = zeros(Float64, n, n)
    rhs = zeros(Float64, n, dim)

    # Endpoint interpolation at u = 0 and u = 1
    A[1, 1] = 1.0
    rhs[1, :] = Y[1, :]
    A[n, n] = 1.0
    rhs[n, :] = Y[K, :]

    # Natural C2 boundary condition C''(0) = 0
    d1 = U[5] - U[1]
    d2 = U[6] - U[2]
    A[2, 1] = d2
    A[2, 2] = -(d1 + d2)
    A[2, 3] = d1

    # Natural C2 boundary condition C''(1) = 0
    e1 = U[n + 4] - U[n]
    e2 = U[n + 3] - U[n - 1]
    A[n - 1, n - 2] = e1
    A[n - 1, n - 1] = -(e1 + e2)
    A[n - 1, n]     = e2

    # Interior station interpolation
    N = zeros(Float64, p + 1)
    left = zeros(Float64, p)
    right = zeros(Float64, p)
    for k in 2:(K - 1)
        row = k + 1
        uk = u_nodes[k]
        span = find_span(n, p, uk, U)
        basis_functions!(N, left, right, span, uk, p, U)
        for j in 0:p
            A[row, span - p + j] = N[j + 1]
        end
        rhs[row, :] = Y[k, :]
    end

    ctrl = Matrix((A \ rhs)') # dim x n
    return (degree = p, knots = U, ctrl = ctrl)
end

"""Build C2 Cubic NURBS interpolator for Lamé parameters (nWidth, nUpper, nLower) across stations."""
function build_section_interpolator(stations_in::Vector{SectionStation})
    isempty(stations_in) && return build_section_interpolator([SectionStation(0.0, 2.0, 2.0, 2.0)])
    st = sort(stations_in, by = s -> s.x)
    # Deduplicate / enforce minimum spacing
    for i in 2:length(st)
        if st[i].x <= st[i - 1].x + 1e-3
            s = st[i]
            st[i] = SectionStation(st[i - 1].x + 1e-2, s.nWidth, s.nUpper, s.nLower)
        end
    end

    if length(st) == 1
        return (single = true, st = st, x0 = st[1].x, x1 = st[1].x + 1.0,
                knots = Float64[], ctrl = zeros(Float64, 3, 1))
    end

    x0 = st[1].x
    x1 = st[end].x
    u_nodes = [(s.x - x0) / (x1 - x0) for s in st]
    Y = zeros(Float64, length(st), 3)
    for (i, s) in enumerate(st)
        Y[i, 1] = s.nWidth
        Y[i, 2] = s.nUpper
        Y[i, 3] = s.nLower
    end

    spl = solve_c2_cubic_bspline(u_nodes, Y)
    return (single = false, st = st, x0 = x0, x1 = x1, knots = spl.knots, ctrl = spl.ctrl)
end

"""Evaluate C2 NURBS-interpolated (nWidth, nUpper, nLower) at longitudinal station `x`."""
function eval_lame_exponents(interp, x::Float64,
                             N3::Vector{Float64}, l3::Vector{Float64}, r3::Vector{Float64})
    if interp.single
        s = interp.st[1]
        return (clamp(s.nWidth, 0.35, 12.0), clamp(s.nUpper, 0.35, 12.0), clamp(s.nLower, 0.35, 12.0))
    end
    u = clamp((x - interp.x0) / (interp.x1 - interp.x0), 0.0, 1.0)
    n = size(interp.ctrl, 2)
    span = find_span(n, 3, u, interp.knots)
    basis_functions!(N3, l3, r3, span, u, 3, interp.knots)

    nw = 0.0; nu = 0.0; nl = 0.0
    @inbounds for k in 0:3
        idx = span - 3 + k
        b = N3[k + 1]
        nw += b * interp.ctrl[1, idx]
        nu += b * interp.ctrl[2, idx]
        nl += b * interp.ctrl[3, idx]
    end
    return (clamp(nw, 0.35, 12.0), clamp(nu, 0.35, 12.0), clamp(nl, 0.35, 12.0))
end

"""Compute 6 quintic span control points Q0..Q5 on [A, B] preserving exact L/R tangents & curvatures."""
function compute_span_quintic(A::ControlNode, B::ControlNode, nose=false)
    P0x, P0y = A.x, A.y
    P5x, P5y = B.x, B.y
    dx = P5x - P0x
    L  = hypot(dx, P5y - P0y)

    a0 = deg2rad(clamp(A.tanR, -90.0, 90.0))
    a1 = deg2rad(clamp(B.tanL, -90.0, 90.0))
    k0 = A.curvR
    k1 = B.curvL

    c0, s0 = cos(a0), sin(a0)
    c1, s1 = cos(a1), sin(a1)

    d0 = 0.65 * L
    d1 = 0.65 * L

    abs(k0) > 1e-6 && (d0 = min(d0, sqrt(1.8 * L / abs(k0))))
    abs(k1) > 1e-6 && (d1 = min(d1, sqrt(1.8 * L / abs(k1))))

    nose && k0 != 0 && (d0=min(d0,sqrt(2dx/abs(k0))))
    if k0 * s0 > 1e-9 && c0 > 1e-3
        d0 = min(d0, (3.8 * c0) / (k0 * s0))
    end
    if k1 * s1 < -1e-9 && c1 > 1e-3
        d1 = min(d1, (3.8 * c1) / abs(k1 * s1))
    end

    for _ in 1:18
        q2x = P0x + (2.0 * d0 / 5.0) * c0 - (k0 * d0^2 / 20.0) * s0
        q1x = P0x + (d0 / 5.0) * c0
        if max(q1x, q2x) > P0x + 0.47 * dx
            d0 *= 0.74
        else
            break
        end
    end

    for _ in 1:18
        q3x = P5x - (2.0 * d1 / 5.0) * c1 - (k1 * d1^2 / 20.0) * s1
        q4x = P5x - (d1 / 5.0) * c1
        if min(q3x, q4x) < P5x - 0.47 * dx
            d1 *= 0.74
        else
            break
        end
    end

    d0 = max(d0, 1e-4 * L)
    d1 = max(d1, 1e-4 * L)

    Q1x = P0x + (d0 / 5.0) * c0
    Q1y = P0y + (d0 / 5.0) * s0
    Q2x = P0x + (2.0 * d0 / 5.0) * c0 - (k0 * d0^2 / 20.0) * s0
    Q2y = P0y + (2.0 * d0 / 5.0) * s0 + (k0 * d0^2 / 20.0) * c0

    Q4x = P5x - (d1 / 5.0) * c1
    Q4y = P5y - (d1 / 5.0) * s1
    Q3x = P5x - (2.0 * d1 / 5.0) * c1 - (k1 * d1^2 / 20.0) * s1
    Q3y = P5y - (2.0 * d1 / 5.0) * s1 + (k1 * d1^2 / 20.0) * c1

    Q1x = clamp(Q1x, P0x, P0x + 0.48 * dx)
    Q2x = clamp(Q2x, Q1x, P0x + 0.49 * dx)
    Q4x = clamp(Q4x, P5x - 0.48 * dx, P5x)
    Q3x = clamp(Q3x, P5x - 0.49 * dx, Q4x)

    return ((P0x, P0y), (Q1x, Q1y), (Q2x, Q2y), (Q3x, Q3y), (Q4x, Q4y), (P5x, P5y))
end

# The browser uses the same one-sided derivative construction in profiles.ts.
function elevate_poles(q)
    n = length(q)
    [q[1]; [((j*q[j][1]+(n-j)*q[j+1][1])/n,(j*q[j][2]+(n-j)*q[j+1][2])/n) for j in 1:n-1]; q[end]]
end
function endrate(q, at_end)
    p = at_end ? reverse(q) : q
    v = 5 .* (p[2] .- p[1])
    a = 20 .* (p[3] .- 2 .* p[2] .+ p[1])
    j = 60 .* (p[4] .- 3 .* p[3] .+ 3 .* p[2] .- p[1])
    s = sum(abs2,v)
    cross2(w) = v[1]*w[2]-v[2]*w[1]
    cross2(j)/s^2-3cross2(a)*sum(v .* a)/s^3
end
function match_rate!(p,q,at_end,target)
    v = at_end ? 5 .* (q[6] .- q[5]) : 5 .* (q[2] .- q[1])
    dy = (target-endrate(q,at_end))*sum(abs2,v)^2/((at_end ? -210 : 210)*v[1])
    if isfinite(dy) && abs(dy)<4hypot(q[6][1]-q[1][1],q[6][2]-q[1][2])
        i = at_end ? 5 : 4
        p[i] = (p[i][1],p[i][2]+dy)
    end
end

"""Build quintic spans, elevated to degree seven for one-sided G3."""
function build_profile_nurbs(nodes_in::Vector{ControlNode}, adapt=fill("both",length(nodes_in)), pieces=Dict{Int,Vector{Tuple{Float64,Float64}}}())::NURBSCurve
    length(nodes_in) < 2 && error("Each guide profile requires at least 2 control points.")
    nodes = sort(nodes_in, by = nd -> nd.x)
    for i in 2:length(nodes)
        if nodes[i].x <= nodes[i - 1].x + 1e-3
            nd = nodes[i]
            nodes[i] = ControlNode(nodes[i - 1].x + 1e-2, nd.y, nd.tanL, nd.tanR, nd.curvL, nd.curvR)
        end
    end

    M = length(nodes)
    p = !isempty(pieces) || any(!=("both"),adapt) ? 7 : 5
    num_spans = M - 1
    n_ctrl = p * num_spans + 1

    ctrl = zeros(Float64, 2, n_ctrl)
    weights = ones(Float64, n_ctrl)

    knots = Float64[]
    append!(knots, fill(0.0, p + 1))
    for k in 1:(num_spans - 1)
        append!(knots, fill(Float64(k), p))
    end
    append!(knots, fill(Float64(num_spans), p + 1))

    for i in 1:num_spans
        nose=i==1 && adapt[i]=="nose"
        q = compute_span_quintic(nodes[i], nodes[i + 1],nose)
        Qs = p==5 ? q : elevate_poles(elevate_poles(q))
        # The vertical branches meet with zero curvature derivative.
        nose && (Qs[4]=(3Qs[3][1]-2Qs[1][1],Qs[4][2]))
        # With a prescribed common radius, match both rates to their mean
        # instead of solving for a new value of the shared curvature.
        if i>1 && adapt[i] in ("right","balanced")
            rate=endrate(compute_span_quintic(nodes[i-1],nodes[i],i==2 && adapt[1]=="nose"),true)
            match_rate!(Qs,q,false,adapt[i]=="balanced" ? (rate+endrate(q,false))/2 : rate)
        end
        if i<num_spans && adapt[i+1] in ("left","balanced")
            rate=endrate(compute_span_quintic(nodes[i+1],nodes[i+2]),false)
            match_rate!(Qs,q,true,adapt[i+1]=="balanced" ? (rate+endrate(q,true))/2 : rate)
        end
        if haskey(pieces,i)
            Qs=pieces[i]
        end
        base = (i - 1) * p + 1
        for k in 0:p
            ctrl[1, base + k] = Qs[k + 1][1]
            ctrl[2, base + k] = Qs[k + 1][2]
        end
    end

    return NURBSCurve(p, knots, ctrl, weights, [nd.x for nd in nodes])
end

"""Evaluate y(x_target) on a degree-5 guide NURBS curve via monotone span bisection."""
function eval_at_x(curve::NURBSCurve, x_target::Float64,
                   N::Vector{Float64}, left::Vector{Float64}, right::Vector{Float64})::Float64
    ax = curve.anchor_x
    M = length(ax)
    x_target <= ax[1]   && return eval_nurbs_2d(curve, 0.0, N, left, right)[2]
    x_target >= ax[end] && return eval_nurbs_2d(curve, Float64(M - 1), N, left, right)[2]

    seg = clamp(searchsortedlast(ax, x_target), 1, M - 1)
    ulo = Float64(seg - 1)
    uhi = Float64(seg)

    ymid = 0.0
    for _ in 1:40
        umid = 0.5 * (ulo + uhi)
        xmid, ymid = eval_nurbs_2d(curve, umid, N, left, right)
        if xmid < x_target
            ulo = umid
        else
            uhi = umid
        end
    end
    return ymid
end

