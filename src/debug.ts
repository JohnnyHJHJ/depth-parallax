// Dev-only debug page: /debug.html?img=/test-photos/img100.jpg[&wasm]
import { estimateDepth, depthConfig } from './depth/estimate';
import { splitLayers } from './layers/split';
import { buildLayerSet } from './layers/build';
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
  (window as unknown as { __done: boolean }).__done = true;
}
main().catch(e => { log('ERROR ' + (e?.stack ?? e)); (window as unknown as { __done: boolean }).__done = true; });
