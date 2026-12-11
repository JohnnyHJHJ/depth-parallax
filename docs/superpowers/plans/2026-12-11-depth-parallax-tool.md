# Depth Parallax Tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A single-page, in-browser tool that turns one photo into a layered 3D camera-move clip and exports an Instagram-ready MP4.

**Architecture:** Photo → depth map (Depth Anything V2 Small via Transformers.js) → split into 2–3 depth layers → hidden areas of back layers inpainted (MI-GAN via onnxruntime-web) and their depth extended → each layer rendered as a depth-displaced mesh in Three.js with a perspective camera driven by a camera track → frames encoded with WebCodecs and muxed to MP4. Pure logic (camera tracks, framing, layer split, mask/depth ops, frame timing) lives in small DOM-free modules unit-tested with Vitest; model, WebGL and encoder code is verified in the browser.

**Tech Stack:** Vite + TypeScript (strict), Vitest, Three.js, `@huggingface/transformers`, `onnxruntime-web`, `mp4-muxer`, `heic2any` (lazy-loaded). No UI framework.

**Spec:** `docs/superpowers/specs/2026-12-11-depth-parallax-tool-design.md`. Read it before starting any task.

## Global Constraints

- Everything runs client-side on a static host. No network calls except downloading model files. Photos never leave the device.
- Targets: desktop Chrome/Edge, desktop Safari, iPad Safari, Android tablet Chrome. Phones aren't a target. Firefox may be slower (WASM).
- Output: MP4 (H.264). Aspect presets 9:16 = 1080×1920, 4:5 = 1080×1350, 1:1 = 1080×1080, 16:9 = 1920×1080. 30 fps default, 60 fps option.
- Duration 3–15 s and always the **total** clip length. Ping-pong spends half going out and half coming back.
- Loop: Wiggle and Orbit are always seamless closed paths. Push/Pull/Pan offer off or ping-pong. No crossfades.
- Start/end mode: a pose is pan x/y, dolly, and yaw/pitch orbit around the focus point. No roll. Strength is hidden in this mode.
- Layers: Auto / 2 / 3, plus a Split depth slider. Changing either re-runs only layering and inpainting, never depth.
- Own depth map: a separate grayscale image, resized to the photo, near = white by default, with an Invert toggle.
- First-run model download should total roughly 150 MB or less. Show progress for every download and processing step.
- Working resolution ~1024–1536 px on the long side (1024 on iOS/iPad or `deviceMemory <= 4`). Render and export at the output size.
- Every control must be usable by touch: no hover-only UI, no keyboard required, finger-sized hit areas (≥ 40 px).
- Export filename: `<original-name>-<preset>-<ratio>.mp4`, where ratio is written `9x16`, `4x5`, `1x1` or `16x9`, and preset is `custom` in start/end mode.
- If the browser can't encode H.264, show this exact message and disable Export: "This browser can't export MP4. Try the latest Chrome, Edge or Safari."

## Review Focus

1. **Huge photos** (48 MP iPhone shots, 8000 px panoramas) must be downscaled to the working size before any model or texture sees them, with no tab crash. Test: `chooseWorkingSize` in Task 3.
2. **Scenes with no clear foreground** (sky, flat wall, landscape): Auto layering should return a single layer, and inpainting/rendering must handle 1 layer. Test: `splitLayers` uniform-depth case in Task 4, plus manual check in Task 9.
3. **Max strength on any preset must not reveal the photo's edges**: framing overscan zooms in enough. Test: `overscanFor` in Task 2.
4. **Own depth map with a different size or aspect than the photo** is stretched to the photo's working size, and **an RGB "grayscale" image** uses its luminance. Test: `depthFromPixels` in Task 3.
5. **Browsers without WebGPU or without an H.264 encoder**: WASM fallback for models, and the exact no-export message. Test: `pickH264Codec` returns null in Task 7, plus manual check in Task 8.

---

## File Structure

