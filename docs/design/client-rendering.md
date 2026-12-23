# Client rendering architecture

This document owns the renderer-neutral camera, selection, and presentation boundaries. It is a
design contract, not a production-migration roadmap. Current Pixi behavior remains authoritative
in [client-ui.md](client-ui.md), and implementation status lives in
[rendering-parity.md](rendering-parity.md).

## 1. Non-negotiable boundary

- There is one JavaScript client, one `Match`, one state/interpolation pipeline, and one active
  world renderer per match. Pixi is the sole shipped renderer.
- During a match, `Match` owns the only main-thread `requestAnimationFrame` loop and visual clock.
  Pixi is pinned at v8.19.0 and initialized in one module worker with `autoStart:false` and an
  explicit WebGL preference; no normal, capture, or teardown path starts its ticker. The worker
  updates and presents only from submitted frames.
- Server/application coordinates remain two-dimensional world pixels. Scene axes, scale, height,
  and facing are backend-private presentation conversions.
- Input and commands use semantic projection and selection data. Meshes, asset bounds, LODs,
  shadow proxies, and GPU picking are never gameplay authority.
- A backend consumes only detached `PresentationFrameV2` data. It never receives `GameState`,
  `ClientIntent`, transport objects, hidden entity variants, or another backend's engine objects.
- The backend root owns its canvas, engine/renderer, scene, and shared GPU resources. Entity/effect
  children own instances only and cannot dispose shared resources.
- There is no renderer selector or runtime fallback engine. Every route uses Pixi.
- HUD, lobby, minimap, audio, observer resource/loss analysis, and Lab panels remain shared external surfaces.
- AI decision tags use ordinary all-chat; dedicated AI diagnostics and map-analysis overlays are absent.

Rendering work does not change the Rust server, protocol, simulation, fog authority, replay format,
or command coordinates. A Pixi worker failure is a visible bounded fatal presentation error for
that match: it settles pending work, stops that match's animation-frame loop, and tears down without
selecting another renderer.

## 2. Semantic camera and projection

All public screen coordinates are viewport-local CSS pixels. DOM offsets, DPR, canvas backing size,
engine matrices, and hardware scaling stay inside the adapter. All public numbers are finite;
invalid mutation input leaves the current view unchanged.

```text
WorldPoint       = { x, y }
PresentedPoint   = { x, y, heightPx }
ScreenPoint      = { x, y }
ProjectedPoint   = { x, y, depth, clip, visible }
ProjectedExtent  = { width, height, scaleX, scaleY, visible }
WorldBounds      = { minX, minY, maxX, maxY }
CameraSnapshotV1 = {
  version: 1,
  focus: { x, y },
  framingScale,
  boundsPolicy: "mapOverscroll"
}
AudioListenerV1  = { x, y, referenceDistancePx }
```

`heightPx=0` is the authoritative plane. Positive height is presentation-only and never changes the
underlying `(x,y)`. `clip` is `inside`, `outsideViewport`, `outsideDepth`, or `behindCamera`.

The public `SemanticCamera` surface is:

```text
project(point) -> ProjectedPoint
groundAtScreen(screen) -> WorldPoint | null
projectedExtent(point, worldWidthPx, worldHeightPx) -> ProjectedExtent
viewportGroundPolygon() -> WorldPoint[]
viewportGroundBounds() -> WorldBounds | null
containsProjected(point, marginCssPx = 0) -> boolean
focusAt(point) -> void
framingForWorldPoints(points, { paddingCssPx = 0 } = {}) -> CameraSnapshotV1 | null
fitWorldPoints(points, { paddingCssPx = 0 } = {}) -> boolean
panByScreenDelta(delta) -> void
dollyBy(factor, anchorScreen?) -> void
setMapTilt(degrees) -> void // experimental projection preference, bounded to 0..45
resize(viewportWidthCssPx, viewportHeightCssPx) -> void
setMapBounds(worldWidthPx, worldHeightPx) -> void
snapshot() -> CameraSnapshotV1
restore(snapshotOrLegacy) -> boolean
audioListener() -> AudioListenerV1
subscribe(listener) -> unsubscribe
projectionSnapshot() -> ProjectionSnapshotV1
```

`groundAtScreen` returns `null` for no valid plane hit and never reuses a previous hit.
`viewportGroundPolygon` is a bounded clockwise polygon or `[]`; its AABB is only a conservative
helper, never final selection admission. `dollyBy` preserves a valid anchor point. New persisted
camera data uses `CameraSnapshotV1`; finite legacy `{x,y,zoom}` is accepted only at the private
restore compatibility edge and immediately normalized.

`projectionSnapshot()` returns detached `{version:1,camera,viewport,mapBounds,perspective?}` plus
pinned query functions. Fixed perspective snapshots include only finite plain coefficients
(`fovYRad`, `pitchRad`, focal length, camera distance, and near/far world depths), never an engine
matrix. The snapshot contains no live camera, engine, DOM, DPR, or mutable matrix object. The
selected backend's scene and `SelectionSceneV1` must use the same snapshot for a presented frame.

The audio listener is the ground focus, with reference distance equal to one viewport width at the
focus plane. Navigation, minimap, audio, alerts, control groups, carryover, Lab, observer, capture,
and diagnostics use only semantic operations.

Ordinary live-player sessions limit the visible ground footprint to 100 map tiles on either
viewport axis. `Match` converts that tile count to a world-pixel span and both camera adapters
combine it with their existing minimum framing scale on every viewport resize. Spectators,
replays, Lab sessions, and the Map Editor retain their wider overview ranges.

### Kriegsia and Cultivator 3D models

Matches and Lab use live Three.js models by default for the Worker, Tank, Scout Car,
Command Car, Scout Plane, Anti-Tank Gun, Mortar, Artillery, Rocket Launcher, Rifleman,
Machine Gunner and Panzerfaust, plus the Sword Disciple, Bow Novice, Wind Adept,
Magic Adept and War Adept. Masters retain their sprites. The experimental graphics preference controls
both model families. Turning it off restores sprites and saved opt-outs are respected.
The Map Editor skips model loading. In matches and Lab, the worker checks which model families
actually initialized before requesting unit textures. It keeps pose metadata for bars and weapon
effects, loads Master sprites and any missing family's fallbacks, and waits for required textures
before presenting. If only the Panzerfaust model fails, both its loaded strip and the shared
unloaded Rifleman strip remain available. Switching to classic graphics waits for deferred sprites
before the first classic frame. Repeated switches reuse loaded textures.

For Lab comparisons disable procedural units (including Cultivators) with `rtsKj3d=0` or infantry with
`rtsRifleman3d=0`. Interact accepts `RTS_INTERACT_KJ_3D=0` and
`RTS_INTERACT_RIFLEMAN_3D=0` on a fresh daemon.

In matches and Lab, render each 3D body to an antialiased square with one
sample per world pixel, rounded to the nearest whole texture dimension.
Use the orthographic model span times the body's display scale, including
the 0.85 trench, 1.2 mortar and 0.75 artillery multipliers. The resulting
squares are 80 pixels for standing infantry, 68 for entrenched infantry,
192 for tanks, 230 for mortars and 144 for artillery. Pixi uses nearest
sampling and compensates for rounding to preserve the exact world span.
Zoom and display density change the size of the displayed pixels without
adding model detail. Fractional scales can produce alternating block widths.
The same rule covers isolated effects, shot reveals and 3D buildings using
the vehicle renderer. Picking and muzzle positions retain world coordinates.

Kriegsia tanks, rocket trucks, command cars and scout cars use per-entity
springs driven by changes in signed speed and heading. The body pitches
and rolls above grounded running gear. The tank adds cannon recoil to the
same hull. Travel in model pixels drives tread or tire rotation in both
directions. Front wheels steer about their own hubs with a tighter angle
on the inside wheel. The command car's aerials flex and settle independently.
These poses only affect presentation. A seek or large position jump resets
motion history, and repeated draws at one timestamp do not advance it.

Infantry team paint is darkest on the Machine Gunner, intermediate on the Rifleman
and lightest on the Panzerfaust. The Panzerfaust model reshapes the helmet rim and
adjusts the shared Rifleman rig after clip sampling. Idle narrows the stance. Idle
and run anchor the rifle to the right hand, leaving the shooting and launcher poses
on their original tracks.

Model sizes are calibrated against the displayed east-facing sprites at equal zoom.
Compare the whole silhouette, including carriage and rack height. The AT gun, mortar,
rocket truck and cars use extra scale for readability alongside standing infantry.
The procedural models scale at the stage origin before shadow and muzzle projection.
The three infantry models share about 18.7 world pixels per meter. The Rifleman and
Panzerfaust use the same body mesh and scale, including after firing the launcher.
Equipment extending above the helmet does not affect body size.
Standing infantry in the default 3D view wait 1,800 observed idle ticks before
becoming eligible for a seven-second scan or a one-minute smoke break. Each eligible
wait is exponentially distributed with a mean of 1,800 ticks. Movement,
targets, damage, weapon handling and trench occupancy interrupt the gesture.
A visible hostile unit or building center within the soldier’s tile sight
radius (including elevation) immediately cancels the gesture and resets the
idle timer. The worker compares roster-derived team IDs, including when
spectating, and ignores intel and shot reveals. This uses recipient visibility,
so a teammate spotting an enemy behind nearby cover can also interrupt rest. Turns
favor looking away from nearby visible infantry of the same owner. Each
30° pivot takes 14 ticks. The hips lead while the boots stay low and
alternate support. The gesture starts after the outward turn and ends before
the return turn. Smokers keep the cigarette in hand between six spaced draws.
A deployed machine gunner lifts his head from the sights while keeping
the gun, tripod and support hand in place. Automatic deployment counts
toward the initial idle minute. The free hand reaches the mouth with a two-link elbow solve. Only the
rendered pose changes. Rifle shots drive a 950 ms cycle including recoil,
bolt lift, pull, push and lock. Machine guns and launcher shots skip the bolt.
The standing 3D Machine Gunner steps back one foot at a time during setup.
His anchor blends from the packed soles to the tripod center before the pads
land. The tripod keeps its planted heading while the gun and gunner rotate
around the cradle. Turning alternates small knee bends and foot lifts by angular
travel. Feet settle at rest, independently of recoil. Three additional rows in
the clip texture hold the planted and raised-foot poses. Body, legs and tripod
use separate transforms for rendering, picking and shadows. Teardown releases
the tripod heading after the pads lift and reverses the step. Only the fallback
sprite uses the midpoint switch to prone registration.
Standing Sword Disciples and Bow Novices match the Rifleman from sole to crown.
Wind, Magic and War Adepts stand approximately 25%, 35% and 50% taller respectively.
Each Cultivator tracks its own distance in model units so planted feet follow movement
at the calibrated scale. The renderer staggers stride and breathing by entity ID.
It blends from rest over 115 ms and holds the last stride phase while settling
over 145 ms. A seek or teleport resets the transition. Ranged fighters prepare while tracking a target and release
100 ms after a shot event, preserving projectile and damage timing.
The Rocket Truck rack uses the public `rocketRackCount` in both model and sprite paths.
The six rockets nearest the cab launch first, followed by the middle and rear rows.

