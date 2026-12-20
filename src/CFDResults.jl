# Decode only the numerical subset of a Fuselator case. Never extract paths,
# execute Julia, or display markup supplied by a results archive.
function open_results(bytes)
    r = MeshResources.resources()
    length(bytes)<=MeshResources.zip_limit(r) || reject("Solved ZIP exceeds the current memory budget or ZIP32 format.")
    try
        zip = ZipFile.Reader(IOBuffer(bytes))
        try
            function entry(name,limit)
                item = only(f for f in zip.files if f.name==name)
                item.uncompressedsize<=limit || reject("CFD data exceeds the current memory budget or file format.")
                read(item)
            end
            read_results(entry,r)
        finally
            close(zip)
        end
    catch e
        e isa InterruptException && rethrow()
        e isa ArgumentError && occursin("budget",e.msg) && rethrow()
        reject("Open a solved Fuselator ZIP with case.toml and matching SU2 or XCALibre mesh and results.")
    end
end

bytes(a) = collect(reinterpret(UInt8,vec(a)))

function numbers(::Type{T},text,n) where T
    values = Vector{T}(undef,n)
    count = 0
    for token in eachsplit(text)
        count += 1
        count<=n || reject("Unexpected CFD array length.")
        values[count] = parse(T,token)
    end
    count==n && all(isfinite,values) || reject("Missing or non-finite flow data.")
    values
end

# XCALibre writes ASCII cell data. Read its connectivity along with its fields
# so cell values remain aligned even if the solver changes the tetrahedra order.
function field(vtu,tag,T,n)
    start = last(findfirst(tag,vtu))
    a = findnext('>',vtu,start)+1
    b = first(findnext("</DataArray>",vtu,a))-1
    numbers(T,SubString(vtu,a,b),n)
end

function wall_data(unv,csv,xyz,n)
    # Fuselator writes the body triangles first in UNV dataset 2412.
    while !eof(unv) && strip(readline(unv))!="2412" end
    readline(csv)=="x_m,y_m,z_m,area_m2,Cp" || reject("Missing wall pressure.")
    wall = Vector{UInt32}(undef,3n)
    cp = Vector{Float32}(undef,n)
    for i in 1:n
        split(readline(unv))[2]=="41" || reject("Expected wall triangle.")
        nodes = numbers(Int,readline(unv),3)
        row = parse.(Float64,split(readline(csv),','))
        length(row)==5 && all(isfinite,row) || reject("Invalid wall data.")
        for j in 1:3
            centre = sum(xyz[3*(k-1)+j] for k in nodes)/3
            isapprox(centre,row[j];atol=1e-7) || reject("Wall data and mesh do not match.")
            wall[3i-3+j] = nodes[j]-1
        end
        cp[i] = row[5]
    end
    eof(csv) && all(isfinite,cp) || reject("Invalid wall pressures.")
    wall,cp
end

