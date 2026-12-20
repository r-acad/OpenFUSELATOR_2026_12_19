"""Julia interface to SU2's native single-zone steady flow driver."""
module SU2

using Downloads, SHA, TOML, Printf
import ZipFile

const release = "8.6.0"
const archives = Dict(
    "win64-omp"=>"4bc28b656def415b4d22c8274af2473dd719aa5ebfa6bc1c95c08b1bac26508c",
    "linux64-omp"=>"b306dcb7e76caec54e376542916aae14a32abd6c2f6fa8b871ec10ffe80b41ac",
    "macos64"=>"8f3c0abb25de7d11107920935a258475746500808f22949b6c234d1f27833e8a")
const executable = Sys.iswindows() ? "SU2_CFD.exe" : "SU2_CFD"
platform() = Sys.ARCH != :x86_64 ? "" : Sys.iswindows() ? "win64-omp" :
             Sys.islinux() ? "linux64-omp" : Sys.isapple() ? "macos64" : ""
cache() = joinpath(first(DEPOT_PATH),"fuselator","su2",release,platform(),"bin",executable)

function install_archive(zip, dest, kind=platform())
    open(io->bytes2hex(sha256(io)),zip)==archives[kind] ||
        throw(ArgumentError("SU2 release checksum mismatch. The binary was not installed."))
    mkpath(dirname(dest))
    archive=ZipFile.Reader(zip)
    try
        # Never unpack the auxiliary tools or any archive-supplied path.
        file=only(f for f in archive.files if f.name=="bin/"*executable)
        mktempdir(dirname(dest)) do dir
            tmp=joinpath(dir,executable)
            write(tmp,read(file))
            chmod(tmp,0o755)
            isfile(dest) || mv(tmp,dest)
        end
    finally
        close(archive)
    end
    dest
end

function binary()
    for key in ("FUSELATOR_SU2_CFD","SU2_RUN")
        path=get(ENV,key,"")
        isempty(path) && continue
        path=key=="SU2_RUN" ? joinpath(path,executable) : path
        isfile(path) || throw(ArgumentError("Check $key. Could not find SU2_CFD there."))
        return abspath(path)
    end
    isfile(cache()) && return cache()
    path=Sys.which(executable)
    !isnothing(path) && return abspath(path)
    kind=platform()
    haskey(archives,kind) || throw(ArgumentError("Set SU2_RUN to the folder containing a native SU2_CFD for this platform."))
    mktempdir() do dir
        url="https://github.com/su2code/SU2/releases/download/v$release/SU2_v$(release)_$kind.zip"
        try
            install_archive(Downloads.download(url,joinpath(dir,"su2.zip");timeout=300),cache())
        catch e
            e isa InterruptException && rethrow()
            @warn "SU2 installation failed" exception=e
            throw(ArgumentError("Could not install verified SU2 $release. Check the network or set SU2_RUN to a local SU2 bin folder."))
        end
    end
end

# SU2 uses zero-based node IDs and VTK cell codes. The input triangles
# are already wound outwards by the common tetrahedron ownership check.
function write_mesh(io,grid,names)
    (;xyz,tets,patches)=grid
    nt=length(tets)÷4
    println(io,"NDIME= 3\nNELEM= ",nt+(hasproperty(grid,:prisms) ? size(grid.prisms,2) : 0))
    for (i,(a,b,c,d)) in enumerate(eachcol(reshape(tets,4,:)))
        println(io,"10 ",a-1,' ',b-1,' ',c-1,' ',d-1,' ',i-1)
    end
    if hasproperty(grid,:prisms)
        for (i,p) in enumerate(eachcol(grid.prisms))
            println(io,"13 ",join(p.-1,' '),' ',nt+i-1)
        end
    end
    println(io,"NPOIN= ",size(xyz,2))
    for (i,(x,y,z)) in enumerate(eachcol(xyz))
        @printf(io,"%.17g %.17g %.17g %d\n",x,y,z,i-1)
    end
    println(io,"NMARK= ",length(names))
    for name in names
        tri=patches[name]
        println(io,"MARKER_TAG= ",name,"\nMARKER_ELEMS= ",length(tri)÷3)
        for (a,b,c) in eachcol(reshape(tri,3,:))
            println(io,"5 ",a-1,' ',b-1,' ',c-1)
        end
    end