The worker samples each pose on every submitted frame, including outline and
shot-reveal passes. It groups matching parts into Three.js instanced draws on
the shared battlefield framebuffer. Each instance snapshots its own transforms,
visibility and paint. Procedural models share a scratch rig per kind.
On a live `quietWreck` death the Tank settles on its tracks, dips its barrel and fades without particles. Entity ID varies the suspension failure. Other Tank deaths retain the explosive breakups. Historical decals never trigger either animation.

Live models use simplified geometry at the same world pixel density. Changes to
small edge pixels, highlights, and projected shadows are intentional. Infantry
keeps the authored rig, equipment pivots and animation channels. Small fittings
use plain boxes and fewer radial segments. The moving rifle bolt and ammunition
states remain independent. Disciple rigs use lower polygon counts on curved
plates, clothing and trim. Copies of the same opaque geometry and material
share an instanced draw while keeping separate poses and shadow records.

Cars use smooth tires without individual tread blocks or hub bolts. Field guns
retain spokes on the outer faces and inner rims visible during breakup. Each Tank
shoe uses one pad per side. CPU contact and shader placement use the same pad
half-depth and the original belt pitch. Each Tank retains its own tread travel, and each Scout or Command Car retains
its own wheel state. Tanks, both cars, AT guns, mortars and artillery merge
rigid meshes by material. A vertex joint index selects a transform from the
unit's row in a per-kind texture. Color, directional depth and terrain shadow shaders reconstruct
all 54 Tank shoe transforms from the same phase. Picking uses curved shoes and straight-run
endpoints. Cannon fire pushes the entire 3D Tank back along the ground,
opposite the aim direction. The chassis eases into a 4.5 px kick over
65 ms and returns with the gun. The hull
rocks along the shot axis with a damped rebound, while the barrel slides
back 8 world pixels through the mantlet. The turret stays on its ring.
The flat sprite has a combined turret and gun layer, so that layer travels
4.5 world pixels. Both versions settle within 650 ms.
Rocket Trucks merge rigid geometry by finish within each moving assembly.
Vertex colors preserve trim and glass while team paint stays separate. Wheels
of the same side share their meshes. The 18 individually visible rounds
instance one shared shape. The simplified model intentionally replaces tread
blocks and bolts with smooth tires and reduces the grille, hood vents,
rack hardware and rocket markings. Cab, rack, steering, launch order and
wreck motion retain their original dimensions and pivots. World pixel scale
is unchanged. Scout Planes instance matching boxes, cylinders and spheres
with matching roughness and metalness, supplying color per instance.
Workers share draws by geometry because their flat paints differ
only in color. Each visible copy keeps its own pose, color and
destination tile. Identical parts also share a sunlight draw because every
covered pixel receives the same value. Each part records its own instance
rows in that draw. The impact flash pass reads those rows in the original
part order so overlapping silhouettes write the same strengths as before.
Parts with the same ground coordinates can reuse the two strongest light
projections within one frame. Each new flash pass recomputes them.
Other procedural models still use a flat parent-first list of visible parts.

Building rods use fewer sides at small radii. Roof ribs, fittings, chimneys and
parked vehicles use simpler geometry. Pump jacks and mines combine opaque
parts only within a common parent and material. Moving parts and separately
rising construction groups retain their own pivots. Picking and footprint
placement continue to use the existing building rules.

At load time each infantry rig samples its authored tracks at roughly 480 Hz,
including separate launcher windup and release poses. The shader interpolates
adjacent rigid transforms at the current animation time, then applies facing
and camera projection. Launcher tube, warhead and muzzle flash visibility are
independent. Feet, muzzle, selection outlines and terrain casters read from
the same CPU arrays that back the textures. Interpolation can shift edge
pixels slightly. No animation updates are skipped.
Entrenched Riflemen, Machine Gunners and Panzerfaust troops use distinct shader
batches for clipping and soil shading. In trenches the gunner holds the weapon
in both hands through setup and uses the trench clip for recoil. The tripod
appears only on open ground. Setup timing still comes from the simulation.
Both model renderers light bodies from the effective map sun. The light compensates
for the model camera's ground foreshortening so shadows align with world projections.
With detailed shadows enabled, live 3D units project solid mesh parts into
the terrain shadow mask at every sun angle. The Tiger uses a dedicated
564-triangle caster for terrain and flash masks. The wheel and
shoe assemblies use two rounded belts. Hull, turret and barrel casters attach
to their original joints, retaining suspension and recoil. Small details such as
the pintle gun, grille slats and wheel hubs are omitted from the mask. Body shading,
self-shadowing and picking retain full geometry. Mask compilation welds
coincident positions within each source mesh and joint. The Pixi terrain pass
batches casters by rig and projects onto the same terrain as sprite shadows.
Riflemen, Machine Gunners and Panzerfaust troops share one immutable clip
texture per rig in the terrain context. Each soldier supplies the clip rows,
blend weight, visibility bits, soil offset and model-local transform.
Only the instance buffer grows when more soldiers appear. The six vehicle and
support rigs above copy their local joint matrices into palettes of 128
units each. Overflow uses another palette in the same frame. Visible tracks retain their per-shoe GPU transforms. Other models
submit posed transforms per part, including nested instances. The terrain
layer releases its batches and textures on map replacement and teardown.
The mask excludes muzzle flashes, below-soil fragments, outlines and shot reveals.
Only vehicle self-shading uses a separate directional shadow map, limited to displacement per
unit height of at most 1.05 on each axis to prevent shadows crossing tiles.
Sprite fallbacks retain their existing shadow volumes.

With detailed shadows enabled, compact impacts project nearby casters away from
the two strongest local flashes. Flash shadows peak at 55% opacity and fade over
245 ms. Their reach scales with impact radius. A separate camera-sized mask shares mesh buffers
and palette rows with the sunlight pass. Projection assumes locally flat ground.
Overlapping triangles write coverage once and the terrain shader composites the
result over sunlight. This effect uses visible impact feedback only and never
invalidates the terrain horizon cache.

Within each model family, batches that always draw the same roster
share projection attributes within a model group. Infantry with the same
visibility mask also share their pose matrices. The first material owns the
stream and all siblings retire with the group. The worker still evaluates each
frame, compares live rows with CPU copies and publishes changes before drawing.
Vehicle texture heights grow with use up to the existing capacity. Model, sun,
flash and health bar buffers retain their previous storage when unchanged.

The render worker borrows Pixi's WebGL2 context for one Three.js renderer.
A group holds up to 225 infantry or 64 vehicle-family poses. Each group
renders to a reusable Pixi texture page with one square per pose. The page
grows to fit the largest square and occupied rows and columns. An 8 by 8
vehicle page with mortar-sized cells uses 1840 by 1840 pixels. Overflow
opens another group in the same frame. Vehicle self-shading uses a separate
light-camera grid. The color shader removes this displacement and clips
fragments to their assigned frame to prevent neighboring poses from bleeding
together. Pixi places the completed sprites in world-Y order alongside
trench rims, effects and other sprites.

3D buildings share the unit layer. When a building’s entire color tile lies
outside the camera crop, reserve its original page slot and skip geometry
submission unless self-shading or a shadow submission requires it. Test
the full upright quad every frame, including zoom and tilt. Keep updating
poses, ground shadows, selection footprints and overlays. Offscreen upright
building atlas parts also retain their place in the rig without rebuilding
their meshes until they re-enter the crop.

Production bars and queue counts draw above the unit layer and below fog.
Each shared building rig resets its activity pose on every draw. Training targets, the Engineering Complex display, depot crane
and welding arcs use the visible front item's progress (between zero and one,
excluding waiting items). Their motion follows the renderer visual clock.

Out-of-layer models, fading bodies and item glow use pooled single-body
textures so their sprites can be consumed immediately. All paths share the
same pixel density, projection and layer ordering. Unused pages retire after
60 frames. The worker releases batches and render textures on teardown.
Each unit uses the existing rig's facing, setup, movement and shot clocks. The AT carriage can finish
returning after the recoil event expires. Hull rock, rollback and weapon offsets are visual
only and never move the simulation entity or the selection anchor.

### Experimental battlefield tilt

The experimental graphics preference uses a camera elevation of **55 degrees above the
ground**, equivalent to **35 degrees away from vertical/top-down** (`CAMERA.experimentalMapTilt`).
Both match startup and the in-match toggle use that shared value, alongside the 3D models. `rtsExperimentalGraphics=1`
explicitly opts a preview link into this preference at startup without persisting it. Switching it off restores top-down projection. `mapTilt` always measures
from vertical; passing 55 to it would mean a different angle and exceed its current bound.
`rtsMapTilt=0..45` remains available for isolated angle studies when the preference is off.
The tilt is session-local and is not persisted in `CameraSnapshotV1`.
Interact launches accept `RTS_INTERACT_MAP_TILT=35` when starting a fresh daemon.

The orthographic base coefficients optionally include `mapTilt` in detached projection
records. Public projection, ground picking, visible-ground polygons and selection queries
share the worker's homography. With centered screen coordinates `(u,v)`, angle `a`, and
focal distance `d=3*viewportHeight`, projection is
`(u/(1-v*sin(a)/d), v*cos(a)/(1-v*sin(a)/d))`. Camera movement changes the sampled ground;
there is no orbit or yaw. In the direct renderer the worker applies this projection
to Pixi world vertices in the root framebuffer. The Pixi 8.19.0 WebGL2 shader adapter
changes homogeneous W and scales clip Y after the normal vertex shader. Pixi projects
model anchors with the same denominator. Each 3D unit vertex also contributes its
camera-facing depth relative to the model origin. For local screen offsets (dx,dy)
and depth dz in zoomed pixels, the result is
`((u+dx)/(1-(v*sin(a)+dz)/d), (v*cos(a)+dy)/(1-(v*sin(a)+dz)/d))`.
This changes the visible side as the camera pans without rotating the unit.
The same per-instance correction applies inside each model tile before
Pixi places their upright quads. Muzzle points retain depth for reprojection.
Model depth ordering, flat mode, shadow geometry and sprite art stay unchanged.
A render boundary resets projection before screen overlays. Intermediate filter and shadow
textures stay orthographic. Presentation restores the world transform even on exceptions.

Without the adapter the worker draws an overscan ground sheet to a temporary texture,
then maps it through a perspective mesh. The virtual sheet spans twice the viewport on each axis.
The worker inverse-projects the viewport corners and renders only the bounding rectangle
with a small guard for mesh interpolation and filtering. Crop boundaries follow the original
physical texel grid at the current DPR. The mesh keeps its original triangles and remaps
their UVs into the crop to minimize sampling changes. The crop offset applies only during
presentation, leaving camera, picking and culling coordinates unchanged. HUD and marquee
remain in screen space.
A tilted camera projects eight textured planes per tree around its ground anchor. Trees retain
their world-Y sorting, fog coverage, culling and teardown ownership. Shadows and flowers
remain on the ground plane. The flat camera continues to use painted tree sprites.
Directional sprite art bakes in its own view: changing terrain tilt does not rotate the
character inside a bitmap. New directional generations use 55-degree elevation above ground,
with the same camera for standing, running, prone and trench poses; existing sources retain
their original generation provenance and require in-game reuse review, especially prone poses.
The actual inverse-projected ground span controls live-player zoom limits. GPU resources resize with
viewport/DPR and are disposed on teardown. The tilted-plane render texture resizes in place
and stays alive across preference off/on cycles until renderer teardown, preserving Pixi
bind groups that reference its source.

