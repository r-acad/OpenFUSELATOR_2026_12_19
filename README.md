# Fuselator

A local fuselage modeller with independent NURBS profiles, variable cross sections and surface inspection in Babylon.js. Julia builds a closed OpenCASCADE solid through [Gmsh.jl](https://github.com/JuliaFEM/Gmsh.jl) and generates surface or external flow meshes. The browser and server exchange binary MessagePack.

## Run locally

Install [Julia](https://julialang.org/downloads/) and use a WebGL-enabled browser. The folder includes separate dependency manifests for Julia 1.12 and 1.13. Julia selects the right one automatically. Extract the **entire** Fuselator folder to a writable location. Keep the launchers beside `server.jl`, then double-click the one for your computer.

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

Julia activates the project, installs missing packages, builds the app and opens Fuselator in your default browser as soon as the local server is listening. First use needs an internet connection to download Julia packages and native artifacts. Subsequent launches can run offline. The browser libraries and fonts are included locally.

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
4. Drag a purple **S** marker along X to position a shape station. Adjust **Width**, **Upper** and **Lower** independently or enable **Link all exponents**. With the widest chord centered, a value of 2 for all three gives an ellipse, circular when width equals height. Higher values square off the corners. For a flatter belly on the single-aisle body, select S3 and raise **Lower** to 4.
5. Drag the gold inspection line, use the slice slider, or scrub the area plot. Inspect the YZ outline, dimensions and area. **+ At slice** inserts a station with the current interpolated shape, rounded to the slider precision. Moving the inspection slice alone leaves the solid and mesh unchanged.
6. Click the surface to center the camera and orbit on the hit point. Drag to orbit, right-drag to pan and use the wheel to zoom. **F** fits the view. Drag the gold handle to move the inspection slice. The magenta circle in the 3D toolbar shows or hides shape stations in Shaded and Wireframe. Esc closes an open menu or restores the other views. Ctrl+Z undoes an edit and Ctrl+Shift+Z redoes it.

Use **↗** in either drawing to open it in a separate tab. The side and top drawings share the model and undo history. Keep the main tab open. Use the wheel over a detail to zoom up to 80×, right-drag to pan and press **F** to fit. In the embedded view, start zooming with Alt+wheel. Point coordinates snap to 1 mm when zoomed and 0.1 mm from 8×. Close the drawing tab or choose **Return to model** to dock it.

Select **Max width** in side view, then drag an orange point vertically or edit **Z**. **+ Point** adds a handle at another X. The inspection section marks the widest chord in orange and displays its Z. The nose tangent stays horizontal in both automatic and custom modes. The automatic line blends from the nose height to the midpoint between crown and keel over the first 5% of the body length. It follows that midpoint for the rest of the body. Editing activates a separate guide initialized from this line. Choose **Recenter** to resume automatic placement. In custom mode the section uses separate upper and lower vertical distances, with at least 1% of the total height on each side of the line except at a closed tip. For instance, raising the line by 0.3 m shortens the upper half by 0.3 m and lengthens the lower half by the same amount. The top-view breadth, crown and keel stay fixed.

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

The prototype supports up to 20 door definitions, 40 seating blocks and 1,200 seats. Warnings flag common conflicts such as seats outside the deck or doors overlapping a block. Review the plan before starting. Set **Shape → Ground Z** or drag the gold **GND** handle in side view. Under **Cabin → Seats & exits**, **Show slides** displays yellow ramps from usable left door sills to the ground. Starting a run also shows them. Only left exits with their sill above the ground are eligible. Paired doors contribute their left opening. This is a scenario choice. [14 CFR Part 25 Appendix J, paragraphs (p) and (s)](https://www.law.cornell.edu/cfr/text/14/appendix-J_to_part_25) addresses exit selection and reaching the ground.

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

## Export and mesh

**Export → Solid + guides** downloads the closed fuselage plus independent B-spline curves in STEP. Enable wireframe or construction geometry in the receiving CAD program. The guide-based design exports crown, keel, both half-breadth projections, the maximum-width elevation and both 3D skin rails. Circular designs include four silhouette guides and their centerline. The browser also includes the original guides with the aft assembly and cut skin. Individual door and ramp files contain only their selected faces. The STEP writer uses millimeters, so a 12 m design exports as 12,000 mm.

**Export → Export to Solidraft** (also under **File**) creates a native SolidCraft `.sc` file. Install SolidCraft on the machine running Julia. Fuselator looks for `solidcraft-cli` in the normal installation directory and on PATH. Set `SOLIDCRAFT_CLI` to its absolute executable path before launching Julia to use a different installation. This optional feature was tested with SolidCraft 0.67.1 on Windows.

The export transfers the uncut loft as a single B-spline skin with a separate planar cap at each open end. Julia builds a guide-free OpenCASCADE body, saves it through SolidCraft, removes the temporary STEP and reopens the native file to check closure, length, face count and the full-length control net. The file contains a base feature. Keep the studio to edit Fuselator parameters and interior details. Circular designs use a rational patch directly from the weighted guides. **Smooth sharp guide joins** separates repeated knots very slightly at tangent breaks so SolidCraft can edit the patch. Turn it off to preserve the exact crease. Review any SolidCraft repair warnings before editing.

**Export → Surface** generates a triangulated STL at a nominal size of L/120 with a 0.06 m minimum. STL and Gmsh mesh coordinates are in meters. Set the import units explicitly in tools that assume millimeters for unitless STL files.

Choose **Mesh** or the header **Generate mesh** button. Set a target wall element size and select one of the two domains.

| Domain | Elements | Physical groups |
| --- | --- | --- |
| Body surface | Closed triangle shell | `body` |
| External flow | Air tetrahedra and boundary triangles | `fluid`, `body`, `inlet`, `outlet`, `farfield` |

The external box defaults to one body length ahead of the nose and two behind the tail, with a total width and height of two body lengths. **Before nose** and **After tail** are clearances. **Width Y** and **Height Z** are full dimensions centered on Y = Z = 0. Increase them if the box would intersect the fuselage. The body is subtracted from the box. Element size increases with distance from the wall. Boundary normals point out of the meshed domain.

Use **Fit domain** to preview the box before meshing. **Fit body** zooms back to the aircraft. Click **Generate mesh** in the panel. Enable **Domain triangles** to see inlet, outlet and farfield faces in separate colors. **Volume mesh** offers the tetrahedral edges or a movable X, Y or Z plane intersecting actual Gmsh cells. Turn off **Fuselage triangles** for an unobstructed view of the opening. Use **Download .msh** or **Export** for the complete mesh, independent of visible layers.

## Run a fuselage case with XCALibre

1. In **Mesh**, choose **External flow · Tetrahedra**. Set the target wall size and box dimensions. **Refine aft wake** adds a graded zone from 90% of body length to 0.75 lengths behind the tail, clipped by the box. Its target size is 1.5 times the wall size.
2. Enable **XCALibre case**, enter inlet speed, air density, kinematic viscosity and an iteration limit, then click **Generate mesh**. The browser reports the number of faces on each patch, the volume and the lowest signed inverse condition number (SICN). Lower positive SICN values indicate more distorted elements.
3. Use **XCALibre · UNV + Julia (.zip)** or **Export → XCALibre case**. Extract the whole archive. The UNV file uses the same tetrahedra as the Gmsh mesh shown in the viewer. Changing the geometry or mesh settings invalidates both downloads. You can also edit the flow values in the extracted `case.toml` without regenerating the mesh.
4. Open a terminal in the extracted folder. To use your checkout on Windows, run the following commands. Substitute your own path if necessary.

```powershell
julia run.jl --check "C:\path\to\XCALibre.jl-main"
julia run.jl
```

The runner sets up an isolated Julia environment beside the mesh. It can also find `XCALibre.jl-main` in the case folder or one or two directories above it, or use `XCALIBRE_PATH`. With no local source the default is registered XCALibre 0.7.0. The Fuselator server needs no solver installation. If you already have XCALibre loaded, use `UNV3D_mesh("fuselage.unv", scale=1.0)` in Julia.

The UNV exporter uses meters, contiguous one-based node IDs and datasets 2411, 2412 and 2467. Element type 41 triangles precede the type 111 tetrahedra. The group table contains only boundary faces. Fuselator checks incidence, winding, signed quality and cell volume. The runner independently checks connectivity, geometry, patch counts, inlet and outlet directions and volume after XCALibre reads the file.

| Patch | Flow condition |
|---|---|
| `inlet` | Uniform velocity along +X, zero pressure gradient |
| `outlet` | Zero gauge pressure, zero velocity gradient |
| `farfield` | Slip sides, top and bottom |
| `body` | Stationary no-slip fuselage, k–ω wall functions |

The included case uses a steady incompressible isothermal k–ω model with 1% inlet turbulence intensity and an inlet eddy-to-molecular viscosity ratio of 10. Run at zero incidence. The **results** folder contains a browser report (`report.html`), a ParaView volume field (`.vtu`), force vectors in newtons (`results.toml`), residual history and wall pressure samples. The solver runs in the terminal. The browser packages the mesh and case.

Use this as a first flow check. The tetrahedral grid has no prism boundary layers. Check near-wall resolution, domain extent, mesh sensitivity, convergence of forces and residuals before using aerodynamic loads. A low residual alone does not establish accuracy.

## Development

After editing files under `web/`, run `julia build.jl` from another terminal or restart the server. Save your design before refreshing the browser. The Julia package `esbuild_jll` supplies the native compiler for TypeScript, CSS and local assets. The build bundles the editor into `dist/`. It transpiles TypeScript without a separate static type check.

For `/api/mesh` set `domain="external"`, optionally `wake=true`, and pass an `xcalibre` map with `speed`, `rho`, `nu` and `iterations` to receive binary `casefile` (ZIP) and `quality` alongside the existing Gmsh result. Omitting `xcalibre` skips case packaging. The writer is in `src/XCALibreMesh.jl` and the case templates are in `src/xcalibre/`.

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