```
index.html                     page shell
src/main.ts                    bootstraps app, wires pipeline ↔ UI
src/types.ts                   shared types (below)
src/camera/easing.ts           ease(t, kind)
src/camera/tracks.ts           poseAt(motion, t), preset constants
src/framing/aspect.ts          ASPECTS, coverCrop, overscanFor
src/framing/filename.ts        exportFilename
src/platform/capabilities.ts   chooseWorkingSize, hasWebGPU, pickH264Codec
src/image/load.ts              loadImageFile (HEIC, EXIF, downscale)
src/depth/estimate.ts          estimateDepth (Transformers.js)
src/depth/userDepth.ts         depthFromPixels, loadUserDepth
src/layers/split.ts            otsuThreshold, splitLayers
src/layers/maskOps.ts          dilateMask, extendDepth
src/layers/inpaint.ts          inpaintImage (onnxruntime-web, MI-GAN)
src/layers/build.ts            buildLayerSet (split + inpaint + depth extension)
src/render/math.ts             zForDepth, cameraFromPose
src/render/renderer.ts         ParallaxRenderer (Three.js)
src/render/layerMaterial.ts    shader material (displacement + edge fade)
src/export/frames.ts           frameTimestampsUs, bitrateFor
src/export/encode.ts           exportMp4
src/ui/controls.ts             control panel, binds to state
src/ui/preview.ts              preview canvas, gestures, Pan/Orbit toggle
src/ui/progress.ts             progress/status bar
src/ui/styles.css              layout (landscape: side panel, portrait: below)
src/state.ts                   AppState + tiny store (subscribe/set)
public/models/                 self-hosted MI-GAN onnx
tests/*.test.ts                Vitest unit tests, one file per pure module
```

### Shared types (`src/types.ts`, created in Task 1)

```ts
export type EasingKind = 'linear' | 'easeInOut' | 'smooth';
export type PresetId = 'pushIn' | 'pullOut' | 'panLeft' | 'panRight' | 'panUp' | 'panDown' | 'orbit' | 'wiggle';
export type LoopMode = 'off' | 'pingpong';
export type AspectId = '9:16' | '4:5' | '1:1' | '16:9';
export type LayerCount = 'auto' | 2 | 3;

/** x,y: camera offset in units of frame half-height. dolly: fraction of base distance (+ = closer). yaw/pitch: radians around focus point. */
export interface CameraPose { x: number; y: number; dolly: number; yaw: number; pitch: number }

export interface MotionSettings {
  mode: 'preset' | 'startEnd';
  preset: PresetId;
  strength: number;        // 0..1, preset mode only
  durationSec: number;     // 3..15
  easing: EasingKind;
  loop: LoopMode;          // ignored for closed paths
  start: CameraPose;       // startEnd mode
  end: CameraPose;         // startEnd mode
  focusDepth: number;      // 0 (far)..1 (near): this depth stays still
  depthIntensity: number;  // 0..1
}

/** Normalized depth: 0 = far, 1 = near. Row-major, length width*height. */
export interface DepthMap { width: number; height: number; data: Float32Array }

export interface Layer { image: ImageData; alpha: Float32Array; depth: DepthMap }
/** Back (index 0, alpha all 1) to front. */
export interface LayerSet { width: number; height: number; layers: Layer[] }

export interface SplitOptions { count: LayerCount; splitDepth: number | null } // null = automatic
```

---

### Task 1: Scaffold, easing and camera tracks

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts` (placeholder), `src/types.ts`, `src/camera/easing.ts`, `src/camera/tracks.ts`, `.gitignore`
- Test: `tests/easing.test.ts`, `tests/tracks.test.ts`

**Interfaces:**
- Produces: all types above; `ease(t: number, kind: EasingKind): number`; `poseAt(m: MotionSettings, t: number): CameraPose` (t = 0..1 of the whole clip); `isClosedPath(p: PresetId): boolean`; `ZERO_POSE: CameraPose` (all 0); `DEFAULT_MOTION: MotionSettings = {mode:'preset', preset:'pushIn', strength:0.5, durationSec:6, easing:'smooth', loop:'pingpong', start:ZERO_POSE, end:ZERO_POSE, focusDepth:0.5, depthIntensity:0.6}`.

- [ ] **Step 1:** Run `git init`, then `npm create vite@latest . -- --template vanilla-ts` (or create the files by hand). Add dev dependency `vitest` and the `"test": "vitest run"` script. Turn on `strict` in tsconfig.
- [ ] **Step 2: Write failing tests**

```ts
// tests/easing.test.ts
for (const k of ['linear','easeInOut','smooth'] as const) {
  test(`${k} endpoints`, () => { expect(ease(0,k)).toBeCloseTo(0); expect(ease(1,k)).toBeCloseTo(1); });
}
test('linear midpoint', () => expect(ease(0.5,'linear')).toBeCloseTo(0.5));
test('easeInOut symmetric', () => expect(ease(0.25,'easeInOut')).toBeCloseTo(1 - ease(0.75,'easeInOut')));
test('clamps', () => { expect(ease(-1,'linear')).toBe(0); expect(ease(2,'smooth')).toBe(1); });

