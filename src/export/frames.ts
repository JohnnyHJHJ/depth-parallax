/** Timestamps (µs) of every frame; the end time itself is excluded so loops don't repeat a frame. */
export function frameTimestampsUs(durationSec: number, fps: 30 | 60): number[] {
  const n = Math.round(durationSec * fps);
  return Array.from({ length: n }, (_, i) => Math.floor((i * 1_000_000) / fps));
}

/** 16 Mbps for 1080×1920, scaled by area to whole Mbps, at least 8 Mbps; ×1.5 at 60 fps. */
export function bitrateFor(w: number, h: number, fps: 30 | 60): number {
  const mbps = Math.max(8, Math.round((16 * w * h) / (1080 * 1920)));
  return mbps * (fps === 60 ? 1.5 : 1) * 1_000_000;
}
