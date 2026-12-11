import type { CameraPose } from '../types';

/** Scene depth range at full intensity (frame half-height = 1). Tuned so near objects visibly separate. */
export const MAX_Z = 2.0;
/** Pose x/y are scaled by this into camera translation (scene units). */
export const PAN_GAIN = 4;
export const FOV_DEG = 30;
/** Camera distance at which a z=0 plane of height 2 fills the frame. */
export const BASE_DIST = 1 / Math.tan((FOV_DEG / 2) * Math.PI / 180);

type V3 = [number, number, number];

/** Content in front of the focus plane is softly limited so it can never get close to the camera. */
export const NEAR_SOFT = 1.0;

export function zForDepth(d: number, focus: number, intensity: number): number {
  const raw = (d - focus) * intensity * MAX_Z;
  return raw > 0 ? raw / (1 + raw / NEAR_SOFT) : raw;
}

/** Camera position orbiting (yaw/pitch) a pan-shifted target at distance base·(1 − dolly). */
export function cameraFromPose(pose: CameraPose, baseDist: number): { position: V3; target: V3 } {
  const dist = baseDist * (1 - pose.dolly);
  const target: V3 = [pose.x, pose.y, 0];
  const position: V3 = [
    target[0] + dist * Math.sin(pose.yaw) * Math.cos(pose.pitch),
    target[1] + dist * Math.sin(pose.pitch),
    target[2] + dist * Math.cos(pose.yaw) * Math.cos(pose.pitch),
  ];
  return { position, target };
}

/**
 * Off-axis frustum through a fixed window on the z=0 plane, centred on the origin with half-size
 * (halfW, halfH), seen from camera position p (camera axes aligned to world, looking down −z).
 * Keeps the focus plane still while the camera moves: near content shifts one way, far content the other.
 */
export function windowFrustum(p: V3, halfW: number, halfH: number, near: number): { left: number; right: number; top: number; bottom: number } {
  const k = near / p[2];
  return {
    left: (-halfW - p[0]) * k,
    right: (halfW - p[0]) * k,
    bottom: (-halfH - p[1]) * k,
    top: (halfH - p[1]) * k,
  };
}

/** Camera position the renderer uses for a pose (pan scaled by PAN_GAIN, then orbit/dolly). */
export function renderCameraPosition(pose: CameraPose): V3 {
  return cameraFromPose({ ...pose, x: pose.x * PAN_GAIN, y: pose.y * PAN_GAIN }, BASE_DIST).position;
}

/**
 * How far into the photo the frame reaches for this pose, as a ratio of the crop's half-extent
 * (1 = exactly the crop edge at rest). Checks the window edges at the nearest and farthest layer depths.
 */
export function reachRatio(pose: CameraPose, focus: number, intensity: number, aspect: number, overscan: number): number {
  const zs = [0, zForDepth(1, focus, intensity), zForDepth(0, focus, intensity)];
  let worst = 0;
  for (const z of zs) {
    for (const sx of [-aspect, aspect]) for (const sy of [-1, 1]) {
      const [x, y] = screenToRest(pose, sx, sy, z, overscan);
      worst = Math.max(worst, Math.abs(x) / aspect, Math.abs(y));
    }
  }
  return worst;
}

/**
 * Where a frame point (x in -aspect..aspect, y in -1..1, y up) lands in the at-rest crop, for a surface at
 * height z seen from this pose. At rest this is the identity (divided by overscan).
 */
export function screenToRest(pose: CameraPose, sx: number, sy: number, z: number, overscan: number): [number, number] {
  const p = renderCameraPosition(pose);
  const scale = (1 - pose.dolly) / overscan;
  const t = (p[2] - z) / p[2];
  const back = (axis: 0 | 1, s: number) => ((p[axis] + (s * scale - p[axis]) * t) * BASE_DIST) / (BASE_DIST - z);
  return [back(0, sx), back(1, sy)];
}