// tests/tracks.test.ts
const m = (o: Partial<MotionSettings>) => ({ ...DEFAULT_MOTION, ...o });
test('closed paths are seamless', () => {
  for (const p of ['orbit','wiggle'] as const) {
    const a = poseAt(m({preset:p, strength:1}),0), b = poseAt(m({preset:p, strength:1}),1);
    for (const k of ['x','y','dolly','yaw','pitch'] as const) expect(b[k]).toBeCloseTo(a[k], 9);
  }
});
test('isClosedPath', () => { expect(isClosedPath('orbit')).toBe(true); expect(isClosedPath('pushIn')).toBe(false); });
test('pushIn at full strength ends at dolly 0.25', () => expect(poseAt(m({preset:'pushIn',strength:1,loop:'off'}),1).dolly).toBeCloseTo(0.25));
test('pullOut ends at dolly -0.25', () => expect(poseAt(m({preset:'pullOut',strength:1,loop:'off'}),1).dolly).toBeCloseTo(-0.25));
test('panRight x at full strength is 0.15', () => expect(poseAt(m({preset:'panRight',strength:1,loop:'off'}),1).x).toBeCloseTo(0.15));
test('strength scales linearly', () => expect(poseAt(m({preset:'panRight',strength:0.5,loop:'off'}),1).x).toBeCloseTo(0.075));
test('pingpong peaks at middle and returns', () => {
  const s = m({preset:'pushIn',strength:1,loop:'pingpong'});
  expect(poseAt(s,0.5).dolly).toBeCloseTo(0.25); expect(poseAt(s,1)).toEqual(poseAt(s,0));
});
test('startEnd ignores strength', () => {
  const end = {x:0.1,y:0,dolly:0.2,yaw:0.05,pitch:0};
  const s = m({mode:'startEnd', start: ZERO_POSE, end, strength:0.1, loop:'off'});
  expect(poseAt(s,1)).toEqual(end);
});
test('easing applied to one-way moves', () => {
  const s = m({preset:'panRight',strength:1,loop:'off',easing:'easeInOut'});
  expect(poseAt(s,0.25).x).toBeLessThan(0.15*0.25);
});
```

- [ ] **Step 3:** Run `npm test`. Expected: FAIL (modules missing).
- [ ] **Step 4:** Implement `easing.ts` (`easeInOut` = cubic in-out, `smooth` = smootherstep 6t⁵−15t⁴+10t³) and `tracks.ts`. Full-strength preset constants (export them): dolly ±0.25; pan ±0.15 (x for left/right, y for up/down); orbit = yaw 0.14 rad · sin(2πt), pitch 0.05 rad · sin(4πt) plus dolly 0.05 · (1 − cos 2πt)/2; wiggle = x 0.04 · cos(2πt) − 0.04, y 0.04 · sin(2πt) (starts and ends at 0). One-way moves: u = ease(t) for off, and for ping-pong u = ease(t < 0.5 ? 2t : 2 − 2t). Closed paths ignore easing and loop. startEnd lerps start→end with the same off/ping-pong rule.
- [ ] **Step 5:** Run `npm test`. Expected: PASS.
- [ ] **Step 6:** Commit `feat: scaffold, easing and camera tracks`.

### Task 2: Framing and filenames

**Files:**
- Create: `src/framing/aspect.ts`, `src/framing/filename.ts`
- Test: `tests/aspect.test.ts`, `tests/filename.test.ts`

**Interfaces:**
- Consumes: `poseAt`, `MotionSettings`, `AspectId`.
- Produces: `ASPECTS: Record<AspectId, {w: number; h: number; slug: string}>`; `coverCrop(imgW, imgH, outW, outH, pan: {x: number; y: number}, zoom: number): {sx: number; sy: number; sw: number; sh: number}` (pan in −1..1 of the available slack, zoom ≥ 1); `overscanFor(m: MotionSettings, depthIntensity: number): number` (extra scale ≥ 1); `exportFilename(original: string, m: MotionSettings, aspect: AspectId): string`.

- [ ] **Step 1: Write failing tests**

```ts
test('ASPECTS sizes', () => { expect(ASPECTS['9:16']).toMatchObject({w:1080,h:1920,slug:'9x16'}); expect(ASPECTS['4:5']).toMatchObject({w:1080,h:1350}); expect(ASPECTS['16:9']).toMatchObject({w:1920,h:1080}); });
test('coverCrop centers landscape photo into 9:16', () => {
  const c = coverCrop(4000,3000,1080,1920,{x:0,y:0},1);
  expect(c.sh).toBe(3000); expect(c.sw).toBeCloseTo(3000*1080/1920); expect(c.sx).toBeCloseTo((4000-c.sw)/2);
});
test('coverCrop pan stays inside the image', () => { const c = coverCrop(4000,3000,1080,1920,{x:1,y:0},1); expect(c.sx+c.sw).toBeCloseTo(4000); });
test('coverCrop zoom shrinks the source rect', () => expect(coverCrop(4000,3000,1080,1080,{x:0,y:0},2).sw).toBeCloseTo(1500));
test('overscan is 1 for zero strength', () => expect(overscanFor({...DEFAULT_MOTION, strength:0},1)).toBeCloseTo(1));
test('overscan covers max pan', () => {
  const m = {...DEFAULT_MOTION, preset:'panRight' as const, strength:1, loop:'off' as const};
  expect(overscanFor(m,1)).toBeGreaterThanOrEqual(1 + 0.15);
});
test('overscan grows with orbit strength', () => expect(overscanFor({...DEFAULT_MOTION,preset:'orbit',strength:1},1)).toBeGreaterThan(overscanFor({...DEFAULT_MOTION,preset:'orbit',strength:0.3},1)));
test('filename', () => expect(exportFilename('IMG_0042.HEIC',{...DEFAULT_MOTION,preset:'pushIn'},'9:16')).toBe('IMG_0042-pushIn-9x16.mp4'));
test('filename custom', () => expect(exportFilename('beach.jpg',{...DEFAULT_MOTION,mode:'startEnd'},'4:5')).toBe('beach-custom-4x5.mp4'));
```

- [ ] **Step 2:** Run `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. `overscanFor` samples `poseAt` at 61 points and returns `1 + max(|x|, |y|) + max(|yaw|, |pitch|) * 1.5 * depthIntensity + max(0, −dolly)`. That conservative bound zooms in enough that no move shows past the photo's edge. Task 9 confirms it by eye at max strength.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: framing, overscan and export filenames`.

