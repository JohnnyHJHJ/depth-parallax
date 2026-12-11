import type { DepthMap } from '../types';
import { hasWebGPU, webgpuHasF16 } from '../platform/capabilities';
import { withFallback } from '../platform/fallback';
import { resampleGrid } from './resample';
// Self-hosted runtime files, so Transformers.js never fetches code from a CDN.
import ortWasm from 'tf-ort-dist/ort-wasm-simd-threaded.asyncify.wasm?url';
import ortMjs from 'tf-ort-dist/ort-wasm-simd-threaded.asyncify.mjs?url';

export type Progress = (p: { stage: string; fraction: number }) => void;

const MODEL_ID = 'onnx-community/depth-anything-v2-small';

type DepthPipe = (img: unknown) => Promise<{ predicted_depth: { data: Float32Array; dims: number[] } }>;
let pipePromise: Promise<DepthPipe> | undefined;
/** Overridable for debugging (?wasm forces the WASM backend). */
export const depthConfig = { forceWasm: false };

async function createPipe(device: 'webgpu' | 'wasm', onProgress: Progress): Promise<DepthPipe> {
  const { pipeline, env } = await import('@huggingface/transformers');
  const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown } };
  // Production only: the dev server rewrites the .mjs glue, which breaks loading it from a URL.
  if (import.meta.env.PROD && onnx.wasm) onnx.wasm.wasmPaths = { wasm: ortWasm, mjs: ortMjs };
  const dtype = device === 'wasm' ? 'q8' : (await webgpuHasF16()) ? 'fp16' : 'fp32';
  const files = new Map<string, { loaded: number; total: number }>();
  const pipe = await pipeline('depth-estimation', MODEL_ID, {
    device,
    dtype,
    progress_callback: (info: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (info.status !== 'progress' || !info.file || !info.total) return;
      files.set(info.file, { loaded: info.loaded ?? 0, total: info.total });
      let l = 0, t = 0;
      for (const f of files.values()) { l += f.loaded; t += f.total; }
      onProgress({ stage: 'Downloading depth model', fraction: t ? l / t : 0 });
    },
  });
  return pipe as unknown as DepthPipe;
}

async function getPipe(onProgress: Progress, device?: 'webgpu' | 'wasm'): Promise<DepthPipe> {
  if (device) pipePromise = createPipe(device, onProgress);
  pipePromise ??= (async () => createPipe(!depthConfig.forceWasm && (await hasWebGPU()) ? 'webgpu' : 'wasm', onProgress))();
  try {
    return await pipePromise;
  } catch (e) {
    pipePromise = undefined;
    throw e;
  }
}

/** Estimate a normalized depth map (0 = far, 1 = near) at the bitmap's size. */
export async function estimateDepth(bitmap: ImageBitmap, onProgress: Progress): Promise<DepthMap> {
  onProgress({ stage: 'Estimating depth', fraction: 0 });
  const { RawImage } = await import('@huggingface/transformers');
  const c = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  const px = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
  const img = new RawImage(px, bitmap.width, bitmap.height, 4);
  // WebGPU can fail at creation or on first run on some adapters: retry on WASM.
  const { predicted_depth } = await withFallback(
    async () => (await getPipe(onProgress))(img),
    async () => (await getPipe(onProgress, 'wasm'))(img),
  );
  const dims = predicted_depth.dims;
  const mh = dims[dims.length - 2], mw = dims[dims.length - 1];
  const raw = predicted_depth.data;
  let lo = Infinity, hi = -Infinity;
  for (const v of raw) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const norm = new Float32Array(raw.length);
  const span = hi - lo || 1;
  // Depth Anything outputs relative inverse depth: larger = nearer.
  for (let i = 0; i < raw.length; i++) norm[i] = (raw[i] - lo) / span;
  onProgress({ stage: 'Estimating depth', fraction: 1 });
  return { width: bitmap.width, height: bitmap.height, data: resampleGrid(norm, mw, mh, bitmap.width, bitmap.height) };
}
