# Read the actual STEP back into OCC. Report surface area and centroid in
# aircraft coordinates, including all trimmed pieces of a periodic face.
function aft_roundtrip(design, aft, part)
    bytes = post("aft-step",merge(design,Dict("aft"=>aft,"part"=>part)))["file"]
    @test bytes isa Vector{UInt8}
    @test occursin("ADVANCED_FACE",String(copy(bytes)))
    mktempdir() do dir
        path=joinpath(dir,part*".step")
        write(path,bytes)
        m=gmsh.model
        try
            gmsh.open(path)
            @test isempty(m.getEntities(3))
            faces=m.getEntities(2)
            @test !isempty(faces)
            @test all(t->!isempty(first(m.getAdjacencies(t...))),m.getEntities(1))
            areas=[m.occ.getMass(f...)/1e6 for f in faces]
            centers=[collect(m.occ.getCenterOfMass(f...))./1000 for f in faces]
            @test all(>(0),areas)
            (area=sum(areas),center=sum(areas .* centers)/sum(areas))
        finally
            gmsh.clear()
        end
    end
end

@testset "Aft STEP surfaces, pose and clearance" begin
    # A 12 m cylinder with radius 1. The side and top allowances bring
    # the cutting envelope past the full section. Include the aft cap.
    cyl=example()
    for p in cyl["points"]
        p["r"]=1.
        p["z"]=0.
    end
    a=Dict{String,Any}("x"=>9., "y"=>0., "z"=>-1.1, "l"=>3.5,
        "w"=>1.8,"h"=>1.9,"side"=>.2,"top"=>.3, "split"=>0., "tilt"=>0.,
        "ramp"=>Dict("x"=>9., "z"=>-1., "angle"=>-90.),
        "door"=>Dict("x"=>9., "z"=>1., "angle"=>90.))
    skin=aft_roundtrip(cyl,a,"skin")
    door=aft_roundtrip(cyl,a,"door")
    ramp=aft_roundtrip(cyl,a,"ramp")
    combined=aft_roundtrip(cyl,a,"assembly")
    @test skin.area ≈ 19π rtol=.001
    @test door.area ≈ 3.5π rtol=.001
    @test ramp.area ≈ 3.5π rtol=.001
    @test combined.area ≈ 26π rtol=.001
    # Each leaf is a half-cylinder and a semicircle rotated about Y.
    cx=(3*10.5+.5*12)/3.5
    cz=(3*2/π+.5*4/(3π))/3.5
    @test door.center ≈ [10-cz,0.,1+(cx-9)] atol=.002
    @test ramp.center ≈ [10-cz,0.,-1-(cx-9)] atol=.002
    @test combined.center ≈ (skin.area*skin.center+door.area*door.center+ramp.area*ramp.center)/combined.area atol=.002

    # Tilted, asymmetric cut through a shaped loft with a collapsed nose.
    shape=fixtures[2].design
    tilted=merge(a,Dict("x"=>14.7,"y"=>.04,"l"=>6.45,"w"=>2.079,"z"=>-.7,
        "h"=>1.56,"side"=>.12,"top"=>.14,"split"=>.2048,"tilt"=>5.5))
    @test aft_roundtrip(shape,tilted,"assembly").area ≈ post("preview",shape)["area"] rtol=.003
    for patch in (Dict("x"=>18.),Dict("side"=>-.1),Dict("tilt"=>90.),Dict("split"=>5.),Dict("door"=>nothing))
        bad=merge(cyl,Dict("aft"=>merge(a,patch)))
        @test haskey(post("aft-step",bad;expected=422),"error")
    end
    @test haskey(post("aft-step",merge(cyl,Dict("aft"=>a,"part"=>"unknown"));expected=422),"error")
end