### Task 3: Image loading, working size and own depth maps

**Files:**
- Create: `src/platform/capabilities.ts`, `src/image/load.ts`, `src/depth/userDepth.ts`
- Test: `tests/capabilities.test.ts`, `tests/userDepth.test.ts`

**Interfaces:**
- Consumes: `DepthMap`.
- Produces: `chooseWorkingSize(w: number, h: number, env: {isIOS: boolean; deviceMemory?: number}): {w: number; h: number}`; `detectEnv(): {isIOS: boolean; deviceMemory?: number}`; `hasWebGPU(): Promise<boolean>`; `loadImageFile(file: File): Promise<{bitmap: ImageBitmap; name: string}>` (already at working size, EXIF applied); `depthFromPixels(rgba: Uint8ClampedArray, srcW: number, srcH: number, dstW: number, dstH: number, invert: boolean): DepthMap`; `loadUserDepth(file: File, w: number, h: number, invert: boolean): Promise<DepthMap>`.

- [ ] **Step 1: Write failing tests**

```ts
test('large photo downscaled to 1536 long side', () => expect(chooseWorkingSize(8064,6048,{isIOS:false,deviceMemory:8})).toEqual({w:1536,h:1152}));
test('iOS capped at 1024', () => expect(chooseWorkingSize(4032,3024,{isIOS:true})).toEqual({w:1024,h:768}));
test('low memory capped at 1024', () => expect(chooseWorkingSize(3000,4000,{isIOS:false,deviceMemory:4})).toEqual({w:768,h:1024}));
test('small photo not upscaled', () => expect(chooseWorkingSize(800,600,{isIOS:false})).toEqual({w:800,h:600}));
test('depthFromPixels white=near=1', () => { const px = new Uint8ClampedArray([255,255,255,255, 0,0,0,255]); const d = depthFromPixels(px,2,1,2,1,false); expect(d.data[0]).toBeCloseTo(1); expect(d.data[1]).toBeCloseTo(0); });
test('depthFromPixels invert', () => { const px = new Uint8ClampedArray([255,255,255,255]); expect(depthFromPixels(px,1,1,1,1,true).data[0]).toBeCloseTo(0); });
test('depthFromPixels uses luminance for RGB', () => { const px = new Uint8ClampedArray([0,255,0,255]); expect(depthFromPixels(px,1,1,1,1,false).data[0]).toBeCloseTo(0.7152,2); });
test('depthFromPixels resamples to photo size, other aspect', () => { const d = depthFromPixels(new Uint8ClampedArray(4*4*1).fill(128),4,1,3,5,false); expect(d.width).toBe(3); expect(d.height).toBe(5); expect(d.data.length).toBe(15); });
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. `chooseWorkingSize`: cap 1024 if `isIOS` or `deviceMemory <= 4`, else 1536, and never upscale. `detectEnv` treats iPadOS as iOS (`navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1`). `loadImageFile`: if the type is `image/heic`/`heif` or the extension is `.heic`/`.heif`, first try `createImageBitmap`. On failure, `await import('heic2any')` and convert to a JPEG blob. Then `createImageBitmap(blob, {imageOrientation: 'from-image'})`, then a second `createImageBitmap(bitmap, {resizeWidth, resizeHeight, resizeQuality: 'high'})` to the working size. `depthFromPixels`: Rec.709 luminance (0.2126/0.7152/0.0722), bilinear resample, `/255`, optional `1 − v`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: image loading, working size, own depth maps`.