Experimental infantry preserve the baked sprite shape: feet use the ground homography and
bodies use uniform `zoom/depth` scale. An inverse-projected body quad cancels the sheet's
warp while retaining its world-Y-sorted layer, fog, alpha and canopy ownership. The body
click polygon, muzzle origin and health-bar anchor use the same upright offset convention.
Directional Rifleman, Panzerfaust and MG artwork retains its 70% visual calibration.
On open ground, each frame's visible lower bound (excluding transparent atlas padding)
is translated to the lower edge of its unchanged selection oval. That ground point is
the upright body anchor for all headings, moving/firing poses and prone MG frames;
world-Y sorting, collision, marquee footprints and command coordinates retain the
authoritative entity anchor. Muzzle and HP projection, body click proxies and model
shadow ground positions follow the translated body anchor. Trench sinking/clipping
retains its existing anchor and is not re-registered to the oval.
Upright directional Sword Disciple artwork uses the same per-frame visible-lower-bound
alignment, including idle, running and sword poses. Its existing oval radius and centre
remain unchanged. Its body click proxy, HP/item overlays and model contact shadows follow
the translated body; contact Y translation compensates for ground-plane tilt. Authored
sprite pixels, horizontal origins, physical scale and game positions remain unchanged.
Classic/trench warrior artwork retains its original anchor.
Stationary Rifleman, Panzerfaust and packed MG hold their first authored idle pose per
heading. Idle/breathing source frames remain in their atlases for authoring, but are
not played. Locomotion, deployment, launcher handling and firing/recovery still animate.
All looping unit locomotion clips use a stable hashed entity-id phase, including
classic strips and each experimental infantry family. Both poses and frame-change
instants are staggered without changing loop cadence; turns and rig recreation keep
the same phase. Firing clips vary handling/recovery timing per entity without
rotating or wrapping one-shot sequences. Recoil recovery uses the same individual
phase; Rifleman shot reconstruction retains the raw event clock. Attack trails and
body lunges follow the body clip, including its existing hold deadline. Server
shots, damage, projectiles, windup and deployment clocks remain authoritative.

Experimental Graphics uses three model-rendered trench sprites on grass and sand. The
authoritative trench center and diameter register both layers, and the trench ID chooses the
shape. Both layers render at 75% scale around the trench center. On load the
worker downsamples each 276 by 210 source cell to 35 by 26 pixels, including
both shadow variants. Bases and rims use matching nearest sampling. This leaves unit size and
trench occupation unchanged. The model sources and packing command are recorded with the
[atlas provenance](../../client/assets/entrenchments/model-earthworks-v1.json). The base sits in the ground layer. The front rim and a soft cavity shadow draw just
ahead of the occupant in the world-Y-sorted unit layer. Selected unit headings use a lower
cavity shadow so it covers less of the pose. The procedural trench handles the
other terrain, classic graphics and missing assets.

Occupied experimental infantry use the Panzerfaust's ready-pose helmet height as a reference.
The shared trench placement sinks the body by 15 authored pixels, scaled with the art, and
clips it at ground-local Y=4 after upright prewarping. The Rifleman and the MG gunner add a
heading-specific correction based on the Panzerfaust reference. The MG gunner blends its packed
and deployed corrections through the setup drawings. The Rifleman sprite is enlarged by 15%.
The MG gunner's occupied-trench strip has a base enlargement of 34%, and its deployed prone
sprite uses the regular scale on open ground. The enlarged trench poses sit lower to hide the legs.
Per-heading size and position adjustments keep the exposed body centered in the trench. Point-click
bounds, muzzles and health bars follow the sprite adjustments. Riflemen keep their occupied aiming pose
and recoil/bolt cycle.
MG trench setup uses upright poses. Leaving the trench restores the standing offsets.
Contact shadows, collision/marquee footprints and selection rings stay on the ground.
The MG uses abdomen registration and a grounded 40×10×2.5 box shadow when prone.

Loaded Panzerfausts keep their launcher for movement and rifle fire, equip it during
authoritative windup, and return to Rifleman art after launch recovery. New frame origins
and muzzle points are explicit packed metadata. Only the experimental preference selects
these candidate strips; default graphics retain their existing assets.
With experimental graphics enabled, PNG building bodies use the same upright compensation,
including every Cultivator atlas (the lotus Nexus, Shop, Portal, Tournament Grounds, Three Dao
Pavilion and Technique Library) and the fallback pump jack and steel mine rigs. Every atlas part retains its
animated pivot, team tint, alpha and authored paint order. Portal silk and its aperture mask
share the building anchor so the opening stays aligned. Ground shadows, selection/placement
footprints, status overlays, the Healing Seal ground effect, SVG/loading fallbacks, other unit
kinds and world labels retain ground-sheet projection. Turning the preference off hides
the compensated meshes immediately; pooled rig/container teardown releases their GPU resources.

In experimental graphics, completed steel mines and pump jacks use the direct model pass
over the existing deposits. Active breakers strike 6.3 times per second and move between
target points in three strokes. Active pump jacks drive a linked crank, beam and piston
on a 2.4-second cycle. Idle extractors reset to a resting pose on the shared rig.

Both graphics settings use ground-aligned orthographic renders for steel and oil deposits.
Construction and matches without the direct pass use the same sheet for extractors. Rebuild the shared sheet with
`node scripts/art/bake-resources.mjs`. Each pose pairs fixed materials and shadow with
owner paint in adjacent cells. At load time the worker resamples the 156-pixel
source cells into a nearest-sampled sheet. Extractors use 64-pixel cells for
their 64-world-pixel span. Both deposits have a frame for each whole size from
35 to 64 pixels. Depletion selects the nearest frame while the displayed span
shrinks continuously to 55%. Camera zoom never changes the selected frame.
On the sheet, active pump jacks cycle in 2.4 seconds and steel mines strike
five times per second. Construction and inactive extractors hold a resting pose. Node size,
fog dimming, gold rims and mining marks remain independent of the baked art. The older
building rigs and procedural deposits cover loading or asset failure.

In experimental graphics, Kriegsia Resource Depots, Barracks, Training Centres,
Vehicle Works, Gun Works and Engineering Complexes assemble in the direct model
pass once the atlas and renderer are ready. Server `buildProgress` controls the
foundation, temporary supports or hut ribs, walls, roofs and fittings. Each kind
shares one construction rig with a separate batch key from the finished model.
The renderer sets the whole pose per entity, so progress can pause or rewind.
Completion selects the existing finished rig. Other graphics paths retain the
translucent scaffold. Build times, gameplay footprints and visibility are unchanged.

Completed Kriegsia resource depots in experimental graphics use a shared 3D warehouse
model in the direct pass. A built observation post selects the variant with a rooftop
lookout. Paint uses the owner tint, and only the roof fan moves with visual time.
Both versions retain the existing soil and grounding pass. Matches
without the direct model renderer retain the slab-free warehouse atlas
in `client/assets/rigs/resource-depot-warehouse-v1`. Fixed materials and neutral paint
occupy separate frames, so only painted surfaces receive team tint. The body is scaled
384/368 around its registered ground anchor; the gameplay footprint remains 128×128 world
pixels. The depot uses the same procedural soil material as the other raster buildings, resized with
its body and clipped tile by tile to grass and sand (DIRT_C) inside map bounds. Model-derived support contacts and sun-projected boxes replace the
rectangular footprint shadow. The shadow receiver is flat ground; geometry and contacts
share the body's calibrated model scale. All six building kinds share one generated soil texture per renderer, released when its last
entity slot is destroyed. The former depot hardpack generator and bake remain historical
provenance only; the runtime has no depot-only soil loader or texture. Cultivator depots keep their Nexus art.

Barbed wire and experimental tank traps use the same one-sample-per-world-pixel
scale as the unit models. At load time the renderer resamples each source view
separately, then uses nearest filtering at every zoom. Wire uses a 32×32 frame.
Each trap frame uses 57×57 including transparent padding, with the pivot scaled
to keep the feet aligned with the ground marks.

Experimental tank traps select the user-approved grounded four-view atlas in
`client/assets/rigs/tank-trap-grounded-v2`. Entity ID chooses a stable view; each visible
silhouette spans 32 world pixels without changing the one-tile collision/selection footprint.
Bodies use fixed neutral steel colors, with no team tint. The three supporting beam ends
share the model's ground plane. Fifteen oriented boxes from that same model provide
sun-projected shadows only while the experimental atlas is ready and enabled. A pooled
entity-owned ground mark combines a translucent support-triangle imprint with darker
patches at the three feet; it never blinks and leaves the actual terrain visible. These
marks follow normal building visibility/removal rather than persistent combat-decal history.
Normal graphics, pending assets and failed assets retain the existing imperative tank trap.
Contiguous tank trap contact graphics share a retained Pixi render group. A change of
ground mark or loading state repacks that group. Intervening building shadows keep their
original draw order, and removing the last pooled contact releases the group.

The same preference selects the user-approved sixteen-direction Tank hull and connected
turret/barrel strips. Hull frames follow `facing`, turret frames follow `weaponFacing`,
each rounded to 22.5-degree steps; the modeled turret-ring offset follows the hull independently.
Hull registration uses the measured deck centre and area; turret registration uses the painted
body envelope against the same model. Source alpha is preserved without keying out red paint.
The new intermediate views were generated together as coherent eight-view component sheets;
remaining generated shape differences are accepted in the user approval record.
The packed frame origins and muzzle landmarks share the upright projection convention.
No firing-state sprites are required: the normal shot clock drives native flash/tracer
feedback and a small cannon-only procedural recoil. Missing/pending textures retain the
existing Tank rig. Disabling the preference restores the existing Tank art.
Scout Cars use sixteen body directions and sixteen independently aimed gun directions, snapped to
22.5-degree steps. The body owns the rear-deck plate, white center marker and corner lines; the
plain gun pole stays centered on that mount for every body/weapon pairing. Each body view is
registered by its exposed wooden-deck corners using uniform model-area scale and translation.
Magenta source regions become the shaded team-paint mask; headlights, wood, tires and mount
remain fixed-color. Three conservative body-only shadow boxes come from the same generation
model; the gun and pole cast no shadow. Both body and contact shadows snap to the body artwork.
A separate ready-Scout-atlas flag preserves the ordinary proxy during loading and when the
preference is off. Runtime atlas dimensions are 1920×1920 (32 frames in six columns).
Command Cars use the user-approved sixteen-heading experimental strip with subtle recessed
rectangular headlights, packed gold radio cargo and two central rear antennas. Body size follows
an antenna-excluded body-area registration at the game Command/Scout length ratio (34.8/40.8).
The original eight accepted cells remain byte-identical; the user approved the eight intermediate
views in the fixed-anchor Scout comparison on 2026-12-03. Normal experimental graphics and the
retained `command-sixteen-review` Lab profile select exactly the same sixteen-view family.
The current and historical eight-view strips derive chassis contacts and five conservative cast
shadow boxes (including the two antenna masts) from their generation model, snapped to the selected
sprite heading. The shared frame-strip shadow override resolver accepts texture-ready experimental
vehicle strips as well as explicit Lab overrides, keeping loading/default fallbacks intact.
See [the Command Car family](../../client/assets/rigs/kriegsia-command-sixteen-v1/README.md) for
provenance, size uncertainty, review scope and deterministic rebuild commands.
The other approved Kriegsia NE/SW pairs are archived authoring references and are not selected
by this preference. Experimental Tank shadows use three bounding boxes derived from the
same posed generation model: hull, turret, and barrel. The hull shadow snaps to the hull
sprite heading; the turret/barrel shadows rotate independently around the hull's turret ring.
Model metres use the same packed world scale as the art. The detailed shadow pass receives
an explicit ready-Tank-atlas flag, so default graphics and loading fallback retain the older
55×34×33 proxy. Collision geometry is unchanged. These are silhouette approximations rather
than the generation model's wheel, hatch and tube meshes.
The contact-shadow ellipse also uses that hull footprint and its snapped heading, including
maps without authored sunlight and the detailed-shadow-disabled path. Its geometry is reused
while turning. Hull scale is calibrated from upper-deck corner area to the modeled deck's
projected area, instead of fitting the complete silhouette's principal extent. Turret scale
uses painted body area so barrel extent cannot resize the turret. The packer preserves
uniform scaling, raw image hashes and the shared ring pivot; generated aspect differences
are retained rather than stretched into a different shape.