end

function config(case)
    f,m=case["flow"],case["mesh"]
    gas=haskey(f,"mach")
    a,b,u=f["alpha"],f["beta"],f["speed"]
    half=haskey(m["patches"],"symmetry")
    half && !iszero(b) && throw(ArgumentError("SU2 XZ symmetry requires zero sideslip."))
    velocity=u.*(cosd(a)*cosd(b),sind(b),sind(a)*cosd(b))
    far=join((s for s in ("inlet","outlet","farfield") if haskey(m["patches"],s)),", ")
    physics=gas ? """
    FLUID_MODEL= IDEAL_GAS
    GAMMA_VALUE= 1.4
    GAS_CONSTANT= 287.05
    INIT_OPTION= TD_CONDITIONS
    REF_DIMENSIONALIZATION= DIMENSIONAL
    MACH_NUMBER= $(f["mach"])
    AOA= $a
    SIDESLIP_ANGLE= $b
    FREESTREAM_PRESSURE= $(f["pressure"])
    FREESTREAM_TEMPERATURE= $(f["temperature"])
    """ : """
    INC_DENSITY_MODEL= CONSTANT
    INC_NONDIM= DIMENSIONAL
    INC_ENERGY_EQUATION= NO
    INC_DENSITY_INIT= $(f["rho"])
    INC_VELOCITY_INIT= ( $(join(velocity,", ")) )
    """
    """
    % Fuselator | steady external flow in SI units
    SOLVER= $(gas ? "RANS" : "INC_RANS")
    KIND_TURB_MODEL= SST
    MATH_PROBLEM= DIRECT
    MESH_FILENAME= fuselage.su2
    MESH_FORMAT= SU2
    $physics
    VISCOSITY_MODEL= CONSTANT_VISCOSITY
    MU_CONSTANT= $(f["rho"]*f["nu"])
    FREESTREAM_TURBULENCEINTENSITY= 0.01
    FREESTREAM_TURB2LAMVISCRATIO= 10
    REF_AREA= 1.0
    REF_LENGTH= $(m["length"])
    MARKER_HEATFLUX= ( body, 0.0 )
    MARKER_FAR= ( $far )
    $(half ? "MARKER_SYM= ( symmetry )" : "")
    MARKER_MONITORING= ( body )
    MARKER_PLOTTING= ( body )
    ITER= $(f["iterations"])
    CFL_NUMBER= 1.0
    MGLEVEL= 0
    TIME_DISCRE_FLOW= EULER_IMPLICIT
    CONV_NUM_METHOD_FLOW= $(gas ? "ROE" : "FDS")
    MUSCL_FLOW= NO
    CONV_NUM_METHOD_TURB= SCALAR_UPWIND
    MUSCL_TURB= NO
    CONV_FIELD= $(gas ? "RMS_DENSITY" : "RMS_PRESSURE")
    CONV_RESIDUAL_MINVAL= -8
    CONV_STARTITER= 10
    HISTORY_OUTPUT= ( ITER, RMS_RES, AERO_COEFF )
    TABULAR_FORMAT= CSV
    CONV_FILENAME= history
    WRT_RESTART_COMPACT= NO
    VOLUME_OUTPUT= ( COORDINATES, SOLUTION, PRIMITIVE )
    OUTPUT_FILES= ( RESTART_ASCII, PARAVIEW, SURFACE_PARAVIEW )
    OUTPUT_WRT_FREQ= $(f["iterations"])
    RESTART_FILENAME= restart
    VOLUME_FILENAME= flow
    SURFACE_FILENAME= surface
    """
end

function command(folder,threads=1;exe=binary(),cfg="case.cfg")
    args=Sys.isapple() || threads==1 ? `$exe $cfg` : `$exe -t $threads $cfg`
    addenv(Cmd(args;dir=abspath(folder)),"OMP_NUM_THREADS"=>string(threads))
end

const outputs=("history.csv","restart.csv","flow.vtu","surface.vtu")
const inputs=("fuselage.su2","case.cfg","case.toml")
const scripts=("SU2.jl","run.jl","README.md")

