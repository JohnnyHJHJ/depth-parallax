# Depth Parallax Tool: Design

Date: 2026-12-11
Status: approved 2026-12-11

## Intent

A web tool that turns a single still photo into a short 3D "camera move" clip for Instagram, similar to the iPhone Photos app's Spatial Scenes effect. The user drops in a photo, picks how the camera moves, previews it live, and exports an MP4 ready to post.

**Why:** moving clips hold attention in Stories and the feed better than flat photos. The tool exists to make Instagram content fast.

It should feel like a simple single-page browser tool (the user's reference point was "boilpaint"): open the page, drop an image, tweak, export. No install, no account.

## Goals

- Turn any photo into a convincing parallax clip, with no extra input needed.
- Stay clean at object edges for moderate-to-strong camera moves. This is why the user chose layer separation and AI gap filling (Approach 2) over plain edge stretching.
- Offer camera control as **presets plus sliders**, plus a **start/end mode** for custom moves.
- Export **MP4 (H.264)** at Instagram sizes, in vertical and horizontal formats.
- Live preview that matches the export.

## Non-goals (for this version)

- Keyframe timeline with more than two camera positions.
- Video input, multi-photo slideshows, text, stickers or music.
- GIF export (Instagram doesn't accept GIF uploads).
- Accounts, saving projects to the cloud, or any server-side processing.

## Anti-goals (would count as failure even if it technically works)

- Uploading the user's photos anywhere. All processing runs on the user's device.
- Visible tearing or smearing at object edges at **default** settings.
- Long silent waits. Model downloads and processing must show progress.
- An export that doesn't match the preview, or that Instagram rejects or re-crops.

## Constraints

- Runs fully in the browser on a static host.
- **Devices (user's decision): desktop and tablets.** Targets are desktop Chrome/Edge, desktop Safari, iPad Safari, and Android tablets in Chrome. Phones aren't a target. The tool may work on them, but they aren't designed or tested for. Firefox should work, slower if needed (WASM fallback). If a browser can't encode H.264, say so clearly instead of failing silently.
- **Tablet memory:** iPad Safari has the tightest memory limits. Choose the inpainting model and the working resolution (for example, process at about 1024–1536 px on the long side, then render at output size) so the full pipeline runs on a recent iPad without the tab crashing. Use desktop quality where the device can handle it, as long as the iPad still works. *(Claude's call.)*
- **Touch:** every control must work by touch. No hover-only UI, and nothing that needs a keyboard.
- Models are downloaded on first use and cached. Total first-run download should stay reasonable, roughly 150 MB or less. Prefer smaller models when the quality difference is small.

## Approaches considered

1. **Browser-only, single 3D mesh, edges stretched to cover gaps.** Simplest and fastest. Edges smear on bigger moves.
2. **Browser-only, layer separation plus AI gap filling. (CHOSEN)** The scene is split into depth layers, and an inpainting model paints in what's hidden behind the foreground. It's closest to Apple's effect and stays clean on bigger moves. The cost: an extra model download, slower processing, and more build effort. The user chose this one.
3. **Server-side depth.** Better depth maps, but needs hosting, costs money to run, and uploads photos. Ruled out because it breaks the private, nothing-to-install feel.

## How it works (decided)

### Pipeline

1. **Load:** the user drops, pastes or picks an image (JPEG, PNG, WebP, HEIC). HEIC is decoded with a lazy-loaded WASM decoder (for example libheif-js) when the browser can't decode it natively, so iPhone photos work in Chrome. Apply EXIF orientation. *(Claude's call.)*
2. **Depth:** estimate a depth map in the browser with Depth Anything V2 Small, through Transformers.js, on WebGPU with a WASM fallback.
   - Option: **upload your own depth map** as a separate grayscale image, resized to fit the photo. Near-is-white is the default, with an "Invert" toggle. Reading the depth map embedded inside iPhone files is out of scope. *(Claude's call.)*
3. **Layering:** split the scene into layers at large depth jumps. By default 2 layers (foreground subject and background), up to 3 if the scene clearly has a midground. Each layer gets a soft (feathered) alpha mask.
4. **Gap filling:** for each layer behind another one, inpaint the region the nearer layers cover. Use a slightly expanded mask so no halo of foreground color is left behind. The layer's depth also has to be extended into that region, so the filled-in pixels sit at the right depth.
5. **Render:** each layer is a dense grid mesh, displaced by its depth and drawn back to front with a real perspective camera in WebGL (Three.js). Edge pixels with steep depth changes get alpha-faded or discarded, so nothing gets stretched in a "rubber sheet" way.
6. **Export:** render frame by frame, offscreen and at exact timestamps, then encode with WebCodecs `VideoEncoder` (H.264) and mux into MP4. The muxing library is the builder's call, for example mp4-muxer.

### Camera controls

**Presets:** Push in, Pull out, Pan left/right, Pan up/down, Orbit (arc around the subject), Wiggle (small circular loop).

**Sliders for every preset:**
- Strength (how far the camera moves)
- Duration (3 to 15 s)
- Easing (linear, ease in/out, smooth)
- Focus point: click the image to choose the depth that stays still. Things in front of it move one way, things behind move the other.
- Depth intensity: how "3D" the scene is.
- Loop: off / ping-pong (forward then back). Wiggle and Orbit move along closed paths, so they're always seamless loops. One-way moves (push, pull, pan) offer off or ping-pong only, with no crossfades or frame blending. *(Claude's call.)*
- Duration is always the **total** clip length. A 10 s ping-pong goes out for 5 s and back for 5 s. *(Claude's call.)*
- Layer split: a "Layers" control (Auto / 2 / 3) and a "Split depth" slider that moves the foreground/background boundary. Changing either re-runs gap filling, so keep the depth result cached and redo only the layering and inpainting. Painting masks by hand is out of scope. *(Claude's call.)*

**Start/end mode:** the user sets the camera's start position, then its end position, and the tool animates between the two with the chosen easing. Ping-pong loops work here too. A camera position is: pan offset (x, y), dolly (zoom in/out by moving the camera), and orbit angle (yaw/pitch around the focus point). There's no in-plane roll. Controls: a small Pan / Orbit toggle next to the preview decides what a one-finger or mouse drag does. Pinch or scroll wheel dollies. On desktop, Shift+drag is a shortcut for orbit. *(Claude's call: the toggle makes it work on tablets.)* Strength is hidden in this mode, because the two positions already set how far the camera goes. Focus, depth intensity, easing, duration and loop still apply. Presets and start/end mode share one data model: a preset is just a generated start/end (or closed-path) camera track. *(Claude's call.)*

### Framing and output

- **Aspect presets:** 9:16 Stories/Reels (1080×1920), 4:5 post (1080×1350), 1:1 (1080×1080), 16:9 landscape (1920×1080).
- The photo is cropped to the frame. The user can drag and zoom to reposition it. The camera move shouldn't reveal the edges of the photo: either clamp it or zoom in slightly to compensate (builder's call).
- 30 fps by default, with a 60 fps option. High bitrate, so Instagram's re-compression keeps quality.
- File name: `<original-name>-<preset>-<ratio>.mp4`.

### Layout (sketch)

```
+---------------------------------------------------------------+
|  [Drop a photo]                                 [Export MP4]  |
+-------------------------------------+-------------------------+
|                                     |  Format: [9:16 v]       |
|                                     |  Move:   [Push in v]    |
|         live preview                |   ( ) Preset  ( ) Start/End
|       (in chosen aspect)            |  Strength   ----o----   |
|                                     |  Duration   --o------   |
|                                     |  Easing     [smooth v]  |
|  [show depth map]  [show layers]    |  Depth      ----o----   |
|                                     |  Loop       [ping-pong] |
+-------------------------------------+-------------------------+
```

On landscape screens (desktop, tablets held sideways) the controls sit beside the preview, as sketched. On portrait tablets they move below it. Buttons and sliders get finger-sized hit areas. *(Claude's call.)*

Debug toggles that show the depth map and the layer split help the user understand bad results (for example, depth got the subject wrong) and fix them with sliders or their own depth map.

## Left to the builder

- Stack details beyond what's named above (Vite plus TypeScript suggested; UI framework optional).
- Which browser inpainting model to use. MI-GAN is small and LaMa is higher quality but much larger, both run through onnxruntime-web. Check real download sizes and quality on test photos, and stay under the download budget.
- How exactly layer boundaries are picked (depth histogram, edge-aware thresholds, and so on), and the mesh resolution.
- Caching strategy (Cache API or IndexedDB) for the models.
- Progress and error UI details.
- Testing approach. At minimum: a set of test photos (portrait, landscape, busy scene, hair and fine edges) checked by eye at each preset and default strength, plus a full run, through to the exported MP4, on desktop Chrome and on an iPad (or iPad Safari emulation if no device is available, noting that emulation doesn't reproduce memory limits).
