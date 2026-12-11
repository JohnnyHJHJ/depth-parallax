import type { AspectId, MotionSettings } from '../types';
import { poseAt } from '../camera/tracks';
import { reachRatio } from '../render/math';

export const ASPECTS: Record<AspectId, { w: number; h: number; slug: string; label: string }> = {
  '9:16': { w: 1080, h: 1920, slug: '9x16', label: 'Story / Reel 9:16' },
  '4:5': { w: 1080, h: 1350, slug: '4x5', label: 'Post 4:5' },
  '1:1': { w: 1080, h: 1080, slug: '1x1', label: 'Square 1:1' },
  '16:9': { w: 1920, h: 1080, slug: '16x9', label: 'Landscape 16:9' },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Source rectangle of an imgW×imgH image that covers an outW×outH frame.
 * pan: -1..1 of the available slack on each axis (clamped). zoom: ≥ 1.
 */
export function coverCrop(
  imgW: number, imgH: number, outW: number, outH: number,
  pan: { x: number; y: number }, zoom: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const z = Math.max(1, zoom);
  const outAspect = outW / outH;
  let sw: number, sh: number;
  if (imgW / imgH > outAspect) { sh = imgH; sw = imgH * outAspect; } else { sw = imgW; sh = imgW / outAspect; }
  sw /= z; sh /= z;
  const slackX = imgW - sw, slackY = imgH - sh;
  const sx = slackX / 2 + clamp(pan.x, -1, 1) * slackX / 2;
  const sy = slackY / 2 + clamp(pan.y, -1, 1) * slackY / 2;
  return { sx, sy, sw, sh };
}

/**
 * Smallest extra zoom (≥ 1) so no pose of the move shows past the photo's edges, assuming the crop
 * touches the photo's edge (the conservative case). aspect = frame width / height.
 */
export function overscanFor(m: MotionSettings, aspect: number): number {
  const poses = Array.from({ length: 121 }, (_, i) => poseAt(m, i / 120));
  // 1% margin covers poses between samples.
  const fits = (o: number) => poses.every(p => reachRatio(p, m.focusDepth, m.depthIntensity, aspect, o) <= 0.99);
  if (poses.every(p => reachRatio(p, m.focusDepth, m.depthIntensity, aspect, 1) <= 1 + 1e-9)) return 1;
  let lo = 1, hi = 4;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid; else lo = mid;
  }
  return hi;
}

/** Most extra zoom a hand-placed start/end move may need; beyond this the photo would go soft. */
export const MAX_EDIT_OVERSCAN = 1.8;

/** True when the move can be shown without revealing the photo's edges at ≤ MAX_EDIT_OVERSCAN zoom. */
export function withinOverscanBudget(m: MotionSettings, aspect: number): boolean {
  for (let i = 0; i <= 120; i++) {
    if (reachRatio(poseAt(m, i / 120), m.focusDepth, m.depthIntensity, aspect, MAX_EDIT_OVERSCAN) > 0.99) return false;
  }
  return true;
}
