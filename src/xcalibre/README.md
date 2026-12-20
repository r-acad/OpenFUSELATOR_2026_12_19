# Fuselator external flow case

Extract the entire archive and open a terminal here. Run `julia run.jl --check` to import and validate the mesh, then `julia run.jl` to solve. To use a checkout, supply the path to its root folder as a positional argument on the first run. You can also set XCALIBRE_PATH. The runner sets up an isolated Julia environment. The first run may take several minutes.

The file `fuselage.unv` uses meters and includes enabled wings and tails. In an existing XCALibre 0.7.1 session, use `mesh = UNV3D_mesh("fuselage.unv", scale=1.0)`. The air volume is made of linear tetrahedra. Coordinates are X aft, Y lateral, Z up. The aircraft body uses no slip. The inlet and outlet groups include every upwind and downwind box face, respectively. Outer faces parallel to the flow use the farfield slip condition.

The flow table gives angle of attack `alpha` and sideslip `beta` in degrees. The freestream is speed × (cos α cos β, sin β, sin α cos β). Both angles must lie strictly between −90° and 90°. Regenerate the mesh in Fuselator when changing flow direction so its face groups match.

Cases with a `symmetry` patch solve only Y ≥ 0. This XZ plane has zero normal velocity and free tangential slip. Sideslip must be zero. The VTU, pressure map and wall samples cover the simulated half. Reported force vectors include the reflected half, so X and Z double and Y cancels.

Edit the flow table in `case.toml` to change kinematic viscosity nu in m²/s or the iteration limit. Keep the mesh table for integrity checks. The default steady incompressible k–ω case uses speed in m/s, density rho in kg/m³ and a zero gauge pressure outlet.

If the flow table contains `mach`, the solver uses experimental compressible k–ω RANS with sensible enthalpy, upstream pressure and temperature and a zero-gradient outlet. If editing these values manually, keep speed = mach × √(1.4 × 287.05 × temperature) and rho = pressure / (287.05 × temperature). Static pressure is in Pa and temperature in K. The VTU stores absolute pressure and wall Cp uses the upstream static pressure as reference.

The runner looks for XCALibre.jl-main beside the case or up to two directories above it. With no checkout it installs registered XCALibre 0.7.0. Use the local 0.7.1 checkout to match the Fuselator tests. The first run may require network access to obtain dependencies.

Open `results/report.html` in a browser to rotate the wall pressure map, inspect face values and review the residual history. Use `julia run.jl --report` to rebuild it from an existing solve. The results directory also holds the ParaView VTU solution, residuals.csv, wall.csv (face centers, area and pressure coefficient from the adjacent fluid cell), and results.toml with pressure, viscous and total force vectors in newtons. The incompressible pressure coefficient uses zero outlet gauge pressure as reference. Rerunning in the same folder can overwrite results.

This is a coarse engineering prototype. The mesh has no dedicated prism layers. Check near-wall resolution, domain sensitivity, residuals, force convergence and mesh independence before using aerodynamic loads. A successful import or a finite solution alone cannot establish accuracy.