This extra render pass has GPU/memory cost and is not performance-validated. Map bounds and
overview fitting retain their orthographic policy, so map edges may be visible. Other upright unit kinds remain outside this feature.

## 3. Renderer-neutral selection

Selection is an app-side sibling of the presentation frame and is never sent to a backend:

```text
SelectionProxyV1 = {
  id, kind, owner, selectClass, facing,
  anchor: PresentedPoint,
  footprint: { kind: "circle", radiusPx } |
             { kind: "polygon", points: WorldPoint[] },
  minScreenRadiusCssPx: 6,
  clickFootprint, directClickFootprint, // same shape union as footprint
  clickMinScreenRadiusCssPx, directClickMinScreenRadiusCssPx,
  modelOutline?, // approximate tile bounds and billboard registration for point clicks
  interaction: DetachedEntityView
}
SelectionSceneV1 = { version: 1, generation, frameId, projection, proxies[] }
```

Candidates come only from already fog-filtered interpolated views. The producer uses mirrored
semantic stats and authoritative building footprints. Authored client-only click geometry is
separate from collision bodies and marquee footprints. Click, hover,
entity-target commands, ctrl-in-viewport, control groups, marquee, and Lab entity tools use
projected proxies. Ground commands/tools alone use nullable `groundAtScreen`.

Read-only cursor previews may sample the current semantic projection after camera movement so a
visual target remains beneath the cursor. They never issue a command or replace the last
successfully presented `SelectionSceneV1` used by ground-command input.

The marquee is the actual CSS-pixel screen rectangle. A render failure leaves the previous
successfully presented selection scene active. Input never queries meshes, GPU ids, shadows
or mutable renderer state.

The renderer sorts the units layer by its existing world-Y order. Each opaque
model receives a disjoint depth interval. A Pixi render instruction on the
first body draws all model groups. At each gap, a marker places the intervening
Pixi draws at the boundary between adjacent models with depth writes disabled.
The last marker restores ordinary Pixi state. This keeps translucent trench
rims, canopy sprites and effects in painter order without splitting the models
into multiple color passes. The model vertex shader inverts the battlefield
tilt locally around each unit anchor to keep its body upright.

For live 3D units, the worker returns a modelOutlines map on the presented
acknowledgement. Each unit id maps to the billboard foot x/y, world span, normalized anchor x/y
and four min/max pairs for normalized model x, y, x+y and x−y. The worker caches extreme vertices along
26 local directions for each rigid batch. Each live instance keeps one model-local click shape.
The worker refreshes it when relative camera perspective changes, the heading changes bins (64 directions), the unit enters
or leaves a trench, or a relevant stance, weapon or deployment state changes. It keeps the
shape steady through small animation changes such as idle breathing and tread motion.
The worker still records the current foot, scale and anchor every frame. A click near an
animated edge can therefore select a different overlapping unit than full pose sampling.
This approximation affects point picking alone. A refresh projects samples through the visible
part and instance transforms. It excludes transparent effects,
basic-material flashes, shadows and samples below trench soil. Builders mark entire attachment
groups with `userData.excludeFromPicking` before batching. The tank turret (including its gun)
and command car antenna whips still render and cast shadows but contribute to neither outline.
The resulting convex octagon
can bridge small gaps between limbs or between a gun and its chassis.

Only an already admitted unit in that exact frame can receive an outline. The app projects
it upright with the presented foot depth. The direct polygon follows the outline. The outer
polygon offsets each edge by 10% of the direct outline’s projected horizontal width, with
a minimum of 3 CSS pixels for distant units. Neither adds a ground
anchor circle. These polygons supersede sprite tolerances for point picking only. Missing
models and sprites use the existing fallback below.

`input/click_geometry.js` owns fallback point-click tolerances. Engineer, Rifleman, Panzerfaust and
Machine Gunner radii grow 50%. Novice, Wind Adept and Magic Adept radii shrink 25%;
Wind/Magic Masters keep their existing radii. War Adept grows 25% and War Master grows
50%, after the existing Master body multiplier. Tank and Rocket Truck gain 10% total local
length without wider sides. Anti-Tank Gun uses an authored sprite-fitting box in hull-facing
coordinates while packed and weapon-facing coordinates while deployed:
forward extent −44 to +23 world pixels, lateral ±14 while packed or ±23 otherwise
to cover deployed/transitional trails. These bounds were measured from visible articulated atlas
pixels, excluding shadows; they are not queried from the renderer during input. Other kinds
retain current click areas. Minimum screen click circles scale with circular adjustments.
During setup/teardown, a conservative box covers the full shortest-arc rotation between hull
and weapon facing, including intermediate corner extrema, because the renderer owns setup timing.

Click picking first admits direct hits: original bodies for expanded circles/vehicles, the
replacement circle for reductions, or the full Anti-Tank Gun sprite box. A direct hit always
beats another entity’s near-miss region, including ownership preferences. With no direct hit,
admitted halos rank by distance to the projected original hit area (polygon plus minimum anchor
circle), then anchor distance, depth and stable id, within existing ownership preference.
Both click polygons use the presented projection and reject depth-plane gaps. Hover and
entity-target commands share this picker; marquee and viewport admission retain original bodies.
Simulation collision, placement, formation spacing, visuals and selection rings are unchanged.

With the experimental-graphics preference enabled (on by default after its one-time rollout), standing infantry sprite point-click proxies
use an authored upright body box: 22×46 world pixels centered 20 pixels above the foot anchor,
with a 28×52 near-miss box. The normal ground circle remains the marquee footprint. This is a
presentation-only preference, sent to the Pixi worker as `experimentalGraphicsEnabled`; it
never changes the authoritative entity, fog admission, collision, or command coordinates.
Deployed MG sprite point-click proxies instead follow a ground rectangle around the abdomen,
while their collision and marquee footprints remain unchanged.

## 4. Presentation frame

Authoritative live pause (including the resume countdown) and paused or ended room time
freeze the visual clock used by projectiles, tracers, recoil and unit animation. Live pause
preserves the underlying playback rate. Snapshot interpolation uses unscaled elapsed time
excluding pauses, since snapshot spacing already reflects playback speed. A snapshot received
while stopped (for example a replay step or seek) displays immediately. Real receive timestamps,
camera input, diagnostics and frame submission continue on wall time. Fixed capture owns its
own explicit clock and restores pause state on exit.

Static map presentation changes only with the static-map revision. Per-rAF data is assembled once
by Match. Large grids cross the boundary as source-detached cloneable buffers:

```text
GridSnapshotV2 = {
  version: 2, revision, width, height,
  values: Uint8Array
}

StaticMapPresentationV2 = {
  version: 2, generation, revision,
  widthPx, heightPx, tileSizePx,
  terrain: GridSnapshotV2,
  resourceSites: readonly detached records[],
  doodads: readonly detached records[],
  concealmentTiles: readonly { x, y }[]
}

PresentationFrameV2 = {
  version: 2, generation, frameId, groundDecalRevision, visualTimeMs,
  projection: RendererProjectionV2, staticMapRevision,
  visible: GridSnapshotV2,
  explored: GridSnapshotV2,
  layers: LayerRecordsV1,
  diagnosticsContext
}
```

The static concealment mask crosses the renderer boundary because it drives the ordinary-unit
readability outline. The unit's displayed ground point selects the tile, including on bare ground.
Neither foliage overlap nor a body extending into an adjacent tile triggers the forest cue.

Presented entity records include backend-neutral `visualBounds` (`class`, `widthPx`, `depthPx`,
`heightPx`) derived from the mirrored entity stats. Placement feedback includes a detached
tile-footprint descriptor. Freehand formation feedback crosses `tacticalFeedback` as one detached
`formationMovePreview` record containing the sampled world-space `points` and provisional unit
`slots`; every backend renders both the stroke and admitted slots. Live and server-remembered
deployed enemy Anti-Tank Gun warnings cross the same boundary as detached
`enemyAntiTankGunThreat` records, including an explicit stale-memory presentation flag, so a backend
can render current amber-orange hatching and thinner very-pale-pink frozen hatching without consulting
mutable gameplay state. Live warnings take their immutable direction only from the entity's
`setupFacing`; stale warnings use the remembered record's frozen `facing`. Body and weapon facing
are never fallback cone directions because they may track targets inside the emplacement field.
Friendly selected field-of-fire wedges likewise use only `setupFacing` and remain unhatched. These are
presentation hints only: `SelectionSceneV1` remains the sole entity/ground interaction authority.
Tank Point crosses `tacticalFeedback` as a detached `pointTargetPreview` containing the selected
controllable tanks’ centroid and the cursor world point. The Pixi worker draws a center dot and
an outlined heading arrow, with no simulation or protocol changes.

The detached feedback context also carries the observer-only all-unit-range preference. When it is
enabled, Pixi draws the existing range profile for every currently visible, non-reveal unit record,
independent of selection or owner; remembered intel and transient shot reveals never gain ranges.
Enemy warnings are player-relative only for a single-player observer snapshot: the feedback
assembler resolves that perspective from the snapshot's one `playerResources` row, atomically with
its fog, entities, and remembered warnings, rather than from eager local vision-control state.
All-player, multi-player, and omniscient observer projections omit player-relative enemy warnings.

The main thread keeps this rich `ProjectionSnapshotV1` for input, audio, minimap, and selection.
`PresentationFrameV2` instead carries a function-free `RendererProjectionV2` with `kind`, `camera`,
`viewport`, `mapBounds`, and plain backend coefficients. Orthographic records preserve the sampled
origin, framing scale, world size, and CSS viewport size exactly; perspective records carry their
existing plain coefficients. The Pixi owner reconstructs private projection queries from that data;
functions and camera instances never cross the renderer boundary.

