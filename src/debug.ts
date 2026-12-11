// Dev-only debug page: /debug.html?img=/test-photos/img100.jpg[&wasm]
import { estimateDepth, depthConfig } from './depth/estimate';
import { splitLayers } from './layers/split';
import { buildLayerSet } from './layers/build';
import { ParallaxRenderer } from './render/renderer';
import { poseAt, DEFAULT_MOTION } from './camera/tracks';
import { overscanFor, ASPECTS } from './framing/aspect';
import type { AspectId, PresetId } from './types';
import { exportMp4 } from './export/encode';
import { chooseWorkingSize, detectEnv } from './platform/capabilities';
import type { DepthMap } from './types';

const q = new URLSearchParams(location.search);
const log = (s: string) => { document.getElementById('log')!.textContent += s + '\n'; };
const out = document.getElementById('out')!;

export function showGray(d: { width: number; height: number; data: Float32Array }, label: string) {
  const c = document.createElement('canvas');
  c.width = d.width; c.height = d.height; c.title = label;
  const ctx = c.getContext('2d')!;
  const im = ctx.createImageData(d.width, d.height);
  for (let i = 0; i < d.data.length; i++) { const v = d.data[i] * 255; im.data.set([v, v, v, 255], i * 4); }
  ctx.putImageData(im, 0, 0);
  out.append(c);
}

async function main() {
  depthConfig.forceWasm = q.has('wasm');
  const src = q.get('img') ?? '/test-photos/img100.jpg';
  const blob = await (await fetch(src)).blob();
  const full = await createImageBitmap(blob);
  const { w, h } = chooseWorkingSize(full.width, full.height, detectEnv());
  const bmp = await createImageBitmap(full, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.drawImage(bmp, 0, 0); out.append(c);
  const t0 = performance.now();
  let last = '';
  const depth: DepthMap = await estimateDepth(bmp, p => { const s = `${p.stage} ${(p.fraction * 100).toFixed(0)}%`; if (s !== last) { last = s; } });
  log(`depth ${w}x${h} in ${(performance.now() - t0).toFixed(0)} ms (${depthConfig.forceWasm ? 'wasm' : 'auto'})`);
  showGray(depth, 'depth');
  const split = splitLayers(depth, { count: 'auto', splitDepth: null });
  log(`layers: ${split.alphas.length}, thresholds ${split.thresholds.map(t => t.toFixed(3)).join(', ')}`);
  split.alphas.slice(1).forEach((a, i) => showGray({ width: w, height: h, data: a }, `alpha ${i + 1}`));
  const ctx2 = c.getContext('2d')!;
  const t1 = performance.now();
  const ls = await buildLayerSet(ctx2.getImageData(0, 0, w, h), depth, { count: 'auto', splitDepth: null }, () => {});
  log(`layer build ${(performance.now() - t1).toFixed(0)} ms`);
  for (const l of ls.layers) {
    const lc = document.createElement('canvas'); lc.width = w; lc.height = h;
    lc.getContext('2d')!.putImageData(l.image, 0, 0); out.append(lc);
  }
  const aspect = (q.get('aspect') ?? '9:16') as AspectId;
  const motion = { ...DEFAULT_MOTION, preset: (q.get('preset') ?? 'pushIn') as PresetId, strength: Number(q.get('strength') ?? 1), loop: 'pingpong' as const, durationSec: 4 };
  const pc = document.createElement('canvas');
  pc.style.cssText = 'position:fixed;right:8px;top:8px;max-height:90vh;max-width:none;border:1px solid #555';
  document.body.append(pc);
  const r = new ParallaxRenderer(pc);
  r.setLayers(ls);
  const { w: ow, h: oh } = ASPECTS[aspect];
  r.setFraming(ow / 2, oh / 2, { pan: { x: 0, y: 0 }, zoom: 1 }, overscanFor(motion, ow / oh));
  const dbg = window as unknown as { __done: boolean; __at: (t: number) => void };
  dbg.__at = (t: number) => { r.setPose(poseAt(motion, t), motion.focusDepth, motion.depthIntensity); r.render(); };
  (dbg as unknown as { __grid: (ts: number[]) => void }).__grid = (ts: number[]) => {
    document.getElementById('ov')?.remove();
    const ov = document.createElement('div'); ov.id = 'ov';
    ov.style.cssText = 'position:fixed;inset:0;background:#000;display:flex;gap:4px;z-index:9';
    for (const t of ts) {
      dbg.__at(t);
      const c = document.createElement('canvas'); c.width = pc.width; c.height = pc.height;
      c.getContext('2d')!.drawImage(pc, 0, 0); c.style.cssText = 'height:100%;max-width:none;margin:0';
      ov.append(c);
    }
    document.body.append(ov);
  };
  (dbg as unknown as { __shot: (t: number, name: string) => Promise<void> }).__shot = async (t: number, name: string) => {
    dbg.__at(t);
    const cc = document.createElement('canvas'); cc.width = pc.width; cc.height = pc.height;
    cc.getContext('2d')!.drawImage(pc, 0, 0);
    const blob = await new Promise<Blob>(r => cc.toBlob(b => r(b!), 'image/png'));
    await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
  };
  (dbg as unknown as { __export: (fps: 30 | 60, dur: number) => Promise<string> }).__export = async (fps: 30 | 60, dur: number) => {
    const t = performance.now();
    const blob = await exportMp4({ layers: ls, framing: { pan: { x: 0, y: 0 }, zoom: 1 }, motion: { ...motion, durationSec: dur }, aspect, fps, onProgress: () => {}, signal: new AbortController().signal });
    const name = `export_${aspect.replace(':', 'x')}_${fps}.mp4`;
    await fetch(`/__shot?name=${name}`, { method: 'POST', body: blob });
    return `${name} ${blob.size} bytes in ${(performance.now() - t).toFixed(0)} ms`;
  };
  if (q.has('grid')) { (dbg as unknown as { __grid: (ts: number[]) => void }).__grid(q.get('grid')!.split(',').map(Number)); dbg.__done = true; return; }
  if (!q.has('still')) {
    const t0 = performance.now();
    const tick = () => { dbg.__at(((performance.now() - t0) / 1000 / motion.durationSec) % 1); requestAnimationFrame(tick); };
    tick();
  } else dbg.__at(Number(q.get('t') ?? 0));
  dbg.__done = true;
}
main().catch(e => { log('ERROR ' + (e?.stack ?? e)); (window as unknown as { __done: boolean }).__done = true; });