### Task 4: Depth estimation and layer split

**Files:**
- Create: `src/depth/estimate.ts`, `src/layers/split.ts`
- Test: `tests/split.test.ts`

**Interfaces:**
- Consumes: `DepthMap`, `SplitOptions`.
- Produces: `estimateDepth(bitmap: ImageBitmap, onProgress: (p: {stage: string; fraction: number}) => void): Promise<DepthMap>`; `otsuThreshold(values: Float32Array, lo?: number, hi?: number): {threshold: number; separation: number}`; `splitLayers(depth: DepthMap, opts: SplitOptions): {thresholds: number[]; alphas: Float32Array[]}` (alphas are back to front, `alphas[0]` all 1, soft edges).

- [ ] **Step 1: Write failing tests**

```ts
const map = (vals: number[], w = vals.length) => ({width:w, height:vals.length/w, data:Float32Array.from(vals)});
const bimodal = map([...Array(50).fill(0.2), ...Array(50).fill(0.8)], 10);
test('otsu splits bimodal between modes', () => { const t = otsuThreshold(bimodal.data).threshold; expect(t).toBeGreaterThan(0.2); expect(t).toBeLessThan(0.8); });
test('auto on bimodal gives 2 layers', () => { const r = splitLayers(bimodal,{count:'auto',splitDepth:null}); expect(r.alphas).toHaveLength(2); expect(r.thresholds).toHaveLength(1); });
test('auto on uniform depth gives 1 layer', () => expect(splitLayers(map(Array(100).fill(0.5),10),{count:'auto',splitDepth:null}).alphas).toHaveLength(1));
test('back layer alpha is all 1', () => expect(Array.from(splitLayers(bimodal,{count:2,splitDepth:null}).alphas[0]).every(v => v === 1)).toBe(true));
test('front alpha ~1 on near pixels, ~0 on far, away from edge', () => { const a = splitLayers(bimodal,{count:2,splitDepth:null}).alphas[1]; expect(a[99]).toBeGreaterThan(0.95); expect(a[0]).toBeLessThan(0.05); });
test('count 3 gives ascending thresholds', () => { const r = splitLayers(map(Array.from({length:300},(_,i)=>[0.1,0.5,0.9][i%3]),30),{count:3,splitDepth:null}); expect(r.alphas).toHaveLength(3); expect(r.thresholds[0]).toBeLessThan(r.thresholds[1]); });
test('splitDepth overrides the first threshold', () => expect(splitLayers(bimodal,{count:2,splitDepth:0.3}).thresholds[0]).toBeCloseTo(0.3));
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `split.ts`. Otsu over a 256-bin histogram, where `separation` = between-class variance / total variance (0 when total variance is 0). Auto mode: return 1 layer if `separation < 0.5` or the near class is < 3% of pixels, else 2. Add a 3rd layer only when Otsu on the near class has `separation ≥ 0.6` and each class is ≥ 3%. A fixed `count` always gives that many. Front alpha = smoothstep(t − 0.02, t + 0.02, depth), then a 2 px box blur for feathering.
- [ ] **Step 4:** Implement `estimateDepth` with `pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', {device: (await hasWebGPU()) ? 'webgpu' : 'wasm', dtype: 'fp16' if webgpu else 'q8', progress_callback})`. Normalize the output to 0..1 with near = 1 (the model outputs relative inverse depth, larger = nearer, so min–max normalize) and resample to the bitmap size. Map `progress_callback` events to `{stage:'Downloading depth model', fraction}`, then `{stage:'Estimating depth', fraction}`.
- [ ] **Step 5:** Run `npm test`. Expected: PASS. Then run `npm run dev` with a temporary debug call in `main.ts` that draws the depth map of a test photo to a canvas. Expected: the subject is bright and the background dark, both on WebGPU and with `device: 'wasm'` forced.
- [ ] **Step 6:** Commit `feat: depth estimation and layer split`.

### Task 5: Mask ops, inpainting and layer set build

**Files:**
- Create: `src/layers/maskOps.ts`, `src/layers/inpaint.ts`, `src/layers/build.ts`, `public/models/migan.onnx`
- Test: `tests/maskOps.test.ts`

**Interfaces:**
- Consumes: `splitLayers`, `DepthMap`, `LayerSet`, `SplitOptions`.
- Produces: `dilateMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array`; `extendDepth(depth: DepthMap, hole: Uint8Array): DepthMap`; `inpaintImage(image: ImageData, hole: Uint8Array, onProgress?): Promise<ImageData>`; `buildLayerSet(image: ImageData, depth: DepthMap, opts: SplitOptions, onProgress): Promise<LayerSet>`.