function launch(folder,threads=1)
    cmd=command(folder,threads)
    open(joinpath(folder,"solver.log"),"w") do log
        run(pipeline(cmd,stdout=log,stderr=log);wait=false)
    end
end

function failure(log)
    lines=split(log,'\n')
    i=findlast(l->occursin("Error in",l)||occursin("Error:",l)||occursin("ERROR",l),lines)
    isnothing(i) && return "SU2 failed. Check solver.log and the native runtime."
    first(join(filter(!isempty,strip.(lines[i:min(end,i+6)]))," "),260)
end

function progress(folder;file=joinpath(folder,"history.csv"))
    isfile(file) || return "SU2 · Reading mesh and setting up flow"
    open(file) do io
        seek(io,max(0,filesize(io)-4096))
        lines=collect(eachmatch(r"(?m)^\s*\d+,\s*\d+,\s*(\d+),",read(io,String)))
        isempty(lines) ? "SU2 · Initializing" : "SU2 · Iteration $(parse(Int,last(lines)[1])+1)"
    end
end

columns(io)=Dict(strip(strip(s),'"')=>i for (i,s) in enumerate(split(readline(io),',')))
function value(row,i)
    v=parse(Float64,row[i])
    isfinite(v) || error("Non-finite SU2 field.")
    v
end

"""Recover the direct-run history, dimensional forces and final aerodynamic coefficients."""
function history(io,case)
    f=case["flow"]
    gas=haskey(f,"mach")
    cols=columns(io)
    labels=gas ? ("RhoU","RhoV","RhoW","Rho","RhoE","k","w") : ("U","V","W","P","k","w")
    rms=map(s->cols["rms[$s]"],labels)
    residuals=Float32[]
    lastrow=nothing
    n=0
    peak=0.
    for line in eachline(io)
        isempty(strip(line)) && continue
        row=split(line,',')
        parse(Int,row[cols["Inner_Iter"]])==n || error("Incomplete SU2 iteration history.")
        n+=1
        n<=f["iterations"] || error("Iteration count exceeds SU2 settings.")
        # Native RMS columns are logarithms. Preserve the viewer's linear convention.
        vals=map(i->10.0^value(row,i),rms)
        peak=maximum(vals)
        isfinite(peak) && peak<=floatmax(Float32) || error("SU2 residual overflow.")
        append!(residuals,vals)
        lastrow=row
    end
    n>0 || error("Missing SU2 iterations.")
    coeff=Dict(s=>value(lastrow,cols[s]) for s in ("CD","CL","CSF","CFx","CFy","CFz"))
    ref=value(lastrow,cols["RefForce"])
    force=[ref*coeff[k] for k in ("CFx","CFy","CFz")]
    if haskey(case["mesh"]["patches"],"symmetry")
        force=[2force[1],0.,2force[3]]
    end
    all(isfinite,force) && ref>0 && isapprox(ref,0.5*f["rho"]*f["speed"]^2;rtol=1e-5) ||
        error("SU2 force reference does not match the case.")
    (;iterations=n,residuals,peak,coeff,force)
end

# Read only the single-zone, first-order tetrahedral subset written above.
function geometry(io,m)
    function header(name)
        key,v=split(readline(io),'=';limit=2)
        strip(key)==name || error("Missing SU2 header $name.")
        strip(v)
    end
    function expect(name,n)
        parse(Int,header(name))==n || error("Unexpected SU2 $name.")
    end
    nodes,cells=m["nodes"],m["cells"]
    function elements(count,width,kind)
        indices=Vector{UInt32}(undef,count*width)
        for i in 1:count
            row=split(readline(io))
            row[1]==kind && length(row)>=width+1 || error("Invalid SU2 element.")
            for j=1:width
                id=parse(UInt32,row[j+1])
                id<nodes || error("Invalid SU2 node number.")
                indices[(i-1)*width+j]=id
            end
        end
        indices
    end
    expect("NDIME",3)
    expect("NELEM",cells)
    tet=elements(cells,4,"10")
    expect("NPOIN",nodes)
    xyz=Matrix{Float64}(undef,3,nodes)
    for i in 1:nodes
        row=split(readline(io))
        parse(Int,row[4])==i-1 || error("Unexpected SU2 point ordering.")
        for j=1:3
            xyz[j,i]=value(row,j)
            abs(xyz[j,i])<1e8 || error("Invalid coordinates.")
        end
    end
    expect("NMARK",length(m["patches"]))
    header("MARKER_TAG")=="body" || error("Expected SU2 aircraft wall.")
    expect("MARKER_ELEMS",m["patches"]["body"])
    wall=elements(m["patches"]["body"],3,"5")
    (;xyz,tet,wall)
