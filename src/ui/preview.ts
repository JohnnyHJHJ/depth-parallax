import type { Store, AppState } from '../state';
import { POSE_LIMITS } from '../state';
import type { CameraPose, LayerSet } from '../types';
import { ParallaxRenderer } from '../render/renderer';
import { screenToRest, zForDepth } from '../render/math';
import { ASPECTS, coverCrop, overscanFor, withinOverscanBudget } from '../framing/aspect';
import type { MotionSettings } from '../types';
import { poseAt } from '../camera/tracks';
import { segmented } from './controls';

const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));

export interface Preview { setLayers(ls: LayerSet | undefined): void; update(s: AppState, prev?: AppState): void }

export function createPreview(store: Store): Preview {
  const stage = document.getElementById('stage')!;
  const frame = document.getElementById('frame')!;
  const canvas = document.getElementById('preview') as HTMLCanvasElement;
  const overlay = document.getElementById('overlay') as HTMLCanvasElement;
  const mark = document.getElementById('focus-mark')!;
  const tools = document.getElementById('stage-tools')!;
  const hint = document.getElementById('stage-hint')!;
  const playBtn = document.getElementById('play-btn')!;
  const renderer = new ParallaxRenderer(canvas);
  let layers: LayerSet | undefined;
  let overscan = 1;
  let t0 = performance.now();
  let frozenT = 0;
  let dirty = true;
  let focusUv: { u: number; v: number } | undefined;
  let debugSource: HTMLCanvasElement | undefined;

  const setDrag = segmented(document.getElementById('drag-mode')!, [{ value: 'pan', label: 'Pan' }, { value: 'orbit', label: 'Orbit' }] as { value: 'pan' | 'orbit'; label: string }[],
    v => store.set({ dragMode: v }), 'Drag moves the camera by');
  const setDebug = segmented(document.getElementById('debug-view')!, [{ value: 'none', label: 'Photo' }, { value: 'depth', label: 'Depth map' }, { value: 'layers', label: 'Layers' }] as { value: AppState['debugView']; label: string }[],
    v => store.set({ debugView: v }), 'Preview shows');
  playBtn.addEventListener('click', () => {
    const s = store.get();
    if (!s.playing) t0 = performance.now() - frozenT * s.motion.durationSec * 1000;
    store.set({ playing: !s.playing });
  });

  function layout() {
    const s = store.get();
    const { w, h } = ASPECTS[s.aspect];
    const availW = Math.max(100, stage.clientWidth - 48);
    const availH = Math.max(100, stage.clientHeight - tools.offsetHeight - hint.offsetHeight - 72);
    const k = Math.min(availW / w, availH / h);
    const cw = Math.floor(w * k), ch = Math.floor(h * k);
    frame.style.width = `${cw}px`;
    frame.style.height = `${ch}px`;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.min(w, Math.round(cw * dpr)), bh = Math.round(bw * h / w);
    overscan = overscanFor(s.motion, w / h);
    renderer.setFraming(bw, bh, s.framing, overscan);
    overlay.width = bw; overlay.height = bh;
    drawOverlay();
    placeMark();
    dirty = true;
  }
  new ResizeObserver(layout).observe(stage);

  function currentPose(s: AppState, now: number): CameraPose {
    if (s.motion.mode === 'startEnd' && !s.playing) return s.editing === 'start' ? s.motion.start : s.motion.end;
    if (s.playing) frozenT = (((now - t0) / 1000) / s.motion.durationSec) % 1;
    return poseAt(s.motion, frozenT);
  }

  function tick(now: number) {
    const s = store.get();
    if (layers && (s.playing || dirty)) {
      renderer.setPose(currentPose(s, now), s.motion.focusDepth, s.motion.depthIntensity);
      renderer.render();
      dirty = false;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  /** Frame position (0..1) → working-image pixel under the pose on screen now (follows parallax via depth). */
  function frameToImage(u: number, v: number) {
    const s = store.get();
    if (!layers || !s.depth) return undefined;
    const { w, h } = ASPECTS[s.aspect];
    const a = w / h;
    const c = coverCrop(layers.width, layers.height, w, h, s.framing.pan, s.framing.zoom);
    const pose = currentPose(s, performance.now());
    const sx = (u - 0.5) * 2 * a, sy = (0.5 - v) * 2;
    const toPixel = (x: number, y: number) => ({
      x: Math.min(layers!.width - 1, Math.max(0, Math.floor(c.sx + (x / (2 * a) + 0.5) * c.sw))),
      y: Math.min(layers!.height - 1, Math.max(0, Math.floor(c.sy + (0.5 - y / 2) * c.sh))),
    });
    // Fixed-point: the surface hit depends on its own depth. Start at the focus plane (which never moves).
    let p = toPixel(...screenToRest(pose, sx, sy, 0, overscan));
    for (let i = 0; i < 4; i++) {
      const z = zForDepth(s.depth.data[p.y * s.depth.width + p.x], s.motion.focusDepth, s.motion.depthIntensity);
      p = toPixel(...screenToRest(pose, sx, sy, z, overscan));
    }
    return p;
  }

  function placeMark() {
    mark.hidden = !layers || !focusUv;
    if (focusUv) { mark.style.left = `${focusUv.u * 100}%`; mark.style.top = `${focusUv.v * 100}%`; }
  }

  function setFocusAt(u: number, v: number) {
    const s = store.get();
    const p = frameToImage(u, v);
    if (!p || !s.depth) return;
    focusUv = { u, v };
    store.set({ motion: { ...s.motion, focusDepth: Math.round(s.depth.data[p.y * s.depth.width + p.x] * 100) / 100 } });
    placeMark();
    mark.classList.remove('flash'); void mark.offsetWidth; mark.classList.add('flash');
  }

  function drawOverlay() {
    const s = store.get();
    overlay.hidden = s.debugView === 'none' || !debugSource || !layers;
    if (overlay.hidden || !layers || !debugSource) return;
    const { w, h } = ASPECTS[s.aspect];
    const c = coverCrop(layers.width, layers.height, w, h, s.framing.pan, s.framing.zoom);
    const sw = c.sw / overscan, sh = c.sh / overscan;
    const ctx = overlay.getContext('2d')!;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    ctx.drawImage(debugSource, c.sx + (c.sw - sw) / 2, c.sy + (c.sh - sh) / 2, sw, sh, 0, 0, overlay.width, overlay.height);
  }

  function buildDebugSource(s: AppState) {
    debugSource = undefined;
    if (!layers || s.debugView === 'none') return;
    const { width: w, height: h } = layers;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    if (s.debugView === 'depth' && s.depth) {
      for (let i = 0; i < w * h; i++) { const v = s.depth.data[i] * 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    } else {
      const top = layers.layers.length - 1;
      const base = layers.layers[top].image.data;
      for (let i = 0; i < w * h; i++) {
        let k = 0; // nearest layer covering this pixel
        for (let j = top; j > 0; j--) if (layers.layers[j].alpha[i] > 0.5) { k = j; break; }
        const tint = k === 0 ? [40, 44, 53] : k === top ? [255, 61, 154] : [233, 230, 223];
        for (let ch = 0; ch < 3; ch++) img.data[i * 4 + ch] = base[i * 4 + ch] * 0.45 + tint[ch] * 0.55;
        img.data[i * 4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    debugSource = c;
  }

  // Gestures: drag reframes (or moves the camera in start & end mode), pinch/scroll zooms, tap sets focus.
  const pointers = new Map<number, { x: number; y: number }>();
  let downAt = { x: 0, y: 0, time: 0, moved: false };
  let pinchDist = 0;

  /** Apply a hand-placed camera change only if it keeps the photo's edges out of frame at a modest zoom. */
  function setEditedPose(m: MotionSettings) {
    const s = store.get();
    const { w, h } = ASPECTS[s.aspect];
    const ok = withinOverscanBudget(m, w / h) || overscanFor(m, w / h) <= overscanFor(s.motion, w / h);
    if (ok) store.set({ motion: m, playing: false });
    else hint.textContent = 'That would show past the edge of the photo.';
  }

  function nudge(dx: number, dy: number, shift: boolean) {
    const s = store.get();
    const fw = frame.clientWidth, fh = frame.clientHeight;
    if (s.motion.mode === 'startEnd') {
      const key = s.editing;
      const p = { ...s.motion[key] };
      if (s.dragMode === 'orbit' || shift) {
        p.yaw = clamp(p.yaw - (dx / fw) * 0.5, POSE_LIMITS.yaw);
        p.pitch = clamp(p.pitch + (dy / fh) * 0.3, POSE_LIMITS.pitch);
      } else {
        p.x = clamp(p.x - (dx / fh) * 0.5, POSE_LIMITS.x);
        p.y = clamp(p.y + (dy / fh) * 0.5, POSE_LIMITS.y);
      }
      setEditedPose({ ...s.motion, [key]: p });
    } else {
      const f = s.framing;
      store.set({ framing: { zoom: f.zoom, pan: { x: clamp(f.pan.x - (2 * dx) / fw, [-1, 1]), y: clamp(f.pan.y - (2 * dy) / fh, [-1, 1]) } } });
    }
  }
  function zoomBy(factor: number) {
    const s = store.get();
    if (s.motion.mode === 'startEnd') {
      const key = s.editing;
      const p = { ...s.motion[key], dolly: clamp(s.motion[key].dolly + Math.log(factor) * 0.5, POSE_LIMITS.dolly) };
      setEditedPose({ ...s.motion, [key]: p });
    } else {
      store.set({ framing: { ...s.framing, zoom: clamp(s.framing.zoom * factor, [1, 3]) } });
    }
  }

  frame.addEventListener('pointerdown', e => {
    if (!layers) return;
    frame.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) downAt = { x: e.clientX, y: e.clientY, time: performance.now(), moved: false };
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinchDist = Math.hypot(a.x - b.x, a.y - b.y); downAt.moved = true; }
  });
  frame.addEventListener('pointermove', e => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, cur);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0) zoomBy(d / pinchDist);
      pinchDist = d;
      return;
    }
    if (Math.hypot(cur.x - downAt.x, cur.y - downAt.y) > 6) downAt.moved = true;
    if (downAt.moved) nudge(cur.x - prev.x, cur.y - prev.y, e.shiftKey);
  });
  const end = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 0 && !downAt.moved && performance.now() - downAt.time < 400) {
      const r = frame.getBoundingClientRect();
      setFocusAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    }
    if (pointers.size < 2) pinchDist = 0;
  };
  frame.addEventListener('pointerup', end);
  frame.addEventListener('pointercancel', end);
  frame.addEventListener('wheel', e => { if (!layers) return; e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

  return {
    setLayers(ls) {
      layers = ls;
      if (ls) renderer.setLayers(ls);
      canvas.style.visibility = ls ? '' : 'hidden'; // don't leave the previous photo up while a new one processes
      buildDebugSource(store.get());
      layout();
    },
    update(s, prev) {
      tools.hidden = !layers;
      document.getElementById('drag-mode')!.hidden = s.motion.mode !== 'startEnd';
      setDrag(s.dragMode);
      setDebug(s.debugView);
      playBtn.textContent = s.playing ? 'Pause' : 'Play';
      hint.textContent = !layers ? '' : s.motion.mode === 'startEnd' && !s.playing
        ? `Showing the ${s.editing} position. Press Play to see the move.`
        : 'Tap to set focus. Drag to reframe, pinch or scroll to zoom.';
      if (!prev) return;
      if (prev.file !== s.file) focusUv = undefined;
      if (prev.debugView !== s.debugView || prev.depth !== s.depth) buildDebugSource(s);
      if (prev.aspect !== s.aspect || prev.framing !== s.framing || prev.motion !== s.motion || prev.debugView !== s.debugView) layout();
      if (prev.motion.focusDepth !== s.motion.focusDepth && focusUv && document.activeElement?.getAttribute('aria-label') === 'Focus') { focusUv = undefined; placeMark(); }
      if (prev.motion.durationSec !== s.motion.durationSec) t0 = performance.now() - frozenT * s.motion.durationSec * 1000;
      dirty = true;
    },
  };
}