- [ ] **Step 1: Write failing tests**

```ts
test('dilate grows a single pixel to a (2r+1) square', () => { const m = new Uint8Array(25); m[12]=1; expect(dilateMask(m,5,5,1).reduce((a,b)=>a+b,0)).toBe(9); });
test('dilate radius 0 is identity', () => { const m = Uint8Array.from([0,1,0,0]); expect(dilateMask(m,2,2,0)).toEqual(m); });
test('extendDepth fills holes from the far (smaller) side', () => {
  const d = {width:5,height:1,data:Float32Array.from([0.2,0.9,0.9,0.9,0.3])};
  const out = extendDepth(d, Uint8Array.from([0,1,1,1,0]));
  for (const i of [1,2,3]) expect(out.data[i]).toBeLessThanOrEqual(0.3);
  expect(out.data[0]).toBe(0.2); expect(out.data[4]).toBe(0.3);
});
test('extendDepth leaves map unchanged with empty hole', () => { const d = {width:2,height:1,data:Float32Array.from([0.1,0.4])}; expect(extendDepth(d,new Uint8Array(2)).data).toEqual(d.data); });
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `maskOps.ts`. Dilation is separable (horizontal, then vertical max). `extendDepth` does iterative boundary fill: each pass, every hole pixel with a filled neighbor takes the **minimum** filled neighbor value, until done. That keeps the filled region at background depth.
- [ ] **Step 4:** Get the MI-GAN ONNX model. Use the IOPaint MI-GAN export or an equivalent; check its license allows redistribution and that it's under 40 MB. Save it as `public/models/migan.onnx`. If the only MI-GAN available fails on iPad Safari, stop and report it rather than swapping in LaMa, because LaMa breaks the download budget. Implement `inpaintImage` with onnxruntime-web (`executionProviders: ['webgpu','wasm']`):
  - Crop the bounding box of the hole, padded by 32 px.
  - Resize to 512×512 and run the model with the inputs it expects.
  - Resize back and write only the hole pixels into a copy of the image.
  - Cache the model in the Cache API under its URL.
- [ ] **Step 5:** Implement `buildLayerSet`. Run `splitLayers`. For each layer k below the top one, the hole = `dilateMask(near-layers alpha > 0.5, radius = round(0.012 * longSide))`. Then image = `inpaintImage(image, hole)` and depth = `extendDepth(depth, hole)`. The top layer uses the original image and depth. Report progress as `{stage:'Filling hidden areas', fraction}`. Skip inpainting when there's only one layer.
- [ ] **Step 6:** Run `npm test`. Expected: PASS. Then a temporary debug view in dev showing each layer's inpainted image. Expected: no leftover silhouette or color halo of the subject in the background layer, on a portrait photo.
- [ ] **Step 7:** Commit `feat: inpainting and layer set build`.

### Task 6: Renderer

**Files:**
- Create: `src/render/math.ts`, `src/render/layerMaterial.ts`, `src/render/renderer.ts`
- Test: `tests/renderMath.test.ts`

**Interfaces:**
- Consumes: `CameraPose`, `LayerSet`, `coverCrop`, `overscanFor`.
- Produces: `MAX_Z = 0.35` (scene units, frame half-height = 1); `zForDepth(d: number, focus: number, intensity: number): number`; `cameraFromPose(pose: CameraPose, baseDist: number): {position: [number,number,number]; target: [number,number,number]}`; `class ParallaxRenderer { constructor(canvas: HTMLCanvasElement | OffscreenCanvas); setLayers(ls: LayerSet): void; setFraming(outW: number, outH: number, crop: {pan:{x:number;y:number}; zoom:number}, overscan: number): void; setPose(p: CameraPose, focusDepth: number, depthIntensity: number): void; render(): void; dispose(): void }`.

- [ ] **Step 1: Write failing tests**

```ts
test('focus depth sits at z=0', () => expect(zForDepth(0.6,0.6,1)).toBeCloseTo(0));
test('nearer is positive z, scaled by intensity', () => { expect(zForDepth(1,0,1)).toBeCloseTo(MAX_Z); expect(zForDepth(1,0,0.5)).toBeCloseTo(MAX_Z/2); });
test('zero pose looks straight at origin', () => expect(cameraFromPose(ZERO_POSE,3)).toEqual({position:[0,0,3],target:[0,0,0]}));
test('dolly moves closer', () => expect(cameraFromPose({...ZERO_POSE,dolly:0.25},4).position[2]).toBeCloseTo(3));
test('yaw orbits around target at same distance', () => { const c = cameraFromPose({...ZERO_POSE,yaw:0.1},3); expect(Math.hypot(...c.position)).toBeCloseTo(3); expect(c.position[0]).toBeGreaterThan(0); });
test('pan translates both camera and target', () => { const c = cameraFromPose({...ZERO_POSE,x:0.1},3); expect(c.position[0]).toBeCloseTo(0.1); expect(c.target[0]).toBeCloseTo(0.1); });
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `math.ts` (dolly: distance = base · (1 − dolly); yaw/pitch rotate the offset vector around the target; pan offsets both). Implement the renderer:
  - Perspective camera, fov 30°, base distance chosen so a z=0 plane of height 2 fills the frame.
  - Each layer is a `PlaneGeometry` scaled to the crop with ~1 segment per 4 working pixels, capped at 384 segments per side.
  - The vertex shader samples a depth texture and sets z = `zForDepth`.
  - The fragment shader multiplies the layer alpha and fades out where `fwidth(depth) > 0.04` on non-back layers, to stop rubber-sheet stretching. It discards alpha < 0.01.
  - Draw back to front with premultiplied alpha. Overscan is applied as an extra scale on the plane.
  - `preserveDrawingBuffer: false`. `dispose` frees all GPU resources.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Then run in dev with a test photo, `poseAt` driven by `requestAnimationFrame`. Expected: the focus plane holds still, near objects move more, and no edges of the photo show at strength 1 on every preset.
