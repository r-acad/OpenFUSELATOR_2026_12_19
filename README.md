# Fuselator

A local fuselage modeller with independent NURBS profiles, variable cross sections and surface inspection in Babylon.js. Julia builds a closed OpenCASCADE solid through [Gmsh.jl](https://github.com/JuliaFEM/Gmsh.jl) and generates surface or external flow meshes. The browser and server exchange binary MessagePack.

## Run locally

Install [Julia](https://julialang.org/downloads/) 1.10 or later in the 1.x series and use a WebGL-enabled browser. The folder includes separate dependency manifests for Julia 1.12 and 1.13. Julia selects the right one automatically. Extract the **entire** Fuselator folder to a writable location. Keep the launchers beside `server.jl`, then double-click the one for your computer.

| Platform | Launcher | First launch |
|---|---|---|
| Windows | `Fuselator_launch_Windows.cmd` | Double-click in File Explorer. |
| macOS | `Fuselator_launch_macOS.command` | Double-click in Finder. macOS may ask you to approve opening the file. |
| Linux | `Fuselator_launch_Linux.desktop` | Choose **Allow Launching** or **Trust and Launch** if your desktop asks. |

On Linux, if your file manager treats desktop launchers as text, open `Fuselator_launch_Linux.sh` and choose **Run in Terminal**. If copying the files removed execute permissions, restore them in the project folder with `chmod +x Fuselator_launch_macOS.command Fuselator_launch_Linux.sh Fuselator_launch_Linux.desktop`.

The launchers look for Julia on the search path and in common installation folders. You can also set `JULIA_EXE` to the full executable path. To start from a terminal on any platform, use the same command in the project directory.

```powershell
julia server.jl
```

Each launcher uses the same Julia startup checks. The first launch needs internet access and may take several minutes. Later launches reuse the installed packages and native programs. The checks run locally each time, so removing a dependency or changing a solver path is detected on the next launch. When the checks pass, the server starts or reopens the running instance and launches your default browser automatically.

| Component | Startup check and recovery |
|---|---|
| Application | Julia installs missing project dependencies and artifacts. Gmsh creates an OpenCASCADE test solid and checks its volume. The bundled esbuild compiler builds the browser app and the offline movie player. |
| SU2 CFD and adjoint optimization | Julia finds or installs SU2 and runs `SU2_CFD --help` to check the native runtime, 8.6 version and thread support. For an unsupported architecture, install a compatible native build and set `FUSELATOR_SU2_CFD` to the executable. |
| XCALibre | Julia prepares a separate solver environment, loads the actual driver and checks the package version and required functions. An explicit `XCALIBRE_PATH` must point to a complete checkout. Unset it for automatic selection. |
| Browser | Use a default browser with WebGL enabled. Linux uses `xdg-open` from xdg-utils. If opening the browser fails, use the address printed by the server. |

Run `julia server.jl --check-setup` to install and verify dependencies without starting a server or opening a browser. This command reports solver failures together and exits with a nonzero status on failure. Correct the reported paths, permissions or network issue, then relaunch. For modelling while a solver is unavailable, `julia server.jl --app-only` skips the solver checks. This option does not install a missing solver at startup.

The browser libraries and fonts are included locally. No Python or Node.js installation is needed. SolidCraft is optional and only needed for native SolidCraft export.

Keep the first terminal open while you work. The first request can take several seconds while Julia compiles the geometry code. If another program occupies port 8080, Julia chooses a free local port and opens the correct address. Double-clicking again reopens the running app, including on an alternate port. The second terminal can close immediately. A saved alternate address is checked before reuse.

Press Ctrl+C in the terminal that started the server to stop it. To choose another port in Git Bash, run `PORT=8088 julia server.jl`. In PowerShell, set `$env:PORT = "8088"` before starting.

Use `julia server.jl --no-browser` to skip automatic launch. The terminal prints the local address. The default links are [Fuselator](http://127.0.0.1:8080/) and the [cargo example](http://127.0.0.1:8080/?demo=cargo).

## Save and reopen a studio

Choose **File → Save studio** and select a folder and file name in the system Save As dialog. The suggested name ends in `.studio.json`. **Save project** in the project menu also opens Save As. When the browser has no save picker, the local Julia server opens a desktop dialog using Windows, macOS, Zenity or KDialog. If no picker is available, the browser uses its download settings. Both file formats open with the system file chooser. Use Ctrl+S to save a studio and Ctrl+O to open one. On macOS use Cmd+S and Cmd+O. **File → Load studio** restores the model, active deck, guide and station selection, inspection slice, current tab, drawing zoom and pan, camera target and display options. It also opens older Fuselator project JSON files. The file stores CFD settings so you can regenerate the mesh. Use **Export → Gmsh mesh** to keep the generated mesh itself.

**Undo** in the top bar restores the last five model edits, one click at a time. The badge shows the number available. A complete drag counts as one edit. Use Ctrl+Z (Cmd+Z on macOS) to undo, and Ctrl+Shift+Z or Cmd+Shift+Z to redo. Making a new edit clears the redo history. History lasts for the current browser session.

## External geometry and drawings

Choose **File → Import 3D model** or **External geometry → + Import**. Select one or more files. Each file adds a row to the collapsible tree at the left of the 3D view. Tick the boxes to show or hide models independently. Click a name to select it and open its controls. **Fit** centers the camera on that model. **Show only external models** hides the generated fuselage while you work in this tab. Switch to another tab to see the full assembly again.

1. Use **Uniform scale** for unit conversion, then scale X, Y and Z individually as needed. These factors multiply and act about the source origin.
2. Select **Move handles** and drag the X, Y or Z badge. With **Rotate handles**, drag a badge horizontally to change its angle. The numerical fields use meters and degrees. Rotations apply in X, Y, Z order about the scaled bounding box center, followed by translation in aircraft coordinates. **Reset** restores the original placement and scale.
3. Use **+ Plane** to add up to six cuts per model. The first plane starts through its center, normal to X. Choose X, Y, Z or an oblique normal defined by azimuth from +X toward +Y and elevation above XY. Position is the signed distance along the normal in meters. **Keep ≥** or **Keep ≤** switches sides. The planes stay fixed as you move the model.
4. **Export visible part · OBJ** writes the transformed triangle surfaces in meters, clipped to all enabled planes. The new boundaries are open. Turning off a plane restores the geometry in the viewer. The original files stay untouched.

**Save studio** embeds the original triangles, selected model, visibility, transforms and cuts. Older studios with one reference still open. External models stay separate from the editable guides, clash checks, technical drawing, fuselage CAD and CFD mesh.

- Julia imports STEP or STP with OpenCASCADE and tessellates its faces in Gmsh. Declared units are converted to meters.
- OBJ and STL use the aircraft XYZ axes. Both binary and ASCII STL are supported. For a millimeter model set **Uniform scale** to `0.001`.
- GLB 2.0 uses embedded, uncompressed triangle geometry with node transforms. The importer converts Y-up to Z-up. Textures, animation and Draco compression are unsupported.
- Each file can contain up to 64 MiB and one million triangles. The full studio JSON limit is 256 MiB.

Choose **File → Technical drawing** or **Shape → Drawing** for an A3 landscape sheet in a new tab. Plan and left elevation share a scale. The isometric fits its own panel. Dimensions use the sampled loft extrema in meters. Door and ramp seams are drawn in the closed position. Dotted lines indicate internal structure and edges hidden by the skin. Toggle **Hidden lines**, download the SVG, or choose **Print / PDF**. Open a new sheet after changing the design. This is a concept drawing based on the preview triangles.

## Try the guide editor

The initial **Single-aisle** body, **Business jet** and **Tactical cargo** use the guide and station controls from `references/v1`. Switch between them using **Presets**. All lengths are in meters.

1. Select **Crown** or **Keel** in the side view to edit Z. **Half-breadth** in the top view controls the distance to the center plane and mirrors it to the other side. The orange **Max width** line controls the Z coordinate where the section reaches that half-breadth. The guides have independent handles.
2. Drag a point or enter its coordinates in the panel. Dragging the nose or changing its X moves the three guide endpoints together. The tail points also share X across both projections. Select **+ Point** in Side or Top and click where the control point belongs. The **+ Point** button in the inspector samples the selected span. Double-click an anchor and choose **Delete point**, or use the trash button in the inspector. The editor protects required endpoints and the minimum number of points. **Undo** restores a deleted point.
3. Drag the pink incoming or gold outgoing handle. For precise changes, enter the left and right tangent angles in degrees and signed curvatures in m⁻¹. **G² lock** links the two sides. Enabling it at an interior point copies the right values to the left. Unlock it to define a corner or a change in curvature.
4. Open **Cross sections**. Choose a station in the list or drag a purple **S** marker along X to position it. Adjust **Width**, **Upper** and **Lower** independently or enable **Link all exponents**. With the widest chord centered, a value of 2 for all three gives an ellipse, circular when width equals height. Higher values square off the corners. For a flatter belly on the single-aisle body, select S3 and raise **Lower** to 4.
5. Drag the gold inspection line, use the slice slider, or scrub the area plot. Inspect the YZ outline, dimensions and area. **+ At slice** inserts a station with the current interpolated shape, rounded to the slider precision. Moving the inspection slice alone leaves the solid and mesh unchanged.
6. Click the surface to center the camera and orbit on the hit point. Drag to orbit, right-drag to pan and use the wheel to zoom. **F** fits the view. Drag the gold handle to move the inspection slice. The magenta circle in the 3D toolbar shows or hides shape stations in Shaded and Wireframe. Esc closes an open menu or restores the other views. Ctrl+Z undoes an edit and Ctrl+Shift+Z redoes it.

The camera menu switches between perspective and **Parallel projection**. The CFD surface and optimization movie have independent projection selectors. Field cuts always use parallel projection. **Display** controls the light background, ground visibility and point labels. The labels use C for crown, K for keel, W for half-breadth and M for the manual max-width height. The numbers match **Optimize → Design points**.

Use **↗** in either drawing to open it in a separate tab. The side and top drawings share the model and undo history. Keep the main tab open. Use the wheel over a detail to zoom up to 80×, right-drag to pan and press **F** to fit. In the embedded view, start zooming with Alt+wheel. Point coordinates snap to 1 mm when zoomed and 0.1 mm from 8×. Close the drawing tab or choose **Return to model** to dock it.

Drag the orange **Max width** point at the tail in side view, or select it and edit **Z**. Its X stays linked to the crown and keel. When the three handles overlap, a short orange line extends the middle handle for easier picking. **+ Point** adds a handle at another X. The inspection section marks the widest chord in orange and displays its Z. The nose tangent stays horizontal in both automatic and custom modes. The automatic line blends from the nose height to the midpoint between crown and keel over the first 5% of the body length. It follows that midpoint for the rest of the body. Editing activates a separate guide initialized from this line. Choose **Recenter** to resume automatic placement. In custom mode the section uses separate upper and lower vertical distances, with at least 1% of the total height on each side of the line except at a closed tip. For instance, raising the line by 0.3 m shortens the upper half by 0.3 m and lengthens the lower half by the same amount. The top-view breadth, crown and keel stay fixed.

Double-click the nose on **Crown** or **Keel** to set one radius in side view. Double-click the **Half-breadth** nose in top view for its own radius. **Both sides** applies the radius to the two branches meeting in that projection. The common tangent is vertical. **G2** matches curvature and **G3** also makes the rate of curvature change zero at the nose. When opening older designs with unequal side radii, the editor averages the two curvature magnitudes. The separate orange **Max width** guide keeps its horizontal tangent.

Double-click either tail point and check **Keep base height fixed** in side view or **Keep base width fixed** in top view. The crown and keel then move vertically as a pair. With fixed width the mirrored points stay at their existing distance from the centerline. The two locks are independent. In circular loft mode one diameter controls both projections, so locking either fixes that diameter.

To enter a **radius of curvature** at an interior point, select a guide anchor and choose **Radius…**, or double-click the anchor. Select both sides, left only (towards the nose) or right only. Enter the magnitude in meters and choose the bend direction, or choose **Straight (∞)** to set zero curvature at the anchor. The minimum radius is 0.01 m. The two readouts show the radii achieved by the adjacent spans. Tail endpoints have one incoming side. Unequal left and right radii on a G2 or G3 join reduce it to G1 to keep the common tangent. A prescribed common G3 radius is held while matching the curvature rates. The circular loft uses its own center and radius controls.

Left-drag a rectangle on the drawing background to zoom and double-click the background to fit. These gestures work in the pop-outs too. Double-click a control point to restrict its movement. **Align with previous** and **Align with next** keep its vertical coordinate linked to the adjacent point on that guide. Choose **Free** or another movement constraint to break the link. **Fix Horizontal** permits X only, **Fix Vertical** permits the drawing's vertical axis only, and **Fix completely** holds both coordinates. On interior guide anchors choose G0 for independent sides, G1 for a common tangent, G2 to match signed curvature as well, or G3 to match the change of curvature with arc length. Under **Which side adapts?**, left means toward the nose. To keep the straight crown aft of a join, choose **Adapt left · keep right**. At the aft end of that straight span use **Adapt right · keep left**. The protected tangent and curvature drive the connected side at the chosen continuity level. Unilateral G3 adjusts a higher-order control on the adapting curve. **Both sides** shares the controls and solves G3 for the common curvature. A warning indicates when only G2 is achievable. In the circular NURBS editor, continuity follows the spline degree and knot multiplicity. Both editors save movement constraints in the project.

Save a JSON project from the project menu or **Export** before reloading. The project includes guide and station controls, the inspection location, loft settings, interior parts, the cabin layout and mesh settings. Reopen it from the project menu. Generated meshes are separate. Editing the exterior geometry or mesh settings invalidates the last mesh. If a change fails, the viewport keeps the last successful solid until the guides are valid again.

## Stretch or shorten the fuselage

1. Turn on **Shape → Geometry → Cutting plane**. Set **Plane A · X** in meters or drag the cyan A handle in either drawing or in 3D. The planes are perpendicular to X and also appear in 3D.
2. **Stretch** inserts the section at A over the requested length. **Shorten** reveals plane B and removes the highlighted span between A and B. Use corresponding sections of a parallel body for a smooth splice. Where the contours differ, the two guides meet at the average height or half-breadth, with adjacent spans recalculated. Check the combs and the fit of the interior after changing a taper.
3. With **Move layout with skin** enabled, the aft layout moves by the change in length. Decks follow at both ends. Seating blocks split by row at the cut. Rows and frames inside the removed portion disappear. Doors, equipment and pilot positions inside that portion move to the join, where they may need repositioning. Turn the switch off to leave the entire layout at its original coordinates.
4. Review the proposed length and click **Stretch** or **Shorten**. Julia checks the new loft before the change is applied. Use **Undo** to recover the previous shape and layout in one step. The previous CFD mesh becomes invalid.

On the three guide-based designs, the editor splits Bézier spans at the planes and retains the section interpolation on the unchanged intervals. Editing a split span rebuilds it from the editable end controls. Editing shape stations recomputes the cubic exponent interpolation. The simpler circular loft uses new circular controls and interpolates through the join.

## Lay out the aircraft interior

Open the **Structure** tab. Adding a part makes the skin translucent. Adjust opacity under **Display → Translucent skin** or hide all interior geometry with **Interior structure**. The structure section at the top of the panel shows the local YZ outline. Use **Section X** to inspect a deck or select a frame to inspect its opening.

| Part | Controls |
| --- | --- |
| Decks | Choose **+ Deck**, then drag the deck vertically in **Side view**, the YZ section preview or by its D handle in 3D. The active deck is green. You can also use the elevation slider or type Z. Drag **Start** and **End** in the top view or enter their X values. **Thickness** extends downward from the walking surface and represents beams and liner together. The underside is clipped against the hull at its own height. New decks start at 0.18 m. Zero leaves a single surface, as in older files. Up to 12 decks are supported. |
| Frames | Choose **Place in side view** and click at the desired X, or use **+ Frame at section**. Drag an orange frame along X. **Inward height** measures the radial distance from the local outline toward the section center. Use **Repeat frame along X** to create individually editable copies aft of the selected frame at a given pitch. The limit is 240 frames. |
| Rear pressure bulkhead | Drag the grey rim along X or enter **Rim X**. **Translucent bulkhead** lets you see through the grey cap and its supporting ring independently of skin opacity. **Skin clearance** reduces the radius of the largest circle centered on the guide section. An annular frame joins the outer skin to that circle. Choose **Hemisphere** for depth equal to the radius, enter a smaller **Depth** for a spherical cap, or set zero for a flat disk. Depth is limited by the radius and remaining length. Check the warning for intersections with the taper. |

These are conceptual layout surfaces based on the analytic guides. Frames have a minimum opening of 2% of the local radius, and the dome stops at the tail. The layout does not model material thickness, joints, loads or pressure capacity. Intersections between parts require manual review. Moving an interior part preserves the exterior flow mesh.

**Export → Interior surfaces** writes an OBJ with each part as a separate named object in meters with Z up. STEP, STL and the Gmsh flow mesh use only the exterior. The JSON project retains the editable parameters.

## Arrange a cabin and animate passengers

For a quick demonstration, open the [example cabin](http://127.0.0.1:8080/?demo=cabin) and click **Run to doors**. You can also use **Cabin → Load example cabin** on an empty deck. The single-aisle example places 156 seats in two 3+3 blocks, fills them and uses a pair of exits at each end. The layout adapts to narrower fuselages.

1. Add decks in **Structure** for multi-deck aircraft. **Active deck** is shared across **Cabin**, **Cargo**, **Cockpit** and **Aft cargo door**. Only seats, side doors, containers and service modules on that deck can be added, selected, edited or removed. Moving a deck carries its equipment with it. Remove the equipment before deleting a deck.
2. Click **+ Door**, select the type, and choose left, right or both sides. Enter the center X and Z in meters or drag the door in side view. Hold Shift to bypass snapping near the deck. **Sill to deck** aligns the opening once. Double-click the door in side view to change type and enable **Lock sill to deck**. The sill stays attached when dragging the door, resizing the opening or moving the deck. Y follows the skin at each point on the rim. Paired doors share a center X and Z.
3. Click **+ Block** for each independently editable seating area. Enter a layout such as `3+3` or `2+3+2`. Each plus sign introduces an aisle. Enter one width for every aisle or a separate value per gap, such as `0.46, 0.53`. Seat width and pitch are in meters. The first row is centered at **First row X**, and subsequent rows advance toward the tail. Changing **Rows** creates complete rows. Set **Seats** to specify an exact total including a partial last row. For example, 19 seats in 2+3+2 give two complete rows and five seats in the third.
4. Choose **Fill seats**, then **Run to doors**. Use **Open roof** and **Fit deck** to inspect the selected deck. The run covers every deck and the counters show aircraft totals. You can pause, resume, replay or change speed. **Reset** in the playback bar or the **Passengers** panel stops playback and sound, clears the timer and evacuation count, and returns everyone to their seats. Changing the geometry or cabin resets playback. Seated occupancy and layout are saved in the project. Playback position is temporary.

Each block has its own color and a numbered label such as **B1**. On the active deck, drag a block or its label in top view to move the rows and their passengers together. Side view moves the block along X. In 3D, use **Open roof** and drag a seat or a seated passenger. Hold Shift to keep Y fixed. Double-click a block in any of these views to edit its layout, dimensions, seat count, **First row X** and **Y offset** from the centerline. **Apply** commits the edits together. **Undo** reverses one drag or one group of edits.

**Panic cries** start at 30% volume when passengers move. Adjust the slider under **Passengers** or click the speaker beside the passenger count to mute or restore the previous volume. The browser synthesizes the voices locally. Switching tabs or leaving **Cabin** pauses the animation and sound.

The Type A, B, C, I, II, III and IV presets use the minimum opening width and height in [14 CFR § 25.807(a)](https://www.law.cornell.edu/cfr/text/14/25.807). These labels specify the opening size for drawing. The editor does not check exit eligibility, placement requirements or regulatory compliance. Door cutouts are visual. The exterior CAD and CFD geometry stay closed. The separate structural OBJ contains the decks, frames and bulkhead. Cabin parts are stored in JSON.

The prototype supports up to 20 door definitions, 40 seating blocks and 1,200 seats. Warnings flag common conflicts such as seats outside the deck or doors overlapping a block. Review the plan before starting. Set **External Geometry → Ground Z** or drag the gold **GND** handle vertically in the 3D view or side view. Hiding the ground preserves its elevation for slide calculations. Under **Cabin → Seats & exits**, **Show slides** displays yellow ramps from usable left door sills to the ground. Starting a run also shows them. Only left exits with their sill above the ground are eligible. Paired doors contribute their left opening. This is a scenario choice. [14 CFR Part 25 Appendix J, paragraphs (p) and (s)](https://www.law.cornell.edu/cfr/text/14/appendix-J_to_part_25) addresses exit selection and reaching the ground.

Passengers stand within the first second, follow short paths around seats and equipment, and wait for shared aisle space and access to a slide. They count as evacuated upon reaching the ground. People without a route stay by their seats. The animation uses approximate spacing and preset slide geometry. It omits stairs between decks, detailed crowd dynamics, smoke, baggage, passenger abilities and structural checks. It cannot establish evacuation time, capacity or compliance.

## Cargo, cabin services and interior clearance

Open the [cargo example](http://127.0.0.1:8080/?demo=cargo) for five LD3-45 containers, two service modules, a raised cockpit, six frames, a side door and an articulated rear opening. Select deck 1 for the aft opening or deck 2 for the cockpit. The project JSON includes these parts and the liner inset.

1. Define a deck in **Structure**. Set **Radial inset** there or under **Cargo**. The interior hull follows each guide section inward toward its center, with a default allowance of 60 mm. This radial construction can differ from a constant surface-normal offset near a taper. **Show hull** toggles the translucent surface. The checks run even when it is hidden.
2. In **Cargo**, select a deck and a ULD, then click **Add**. Use **Center X** and **Base Y** in meters or drag the unit in top view. Negative Y is left. **Duplicate** places a copy aft. An LD3 can face either way with **Overhang left**. The clearance section follows the selected load. Move **Station** or click **To frame** to inspect the nearest frame.
3. Use **Cabin → Services** to place a toilet or galley. Drag it in top or 3D view to move it across the active deck, or in side view to move it along X. Hold Shift to keep Y fixed. Edit length, width and height to match the installation. Movement of the deck carries its equipment with it. Passenger routes avoid installed footprints, including pilot seats.
4. Under **Cargo doors**, add a left or right side door. Side width runs along X. The sill height is relative to the deck. Use **Aft cargo door** for the rear opening.

| ULD | Length X | Base Y | Maximum Y span | Height |
|---|---:|---:|---:|---:|
| AKH · LD3-45 | 1.534 m | 1.562 m | 2.438 m | 1.143 m |
| AKE · LD3 | 1.534 m | 1.562 m | 2.007 m | 1.626 m |
| ALF · LD6 | 1.534 m | 3.175 m | 4.064 m | 1.626 m |
| AMP · LD9 | 2.438 m | 3.175 m | 3.175 m | 1.626 m |

These are nominal planning envelopes with simplified lower bevels. Check the actual unit before use. Dimension references include [ANA Cargo container specifications](https://www.anacargo.jp/en/int/specification/cm_container.html), [Lufthansa Cargo ULD tables](https://www.lufthansa-cargo.com/documents/d/guest/bup-training-manual#page=31) and [ULD contour and base dimensions](https://data.ntsb.gov/Docket/Document/docBLOB?FileExtension=.PDF&FileName=ULD+Report+-+Attachment+Four-Master.PDF&ID=40195263#page=6).

Red equipment and seats flag possible clashes. Expand the fit warnings to see the affected unit, station and frame. Equipment tests sample its contour along X and at every intersected frame plane. Seat checks include a simplified seated head and shoulder envelope. During playback the status reports sampled moving passenger contacts with the liner. Fit warnings do not prevent animation. Equipment overlaps use bounding boxes and the bulkhead check uses its axial zone. Expect conservative warnings and possible missed contacts between samples. These checks do not determine structural or loading safety.

## Aft cargo door

1. Choose the active deck and enable **Cut skin**. The payload is a rectangular box located by forward X, center Y and base Z. **Set on deck** aligns its base with the deck. Drag the teal center to move it and the corner to resize it. In 3D, drag **X**, **Y** or **Z** to translate the payload. Drag **L**, **W** or **H** to set each dimension. The ramp and door cuts and their areas update while you drag or type. The hinge axes stay where you placed them until you move or refit them. **+W** and **+H** adjust the side and top clearances. Side view edits X and Z, top view edits X and Y.
2. Drag the yellow handles or set **Each side** and **Top clearance**. The outer box extends both sides and the top. Only the skin within that finite box becomes a panel. Extend it beyond the tail for a clear exit. Check the reported panel areas and warnings.
3. Use the pink center handle to set the separation plane height at the payload midpoint. Drag the end to adjust pitch. The lower patch forms the ramp and the upper patch forms the door.
4. **Fit hinges to cut** estimates the two axes. Drag the orange ramp hinge and blue door hinge to place each in X and Z. Both axes run parallel to Y. Use the two angle controls independently. A positive angle initially raises points aft of the hinge. Use **Close both** to return to the original surface. Turn off **Cut skin** to remove the assembly. Undo recovers it.
5. Under **STEP surfaces**, choose **Ramp only**, **Door only**, **Cut skin only** or **Cut assembly**, then click **STEP**. The **Export → Aft assembly** shortcut downloads all three in one file. Each export uses the current hinge angles. Choose **Close both** before exporting to keep the panels in their original fitted position. The assembly requires a cut that produces both panels and a remaining skin.
6. Julia uses OpenCASCADE to trim the original loft with the clearance box and separation plane. The result is a set of zero-thickness CAD faces in millimeters, with Z up. A panel can contain multiple faces, including part of the end cap. The combined file is a static pose without mechanical joints. **Cut assembly OBJ** uses the preview triangles in meters, so its edges can differ slightly from STEP.

**Export → Solid + guides**, STL and CFD retain the original closed exterior. Glazing, side doors and equipment remain visualization layers. This tool does not check swept volumes, reinforcements, mechanisms, ground clearance or the full loading path.

## Cockpit and estimated glazing

Open **Cockpit**, select a deck and enable **Install**. Drag the blue seat in side view to set X and cushion height above the deck, or in top view for X and Y. **Pilot height** scales a fixed seated pose about the cushion. The eye follows the pilot. At 1.75 m stature the design eye is 0.80 m above the cushion and 0.12 m forward of the seat center. Older projects use the former seated eye height to estimate stature. Forward is −X. Enable **Two pilots** and turn off **Mirror** to edit each station independently. **Fit cockpit** zooms to the nose.

The blue patches show sampled sightline coverage. Drag the cyan limits to extend coverage up, down or inboard, and the purple handle to adjust the split between forward and side glazing. The margins apply to both pilots. A footprint reaching the nose can indicate that the eye is too low for the current upper guide.

[14 CFR §25.773](https://www.law.cornell.edu/cfr/text/14/25.773) sets visibility requirements without prescribing one windshield size. This prototype uses the directional guidance in [FAA AC 25.773-1, §4c](https://www.faa.gov/documentlibrary/media/advisory_circular/ac_25_773-1.pdf#page=4). The default rays run from 120° outboard to 20° inboard, with azimuth reversed for the right pilot. The tool finds the first intersection with the guide-based loft and defaults to a split at 40° outboard. It reports the projected bounding spans of the front (Y × Z) and side (X × Z) areas and the triangulated curved area per eye. Areas can overlap. Do not sum them to obtain a total glass area.

This is a preliminary clear glazing estimate. It is not a fabrication dimension or evidence of certification. The designer still needs to evaluate landing vision, binocular obstructions, instrument panel and post geometry, distortion, glare, precipitation, structural requirements and the applicable certification basis.

## Check curvature and shape

| Control | What to look for |
| --- | --- |
| **Display → 2D curvature combs** or **3D curvature combs** | Teeth follow the signed curvature of each planar guide. Each span retains its own end values to reveal jumps at anchors. Use **Teeth per span** to select 9, 17, 33, 65 or 129 teeth including endpoints. |
| **Display → Logarithmic combs** | Emphasize small curvatures while compressing peaks. For curvature κ in m⁻¹ the signed length is scale × sign(κ) × log₁₀(1 + 100 × abs(κ)). Zero stays zero. Linear mode uses scale × κ. Both views use the same settings. |
| **Display → Equal axis scale (1:1)** | Both drawings start with equal distances per meter on the two axes. The fit changes with viewport size. Disable this option to exaggerate the ordinate in the guide editor. The control polygon option reveals the intermediate Bézier poles. |
| **Shaded → Gaussian curvature** | Blue marks negative K (saddles), neutral marks near-zero K, and red marks positive K. Hover for X and K in m⁻². The legend slider changes the color range. |
| **Shaded → Zebra reflections** | Orbit the body to check for kinks and uneven transitions in reflected stripes. |
| **Display → Cut at inspection slice** | Hide the part forward of the slice for inspection. This hides the 3D combs and leaves the exported solid intact. |
| **Export → Area distribution** | Download 161 evenly spaced samples of X, full width, full height, center Z and cross-sectional area as CSV. |

### Geometry and accuracy

Each guide has 2–32 ordered anchors. Adjacent anchors define a quintic Bézier span using endpoint position, tangent and curvature. The guide solver constrains the intermediate poles to keep X monotone. Extreme tangent and curvature requests can be limited by this constraint. The guide combs use the analytic first and second derivatives of the resulting spans.

The body uses the common X interval of the crown, keel and half-breadth guides, which must be at least 1 m long. Keep successive points on each guide and successive stations at least 0.05 m apart. The crown must stay above the keel and the half-breadth must be positive in the interior. At either end, close both dimensions to a point or leave both positive for a planar cap.

At each X the crown and keel determine total height. The Max width guide locates the widest chord vertically and the half-breadth guide determines its half-width. The area CSV includes both the geometric midpoint and the maximum-width elevation. The 1–24 shape stations specify Lamé exponents between 0.6 and 6. A natural cubic spline interpolates each exponent in X, holding its end values outside the stations. The outline uses signed powers of cosine for Y and sine for Z, with powers of 2 divided by the corresponding exponent. The area graph uses a 192-point polygon at each sample.

Julia resamples the sections by arc length within each quadrant and interpolates the rings with a periodic cubic B-spline around the body and cubic splines along it. **Loft slices** sets a target of 24–140 axial samples. The solver includes anchors and stations, concentrates samples near the ends and separates spans at tangent breaks. The resulting CAD skin approximates the analytic guides between samples.

Gaussian curvature is the product of the two principal curvatures on the OpenCASCADE skin. The viewport interpolates a 97 × 161 grid and uses a robust initial color range so outliers do not hide smaller changes. Values at pointed ends are sampled slightly inside the skin. Treat readings near tips and sharp joins as approximate. Curvature can be undefined on a crease. The guide lock constrains the planar guide, while surface continuity also depends on the other guides, section shapes and loft fit.

## Circular loft

Choose **Presets → Circular loft** to use the original editor. Projects saved with the original circular controls open in this mode.

1. Drag a handle in **Side view** or **Top view**. Horizontal movement changes X. Vertical movement changes the radius shared by both views.
2. Shift-drag to move the section center vertically in the chosen view. Side controls Z and top controls Y. You can also type coordinates in **Properties**. All distances are in meters.
3. Use **Weight** to change the pull of a guide control point. Use **Add point** and **Delete** to edit the control polygon. Ctrl+Z undoes an edit and Ctrl+Shift+Z redoes it.
4. Choose a quadratic or cubic guide and a section count. More sections sample the guides more densely. The **Show sections** toggle controls the surface grid.

Each control stores `x, y, z, r, w`. A clamped uniform rational B-spline interpolates center coordinates and radius in homogeneous coordinates. The displayed control polygon generally lies off the evaluated curve. The highlighted ring follows the actual surface at the selected X. The radius in Properties belongs to the selected control.

Julia samples 9–49 circles in parallel YZ planes and uses [OpenCASCADE through-sections lofting](https://gmsh.info/doc/texinfo/gmsh.html#Namespace-gmsh_002fmodel_002focc) with flat end caps. X starts at zero and increases along the body. The minimum radius is 0.04 m. Curved centerlines retain parallel section planes. Changing the guides invalidates any generated mesh.

## Wings and tails

Select **Wings & tails → Generate all** to add the main wing, horizontal tail and vertical fin. The single-aisle starter has a 34 m wing with 2° incidence, a 12.8 m horizontal tail and a 7.8 m fin. These are illustrative dimensions. Use the selector to edit or disable one surface at a time. **Fuselage only** disables all three while retaining their dimensions.

Enter root leading-edge X and Z in metres at the centreline. Span includes both halves of a horizontal surface. Fin height starts at its root. Sweep is the leading-edge angle measured from the span direction. Dihedral raises the tips and positive incidence lowers the trailing edge about the leading edge. Thickness is a percentage of the local chord. Each panel uses a linearly tapered, symmetric NACA 00xx profile with a closed trailing edge. Gross area includes the buried portion.

The tab shows side and top projections alongside the 3D preview. To keep these outlines visible while editing the fuselage, turn on **Display → Wing & tail contours**. This option follows the enabled lifting surfaces and is saved with the studio. It leaves the geometry and mesh unchanged. OpenCASCADE fuses the enabled surfaces with the fuselage for STEP, STL and meshing. Each attachment needs to intersect the aircraft. Mesh the exterior to inspect the actual junctions. The loft properties, curvature display, technical sheet, SolidCraft patch, cabin and aft cutting tools still describe the fuselage. Studio and project files retain the surface definitions. Older files open with the surfaces disabled.

## Export and mesh

**Export → Solid + guides** downloads the closed fuselage plus independent B-spline curves in STEP. Enable wireframe or construction geometry in the receiving CAD program. The guide-based design exports crown, keel, both half-breadth projections, the maximum-width elevation and both 3D skin rails. Circular designs include four silhouette guides and their centerline. The browser also includes the original guides with the aft assembly and cut skin. Individual door and ramp files contain only their selected faces. The STEP writer uses millimeters, so a 12 m design exports as 12,000 mm.

**Export → Export to Solidraft** (also under **File**) creates a native SolidCraft `.sc` file. Install SolidCraft on the machine running Julia. Fuselator looks for `solidcraft-cli` in the normal installation directory and on PATH. Set `SOLIDCRAFT_CLI` to its absolute executable path before launching Julia to use a different installation. This optional feature was tested with SolidCraft 0.67.1 on Windows.

The export transfers the uncut loft as a single B-spline skin with a separate planar cap at each open end. Julia builds a guide-free OpenCASCADE body, saves it through SolidCraft, removes the temporary STEP and reopens the native file to check closure, length, face count and the full-length control net. The file contains a base feature. Keep the studio to edit Fuselator parameters and interior details. Circular designs use a rational patch directly from the weighted guides. **Smooth sharp guide joins** separates repeated knots very slightly at tangent breaks so SolidCraft can edit the patch. Turn it off to preserve the exact crease. Review any SolidCraft repair warnings before editing.

**Export → Surface** generates a triangulated STL at a nominal size of L/120 with a 0.06 m minimum. STL and Gmsh mesh coordinates are in meters. Set the import units explicitly in tools that assume millimeters for unitless STL files.

Choose **Aerodynamics** or the header **Generate mesh** button. Set a target wall element size and select one of the two domains.

| Domain | Elements | Physical groups |
| --- | --- | --- |
| Body surface | Closed triangle shell | `body` |
| External flow | Air tetrahedra and boundary triangles | `fluid`, `body`, `inlet`, `outlet` and, where applicable, `farfield` and `symmetry` |

The external box defaults to one body length ahead of the nose and two behind the tail, with a total width and height of two body lengths. **Before nose** and **After tail** are clearances. **Full width Y** and **Height Z** are full dimensions centered on Y = Z = 0. Increase them if the box would intersect the fuselage. The body is subtracted from the box. Element size increases with distance from the wall. Boundary normals point out of the meshed domain.

Under **Aerodynamics → Flow direction**, enter angle of attack α and sideslip β in degrees, each strictly between −90° and 90°. The freestream vector in aircraft axes is speed × (cos α cos β, sin β, sin α cos β). Positive α tilts the flow toward +Z and positive β toward +Y. For XCALibre, outer faces receiving the flow become inlets, downstream faces become outlets and parallel faces use free slip. SU2 uses a freestream far-field condition on all three outer groups. Regenerate the mesh after editing the angles.

For symmetric geometry at zero sideslip, enable **Half model · XZ symmetry** to mesh Y ≥ 0. The width input stays the full width. The computed domain extends to half that width. The Y = 0 plane uses free slip. Any nonzero β or off-centre circular guide disables symmetry with a warning. Set β back to zero and enable the option again to restore a half model. Wall data, streamlines and field cuts show the simulated half. Reported forces include its mirror, doubling X and Z and cancelling Y.

Use **Fit domain** to preview the box before meshing. **Fit body** zooms back to the aircraft. Click **Generate mesh** in the panel. Enable **Domain triangles** to see inlet, outlet, farfield and symmetry faces in separate colors. **Volume mesh** offers the tetrahedral edges or a movable X, Y or Z plane intersecting actual Gmsh cells. Turn off **Fuselage triangles** for an unobstructed view of the opening. Use **Download .msh** or **Export** for the complete mesh, independent of visible layers.

### Wall size and available hardware

The Aerodynamics panel accepts any positive, finite wall target in metres. Gmsh can make smaller elements where the surface bends. **Hardware estimate** shows an approximate triangle or tetrahedron count, the estimated RAM and temporary storage against their current budgets, and CPU threads. **Refresh** samples the machine again. After generation the panel uses the actual counts. A finer wall increases the surface work roughly with the inverse square of size. A refined wake also adds a volume cost that grows with the inverse cube.

Julia budgets 65% of currently available RAM and 70% of free space on the temporary drive. It checks the estimate before meshing, checks the resulting mesh before packaging and rechecks available resources before solving. If a target exceeds the budget, **Use suggested size** applies a coarser estimate with extra headroom. It never silently changes your input. You can also disable wake refinement or generate a mesh without a CFD case. Estimates are conservative planning allowances. Actual usage varies with shape, mesh quality, software and other workloads. For large meshes start with a section view instead of displaying every tetrahedral edge.

For large external meshes Fuselator pairs Delaunay surface meshing with the parallel HXT tetrahedral mesher when available. Small cases and other Gmsh builds keep the standard Gmsh defaults. On machines with more than four logical processors, Fuselator normally allows one worker per pair of logical CPUs. Set `FUSELATOR_THREADS` before launch to choose a different maximum up to the number of logical CPUs. The app scales solver threads with the actual number of tetrahedra, allocating one per 75,000 cells up to that maximum. Meshing and both CFD solvers run on the CPU. The browser uses WebGL for display.

**Use finest estimated size** sets the external mesh target to the smallest size predicted to fit the current budget, rounded up to two significant digits. It accounts for the enabled surfaces and wake refinement. The estimate changes as other programs use or release memory. A finer target can increase solution time substantially. Use **Refresh** before starting a large job.

## Choose a CFD solver

Select **Aerodynamics → CFD solver** at the top of the panel. **XCALibre** is the default for new projects and older studies. **SU2** uses the same Mach or speed inputs, angles, symmetry, box and target size. Switching solvers invalidates the previously generated case. **Run CFD** regenerates it automatically. Previous results retain the original solver label. Studio files save the selected solver.

### Run SU2

1. Select **SU2 · Native**, choose **External flow · Tetrahedra** and leave **SU2 case** enabled. Choose incompressible flow or enable **Compressible air** and enter Mach, temperature and pressure. Choose **Half model · XZ symmetry** only for symmetric aircraft with zero sideslip.
2. Select **Run CFD**. During startup Julia locates SU2_CFD or downloads the [official SU2 8.6.0 release](https://github.com/su2code/SU2/releases/tag/v8.6.0). It verifies the pinned SHA-256 checksum and installs only SU2_CFD under the Julia depot's `fuselator/su2` directory. The x86-64 Windows and Linux builds use OpenMP. The x86-64 macOS build runs serially. On other platforms provide a compatible native SU2 8.6 installation. To select a local build, set `FUSELATOR_SU2_CFD` to the executable or `SU2_RUN` to the bin folder before launching. The search order is these overrides, the verified cache, then PATH.
3. **View results** shows surface Cp and gauge pressure, streamlines, flow cuts, forces and residuals. SU2 solves on vertices. Fuselator averages vertex Cp on each wall triangle and averages the volume fields at the tetrahedron centroid. It converts dynamic eddy viscosity to kinematic viscosity at the nodes. The solver's original nodal solution is available in **Download solved ZIP** as `flow.vtu`, `surface.vtu` and `restart.csv`. The archive can be reopened through **Open results ZIP**.
4. For a terminal run, choose **Generate mesh → SU2 · Mesh + CFG + Julia (.zip)**. Extract into a fresh folder and run `julia --threads=auto run.jl`. The native files can also run with `SU2_CFD case.cfg`. Keep the case files and solver outputs at the ZIP root if you repackage results for Fuselator.

The Julia interface in [SU2.jl](src/su2/SU2.jl) implements the steady single-zone direct workflow of SU2's [run interface](https://github.com/su2code/SU2/blob/v8.6.0/SU2_PY/SU2/run/interface.py) and [direct driver](https://github.com/su2code/SU2/blob/v8.6.0/SU2_PY/SU2/run/direct.py). It writes native tetrahedra and markers, prepares solver parameters, starts and tracks the native executable, reads the history and retrieves aerodynamic loads. `SU2.direct(folder; threads=4)` returns iteration history, coefficients, dimensional forces and output paths. The executable performs the numerical solve. There is no Python runtime or Python package dependency. The separate Optimize tab runs SU2 continuous adjoints through Julia. Interactive in-process callbacks and multizone coupling are outside the current interface.

The steady SU2 cases use RANS or INC_RANS with SST, first-order convection, constant dynamic viscosity set from freestream density and the specified kinematic viscosity, and an adiabatic no-slip body. Far-field conditions apply on the external box and symmetry applies only on the XZ cut. The reference area is 1 m². Native force coefficients are for the simulated domain. The viewer reports forces in N using SU2's reference force and reflects half-model loads. The SU2 history stores log₁₀ RMS residuals. The viewer plots their magnitudes for the flow, energy when enabled, and both turbulence equations. Inspect the residuals, loads and temperature before interpreting a run. The tetrahedral grid lacks prism layers and these settings are intended for initial analysis.

## Optimize the fuselage with an adjoint

1. Load a guide-based project or select **Presets → Single-aisle**, then **Optimize**. Optimization uses native SU2 regardless of the choice in Aerodynamics. The circular editor lacks independent crown, keel and breadth controls.
2. Select **Euler**, **RANS · Spalart–Allmaras** or **RANS · k–ω SST**. For a complete aircraft case, enable the desired surfaces in **Wings & tails** and check **Include enabled wings and tails**. The design variables belong to the fuselage. The wing, horizontal tail and fin keep their airfoils, incidence and planforms. The mesh slides along their spanwise rulings to follow each change in the fuselage intersection.
3. Set Mach, attack, sideslip, fixed full reference area in m² and target wall size. **From Aerodynamics** copies flow conditions, wall size and symmetry when compatible. Optimization uses the box specified in Aerodynamics. XZ symmetry requires zero sideslip at every active flight condition and an Euler case. If the study uses RANS, choose **Switch to Euler half model** below the symmetry checkbox to optimize pressure drag. This excludes skin friction. Viscous studies use the full domain because of residual problems observed at wall/symmetry intersections. Enter the full reference area even for half cases. Fuselator halves it for SU2.
4. For a second flight condition specify its Mach, angles and weight. A second weight of 30% gives the original condition 70%. Each condition gets a separate direct and adjoint solve. The objective and optional lift floor use weighted coefficients. The flow box, reference area and atmospheric conditions are common.
5. Under **Design points**, select the coordinates that can change. X is longitudinal, Y is half-breadth and Z is height. A horizontal constraint allows only X, a vertical constraint allows only the ordinate, and fixed points and split spans stay in place. Aligned ordinates follow their parent point. The nose stays fixed. **Base Z** at the last crown point translates the aft crown, keel and manual max-width endpoint together, preserving the base X, width and height. Clear it to hold the base centre fixed. It is unavailable if an affected endpoint cannot move vertically or touches a split span. **Base Z step & travel multiplier** scales the vertical translation limits. The optimizer refits automatic G3 radii, preserves fixed radii and one-sided adaptation, and checks continuity using the actual Bézier derivatives. **X step & travel multiplier** scales the X bounds relative to those on Y and Z.
   - By default only permitted coordinates are selected. **Show point labels** identifies the same points in the drawings and 3D view. **Include tangent angles** and **Include curvature values** enable additional checkboxes for each independent angle θ in degrees and signed curvature κ in m⁻¹.
   - L and R distinguish the incoming and outgoing spans. A linked value has one checkbox. G1 shares angles and G2 also shares curvatures. Fully fixed points, prescribed radii, vertical nose tangents and automatically solved G3 curvatures remain protected. The crown nose curvature controls both sides in elevation.
   - Set separate step and total travel limits for the enabled variables. Initial limits are 1° per step and 8° total for angles, and 0.01 m⁻¹ per step and 0.08 m⁻¹ total for curvatures. Save a studio to retain this selection.
6. Set the step, total travel and minimum volume as a percentage of the original **fuselage** volume. **Protect cabin dimensions** samples exterior guide width and height at 201 X stations. This check covers the given interval. Inspect actual clearances to the finished liner, structure, passengers and equipment separately.
7. For a lift floor, enable **Constrain lift**. The starting shape must meet the specified minimum. A second adjoint supplies lift derivatives for the constrained search. Angle of attack stays fixed and lift can vary above the minimum.
8. Select **Run optimization**. Check the per-condition drag and lift, solver RMS, guide changes and projected derivatives. For **Verify best shape on a finer grid**, set a smaller wall size. The server meshes the baseline, deforms that finer grid to the final shape and repeats both direct calculations. If the deformation would collapse cells, the server meshes the final CAD shape separately and reports **Independent finer grids**. Check small differences for sensitivity to remeshing. Apply stays disabled if the improvement or lift floor fails on the finer mesh.
9. **Apply best shape** changes the guides as one undoable edit, keeping the rest of the studio. The loft and included lifting surfaces must still match the original. **Save studio** preserves the setup. Save **Study ZIP** before another study or server shutdown. It includes available projects, histories, solver logs, forces, configurations, grids, sensitivities and `study.json`. Successful changes include a STEP export with guides and `convergence.csv`. Use **File → Load studio** for the design JSON files. An inconclusive refinement check labels the candidate files `unconfirmed`. Regenerate direct restarts by running `SU2_CFD direct.cfg` before `SU2_CFD adjoint.cfg` or `SU2_CFD lift.cfg` in each relevant folder.

### Protect the payload

The default constraint prevents the outer loft from entering the payload spheres. It allows extra space. To keep a close-fitting shape during drag optimization, enable **Optimize → Limit payload clearances** and enter a minimum and maximum in millimetres. Each sphere must already be in this range. For a mirrored pair the smaller of the two gaps is used. The optimizer projects the step against both limits and measures the actual distances in OpenCASCADE before accepting the shape. These limits apply to the exterior skin. Include any structural allowance in the sphere radii or minimum clearance.

The volume percentage applies to the shape at the start of that run. If a smaller payload envelope needs much less volume, save a separate fitted design before starting aerodynamic refinement. The protected cabin dimensions and guide constraints remain active.

1. In **Payload constraints**, select **+ Sphere** to place a sphere at the inspection station. Enter its X, Y, Z and radius in metres. Drag the gold centre in side view to edit X and Z, or in top view to edit X and Y. **Copy** duplicates the selected sphere. **Show spheres** controls visibility only. Both ordinary project files and studio files preserve the spheres.
   - **Symmetric about XZ** reflects the centre from Y to −Y. Drag either centre to move the pair. One number and one clearance cover both sides. A centre at Y = 0 stays single. **Mirror all spheres** applies symmetry to the list. This option is independent of CFD domain symmetry.
   - **Payload constraints** shows the YZ section at the gold X handle. Drag the handle to inspect a different slice. Double-click **↔ X** or choose **Snap X…** to match any guide control, existing sphere centre or shape station. The slice moves once, preserving the original X precision.
   - Choose **Move to slice X** to move an existing sphere to that plane without changing Y or Z. **Slice at sphere** moves the inspection plane to the sphere. Enable **Snap drags and copies to slice X** to keep new copies and side or top drags in that plane. Moving the inspection handle alone leaves all constraints fixed.
   - In **Payload constraints** or **Cross sections**, choose a station, enter the radius and optionally enable **Mirror new sphere about XZ**. Choose **+ Sphere here** and click the YZ graph. The centre uses the displayed inspection X. Drag the centre to edit Y and Z. Dashed circles represent intersections with spheres centred at other X positions. Moving a station leaves existing spheres at their original X.
   - Choose **Pop out ↗** to edit the same section in another tab. The station selector, exponents, spheres and undo history are shared. Use the wheel to zoom, Shift-drag to pan and double-click to fit. In the embedded graph use Ctrl+wheel to zoom.
2. Select **Check fit** to find the smallest signed clearance. Select another sphere to see its clearance. Every sphere must fit within the exterior fuselage loft, including the end caps. Include any required allowance for skin, frames, lining or installation in the radius. The test only protects the space occupied by the specified balls. A collection of balls leaves gaps between them.
3. During optimization the centres and radii stay fixed in aircraft coordinates. Julia projects the proposed descent onto the linearized constraints, then checks each actual candidate with OpenCASCADE. The centre must be inside the closed fuselage and the nearest boundary must be at least one radius away. An infeasible baseline stops the study before meshing. Infeasible trials are rejected before CFD. Positive and negative Y are both checked on the complete fuselage, including when CFD uses XZ symmetry.
4. The **Study ZIP** includes `constraints.csv` with the actual base dimensions, maximum interior G3 rate mismatch and all sphere gaps at every accepted step. In the movie, **Payload** toggles the markers. Click **Final gap** to compare at the closest sphere's centre at true scale. The displayed gap is the minimum over the whole sphere in 3D. A sampled cross section may show a different separation. Only accepted shapes are verified. Interpolated frames and magnified motion are visual aids.

Run `julia examples/payload.jl` for the supplied `Studies/single_aisle/transonic.json` study. This example uses seven demonstration spheres, the enabled wing and tails, Mach 0.70, zero attack and sideslip, an Euler half-model and six requested steps. The trial limits allow 0.25 m per transverse coordinate and 1 m along X per step. Total limits are 1 m transverse and 4 m longitudinal. The minimum volume is 80% of the starting fuselage. This demonstration minimizes pressure drag at fixed incidence without a lift floor. It uses 0.93 m and 0.70 m mesh targets for turnaround. Use `julia examples/verify_payload.jl exports/Payload-M070-...` with the resulting folder name to reconstruct and check the accepted shapes against the source study.

### Tailstrike clearance

Under **Payload constraints → Tailstrike**, enable the check for a guide-based fuselage. Enter the landing gear contact X, Y and Z in metres or drag **G X**, **G Y** and **G Z** in 3D. **Use ground Z** and **Use slice X** copy the displayed coordinates once. The initial reference is on the centreline at 58% of the fuselage length and the current ground elevation. Set the actual contact point for your design.

- The orange ground plane rises towards the tail at **Pitch** (initially 10°).
- The purple plane rotates about aircraft X by **Bank** (initially +5°), then about fixed aircraft Y by **Banked pitch** (initially 10°). Both rotations pivot at the same gear contact. Positive bank raises the +Y side. Reverse the sign to check the opposite bank.
- With X increasing aft and Z up, the plane elevation relative to gear contact is ΔZ = ΔX tan(θ) + ΔY tan(φ) / cos(θ). The orange plane uses φ = 0. The dashed side-view trace is the banked plane at Y = 0. **Display → Tailstrike planes** changes visibility only.
- Julia checks the signed perpendicular gap to both infinite planes using the continuous cubic spline surface supplied to OpenCASCADE. The finite rectangles are display aids. The optimizer checks the original fuselage, projects proposed steps against both constraints and rejects intersecting shapes before solving. It checks the full fuselage even in a symmetric CFD study. **Tailstrike** in the movie and comparison toggles both planes and the gear marker. Move the cross-section slider aft of the gear to see the plane traces in Y–Z. The legend shows the nearest accepted step's true-scale base elevation and both signed gaps, even during interpolation or magnified playback. The initial and final results appear in the table. Each accepted step is recorded in `constraints.csv`.
- The check covers the exterior fuselage loft. Lifting surfaces, gear struts, engines and imported models are outside this clearance calculation.

### Play a shape movie or compare designs

After at least one accepted step, open **Optimize → Shape movie** or **Compare shapes**. For a saved run, choose **Optimize → Open study ZIP** and select the archive containing `baseline.json` and `study.json`. Earlier optimization ZIPs also work. The replay uses the study's original loft, even if a different project is open. It leaves the editor and undo history unchanged and runs no CFD.

- **Movie** starts at the initial shape. Pause, drag the timeline, step through accepted designs, adjust the speed or toggle looping. Julia rebuilds every accepted OpenCASCADE loft. Playback interpolates corresponding surface samples between steps. Intermediate frames are labeled, and aerodynamic values are shown only for solved shapes. Rejected trials and direction probes are excluded.
- **Compare** shows the original above the last accepted shape. Both views share one orthographic scale, orientation and zoom. Choose Isometric, Side or Top. Drag to orbit, Shift-drag to pan, scroll to zoom and double-click to fit. In aircraft studies you can hide the fixed wings and tails.
- **Normal shift** shows signed displacement along the original outward skin normal. Blue moves inward, orange outward. The color scale stays fixed throughout the movie. Magnify changes up to 20× for inspection. Magnification affects the drawing only and can exaggerate intersections.
- Move the **Cross section** slider to see the initial outline dashed against the displayed section. **Peak shift** jumps to the station with the largest absolute normal displacement in the final sampled surface. Width and height changes are in real millimetres and use the sampled loft. The table compares the original and last accepted CFD results. A missing lift result is shown as a dash.

- **Save movie** downloads a self-contained HTML file. Open it in a WebGL-enabled browser to play the movie, compare shapes and inspect sections offline. It includes the sampled geometry and results, so the viewer needs neither Julia nor an internet connection.

### Viscous calculations and validation

- Euler optimizes inviscid pressure drag. RANS optimizes total drag including wall friction, with an adiabatic no-slip boundary and Sutherland viscosity. The [continuous viscous adjoint](https://github.com/su2code/SU2/blob/v8.6.0/SU2_CFD/src/solvers/CAdjNSSolver.cpp) uses frozen viscosity. The separate drag and lift equations use the same direct restart. This is a steady, first-order Roe calculation for preliminary design.
- Set the prism count, nominal first height in **mm** and growth factor. Zero layers leaves the tetrahedra unchanged. Positive counts add triangular prisms and move the tetrahedral core. Near intersections, local layer heights taper to avoid folding. The solver rejects invalid prism Jacobians and tetrahedra with a signed volume ratio at or below 0.15. Check wall resolution and layer coverage carefully. An unlayered grid can produce negligible friction, and very thin, distorted layers can prevent adjoint convergence.
- **Use Euler adjoints for RANS search directions** is an explicit alternative when the viscous adjoint is unstable. It solves a separate Euler flow and adjoint on the tetrahedral grid. The baseline, direction probes, lift and drag checks, trial acceptance and mesh verification all use RANS. The reported projected gradient belongs to the Euler model. There is no automatic switch on failure.
- Julia projects integrated SU2 wall sensitivities onto CAD velocities computed with guide perturbations of ±0.1 mm, ±0.001° or ±0.0001 m⁻¹ depending on the selected variable. At a limit a one-sided difference may be used. The two-sided flow check at ±¼ of the proposed step is mandatory for RANS and optional for Euler. A reversed or unresolved first direction stops the search. Continuous and numerical derivatives can differ substantially on coarse meshes.
- Projected steepest descent, mesh deformation and step halving enforce displacement and volume bounds. Each proposed shape needs a direct solve with positive drag and a reduction larger than the combined recent drag variation. The maximum final RMS across equations must be at most 10⁻⁴ for direct and adjoint runs. If a solve fails, inspect the ZIP, wall spacing, mesh quality, adjoint CFL and iteration settings. Check grid convergence and the suitability of the turbulence model before making engineering decisions.

### Aircraft and viscous examples

Run these commands from the project directory. Each writes a new folder and ZIP to `exports`. Mesh generation and convergence can vary between runs.

| Command | Study |
|---|---|
| `julia examples/aircraft_optimization.jl aircraft` | Mach 0.77 at 2° attack, all three lifting surfaces, drag and lift adjoints, a 0.035 lift floor, a protected cabin interval and a finer-grid check. |
| `julia examples/aircraft_optimization.jl viscous` | Mach 0.70 isolated fuselage, three prism layers, Euler search direction with Spalart–Allmaras RANS acceptance and both probes. |
| `julia examples/aircraft_optimization.jl rans` | Full-domain frozen-viscosity RANS adjoint test on tetrahedra, 99% minimum volume. This checks the solver path. Its coarse unlayered grid under-resolves friction. |

In the aircraft example CD decreased from 0.023775 to 0.023210 (2.38%) and from 0.030657 to 0.030081 (1.88%) on the finer grid. CL decreased from 0.103083 to 0.101152 on the design grid. The mixed viscous example reduced CD by 0.45% with a slight increase in its friction component. These coarse-grid examples demonstrate the optimization workflow. The changes in absolute loads with mesh size warrant further refinement.

In the unlayered RANS test the frozen-viscosity adjoint converged, but the predicted slope (−6.91 × 10⁻⁹) differed by about six orders of magnitude from the direct estimate (−0.007684). Only its sign agreed. The direct solve accepted a shape with less volume. Treat that example as a solver integration test. The same adjoint diverged on the three-layer test grid, and the optimizer rejected it.

### Example at Mach 0.88

Run `julia examples/adjoint.jl` from the repository root. The script creates a unique folder in `exports`, optimizes seven ordinates on the single-aisle preset, exports STEP with guides and compares both shapes again on a separately generated finer grid. The defaults use zero attack and sideslip, XZ symmetry, a 12.4 m² reference area, two optimization steps, 0.10 m per step, 0.25 m total travel and 100% minimum volume.

| Wall target | Half-model tetrahedra | Initial Cᴅ | Final Cᴅ | Change |
|---|---:|---:|---:|---:|
| 0.62 m | 19,168 | 0.199195 | 0.192918 | −3.15% |
| 0.40 m verification | 30,842 | 0.215758 | 0.209797 | −2.76% |

This example increased enclosed volume from 356.053 to 356.284 m³. The first predicted directional slope was −0.002855 and the two-sided flow estimate was −0.003614. These results illustrate the search direction and mesh dependence. Gmsh triangulation and the exact numbers can vary between runs.

## Run an aircraft case with XCALibre

1. In **Aerodynamics**, choose **External flow · Tetrahedra**. Set the target wall size and box dimensions. **Refine aft wake** adds a graded zone from 90% of body length to 0.75 lengths behind the tail, clipped by the box. Its target size is 1.5 times the wall size.
2. Enable **XCALibre case** and enter inlet speed, air density, kinematic viscosity and a maximum iteration count. For a first run with the single-aisle preset, try 0.65 m wall elements, wake refinement, 30 m/s and 2,000 iterations. Use **Generate mesh** to inspect the cells first, or go straight to **Run CFD** at the top of Mesh.
3. **Run CFD** builds a mesh if needed and starts a separate Julia process. Startup installs dependencies and the first case can take several minutes to compile. Fuselator uses a local `XCALibre.jl-main` folder next to `server.jl`, or the checkout specified by `XCALIBRE_PATH`. Otherwise Julia installs XCALibre 0.7.0. Packages are reused in a dedicated environment in the Julia depot. Keep the Julia server running. One case can solve at a time. Use **Solver log** for details or **Cancel run** to stop.
4. The viewer opens when the run finishes if you are in Aerodynamics. Use **View results** to return. **Surface** shows the pressure coefficient (Cp) sampled from adjacent fluid cells or gauge pressure in Pa. **Surface streamlines** starts enabled. Adjust **Lines** for the number of seeds around the cross section, and **Seed X** to move that section along the fuselage. White arrows indicate flow direction. Drag to orbit, Shift-drag to pan and scroll to zoom. Hover to probe a face.
5. In **Field cut**, choose **Y** for a side view, **Z** for a plan view, or **X** for a cross section. Drag the slider or enter a coordinate in metres. Choose speed, a velocity component, pressure, Cp or a turbulence field. Each polygon shows the value of the intersected tetrahedron. Turn on **Mesh edges** to see those footprints. Use **Fit domain** to see the wake, **Fit body** for a close view, or turn off **Automatic colour range** to compare stations on a fixed scale.
6. Check convergence, residual history and flux imbalance before interpreting forces. **Limit reached** means the result is provisional. For a longer solve, raise the limit and run again. Check grid sensitivity separately. There are no prism layers.
7. **Download solved ZIP** saves the mesh, case, log, solver scripts and results. Use **Aerodynamics → Open results ZIP** to view it again without extracting it or changing the design. This reads numerical data only. It also works with earlier solved Fuselator archives containing `case.toml`, `fuselage.unv` and the matching `results/` directory at their root. The reader budgets up to one tenth of the RAM allowance for the compressed archive and checks decoded sizes separately. Classic ZIP file sizes and offsets must fit 32 bits. Browser and GPU memory can also constrain very large views. Save the ZIP before closing the server. Studio files retain the settings only.

### Mach number and compressible air

For the swept aircraft choose **Wings & tails → Generate all → Set up CFD**. Enable **Compressible air** under **XCALibre case**. Enter Mach 0.70, static temperature 288.15 K, static pressure 101325 Pa and kinematic viscosity 1.46e-5 m²/s for the sea-level example. Julia computes 238.20 m/s and 1.2250 kg/m³ from the perfect-gas relations with γ = 1.4 and R = 287.05 J/(kg·K). The viscosity remains a user input. The default freestream points along +X. Wing incidence changes the geometry independently of aircraft angle of attack.

This experimental mode uses XCALibre's steady compressible k–ω RANS solver with sensible enthalpy, first-order upwind fluxes and SIMPLEC coupling. It specifies velocity, static pressure and temperature at the upstream patch, extrapolates downstream and uses slip outer walls and an adiabatic no-slip aircraft. Test domain sensitivity, especially at subsonic inlets. Mach inputs are supported from 0.01 to 0.99. Only exploratory use is intended. Shock position, wave drag and separation require further validation.

In **Field cut** select **Mach number** or **Static temperature** for a compressible solution. VTU pressure is absolute in Pa. Both plots use the pressure difference from the freestream and Cp uses the freestream dynamic pressure. The plotted residuals cover momentum and pressure. Review the energy and turbulence equations in the log as well. A run that reaches the iteration limit can still be inspected.

The viewer flags a peak static temperature more than 5% above the calculated freestream total temperature. This is a screening heuristic for the current adiabatic setup. Investigate such overshoots even if the plotted residuals look small.

### Interpreting surface streamlines

Velocity is zero on a stationary no-slip wall. Fuselator approximates near-wall flow direction by matching every wall triangle to its adjacent fluid tetrahedron, projecting that cell's velocity onto the triangle, then averaging the tangential vectors at shared vertices using face area weights. The viewer integrates in both directions from each seed, moving across connected wall faces. Paths can stop at stagnation points, missing neighbours or repeated faces. The curves are a qualitative guide to near-wall flow. Use a boundary-layer-resolved mesh and verified wall shear stresses for separation analysis.

The viewer derives these paths from the saved velocity and mesh. **Aerodynamics → Open results ZIP** works with existing solved cases. No additional CFD run is required. Incompressible mode retains its 100 m/s speed limit.

### Optional terminal workflow

1. Click **Generate mesh**. The browser reports the number of faces on each patch, the volume and the lowest signed inverse condition number (SICN). Lower positive SICN values indicate more distorted elements.
2. Use **XCALibre · UNV + Julia (.zip)** or **Export → XCALibre case**. Extract the whole archive. The UNV file uses the same tetrahedra as the Gmsh mesh shown in the viewer. Changing the geometry or mesh settings invalidates both downloads. You can also edit the flow values in the extracted `case.toml` without regenerating the mesh.
3. Open a terminal in the extracted folder. To use your checkout on Windows, run the following commands. Substitute your own path if necessary.

```powershell
julia run.jl --check "C:\path\to\XCALibre.jl-main"
julia run.jl
```

The runner sets up an isolated Julia environment beside the mesh. It can also find `XCALibre.jl-main` in the case folder or one or two directories above it, or use `XCALIBRE_PATH`. With no local source the default is registered XCALibre 0.7.0. The Fuselator server needs no solver installation. If you already have XCALibre loaded, use `UNV3D_mesh("fuselage.unv", scale=1.0)` in Julia.

The UNV exporter uses meters, contiguous one-based node IDs and datasets 2411, 2412 and 2467. Element type 41 triangles precede the type 111 tetrahedra. The group table contains only boundary faces. Fuselator checks incidence, winding, signed quality and cell volume. The runner independently checks connectivity, geometry, patch counts, inlet and outlet directions and volume after XCALibre reads the file.

| Patch | Incompressible flow condition |
|---|---|
| `inlet` | Uniform freestream velocity, zero pressure gradient |
| `outlet` | Zero gauge pressure, zero velocity gradient |
| `farfield` | Free slip on outer faces parallel to the flow |
| `symmetry` | Free slip on the XZ cut of a half model |
| `body` | Stationary no-slip fuselage, k–ω wall functions |

The included case uses a steady incompressible isothermal k–ω model with 1% inlet turbulence intensity and an inlet eddy-to-molecular viscosity ratio of 10. The **results** folder contains a browser report (`report.html`), a ParaView volume field (`.vtu`), force vectors in newtons (`results.toml`), residual history and wall pressure samples.

Use this as a first flow check. The tetrahedral grid has no prism boundary layers. Check near-wall resolution, domain extent, mesh sensitivity, convergence of forces and residuals before using aerodynamic loads. A low residual alone does not establish accuracy.

## Development

After editing files under `web/`, run `julia build.jl` from another terminal or restart the server. Save your design before refreshing the browser. The Julia package `esbuild_jll` supplies the native compiler for TypeScript, CSS and local assets. The build bundles the editor into `dist/`. It transpiles TypeScript without a separate static type check.

For `/api/mesh` set `domain="external"`, `solver="SU2"` or `solver="XCALibre"`, and pass a `flow` map with `speed`, `rho`, `nu`, `iterations`, `alpha` and `beta`. Compressible cases use `compressible=true`, `mach`, `temperature` and `pressure` in place of speed and density. Optional flags `wake` and `symmetry` are top-level. The response includes the solver, binary `casefile` (ZIP) and `quality` alongside the Gmsh result. Legacy `xcalibre` maps remain supported. Omitting both input maps skips case packaging. See `src/XCALibreMesh.jl`, `src/su2/` and `src/xcalibre/`.

Pass the returned `caseId` as `{id}` to `/api/cfd/start`. Use the returned job ID with `/api/cfd/status`, `cancel`, `log`, `result` and `download`. Only server-generated cases can run. `/api/cfd/open` accepts a saved ZIP as `application/octet-stream` and returns the same numerical MessagePack data as `result`. The two readers share the same validation of the wall face centres and field sizes in `src/CFDResults.jl`.

- `web/profiles.ts`, `web/designer.ts` and `web/profileEditor.ts` evaluate and edit the guides and sections. `web/presets.json` contains the three reference designs from `references/v1`.
- `web/model.ts` and `web/editor.ts` contain the MessagePack client and circular editor. `web/viewer.ts` implements the shared Babylon.js renderer.
- `web/app.ts` manages history, project files and requests.
- `web/airframe.ts` and `web/layout.ts` build and edit the interior. `web/flow.ts` computes mesh sections and edges. `web/renderLayers.ts` manages the associated Babylon.js geometry.
- `web/cabin.ts` defines door, seat and fit calculations. `web/cabinEditor.ts` manages cabin controls and playback. `web/passengers.ts` computes routes and poses. `web/panic.ts` synthesizes and mixes passenger voices. `web/cabinView.ts` builds a fixed seat and rim mesh and a single dynamic mesh for the articulated passengers.
- `server.jl` serves the built application and accepts MessagePack POST requests at `/api/preview`, `/api/step`, `/api/solidcraft`, `/api/aft-step`, `/api/stl` and `/api/mesh`. `/api/step` includes construction curves by default. Set `guides` to false for just the solid, or true on `/api/aft-step` to include the curves. `/api/solidcraft` accepts `smoothKinks` (default true). The separate `/api/import-step` endpoint accepts STEP bytes as `application/octet-stream` and returns a MessagePack triangle mesh. The aft STEP request adds the project's `outfit.aft` object as `aft` plus a `part` value of `assembly`, `skin`, `door` or `ramp`. Mesh requests add `domain` (`surface` or `external`), `size` and an optional `box` containing `upstream`, `downstream`, `width` and `height` in meters. External results include packed Float32 XYZ vertices and zero-based UInt32 connectivity for cells and outer faces.
- `src/Guides.jl` adapts the reference solver. `src/Profiles.jl` builds the variable-section solid. `src/Loft.jl` handles the circular loft, curvature sampling, meshing and export. A lock serializes access to Gmsh's shared model. This server is intended for local use.

## Tests

Run `julia test/runtests.jl` for a clean frontend build, guide evaluation, curvature, STEP round trips, STL, wall connectivity, orientation, physical groups and fluid volume. The test suite runs independently of the server.

For browser integration checks start `julia server.jl --checks`, or run `julia build.jl --checks` if the server is already running. Open [Browser checks](http://127.0.0.1:8080/checks.html) on the same server. This page exercises cabin geometry, OBJ export, animation, audio synthesis and Babylon.js mesh layers, then requests live previews and a Gmsh mesh for three slice directions. The browser and Julia independently compare their guide evaluators against the same 45 reference sections in `test/profile_samples.json`.
