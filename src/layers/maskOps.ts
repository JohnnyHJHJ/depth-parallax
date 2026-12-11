import type { DepthMap } from '../types';

/** Square (Chebyshev) dilation of a 0/1 mask, separable. */
export function dilateMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return mask.slice();
  const tmp = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    let last = -Infinity; // last set pixel to the left (inclusive)
    let next = -1;
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) last = x;
      if (next < x) { next = x; while (next < w && !mask[y * w + next]) next++; }
      tmp[y * w + x] = x - last <= radius || (next < w && next - x <= radius) ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let last = -Infinity, next = -1;
    for (let y = 0; y < h; y++) {
      if (tmp[y * w + x]) last = y;
      if (next < y) { next = y; while (next < h && !tmp[next * w + x]) next++; }
      out[y * w + x] = y - last <= radius || (next < h && next - y <= radius) ? 1 : 0;
    }
  }
  return out;
}

/**
 * Fill hole pixels outward from the hole boundary, each taking the minimum (farthest) filled
 * 4-neighbour value, so revealed areas sit at background depth. Returns a new map.
 */
export function extendDepth(depth: DepthMap, hole: Uint8Array): DepthMap {
  const { width: w, height: h } = depth;
  const data = depth.data.slice();
  const filled = new Uint8Array(data.length);
  let anyFilled = false;
  for (let i = 0; i < data.length; i++) if (!hole[i]) { filled[i] = 1; anyFilled = true; }
  if (!anyFilled) return { width: w, height: h, data };

  const neighbours = (i: number, f: (j: number) => void) => {
    const x = i % w;
    if (x > 0) f(i - 1);
    if (x < w - 1) f(i + 1);
    if (i >= w) f(i - w);
    if (i < data.length - w) f(i + w);
  };
  let frontier: number[] = [];
  const queued = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    if (filled[i]) continue;
    let touches = false;
    neighbours(i, j => { if (filled[j]) touches = true; });
    if (touches) { frontier.push(i); queued[i] = 1; }
  }
  while (frontier.length) {
    const vals = frontier.map(i => {
      let m = Infinity;
      neighbours(i, j => { if (filled[j] && data[j] < m) m = data[j]; });
      return m;
    });
    frontier.forEach((i, k) => { data[i] = vals[k]; filled[i] = 1; });
    const next: number[] = [];
    for (const i of frontier) neighbours(i, j => { if (!filled[j] && !queued[j]) { queued[j] = 1; next.push(j); } });
    frontier = next;
  }
  return { width: w, height: h, data };
}

/** Separable box blur of a float field (edges average over the in-bounds window). */
export function boxBlur(a: ArrayLike<number>, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(a.length), out = new Float32Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, k = 0;
    for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) { s += a[y * w + i]; k++; }
    tmp[y * w + x] = s / k;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, k = 0;
    for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) { s += tmp[j * w + x]; k++; }
    out[y * w + x] = s / k;
  }
  return out;
}
