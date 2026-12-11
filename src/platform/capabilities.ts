export interface Env { isIOS: boolean; deviceMemory?: number }

/** Size photos are processed at: never upscaled; 1024 long side on iOS/iPad or low memory, otherwise 1536. */
export function chooseWorkingSize(w: number, h: number, env: Env): { w: number; h: number } {
  const cap = env.isIOS || (env.deviceMemory !== undefined && env.deviceMemory <= 4) ? 1024 : 1536;
  const s = Math.min(1, cap / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

export function detectEnv(): Env {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const isIOS = /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  return { isIOS, deviceMemory: nav.deviceMemory };
}

type Adapter = { features: { has(f: string): boolean } };
let adapter: Promise<Adapter | null> | undefined;
function getAdapter(): Promise<Adapter | null> {
  adapter ??= (async () => {
    try {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
      return gpu ? await gpu.requestAdapter() : null;
    } catch {
      return null;
    }
  })();
  return adapter;
}
export async function hasWebGPU(): Promise<boolean> {
  return !!(await getAdapter());
}
/** fp16 models need the shader-f16 feature; many Intel/Android adapters lack it. */
export async function webgpuHasF16(): Promise<boolean> {
  return !!(await getAdapter())?.features.has('shader-f16');
}

/** H.264 codec strings tried in order: High, Main, Baseline (all level 5.2 / 6.2 for 1080p60). */
export const H264_CODECS = ['avc1.640034', 'avc1.4d0034', 'avc1.42003e'];

/** First H.264 codec the browser can encode at this size, or null (export must then be disabled). */
export async function pickH264Codec(
  w: number, h: number, fps: number, isSupported: (cfg: VideoEncoderConfig) => Promise<boolean>,
): Promise<string | null> {
  for (const codec of H264_CODECS) {
    try {
      if (await isSupported({ codec, width: w, height: h, framerate: fps, bitrate: 8_000_000 })) return codec;
    } catch {
      // treat as unsupported
    }
  }
  return null;
}

/** Real browser support check for pickH264Codec. */
export async function browserSupportsEncoder(cfg: VideoEncoderConfig): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  return !!(await VideoEncoder.isConfigSupported(cfg)).supported;
}
