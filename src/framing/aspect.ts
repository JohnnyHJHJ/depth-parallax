import type { AspectId, MotionSettings } from '../types';
import { poseAt } from '../camera/tracks';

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

/** Extra scale (≥ 1) so the camera move never shows past the photo's edges. */
export function overscanFor(m: MotionSettings, depthIntensity: number): number {
  let pan = 0, rot = 0, pull = 0;
  for (let i = 0; i <= 60; i++) {
    const p = poseAt(m, i / 60);
    pan = Math.max(pan, Math.abs(p.x), Math.abs(p.y));
    rot = Math.max(rot, Math.abs(p.yaw), Math.abs(p.pitch));
    pull = Math.max(pull, -p.dolly);
  }
  return 1 + pan + rot * 1.5 * depthIntensity + pull;
}