The backend owns mutable staging buffers. Frame objects, arrays, and ordinary records are detached
and frozen; the explicitly revisioned grid `Uint8Array` values are copied from mutable game sources
and are the only typed-array leaves. Malformed individual records are dropped with bounded category
diagnostics; they do not abort the whole frame.

For received interpolated entities, Match creates one aligned frame-local preparation entry per
source record. Its complete graph-aware detached interaction feeds `SelectionSceneV1`; its
separately admitted presentation fields feed the entity layer without repeating nested clones.
Unadmitted fields can neither reach nor invalidate presentation, while cycles, mutable collection
views, unsupported prototypes, excessive depth, and non-finite values in admitted fields retain
the existing bounded entity-drop behavior. These entries are positional and frame-local—there is
no cross-frame cache or id lookup. A failed or superseded frame never publishes or retains that
frame's interaction; the prior successfully presented selection scene remains authoritative for
input.

Back-to-front layer ids are exact:

1. `staticGround`
2. `persistentGroundMark`
3. `fogGatedWorld`
4. `rememberedWorld`
5. `belowFogIntel`
6. `currentFog`
7. `aboveFogReveal`
8. `tacticalFeedback`
9. `screenOverlay`

Each descriptor is `{id, order, space, visibilityPolicy, depthPolicy}`. Later work may add optional
namespaced metadata but cannot rename/reorder layers or weaken visibility policy.

Pixi splits admitted `tacticalFeedback` records by visual depth. The ground pass sits above
resource nodes and below buildings, units and fog. It holds range rings, live and remembered
AT cones, order paths, targeting previews, impact warnings and the mortar shell’s shadow.
The shell, its dotted arc, blasts, muzzle flashes and miss labels stay above
the battlefield. This split does not change frame admission or reveal hidden entities.

The bundled forest placements are baked from `forestSpans` using the current normalized canopy
bounds. Regeneration changes saved tree species/root positions, while retaining the forest gameplay
mask and independent doodads. Classic's legacy generated ids were replaced during the rebake to
avoid duplicating trees after its map dimensions changed. Map-bake contracts compare saved placements
to the current generator and pin unchanged gameplay fields. Whole sprites still have leaf gaps and
small canopy overhang; this is approximate boundary fitting rather than alpha clipping.

Flat-view tree sprites use five normalized species (oak, Scots pine, Norway spruce, alder, silver birch),
with equal alpha-weighted canopy area and retained deterministic size variation. Flat-view tree
shadows project four upright cutout cards and one horizontal card onto flat ground using the map
sun. The fifteen shared species/variant caster textures are rebuilt only when the sun changes, readiness-tracked,
and released with the renderer. Opaque tree silhouettes share an isolated ground-layer container:
its combined coverage receives a modest 1.5-screen-pixel blur followed by one 32% opacity filter,
so overlapping trees do not repeatedly darken the same ground. Both filters are renderer-owned
and destroyed at teardown. Shadow extents participate in culling. These shadows do not yet
intersect elevated terrain; canopies retain the existing shared world-Y depth and fog policy.

Each species now has three user-approved painted appearances: the existing original plus two
alternates. Oak, spruce, alder and birch alternates use the original unrotated model guides with
fuller crowns and short visible trunk bases; the pine pair retains its reviewed rotated models.
`tree_variants.js` assigns variants when doodads are replaced/patched, sorting foreground roots
first and minimizing proximity to the same appearance within each species. Input record order
does not affect the assignment. This spreads variants through neighboring trees without changing
saved map doodad types, species, positions, forest boundaries, gameplay or wire vocabulary.
`DoodadLayer` loads all fifteen sprites and matching caster atlases, tracks readiness, updates
variant-specific anchors/sizes and canopy indexing on assignment, and releases resources at teardown.
Byte-identical oak, spruce, alder and birch card inputs share the original atlas URL and one
decode per renderer. Each variant retains its own model scale and generated shadow texture;
readiness remains tracked per model, and shared input textures are released once at teardown.
The root-to-crown normalization/provenance and user approval hashes live in
`client/assets/doodads/trees-v3/`; all variants retain 6,400 square world pixels of normalized canopy
coverage. The four upright cards plus top card approximate volume rather than exact painted leaves.

In tilted views, `tree_model.js` generates the approved Crossroads B art deterministically
for the same species and variant assignments. A vertical trunk and seven horizontal crown
layers use 64-pixel cutouts with a seven-color foliage ramp per species. The visible model
and its sun projection share one atlas and the same geometry. Switching between flat and
tilted views refreshes the shadow cache even when the sun is unchanged. Panning a tilted
camera reprojects crowns while their roots and shadows stay on the map.

For tilted forests, `forest_fit.js` reconstructs brush spans from the live concealment tiles
and checks generated records against the brush, including species and original coordinates.
A high ID alone cannot move a hand-placed tree. Independent concealment overlays can make the
original spans ambiguous. Unmatched records retain their authored roots and full perspective.
The fitter samples the actual leaf cutouts on an eight-world-pixel grid at the standard
35° tilt, using standing infantry torso height as the reference. In stable ID order it
moves visual roots by at most 48 pixels on each axis to cover gaps and reduce overhang.
World-Y sorting, shadows, culling and the canopy index use the same fitted roots.
The renderer reuses the layout until a map, doodad or view-mode change. Fitted trees use
one fifth of the off-axis perspective depth to limit drift during pans. Coverage remains
approximate at edges and for different unit heights. The server still uses the original tiles.
Flat views restore the baked placements.

`tree_canopies.js` composites these planes on the model pixel grid and reuses the page
while the camera, viewport and doodads are stationary. Dense or highly stretched views fit
the projected trees into a maximum 2048×2048 page by reducing per-tree sample density.
This presentation change leaves the baked tree placements and gameplay mask intact.


The ordinary HP layer batches bar backgrounds, fills and dividers as instanced rectangles
in pool insertion order, using the current map tint and bar positions. In scenes with Disciples,
the layer keeps individual graphics so Dao effects stay interleaved with the bars. Above-fog
bars keep their own layer and visibility rules.

Within Pixi's fog-gated world, tree canopies and unit body/overlay/effect containers share
back-to-front world-Y ordering; tree understory and shadows remain below them, while selection, HP and private carried-item rosettes,
and fog remain above. Any received ordinary unit whose ground point lies on a concealment
tile gets a white outer edge plus an 85%-opacity
owner/team-color silhouette derived from the alpha of its current production rig/frame above the
canopy. Decorative tree overlap alone does not trigger this pass. Authoritative `visionOnly`
concealment reveals omit that rig from the normal full-color layer, redraw the same current production
rig into a filtered above-fog outline layer, and keep damaged-unit HP above it. The filter samples
alpha only and never copies faction-colored pixels; concealment reveals retain the white edge without
the team-color fill. These passes consume only already-admitted entities and therefore cannot reveal
a hidden enemy.

`frame_recovery.js` samples one projection and visual time, updates fog, builds feedback, reconciles
one monotonic ground-decal revision, assembles one frame, and calls `renderer.render(frame)`.
The local uncapped performance controller may temporarily cancel Match's rAF and call that same live
path directly; it does not use fixed capture, skip recurring systems, or retain stale presentation
state. Its completion-paced producer keeps at most two submissions outstanding and restores exactly one rAF callback after draining.
`PresentationCoordinator` owns the pending metadata for every accepted generation/frame id and is
the only consumer of renderer lifecycle outcomes. A submission exposes an independent `retained`
promise plus one terminal `presented`, `superseded`, `failed`, or `destroyed` promise. `retained`
acknowledges only the exact durable decal revision and is independent of displayed pixels; a later
failure cannot make Match resend and double-stamp that revision. Only `presented` advances the
public displayed-frame counter and publishes the matching `SelectionSceneV1`. Superseded and failed
frames discard their pending selection scene, while teardown settles pending work as destroyed and
blocks late selection/decal/capture side effects.

Pixi's main-thread host returns asynchronous promise channels, while its module worker performs one
`PIXI.Application.render()` for the accepted frame and acknowledges the exact generation/frame id.
Duplicate, stale, unknown, impossibly
ordered, or presented-after-destroy outcomes are bounded protocol diagnostics and cannot change the
newest visible selection scene.

The `PixiPresentationAdapter` is the sole bridge to existing Pixi helpers. Its exact private-read
allowlist uses `{id, reviewTrigger}` records: a trigger is a concrete reason to reconsider a read,
not a promised cleanup phase. New reads fail the contract.

### 4.1 Render-worker message boundary

`RenderWorkerMessageV1` is the only Phase 3 worker vocabulary. Every request has
`{version:1,type,generation,payload}` and is validated for known type, matching presentation/static
versions, safe integer ids, finite bounded dimensions/DPR/timings, and shape-matched typed arrays.
Its payload lifetimes are explicit:

- initialization: transferred canvas, CSS size, DPR, PresentationFrameV2/StaticMapPresentationV2
  versions, and immutable configuration including the initial experimental-graphics preference;
- map generation: one static-map payload and transferred terrain/elevation copies per generation;
- durable update: monotonic ground-decal revision plus its detached records;
- revisioned data: transferred visible/explored copies only when each revision changes;
- frame: dynamic layers, plain projection, visual time, ids, and grid revision references;
- control: resize, capture/flush, presentation preferences, generation reset, perspective-decal
  reset/empty-repair completion, and destroy. Perspective-decal reset retains the currently visible
  surface while a hidden replacement consumes bounded durable batches across normal frames, then
  swaps atomically. The
  presentation-preference payload currently carries the configurable detailed-unit-shadow boolean so
  disabling it stops worker-side model projection instead of merely hiding the result.

Match renderer preparation uses the initial graphics preference to start the experimental Rifleman
and Tank replacements concurrently with other assets and await them before `ready`. Experimental
startup omits the classic Tank atlas. The classic Rifleman sheet remains necessary as the unloaded
Panzerfaust fallback while its directional pages load; HUD/minimap icons also retain their existing
sources. Returning to ordinary graphics loads the skipped Tank atlas once before accepting a frame
in that mode. Preference messages and frames share the worker's serial queue, and mode-asset waits
fail after fifteen seconds instead of blocking the queue indefinitely. Other roster assets retain
their existing loading policy; this does not introduce timed background streaming.

Responses are `ready` after startup assets are ready, `retained`, `presented` with frame id and worker
update/present timings, `superseded`, bounded `failed`, and `destroyed`. The message builder never
transfers an assembler-owned buffer: it transfers copies so retained Phase 2 source records remain
usable and unchanged. Dynamic frame packets borrow the assembler's already detached, immutable
records until dispatch. The message builder creates separate frame/layer/grid wrappers to omit grid
values and durable ground decals without mutating retained records; it does not deep-clone the
entire graph locally. The host posts each packet synchronously, and `postMessage` performs the
worker-isolating structured clone. Static-map, durable-decal and transferred grid copies retain their
existing lifetimes. Pending and capture frames keep their original immutable source snapshots.

Worker diagnostics retain counters and bounded timing histories on every event, but compute
summaries only when `diagnostics()`, the control snapshot, or the published diagnostic getter is read.
The diagnostic `statsEpoch` increments on each counter reset so summary consumers can detect a reset
even when counters catch up between reads.
Frame submission/completion never copy and sort histories just to publish an unread snapshot. The
published getter returns current counters and ages; teardown replaces an owned getter with a detached
final record so global diagnostics cannot retain the destroyed host or overwrite a replacement match.

