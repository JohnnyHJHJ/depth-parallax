import type { DepthMap, SplitOptions } from '../types';

const BINS = 256;

function histogram(values: Float32Array, lo: number, hi: number, bins: number): { hist: Float64Array; n: number } {
  const hist = new Float64Array(bins);
  let n = 0;
  const span = hi - lo || 1;
  for (const v of values) {
    if (v < lo || v > hi) continue;
    hist[Math.min(bins - 1, Math.floor(((v - lo) / span) * bins))]++;
    n++;
  }
  return { hist, n };
}

/** Otsu threshold over values in [lo, hi]. separation = between-class / total variance (0 when total variance is 0). */
export function otsuThreshold(values: Float32Array, lo = 0, hi = 1): { threshold: number; separation: number } {
  const { hist, n } = histogram(values, lo, hi, BINS);
  const span = hi - lo || 1;
  const center = (i: number) => lo + ((i + 0.5) / BINS) * span;
  if (n === 0) return { threshold: (lo + hi) / 2, separation: 0 };
  let sum = 0, sumSq = 0;
  for (let i = 0; i < BINS; i++) { sum += hist[i] * center(i); sumSq += hist[i] * center(i) ** 2; }
  const mean = sum / n;
  const total = sumSq / n - mean * mean;
  // Ties (empty bins between classes) resolve to the middle of the gap.
  let best = -1, firstI = BINS / 2 - 1, lastI = firstI, w0 = 0, s0 = 0;
  for (let i = 0; i < BINS - 1; i++) {
    w0 += hist[i]; s0 += hist[i] * center(i);
    const w1 = n - w0;
    if (w0 === 0 || w1 === 0) continue;
    const m0 = s0 / w0, m1 = (sum - s0) / w1;
    const between = (w0 / n) * (w1 / n) * (m0 - m1) ** 2;
    if (between > best * (1 + 1e-9)) { best = between; firstI = lastI = i; }
    else if (between >= best * (1 - 1e-9)) lastI = i;
  }
  const threshold = lo + ((firstI + lastI) / 2 + 1) / BINS * span;
  return { threshold, separation: total > 1e-12 && best > 0 ? Math.min(1, best / total) : 0 };
}

/** Two thresholds maximizing three-class between variance (64-bin brute force). */
function multiOtsu3(values: Float32Array): [number, number] {
  const B = 64;
  const { hist, n } = histogram(values, 0, 1, B);
  const c = (i: number) => (i + 0.5) / B;
  const P = new Float64Array(B + 1), S = new Float64Array(B + 1);
  for (let i = 0; i < B; i++) { P[i + 1] = P[i] + hist[i]; S[i + 1] = S[i] + hist[i] * c(i); }
  const mean = S[B] / Math.max(1, n);
  const term = (a: number, b: number) => { const w = P[b] - P[a]; return w > 0 ? (w / n) * ((S[b] - S[a]) / w - mean) ** 2 : 0; };
  let best = -1, ba = B / 3, bb = (2 * B) / 3;
  for (let a = 1; a < B - 1; a++) for (let b = a + 1; b < B; b++) {
    const v = term(0, a) + term(a, b) + term(b, B);
    if (v > best) { best = v; ba = a; bb = b; }
  }
  return [ba / B, bb / B];
}

/** How deep the histogram dips at t relative to the smaller peak on either side (0 = clean gap, ~1 = no valley). */
function valleyRatio(values: Float32Array, t: number, lo = 0, hi = 1): number {
  const B = 32, R = 2;
  const { hist } = histogram(values, lo, hi, B);
  const sm = hist.map((_, i) => {
    let s = 0;
    for (let j = i - R; j <= i + R; j++) s += hist[Math.min(B - 1, Math.max(0, j))];
    return s / (2 * R + 1);
  });
  const ti = Math.min(B - 1, Math.max(0, Math.floor(((t - lo) / (hi - lo || 1)) * B)));
  let valley = Infinity;
  for (let i = Math.max(0, ti - 2); i <= Math.min(B - 1, ti + 2); i++) valley = Math.min(valley, sm[i]);
  let pl = 0, pr = 0;
  for (let i = 0; i < ti; i++) pl = Math.max(pl, sm[i]);
  for (let i = ti + 1; i < B; i++) pr = Math.max(pr, sm[i]);
  const peak = Math.min(pl, pr);
  return peak > 0 ? valley / peak : 1;
}

function fractionAbove(values: Float32Array, lo: number, hi = Infinity): number {
  let k = 0;
  for (const v of values) if (v >= lo && v < hi) k++;
  return k / Math.max(1, values.length);
}

const MIN_CLASS = 0.03;

function autoThresholds(d: Float32Array): number[] {
  const { threshold: t, separation } = otsuThreshold(d);
  const near = fractionAbove(d, t), far = 1 - near;
  if (separation < 0.5 || near < MIN_CLASS || far < MIN_CLASS || valleyRatio(d, t) > 0.5) return [];
  const [a, b] = multiOtsu3(d);
  const fa = fractionAbove(d, -Infinity, a), fm = fractionAbove(d, a, b), fn = fractionAbove(d, b);
  if (fa >= MIN_CLASS && fm >= MIN_CLASS && fn >= MIN_CLASS && valleyRatio(d, a) < 0.35 && valleyRatio(d, b) < 0.35) return [a, b];
  return [t];
}

function fixedThresholds(d: Float32Array, count: 2 | 3, splitDepth: number | null): number[] {
  if (count === 2) return [splitDepth ?? otsuThreshold(d).threshold];
  if (splitDepth === null) return multiOtsu3(d);
  const hi = otsuThreshold(d, splitDepth, 1).threshold;
  return [splitDepth, Math.max(hi, Math.min(1, splitDepth + 0.05))];
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function boxBlur(a: Float32Array, w: number, h: number, r: number): Float32Array {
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

/** Split a depth map into back-to-front layers. alphas[0] is all 1; nearer layers get soft masks. */
export function splitLayers(depth: DepthMap, opts: SplitOptions): { thresholds: number[]; alphas: Float32Array[] } {
  const { width: w, height: h, data } = depth;
  let thresholds: number[];
  if (opts.count === 'auto') {
    thresholds = autoThresholds(data);
    if (opts.splitDepth !== null) thresholds = [opts.splitDepth, ...thresholds.slice(1).filter(t => t > opts.splitDepth! + 0.02)];
  } else {
    thresholds = fixedThresholds(data, opts.count, opts.splitDepth);
  }
  const alphas: Float32Array[] = [new Float32Array(w * h).fill(1)];
  for (const t of thresholds) {
    const a = new Float32Array(w * h);
    for (let i = 0; i < a.length; i++) a[i] = smoothstep(t - 0.02, t + 0.02, data[i]);
    alphas.push(boxBlur(a, w, h, 2));
  }
  return { thresholds, alphas };
}
