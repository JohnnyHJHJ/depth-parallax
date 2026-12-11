import type * as Ort from 'onnxruntime-web';
import { withFallback } from '../platform/fallback';

const MODEL_URL = `${import.meta.env.BASE_URL}models/migan.onnx`;
const CACHE = 'depth-parallax-models-v1';
const MODEL_BYTES = 28_079_181;

/** MI-GAN pipeline v2 mask convention: 255 = keep, 0 = fill. */
export const MASK_KEEP = 255;
export const MASK_HOLE = 0;

let sessionPromise: Promise<Ort.InferenceSession> | undefined;

async function fetchModel(onProgress?: (f: number) => void): Promise<Uint8Array> {
  const cache = 'caches' in self ? await caches.open(CACHE).catch(() => undefined) : undefined;
  const hit = await cache?.match(MODEL_URL);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const res = await fetch(MODEL_URL);
  if (!res.ok || !res.body) throw new Error(`Couldn't download the gap-filling model (${res.status}).`);
  // A compressed response's content-length counts compressed bytes; we count unpacked ones.
  const total = res.headers.get('content-encoding') ? MODEL_BYTES : Number(res.headers.get('content-length')) || MODEL_BYTES;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.(Math.min(1, loaded / total));
  }
  const buf = new Uint8Array(loaded);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  await cache?.put(MODEL_URL, new Response(buf.slice()));
  return buf;
}

async function getSession(onProgress?: (p: { stage: string; fraction: number }) => void): Promise<Ort.InferenceSession> {
  sessionPromise ??= (async () => {
    const ort = await import('onnxruntime-web');
    const bytes = await fetchModel(f => onProgress?.({ stage: 'Downloading gap-filling model', fraction: f }));
    // WASM is the reliable backend for this graph; WebGPU tried first where available.
    try {
      return await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu', 'wasm'] });
    } catch {
      return await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    }
  })();
  try {
    return await sessionPromise;
  } catch (e) {
    sessionPromise = undefined;
    throw e;
  }
}

/** Paint over hole pixels (hole[i] = 1). Returns a new ImageData; non-hole pixels are untouched. */
export async function inpaintImage(
  image: ImageData, hole: Uint8Array, onProgress?: (p: { stage: string; fraction: number }) => void,
): Promise<ImageData> {
  const session = await getSession(onProgress);
  onProgress?.({ stage: 'Filling hidden areas', fraction: 0 });
  const ort = await import('onnxruntime-web');
  const { width: w, height: h, data } = image;
  const n = w * h;
  const img = new Uint8Array(3 * n);
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    img[i] = data[i * 4]; img[n + i] = data[i * 4 + 1]; img[2 * n + i] = data[i * 4 + 2];
    mask[i] = hole[i] ? MASK_HOLE : MASK_KEEP;
  }
  const feeds = {
    image: new ort.Tensor('uint8', img, [1, 3, h, w]),
    mask: new ort.Tensor('uint8', mask, [1, 1, h, w]),
  };
  // A WebGPU session can still fail at run time: rebuild on WASM and retry once.
  const out = await withFallback(() => session.run(feeds), async () => {
    sessionPromise = ort.InferenceSession.create(await fetchModel(), { executionProviders: ['wasm'] });
    return (await sessionPromise).run(feeds);
  });
  const res = out.result.data as Uint8Array;
  const result = new ImageData(new Uint8ClampedArray(data), w, h);
  for (let i = 0; i < n; i++) {
    if (!hole[i]) continue;
    result.data[i * 4] = res[i]; result.data[i * 4 + 1] = res[n + i]; result.data[i * 4 + 2] = res[2 * n + i];
  }
  onProgress?.({ stage: 'Filling hidden areas', fraction: 1 });
  return result;
}