function read_results(entry,runtime=MeshResources.resources())
    c = TOML.parse(String(entry("case.toml",65536)))
    solver=get(c,"solver","XCALibre")
    solver in ("XCALibre","SU2") || reject("Unknown CFD solver.")
    m,flow = c["mesh"],c["flow"]
    nodes,cells,faces = Int(m["nodes"]),Int(m["cells"]),Int(m["patches"]["body"])
    0<flow["iterations"]<=100000 && cells>0 && 0<nodes<=4.0cells && 0<faces<=4.0cells ||
        reject("Invalid CFD case dimensions.")
    MeshResources.footprint(cells,faces,false).ram<=runtime.ram ||
        reject("This CFD result exceeds the current RAM budget. Free memory and try again.")
    if solver=="SU2"
        h=SU2.history(IOBuffer(entry("history.csv",64*1024^2)),c)
        grid=SU2.geometry(IOBuffer(entry("fuselage.su2",runtime.ram÷5)),m)
        fields=SU2.fields(IOBuffer(entry("restart.csv",runtime.ram÷4)),grid,c)
        r=Dict("iterations"=>h.iterations,"max_residual_Up"=>h.peak,"total_N"=>h.force,
            "Re_L"=>flow["speed"]*m["length"]/flow["nu"])
        data=Dict{String,Any}(k=>bytes(v) for (k,v) in fields)
        data["xyz"]=bytes(Float32.(grid.xyz))
        data["tet"]=bytes(grid.tet)
        data["wall"]=bytes(grid.wall)
        data["history"]=bytes(h.residuals)
        data["summary"]=result_summary(m,flow,r,solver)
        return data
    end
    r = TOML.parse(String(entry("results/results.toml",65536)))
    n = Int(r["iterations"])
    0<n<=flow["iterations"] || reject("Invalid iteration count.")
    # Inputs are read separately. Bound decompression even for a forged case.toml.
    vtu = String(entry("results/iteration_$(n).vtu",runtime.ram÷4))
    xyz = field(vtu,"<DataArray",Float64,3nodes)
    tet = field(vtu,"Name=\"connectivity\"",UInt32,4cells)
    maximum(tet)<nodes && all(x->abs(x)<1e8,xyz) || reject("Invalid CFD geometry.")
    wall,cp = wall_data(IOBuffer(entry("fuselage.unv",runtime.ram÷5)),
        IOBuffer(entry("results/wall.csv",runtime.ram÷10)),xyz,faces)
    history = IOBuffer(entry("results/residuals.csv",16*1024^2))
    readline(history)=="iteration,Ux,Uy,Uz,p" || reject("Unexpected residual history.")
    residuals = Float32[]
    for i in 1:n
        row = split(readline(history),',')
        length(row)==5 && parse(Int,row[1])==i || reject("Incomplete CFD history.")
        append!(residuals,parse.(Float32,row[2:5]))
    end
    all(isfinite,residuals) || reject("Invalid residuals.")
    summary=result_summary(m,flow,r,solver)
    gas=haskey(flow,"mach")
    data = Dict{String,Any}("xyz"=>bytes(Float32.(xyz)),"tet"=>bytes(tet),"wall"=>bytes(wall),
        "cp"=>bytes(cp),"history"=>bytes(residuals),"summary"=>summary)
    for name in ("U","p","k","omega","nut")
        values=field(vtu,"Name=\"$name\"",Float32,name=="U" ? 3cells : cells)
        if gas && name=="p"
            all(>(0),values) || reject("Invalid static pressure.")
            values .= (values .- summary["pressure"]) ./ summary["rho"]
        end
        data[name]=bytes(values)
    end
    if gas
        temperature=field(vtu,"Name=\"T\"",Float32,cells)
        all(>(0),temperature) || reject("Invalid static temperature.")
        data["T"]=bytes(temperature)
    end
    data
end

function result_summary(m,flow,r,solver)
    half=haskey(m["patches"],"symmetry")
    alpha,beta=Float64(get(flow,"alpha",0.)),Float64(get(flow,"beta",0.))
    max(abs(alpha),abs(beta))<90 && (!half || iszero(beta)) || reject("Invalid flow angles for this mesh.")
    summary = Dict{String,Any}("speed"=>Float64(flow["speed"]),"rho"=>Float64(flow["rho"]),
        "alpha"=>alpha,"beta"=>beta,"symmetry"=>half,
        "limit"=>Int(flow["iterations"]),"re"=>Float64(r["Re_L"]),
        "residual"=>Float64(r["max_residual_Up"]),"iterations"=>Int(r["iterations"]),"solver"=>solver,
        "force"=>Float64.(r["total_N"]),"flux"=>Float64(get(r,"relative_flux_imbalance",-1)))
    gas=haskey(flow,"mach")
    if gas
        mach,T,p=Float64(flow["mach"]),Float64(flow["temperature"]),Float64(flow["pressure"])
        0.01<=mach<=0.99 && 150<=T<=400 && 1000<=p<=200000 &&
            isapprox(summary["speed"],mach*sqrt(1.4*287.05*T)) &&
            isapprox(summary["rho"],p/(287.05*T)) || reject("Inconsistent compressible case.")
        summary["mach"]=mach
        summary["temperature"]=T
        summary["pressure"]=p
    end
    (gas || 0<summary["speed"]<=100) && 0<summary["rho"]<=1000 && length(summary["force"])==3 &&
        all(isfinite,summary["force"]) && all(isfinite(summary[k]) for k in ("flux","re","residual")) ||
        reject("Invalid flow metadata.")
    summary
end
