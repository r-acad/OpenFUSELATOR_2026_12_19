# Fuselator external flow case

Extract the entire archive and open a terminal here. Run `julia run.jl --check` to import and validate the mesh, then `julia run.jl` to solve. To use a checkout, supply the path to its root folder as a positional argument on the first run. You can also set XCALIBRE_PATH. The runner sets up an isolated Julia environment. The first run may take several minutes.

The file `fuselage.unv` uses meters. In an existing XCALibre 0.7.1 session, use `mesh = UNV3D_mesh("fuselage.unv", scale=1.0)`. The air volume is made of linear tetrahedra. Boundary groups are body (no slip), inlet (+X), outlet (zero gauge pressure) and farfield (slip). Coordinates are X aft, Y lateral, Z up.

Edit the flow table in `case.toml` to change speed in m/s, kinematic viscosity nu in m²/s, density rho in kg/m³ or the iteration limit. Keep the mesh table for integrity checks. The starter case uses steady, incompressible, isothermal k–ω RANS at zero incidence.

The runner looks for XCALibre.jl-main beside the case or up to two directories above it. With no checkout it installs registered XCALibre 0.7.0. Use the local 0.7.1 checkout to match the Fuselator tests. The first run may require network access to obtain dependencies.

Open `results/report.html` in a browser to rotate the wall pressure map, inspect face values and review the residual history. Use `julia run.jl --report` to rebuild it from an existing solve. The results directory also holds the ParaView VTU solution, residuals.csv, wall.csv (face centers, area and pressure coefficient from the adjacent fluid cell), and results.toml with pressure, viscous and total force vectors in newtons. The pressure coefficient uses zero outlet gauge pressure as reference. Rerunning in the same folder can overwrite results.

This is a coarse engineering prototype. The mesh has no dedicated prism layers. Check near-wall resolution, domain sensitivity, residuals, force convergence and mesh independence before using aerodynamic loads. A successful import or a finite solution alone cannot establish accuracy.
