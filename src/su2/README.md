# Fuselator SU2 case

Extract the ZIP into its own directory. Run `julia --threads=auto run.jl` there. The Julia wrapper uses ZipFile.jl and locates SU2_CFD using FUSELATOR_SU2_CFD (executable path), SU2_RUN (bin directory), the verified cache or PATH. On 64-bit x86 Windows, Linux and macOS, the first run can download the official SU2 8.6.0 release and verify its SHA-256. The macOS release is serial. No Python runtime is used.

The steady direct solver uses RANS with the SST model, a stationary adiabatic body and external far-field boundaries. A symmetry marker indicates a half mesh at zero sideslip. Coordinates are in metres with X aft and Z up. Positive alpha directs flow toward +Z and positive beta toward +Y. The force reference area is 1 m². Native coefficient columns describe the simulated domain. The Julia summary and Fuselator reflect half-model loads to report full aircraft forces.

The files case.cfg and fuselage.su2 can also be used with the native command `SU2_CFD case.cfg`. Keep case.cfg and case.toml consistent. Use a fresh folder for each run. Review history.csv, solver.log and mesh sensitivity before using results. The prototype uses first-order convection and tetrahedra without prism layers. The VTU files contain nodal data. To view results in Fuselator, zip the contents of this folder with case.toml, fuselage.su2, restart.csv and history.csv at the archive root and use Open results.

SU2 is distributed separately by the SU2 Foundation under the LGPL. See https://github.com/su2code/SU2/releases/tag/v8.6.0 for the native release and source.