- [ ] **Step 5:** Commit `feat: layered parallax renderer`.

### Task 7: MP4 export

**Files:**
- Create: `src/export/frames.ts`, `src/export/encode.ts`
- Test: `tests/frames.test.ts`

**Interfaces:**
- Consumes: `ParallaxRenderer`, `poseAt`, `ASPECTS`.
- Produces: `frameTimestampsUs(durationSec: number, fps: 30 | 60): number[]`; `bitrateFor(w: number, h: number, fps: 30 | 60): number`; `pickH264Codec(w: number, h: number, fps: number, isSupported: (cfg: VideoEncoderConfig) => Promise<boolean>): Promise<string | null>`; `exportMp4(opts: {renderer: ParallaxRenderer; motion: MotionSettings; aspect: AspectId; fps: 30 | 60; onProgress: (f: number) => void; signal: AbortSignal}): Promise<Blob>`.

- [ ] **Step 1: Write failing tests**

```ts
test('frame count and spacing', () => { const t = frameTimestampsUs(3,30); expect(t).toHaveLength(90); expect(t[0]).toBe(0); expect(t[1]).toBe(33333); });
test('no duplicate end frame (loop-safe)', () => expect(frameTimestampsUs(5,60).at(-1)).toBeLessThan(5_000_000));
test('bitrate', () => { expect(bitrateFor(1080,1920,30)).toBe(16_000_000); expect(bitrateFor(1080,1920,60)).toBe(24_000_000); expect(bitrateFor(1080,1080,30)).toBe(9_000_000); expect(bitrateFor(640,640,30)).toBe(8_000_000); });
test('picks first supported codec', async () => expect(await pickH264Codec(1080,1920,30, async c => c.codec === 'avc1.4d0034')).toBe('avc1.4d0034'));
test('null when nothing supported', async () => expect(await pickH264Codec(1080,1920,30, async () => false)).toBeNull());
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement:
  - `bitrateFor`: 16 Mbps × (w·h / 1080·1920), rounded to whole Mbps, with a minimum of 8 Mbps, then × 1.5 at 60 fps.
  - `pickH264Codec` tries in order `avc1.640034`, `avc1.4d0034`, `avc1.42003e` using `VideoEncoder.isConfigSupported`.
  - `exportMp4`:
    - Render at `ASPECTS[aspect]` size on an offscreen canvas with its own `ParallaxRenderer`.
    - For each timestamp, call `poseAt(motion, ts/durationUs)` → render → `new VideoFrame(canvas, {timestamp, duration})` → `encoder.encode` (key frame every 2 s).
    - Back off with `await encoder.flush()` whenever `encodeQueueSize > 8`, to keep memory down on iPad.
    - Mux with `mp4-muxer` (`fastStart: 'in-memory'`).
    - Honor `signal`, and call `onProgress(i/N)`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Export a 3 s 9:16 clip in dev. Expected: it plays in the OS video player at 1080×1920, ~3.0 s long, with smooth motion matching the preview.
- [ ] **Step 5:** Commit `feat: MP4 export via WebCodecs`.

### Task 8: UI, state and pipeline wiring

**Files:**
- Create: `src/state.ts`, `src/ui/controls.ts`, `src/ui/preview.ts`, `src/ui/progress.ts`, `src/ui/styles.css`
- Modify: `index.html`, `src/main.ts`
- Test: `tests/state.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: `AppState { file?: {bitmap: ImageBitmap; name: string}; depth?: DepthMap; depthSource: 'auto' | 'user'; userDepthInvert: boolean; split: SplitOptions; layers?: LayerSet; motion: MotionSettings; aspect: AspectId; framing: {pan:{x:number;y:number}; zoom:number}; fps: 30 | 60; dragMode: 'pan' | 'orbit'; editing: 'start' | 'end'; debugView: 'none' | 'depth' | 'layers'; busy?: {stage: string; fraction: number}; error?: string; canExport: boolean }`; `createStore(initial: AppState): {get(): AppState; set(patch: Partial<AppState>): void; subscribe(fn: (s: AppState, prev: AppState) => void): () => void}`; `needsRelayer(prev: AppState, next: AppState): boolean`; `needsDepth(prev: AppState, next: AppState): boolean`.