The immutable static-map DTO always carries effective sun conditions. Missing, null, or invalid map
sun uses the shared client default: 14:00 local solar time on 23 Aug 1942 west of Stalingrad
(azimuth 224°, elevation 45°, warmth 23). Authored conditions override that default; maps cannot
disable sunlight. Effective sun applies
the world warmth tint and directional projected unit shadows. When elevation varies,
the terrain builder computes smooth height-field relief, while the detailed-shadow layer builds one
map-space directional horizon cache in `setMap`. For each light ray it carries the maximum
light-space height `z - tan(elevation) * dot(world, sunDirection)` from the sun-facing edge. This is
the 2.5D equivalent of an orthographic directional-light depth comparison and is a linear sweep,
not a viewport-pixel ray march. The cache has four samples per tile regardless of viewport, DPR,
camera, or map-world pixel size and never rebuilds during entity/camera frames. Linear sampling on
the non-dominant axis follows the authored light ray with at most one cache texel (one quarter tile)
of angular rasterization error; sub-texel blockers can soften rather than widening with distance.
`warmth` applies a matching static world tint. Flat maps skip terrain relief while retaining
atmosphere and directional unit shadows. Players may disable detailed unit shadows, retaining
lightweight native unit shadows and sunlight.

Experimental graphics attach renderer-owned `visualCliffHeight` data
`{width,height,step,data}` (world-pixel heights) to the static renderer map. The existing directional
horizon sweep samples this approximate surface in addition to authored elevation for static cliff
casting/receiving, using the same authored sun, cache resolution and coverage compositor. This field
is not serialized and changes neither terrain authority nor fog. Dynamic unit-shadow receivers still
use the authored elevation texture; cliff receiver projection and the ground-plane volume's
perspective/height alignment remain prototype limitations.


Dry ochre dirt (`DIRT_C`, map character `5`) renders as warm golden sandy soil with
small pale grit and sparse sage tufts. A separate map-masked material uses the same static
terrain-lighting field and world sun tint as grass. Broad ground-hugging sand fronts pass each
fixed point every 20 seconds, retaining 450 world pixels/second travel and 145-pixel softness;
ground grains and stones remain anchored. Material boundaries feather into adjacent ground,
and map replacement, editor terrain patches, and teardown rebuild or release the layer.

Sprite Scout Plane shadows use the aircraft frame strip's alpha silhouette as a flat plane three tiles
above the ground. They retain the sprite's scale and facing, offset away from the shared sun by
`3 * tileSize / tan(sunElevation)`, with 25% black opacity and a soft blur. They replace the native
ellipse on the normal unit-shadow layer independently of the detailed 3D unit-shadow preference;
maps without authored sunlight use the shared default sun (north, 45°). This is a presentation-only
height and does not alter simulation flight or sight. The silhouette translates over terrain without
height-field deformation; each retained instance releases its blur filter during teardown.

Detailed unit shadows are enabled by default and use the same authored azimuth and
elevation as static shadows. The worker draws sprite proxy boxes in one instanced
mesh, then adds live 3D parts to the same mask in batches after posing the units.
Each dynamic vertex starts at bilinearly
sampled terrain elevation and marches monotonically down the authored 3D light ray at the static
cache spacing until it brackets the first terrain receiver. Four bisection refinements resolve that
bracket to at most `tileSize / 64` world pixels (0.5 px for 32 px tiles). The search is bounded by
the map edge, map diagonal, and the distance at which the ray falls below the map's minimum height;
missing receivers use the last valid boundary point rather than oscillating between height samples.
Sloped receivers therefore do not silently collapse to the `z=0` plane. Coverage is rasterized into
an R8 camera-window target with a two-texel sampling gutter, rather than rebuilding immediate-mode
convex hulls into a map-sized RGBA target. The final terrain mesh performs one static-cache sample
and one dynamic-mask sample per fragment. Camera
origin, zoom, and CSS viewport are passed explicitly by the renderer owner; concealment-only
entities remain excluded and a failed mask draw leaves native rig shadows active. Optional bounded
GPU queries measure the unit-mask draw and total present without synchronously waiting for results.
The static transform is CPU map-load work, and Pixi composites the terrain mesh as part of the
ordinary stage render, so neither interval is duplicated merely to manufacture a separate GPU
query label; `staticBuilds`/`staticBuildMs` diagnostics and `renderer.present.total` cover them.

The worker treats an observed WebGL context loss as a terminal presentation failure; it does not
silently keep acknowledging black frames. Worker uncaught errors, unhandled rejections, message
decode failures, and context loss return a bounded stable code plus available source location.
Terminal responses also carry a bounded stack when the browser provides one.
The ready response also carries bounded WebGL vendor/renderer/version context. The host retains
those details with submitted/presented ids, in-flight/pending ids and ages, and last-message age.
`MatchNetReporter` includes that state in its normal bounded report and immediately emits one
report for a new terminal incident. A visible-tab frame that remains unacknowledged for at least
two seconds is notable server-side even when no worker error event arrives; hidden-tab throttling
does not classify as a worker stall.

The production `PixiWorkerPresentationAdapter` transfers the sole visible canvas during
construction. Before a match owns that adapter, App's exclusive renderer-preparation slot owns its
canvas and worker. Every match start must either transfer that preparation to one compatible live
or replay match or await its destruction before constructing another renderer; Lab starts cannot
strand a prewarmed surface. With 3D equipment enabled, the first admitted pose initializes
the shared model renderer and compiles its shaders. A normal countdown can upgrade that preparation to a frozen battlefield
using only its server-projected starting snapshot. A bounded hidden camera tour prepares admitted
starting units and team colours, then restores the initial home view and waits for ready
presentations before acknowledging the countdown. The server holds the same authoritative world
at its starting tick until launch. The client transfers its frozen state, map identity,
presentation assembler, camera and renderer to the live match, preserving static-map resources
and the first prepared scene. Preparation installs no gameplay controls, audio or ordinary rAF
loop; cancellation and stale completion cannot acknowledge or revive an abandoned countdown.
A viewport/DPR-only change revokes readiness and re-renders the retained frozen world in the
same renderer, surface and worker, including initial minimap portraits and the final GPU fence.
Repeated resizes cancel older upgrades without destroying the retained renderer or acknowledging
stale dimensions. Countdown identity, recipient role, graphics preferences or backend changes
still replace the incompatible preparation.
The match host posts up to two frames to the worker, which still renders one at a time in FIFO
order. This lets the worker start the next complete frame while the previous acknowledgment
travels back. For canvases above 8,294,400 physical pixels (4K UHD) the host posts a single frame
at a time to limit stalls under GPU load. These larger surfaces also use the ordinary Pixi
graphics path for HP bars and tank trap contacts. Resize updates both choices without changing
the requested resolution. Only the oldest posted id may be acknowledged. At capacity the host
keeps one latest unsent frame. Only that unsent frame can be replaced by a newer submission,
settling its id as `superseded`. When a third submission arrives before either posted
frame has finished, drain both posted frames and dispatch serially until the queue
empties. This keeps new input replaceable while the worker is behind. Map Editor and fixed capture post only one frame at a time.
Durable decal messages have an independent retained lifetime. Only a current-generation `presented` acknowledgment publishes that frame's stored
`SelectionSceneV1`. Fixed capture cancels ordinary pending work, waits for its exact frame, and
reads decoded RGBA from that same worker render task. Readback uses WebGL drawing-buffer
dimensions for allocation, row stride and response metadata; Pixi screen sizes can retain
fractional rounding error at non-integer display scales and are not pixel dimensions. Resize waits for all posted
frames and precedes the next dispatch; reset and idempotent destroy discard every pending frame, selection,
decal, capture, and resize record. Live, replay, spectator, Lab, stress, fixed capture, and Map
Editor all use this same worker host. There is no Pixi flag, synchronous canvas, hidden renderer,
WebGPU probe, or fallback renderer.

Worker display age starts when the host accepts the frame, before host-pending time, message
construction, cloning, and dispatch. Queue age uses that same boundary through worker task start;
main-submit timing separately isolates message construction, cloning, and `postMessage` cost.

The Map Editor keeps its camera/input animation-frame loop responsive but applies backpressure only
to worker submission, with no more than one editor presentation in flight. Terrain patches coalesce
by tile and complete overlays remain pending until the worker acknowledges the exact revision as
presented; edits made while that presentation is in flight merge into the next submission. This
lets ordinary match frames remain latest-oriented without treating authoring changes as disposable
presentation data. A failed editor worker stops new submissions and reports one visible error.
Full editor terrain replacements carry the materialized elevation grid and authored sun conditions.
Sun-control input replaces only the latest pending full terrain update, so direction, height,
relief shadows, and world color temperature preview live while retaining the one-frame-in-flight
backpressure contract.

## 5. Explicitly deferred

The Pixi v8 version cutover does not require render groups or shared `GraphicsContext` resources;
both remain follow-up performance experiments that need workload evidence and visual review.
The current foundations do not require hostile asset validation, checksums/decoder policy,
retained event history, generalized registries/pools, benchmark schemas/budgets, required shadows,
quality tiers, new or re-authored faction art, or release certification. Add one through a new
evidence-backed plan when a playtest, content need, or measurement justifies it.

## 6. Executable evidence

The Pixi v8.19.0 cutover was reviewed with the deterministic 16-tick decoded-RGBA gate using the
same stream, state, camera, viewport, DPR, visual clock, and ready assets on both versions. Exact
equality failed on all 16 frames because the native v8 renderer rasterizes differently: changed
pixels ranged from 4.654% to 14.911% per frame (12.022% average), with average RGB MAE 1.753/255
and maximum RMSE 11.736. The capture-health, input, nonblank, and changing-frame canaries all
passed, and early/mid/late manual review found the same terrain, units, and fight effects without
missing or black scenes. This is an explicitly reviewed, accepted rasterization difference—not a
claim of exact pixel parity.

The code and focused contracts are the executable specification:

- `client/src/camera_projection.js` and camera projection contracts;
- `client/src/input/selection_projection.js` and selection projection contracts;
- `client/src/presentation/` and presentation-frame/layer contracts;
- `client/src/renderer/pixi_compatibility_adapter.js` and its exact allowlist contract; and
- `scripts/check-client-architecture.mjs` for presentation/renderer boundary enforcement.

Update this document when those cross-file contracts change. Record actual backend capability in
the parity ledger; do not add speculative future implementation detail here.

### Resource Depot artwork sizing

The depot's 384×384 atlas frames retain the original 1.1 padding compensation. Frame size in
world pixels is `footprint tiles × 32 × 1.1`; changing the footprint from 3×3 to 4×4 already
scales every sprite layer by 4/3. Do not apply that multiplier again to `visualScale`.
The base layer has 88,083 non-transparent pixels, with alpha bounds `[25, 359) × [15, 356)`:
334×341 source pixels. Its visible bounds grow from 91.85×93.775 world pixels at 3×3 to
122.4667×125.0333 at 4×4. Its frame-relative edge margins and slight top overlap keep the same
proportions. The shadow's 360×367 source-pixel bounds likewise retain the original overlap ratio.
The renderer contract decodes the PNG and checks all four alpha edges of every layer through the
runtime sprite transform against the original 96-pixel footprint ratios. The SVG fallback is
scaled once from its authored 96×96 geometry to 128×128.