end

"""Interpolate SU2 vertex fields onto the viewer's tetrahedra and body triangles."""
function fields(io,grid,case)
    (;xyz,tet,wall)=grid
    f=case["flow"]
    gas=haskey(f,"mach")
    cols=columns(io)
    getcol(k)=cols[k]
    coord=getcol.(("x","y","z"))
    velocity=getcol.(("Velocity_x","Velocity_y","Velocity_z"))
    pressure,cp,density,k,w,mu=getcol.(("Pressure","Pressure_Coefficient","Density","Turb_Kin_Energy","Omega","Eddy_Viscosity"))
    temp=gas ? getcol("Temperature") : 0
    point=getcol("PointID")
    n=size(xyz,2)
    seen=falses(n)
    nodal=Matrix{Float64}(undef,gas ? 8 : 7,n)
    wallcp=Vector{Float64}(undef,n)
    for line in eachline(io)
        isempty(strip(line)) && continue
        row=split(line,',')
        i=parse(Int,row[point])+1
        1<=i<=n && !seen[i] || error("Invalid SU2 PointID.")
        seen[i]=true
        for j in 1:3
            isapprox(value(row,coord[j]),xyz[j,i];atol=1e-8,rtol=1e-10) ||
                error("SU2 solution does not match mesh coordinates.")
            nodal[j,i]=value(row,velocity[j])
        end
        p,rho=value(row,pressure),value(row,density)
        rho>0 && (!gas || p>0) || error("Invalid SU2 static state.")
        nodal[4,i]=(p-get(f,"pressure",0.))/f["rho"]
        nodal[5,i]=value(row,k)
        nodal[6,i]=value(row,w)
        nodal[7,i]=value(row,mu)/rho
        if gas
            nodal[8,i]=value(row,temp)
            nodal[8,i]>0 || error("Invalid SU2 temperature.")
        end
        wallcp[i]=value(row,cp)
    end
    all(seen) || error("Missing SU2 node values.")
    result=Dict{String,Vector{Float32}}()
    result["cp"]=Float32[(wallcp[a+1]+wallcp[b+1]+wallcp[c+1])/3 for (a,b,c) in eachcol(reshape(wall,3,:))]
    for (name,start,width) in (("U",1,3),("p",4,1),("k",5,1),("omega",6,1),("nut",7,1),("T",8,1))
        name=="T" && !gas && continue
        out=Vector{Float32}(undef,width*(length(tet)÷4))
        for (i,(a,b,c,d)) in enumerate(eachcol(reshape(tet,4,:))), j=1:width
            r=start+j-1
            out[(i-1)*width+j]=(nodal[r,a+1]+nodal[r,b+1]+nodal[r,c+1]+nodal[r,d+1])/4
        end
        result[name]=out
    end
    all(v->all(isfinite,v),values(result)) || error("SU2 field overflow.")
    result
end

"""Run the steady direct problem in an extracted Fuselator SU2 case."""
function direct(folder;threads=1)
    case=TOML.parsefile(joinpath(folder,"case.toml"))
    config(case)==replace(read(joinpath(folder,"case.cfg"),String),"\r\n"=>"\n") ||
        error("SU2 configuration and case.toml disagree. Regenerate the Fuselator case.")
    process=launch(folder,threads)
    wait(process)
    success(process) || error(failure(read(joinpath(folder,"solver.log"),String)))
    result=open(io->history(io,case),joinpath(folder,"history.csv"))
    files=map(name->joinpath(folder,name),outputs)
    all(isfile,files) || error("Incomplete SU2 output.")
    (;result...,files)
end

end