- [ ] **Step 1: Write failing tests**

```ts
test('split change needs relayer but not depth', () => { const a = base(); const b = {...a, split:{count:3 as const, splitDepth:null}}; expect(needsRelayer(a,b)).toBe(true); expect(needsDepth(a,b)).toBe(false); });
test('motion change needs neither', () => { const a = base(); const b = {...a, motion:{...a.motion, strength:0.2}}; expect(needsRelayer(a,b)).toBe(false); expect(needsDepth(a,b)).toBe(false); });
test('new file needs depth', () => { const a = base(); expect(needsDepth(a,{...a,file:{bitmap:{} as ImageBitmap,name:'x'}})).toBe(true); });
test('store notifies with prev', () => { const s = createStore(base()); let seen = 0; s.subscribe((n,p) => { seen = n.fps - p.fps; }); s.set({fps:60}); expect(seen).toBe(30); });
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `state.ts`. Implement the UI to the spec's layout sketch:
  - **Top bar:** drop zone / file picker / paste, and Export.
  - **Panel:** Format, Move (preset select + Preset / Start-End radio), Strength (hidden in startEnd), Duration 3–15, Easing, Focus (click the preview to set it), Depth, Loop (disabled with a "Always loops" note for orbit/wiggle), Layers (Auto/2/3), Split depth (slider plus Auto checkbox), fps, "Use my own depth map" + Invert.
  - **Preview:** Show depth map / Show layers toggles.
  - **Start/End mode:** "Edit start / Edit end" buttons and a Pan/Orbit toggle by the preview. Drag uses pointer events, pinch or wheel dollies, and Shift+drag orbits on desktop.
  - **Framing:** outside start/end mode, dragging the preview repositions the photo (`framing.pan`) and pinch/wheel zooms it.
  - **Layout CSS:** `@media (orientation: landscape)` puts the panel on the right. Portrait puts it below. Hit targets are ≥ 40 px.
  - **Progress bar:** shows `busy.stage` + fraction. Errors show in a dismissable banner.
  - **Export:** if `pickH264Codec` returns null, disable Export and show the exact Global Constraints message. Otherwise export and trigger the download with `exportFilename`.
  - **Pipeline:** `needsDepth` → estimateDepth / loadUserDepth → buildLayerSet. `needsRelayer` → buildLayerSet only. Other changes only update the renderer.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Then run `npm run build` (expected: no type errors) and a full manual pass in dev: drop photo → preview moves → change each control → export.
- [ ] **Step 5:** Commit `feat: UI and pipeline wiring`.

### Task 9: End-to-end verification

**Files:**
- Create: `test-photos/README.md` (lists the photos used; the photos themselves aren't committed)
- Modify: whatever the checks below reveal

- [ ] **Step 1:** Ask the user for 4 photos (portrait with hair, landscape with no clear subject, busy street, an iPhone HEIC), plus a 48 MP or larger image if they have one.
- [ ] **Step 2:** On desktop Chrome, for each photo: every preset at default strength, plus strength 1 for push-in and orbit. Expected:
  - no tearing or halos at default
  - no photo edges visible at strength 1
  - the landscape photo gives 1 layer on Auto without errors
  - the HEIC loads
  - the 48 MP photo loads without a crash
- [ ] **Step 3:** Export one clip per aspect (9:16, 4:5, 1:1, 16:9) at 30 fps and one 9:16 at 60 fps. Expected: the right size and length, plays in the OS player, ping-pong ends where it started, and orbit/wiggle loop with no jump.
- [ ] **Step 4:** Tablet check: an iPad Safari device if the user has one, otherwise the browser pane at 1024×1366 and 1366×1024. Expected: the layout switches between landscape and portrait, every control works by touch, and a full depth → layers → export run completes. Note in the report that emulation doesn't reproduce iPad memory limits.
- [ ] **Step 5:** Simulate no H.264 by forcing `pickH264Codec` to return null via a `?noexport` debug flag. Expected: the exact message shows and Export is disabled.
- [ ] **Step 6:** Commit `chore: verification fixes`.