Cultivator-owned Resource Depots select the dedicated lotus Nexus PNG through the presented
entity's `factionId`, derived from public owner metadata before the renderer boundary. Both prepared
and ordinary entity snapshots carry that field, including remembered buildings. Building rig maps
key this variant as `resource_depot.cultivators`; texture readiness still identifies the underlying
`resource_depot` kind. Missing or other faction ids retain the normal depot. The Nexus uses the same
4×4 footprint and 1.1 padding compensation with fixed wood/stone and multiplicatively tinted
roof paint. Its two-frame atlas intentionally omits both a silhouette shadow and the fallback
rectangular footprint shadow; no industrial emblem is overlaid. `omitFootprintShadow` is preserved
for ordinary as well as component building atlases. The approved source and deterministic chroma
key/paint-mask generator live in `client/assets/rigs/cultivator-nexus/` and
`scripts/art/nexus-pipeline.mjs`.

### Mortar flight

The model and projectile share the resting tube geometry in `mortar_geometry.js`.
The renderer freezes the launch heading from the shot snapshot and clips the
shell at the muzzle until its tail clears the bore. Constant horizontal velocity
and the tube pitch determine a quadratic altitude that reaches zero at the
server impact time. The shell rotates with its velocity and uses the same one-world-pixel grid as the carriage. Its shadow follows the ground track.
Dots stay fixed on the projected arc ahead of the shell and disappear as it passes.
Each blast retires one matching flight. If the impact arrives early, the client
finishes the descent and starts the blast on the same visual deadline, allowing
up to 120 ms for snapshot jitter. Late impacts have the same grace period with
the shell at ground level. Server damage timing is unchanged. Only recipients
of the launch see this path. Target-only warnings retain the ground marker.
The carriage supplies the flash and recoil, with a short burst of dust fanning out
behind the wheels along the reverse launch heading. Dust and its shadow use
the same pixel size as the shell, anchored at the launch position.

### Rocket Truck raster preview

The Rocket Truck uses the selected PNG with team-light multiplication and a 20% larger
render scale. `rocket_truck_visuals.js` draws the same generated rocket PNG on the six
rack rails and in flight. The 16 physical slots mirror `rules::balance::rocket_rack_slot`;
public, fog-gated `rocketRackCount` drives per-slot depletion. Launches retain their shooter
owner/facing and begin at server-provided rack coordinates. The team-tinted PNG rockets follow their
own curved flight path with red exhaust toward the authorized impact coordinate. Rocket-specific legacy rectangles, mortar muzzle flashes, and dashed impact
warning overlays are suppressed.

Mortar shells, Tank HE and Rocket Truck rounds share the 500 ms impact effect.
The worker scales it by the event's outer radius in world pixels, keeping the existing
inner-radius-plus-eight minimum. A pooled pair of sprites overlays the scene with a
50% opaque burst and a warm screen-blended glow that fades from 25% over 245 ms.
Run `node scripts/art/compact-impact.mjs` to regenerate the three seeded low-poly
animations and glow mask in `client/assets/effects/compact-impact.png`. Each animation
has 30 frames with 48 fragments. The previous vector effect covers pending or failed loads.
Panzerfaust hits use an independent sprite pool at an 18 world-pixel visual radius.
For a launch aligned with a visible vehicle, the client intersects the incoming
line with the oriented hull and tracks that contact while visible. A matching
impact freezes the point and rotates a separate one-sided burst (cells 100–129)
along the struck face’s outward normal. Eleven short fragments surround a
yellow spike pointing back toward the launch position. The spike fades in
180 ms and leaves no mark on the vehicle. Impacts without a matched hull retain
the radial effect so they disclose no unseen firing direction. Damage, decals and visibility are unchanged.
Tank cannon and anti-tank gun hits on visible hulls and buildings reuse this
directional burst immediately on attack. A matching Miss directly after the
attack suppresses it. Buildings use the near edge of their axis-aligned tile
footprint. A visible death event can supply the target when the hit destroys it.
Infantry HE keeps its separate splash effect.

The flying Panzerfaust round shares the loaded model’s warhead profile. The worker projects
its faceted 3D mesh and deployed fins along a straight line from the muzzle,
without a tracer or second projectile sprite. It fades over the final 8% of flight.

Rifle shots start at the animated muzzle on the attack event. The 3D rifle clip
starts at its first MuzzleFire frame (0.35 s). A single 7.5 px yellow streak
travels to the fixed event endpoint using the launch range rounded up to whole
ticks at 2,700 px/s. It continues independently of the shooter's movement or death.

### Bullet impacts

Rifle and machine-gun hits on visible vehicle bodies draw three small sparks
at the tracer endpoint. Moving MG rounds use the same streak size as rifles.
For modeled Tanks and Scout Cars, the client extends the hit point back toward
the shooter to the near face of the oriented model hull, then raises it 6 px.
It computes this once per attack and stores `bulletContact` on the flash.
The original event point still controls rifle flight time. Sparks scatter back toward the shooter and fade over
92 ms on the visual clock. Moving streaks start the effect at arrival, while
instant tracers spark on the attack event. Muzzle feedback carries the adjacent
matching Miss event as `missed`. Misses, reveal-only targets and infantry
receive no bullet impact effect.

### Cannon muzzle flares

Tank main guns and deployed anti-tank guns draw a directional flare at the animated
muzzle. A thick yellow streak travels from the launch muzzle to the visible hull
contact or attack endpoint. Flight lasts one tick per 70 world pixels of center
distance, rounded up (minimum one), with armor sparks starting at arrival.
The white core and orange facets fade within 144 ms.
A separate pool reuses the compact impact glow mask for 165 ms of screen-blended
light. Short sparks fade over the existing 240 ms shot lifetime. The Tank commander
machine gun retains its own tracer and muzzle flash.

### Tank commander machine gun

The 3D Tank mounts the Scout Car gun on the cupola at 0.66 local scale
(about 75% of its rendered Scout Car size). The post rides with the turret.
The pintle cancels turret yaw to follow commanderFacing through a full circle.
Visible TANK_COAX shots tilt the gun down toward the target’s torso or hull
(up to 30 degrees), using the shot endpoint if the target is gone. The angle
holds for 500 ms between shots, then eases level over 200 ms. The slide and
flash follow the tilted bore and the tracer runs from its projected tip to
the same target height. Cannon aim and recoil remain independent.

The raster Tank keeps its raster hull, turret, and cannon. The Scout Car gun/commander sprite is reused
at 70% of its Scout Car dimensions, packed into the Tank atlas at load time from the existing
source image. SVG portraits and minimap layers resolve attached sprites back to their original
image/crop; the Tank source-sheet dimensions stay unchanged while the worker allocates the
extra packed texture space. Its roof pivot sits at turret-local
`(0, 5)` (halfway toward the right edge), rotates its position with `weaponFacing`, and turns
the gun and commander separately using interpolated authoritative `commanderFacing`. The sprite
draws above the turret. `commanderFacing` is admitted by the presentation entity schema so the
worker receives its independent angle. The `coaxMuzzle` anchor uses the independent gun transform so
MG tracers/flashes follow its barrel rather than the cannon. Cannon recoil carries the entire
roof assembly. MG shots reuse the Scout Car’s 90 ms recoil envelope and 6.5-world-pixel
backward translation along `commanderFacing`, without kicking the hull or cannon. Separate
client recoil records keep overlapping cannon and MG shots independent. The frame’s
`pixiCompatibility.poses[].coaxRecoil` and `coaxRecoilPhase` carry the sampled MG envelope
and its independent phase across the worker boundary alongside the existing cannon recoil.
The worker facade selects these for explicit `WEAPON_KIND.TANK_COAX` reads through
`weaponRecoil` and `weaponRecoilPhase`. Muzzle anchors use the same
combined cannon/body and independent MG transforms.

### Cultivator Shop sprite

`shop` uses `client/assets/rigs/cultivator-shop/shop-atlas.png`, generated by
`scripts/art/shop-pipeline.mjs`. The 384×384 fixed/team-paint frames expand to the 3×4 footprint,
restoring the portrait source proportions, with visual scale 1.1 and no fallback footprint shadow.
The white cork, rope and awning receive player tint; the ochre shell, 愛, timber and lower rocks
stay fixed. It has no production or rally overlay.

Machine-gunner prone frames and the final two authored deployment frames retain their original ground registration. Standing, running and the first two deployment frames use oval-bottom alignment; teardown follows the same poses in reverse.

### Observation Post

A Kriegsia Resource Depot uses one shared atlas for the prepared roof and the completed steel
lookout. Both variants use the same ground origin and runtime team tint. The visible or
last-seen `observationPost` flag selects the completed art.

The standalone fixture retains its original render path.

The approved Observation Post uses a fixed-color PNG layer plus shaded grayscale canvas paint
multiplied by the owner team color. The 2x2 plot contains a slender tower approximately 5.3 tiles tall.
Its packed anchor and uniform doubled scale retain the approved SW view. Physical render height is
presentation only. Six conservative shadow boxes (four legs, platform, canvas) derive from the
same source model; the unified sun pass uses the fixed SW heading. Four small model-derived foot
contact patches remain when detailed shadows are disabled. HP anchors sit above the tower; ground
selection and collision remain the 2x2 footprint. `scripts/art/observation-post-pipeline.mjs` rebuilds
the atlas and coarse shadow geometry; `--check` verifies their exact bytes.

The Observation Post's PNG body shares the world-Y depth layer with units and tree canopies;
its ground shadows, selection and 2x2 collision remain separate. An already-admitted ordinary unit
behind its anchor receives the existing white-edge, 85%-team-fill silhouette when its current
presented frame intersects opaque tower art. A generated eight-source-pixel occupancy grid unions
fixed and team-paint alpha, preserving transparent lattice openings. A summed-area lookup is built
once; each frame first rejects disjoint projected bounds, then tests source-alpha occupancy. Queries
match flat, tilted and experimental upright projection, using current frame bounds/anchors rather
than full padded textures. Legacy strips use generated per-frame source-alpha bounds (alpha >=64).
No runtime readback, extra texture, new fog admission, or movement blocker is introduced. Units in
front remain full-color. `visionOnly` entities keep their existing dedicated above-fog outline pass.

Experimental cliffs also keep a renderer-only `cliffGroundMap`: its terrain array extends nearest non-ROCK materials beneath the clipped volume, leaving the actual map terrain and collision untouched. Base terrain, animated grass, sand and water share this underlay. Shoreline blue-channel suppression distinguishes cliff/water boundaries from ordinary shores; water depth-distance seeds exclude ROCK. Water meshes stay beneath the cliff art even when their assets finish asynchronously.

Authored loam near rock draws a separate world-space material below the cliff art in experimental
graphics. The loam is continuous along the rock lip. The underlying grass stays in the render pass
so the outer loam mask can break into tufts and exposed clumps. The same mask guides sparse scree into neighboring turf while protecting other
terrain such as roads or water. Classic's two central cliffs use authored soil fans and breaks,
with the existing rock, movement, and cover rules.

