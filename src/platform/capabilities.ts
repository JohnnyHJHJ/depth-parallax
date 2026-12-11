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

let webgpu: Promise<boolean> | undefined;
export function hasWebGPU(): Promise<boolean> {
  webgpu ??= (async () => {
    try {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      return !!gpu && !!(await gpu.requestAdapter());
    } catch {
      return false;
    }
  })();
  return webgpu;
}