Cliffs retain ROCK code 1, collision and shot blocking. Single-tile formations remain valid. Experimental graphics and the Map Editor share the same 35° projection. Flat match graphics are unchanged.

The sandstone candidate keeps the eight-world-pixel landform in `renderer/cliff_field.js` for static shadows and model placement. `cliff_model.js` projects rotated copies of a seven-sided rock mesh into a CPU depth buffer, shades the faces with the map sun and retains muted facets across the darker crowns. A fan of world-space samples along the back and sides exposes a chipped stone rim within the ROCK footprint. World-space placement includes neighboring rocks that project across chunk boundaries. `cliff_contour.js` clips the result to ROCK cells and uploads sparse chunks of at most 16×16 tiles with one nearest-filtered texel per two world pixels on each axis. Terrain and sun changes rebuild the textures. Ordinary frames draw sprites. Replacement, failed builds and teardown release owned textures.

The in-game minimap and authoritative editor previews draw cliffs with a warm sandstone fill and a softer, lighter rim along the cardinal edges. Bundled lobby thumbnails use the same renderer through `scripts/map-preview.mjs`. Cliffs use the standard visible, explored, and unexplored fog states in the battlefield and minimap. The server's line-of-sight rules still allow discovery of the first blocking rock tile and stop sight through it.

## Barracks and training-centre raster grounding

Completed Kriegsia Barracks and Training Centres in experimental graphics use the direct
model pass once their atlas textures are ready. Each kind shares a scratch model with
owner-tinted paint. The Barracks has three static huts. The Training Centre has a cutaway
classroom and four targets that fold in sequence with visual time, independently of
research and simulation. Both keep their soil and gameplay footprint. Matches
without the model renderer use the raster path.

The approved `military-buildings-v1` sources use two 512-square fixed/team-paint frames, uniform
four-pixels-per-world-pixel source packing and the existing 3x2 gameplay footprints.
Runtime scaling uniformly fits the complete structural alpha envelope inside the legacy
96x64 visual area around the unchanged ground anchor; transparent padding and soil are excluded. Source-resolution
paint separation precedes alpha-aware downsampling. `scripts/art/military-buildings-pipeline.mjs`
retains exact source hashes, broad-span calibration and manual anchor uncertainty. The body and
track-free isotropic-noise soil retain separate registration; new physical cast-shadow geometry
is deferred rather than adding an unreviewed generic shadow. The loaded raster route suppresses
old emblem/silhouette/rectangular shadows, while missing textures retain the ordinary SVG fallback.

Military soil is generated once per renderer, shared across entity-owned ground slots and freed
when the last slot is destroyed. It is drawn only for ready, completed rasters and follows normal
pool visibility. Fixed materials remain separate from team paint. Visible raster envelopes raise
health-bar clearance without changing placement or selection geometry.

## Vehicle works, gun works and engineering-complex raster grounding

Completed Kriegsia Vehicle Works and Gun Works use the direct model pass in experimental
graphics once their atlases are ready. The Vehicle Works displays two unfinished scout cars
and a turretless tank beneath three skylights. These are decorative poses of the unit rigs.
The Gun Works has one chimney and a moving gantry. Fans and the gantry follow visual time
independently of production. Both retain soil, owner tint and the 3x3 gameplay footprint.
The Engineering Complex uses the same route. Its geodesic glass panels reveal a ground-floor
laboratory. Four floor projectors sweep the dome while research progresses. The renderer
resets pane colors and hides the beams on idle or waiting buildings before batching each pose.
Matches without the model renderer retain their raster path.

The user-approved A1 sources in `industrial-buildings-v1` use two 1024-square fixed/team-paint
frames packed at four pixels per world pixel. Runtime scaling uniformly fits each structural
alpha envelope inside the legacy 96x96 visual area around its ground anchor. `scripts/art/industrial-buildings-pipeline.mjs` preserves
the exact source-resolution material split, uniform physical scale, ground anchors and decoded
pixels reviewed in the local candidate previews. Gameplay footprints stay 3x3 tiles. Vehicle
works retains the turret-free tank and open-hood scout cars; gun works shows the barrel/recoil
assembly suspended separately above the wheeled carriage; engineering keeps the tall-window
A1 lab and geodesic dome. Generation prompts, ordered reference copies, hashes, editable models
and the exact approval statement accompany the sources.

All five military/industrial rasters and Kriegsia resource depots share one procedural
track-free soil texture per renderer through `building_soil.js`.
Soil is clipped tile by tile to grass and sand (DIRT_C); roads and all other terrain
remain uncovered even beneath a yard fringe. Their original ground spans (160/176 world pixels for barracks/training centre and
256/208/224 for vehicle works/gun works/engineering complex, including transparent margins)
are multiplied by the same relative scale as each calibrated body. The shared building
calibration keeps body and soil sizes coupled. Depot soil similarly scales its original
224-pixel span by the body’s change from its historical 1.32 registration. All soil masks
are clipped to the map’s tile bounds, including at every edge and corner. Direct models receive soil throughout construction and after completion.
Raster buildings receive soil only when complete and ready. Last-reference teardown releases the shared texture. Old weapon emblems and generic
rectangular/silhouette shadows are suppressed for these loaded sprites. This preserves the
reviewed appearance; a physical cast-shadow redesign remains separate visual work. Health bars
follow the registered visible envelope and the same upright projection as the body when tilted.

The selected balanced-workshop Gun Works revision uses `gun-balanced-v1`: larger
presses and visible lathe/tooling replace the A1 interior. It preserves the reviewed
118-world-pixel roof span, four-pixels-per-unit packing, 208-world-pixel procedural
soil. Runtime body scale and health-bar clearance follow the footprint calibration. Exact original A1 sources remain as provenance.

### Experimental Sword Disciple directional family

Experimental Graphics selects the user-approved `sword-disciple-sixteen-v1`
family for `warrior` (Sword Disciple). All16 headings exist: N, NNE, NE, ENE, E,
ESE, SE, SSE, S, SSW, SW, WSW, W, WNW, NW and NNW. Two1280×1920 atlas pages
store eight headings each (0..7 and8..15), using160×192 cells. All160 approved
pose cells retain their exact material pixels, world scale and registered origins.
Each page starts with eight relaxed sword-lowered waiting
poses. The next32
cells are four running phases per heading in direction-major order: approved model
snapshots 3 → 5 → 8 → 10, looping at five frames per second during actual movement
or automatic pursuit. The approved idle and attack pixels, scale, world offsets and
remain exact. Foot-contact circles are disabled and their metadata is omitted. The 55-degree oblique art uses the shared upright billboard
path, frame-specific ground origins/visible bounds, normal team paint,
nearest-neighbor sampling and the reviewed 0.5 world scale.

On real `warrior_sword` feedback, four phase-major rows (page cells40..71) play the approved
model snapshots 3 → 4 → 5 → 6 once per strike, using the existing 720ms sword-feedback
clock (180ms per pose). Attack art follows weapon facing even during movement; after
feedback expires the unit returns to its matching run, ready or relaxed idle pose. An attack order by
itself does not create a strike, and render time never loops the attack. Other strip
families retain their existing direction-major firing layout. No forced-frame review
hook or visual profile is part of production routing. Combat rules and damage timing
are unchanged.

The final eight cells of each page (72..79) hold the approved raised-sword ready stance while stopped
between strikes, within melee reach plus an eight-world-pixel visual tolerance of the
current server-authored live visible enemy unit target. Running and sword feedback keep
priority; untargeted nearby units do not create a new combat decision. Missing, dead,
friendly, distant or non-unit targets, HP-only `visionOnly` records and partial shot/above-fog
reveals cannot activate the stance. The renderer rebuilds one reusable lookup from full
currently visible unit records each frame, separately from the worker's XY-only movement
compatibility cache, and clears it at teardown. This is presentation only: aggro, target
acquisition, command handling and attack/damage timing remain server-authoritative.

Occupied trenches, missing textures and Experimental Graphics opt-out retain the
original production strip. Bow Disciples and evolved Adepts are unaffected. Approval
records beside the source families retain exact hashes and scope; historical
`candidate`/`review` directory names remain source provenance.

Point clicks include the upright body while collision, marquee and formation footprints
remain the authoritative ground circle. HP and Dao bars follow the current visible
frame bounds. Item body glow and rim filters share the upright body's prewarp; ground
rays remain on terrain. Attack contact pairs retain shared-model foot dimensions and
spacing; one rigid translation registers each pair to a detected planted boot sole,
without changing body pixels, pivots or size. Contact orientation is separate from body
heading so the idle/run ellipse remains unchanged. The existing selection ring and
projected-shadow proxy are retained; this pass adds no new cast-shadow or corpse model.


### Bow Disciple cardinal full-draw Lab hold

The `bow-full-draw-cardinal` visual profile selects the four user-approved raw
N/E/S/W full-draw views in `bow-disciple-full-draw-v1`. Other bearings snap to the
nearest cardinal. All activities display the same static directional hold; this
profile does not author a locomotion, draw or release sequence and does not alter
normal-match artwork or combat timing. The fixed/paint split keeps the white top
fixed and magenta hakama team-colored. Packing and physical scale remain a Lab
review, separate from the recorded raw-art approval.

`bowDiscipleGroundAlignment` explicitly opts this upright directional Lab family
into visible-bottom/selection-oval grounding. The renderer uses the selected
strip to resolve the ground anchor. The authoritative position, selection geometry
and collision size stay unchanged. The hold has no drawn-bow shadow proxy, so
the Lab override suppresses both the native shadow and the default GPU proxy. The source, exact prompt, pose guide, approval hash and
rebuild commands are in the asset README.

### Bow full16 sole, arrow and model-shadow registration

The approved production Bow family (also selected by `bow-full16-candidate`) preserves all source alpha, including
bow limbs below the feet. Its `poseGeometry.soleByFrame` source-body landmarks
register the sole to the unchanged selection oval bottom; full alpha bounds remain
for culling and bar placement. Model shadow proxies receive the same registration.
`bowRestByFrame` records manually inspected source-cell arrow rests at the front
of the bow grip in all ten poses across all sixteen headings, including run poses
for Haste moving fire. The renderer
transforms the current rest with the same sprite offset, rig scale and upright
projection, then freezes it using a stable shot key while the arrow is displayed. If the
source is unavailable when flight first becomes visible, the legacy origin is
frozen instead. The cache follows the bounded set of rendered arrows. Flight
duration still uses the original snapshot distance; simulation and damage remain
unchanged. Landmark uncertainty remains candidate measurement, not appearance
approval. Other projectile families keep their routing.

Every pose supplies 22 simplified world-oriented boxes from the same posed KinemIQ
body and attached CC0 yumi used for the sprite guides: ten body/limb boxes and twelve
separate bow-stave segments. They follow the body frame clock, scale and sole registration;
the selection circle and authoritative position do not move. The GPU pass projects them
using authored map sunlight, including terrain receivers, with no per-foot circles or
replacement blob. The playable Bow practice scenario explicitly uses Classic
lighting (`azimuthDegrees: 315`, `elevationDegrees: 35`, `warmth: 25`); its previous sunless embedded
map disabled this pass. Sunless maps and the detailed-shadow opt-out retain the existing
policy of disabling directional GPU unit shadows.
