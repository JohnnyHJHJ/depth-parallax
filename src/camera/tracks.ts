import type { CameraPose, MotionSettings, PresetId } from '../types';
import { ease } from './easing';

export const ZERO_POSE: CameraPose = Object.freeze({ x: 0, y: 0, dolly: 0, yaw: 0, pitch: 0 }) as CameraPose;

export const DEFAULT_MOTION: MotionSettings = {
  mode: 'preset',
  preset: 'pushIn',
  strength: 0.5,
  durationSec: 6,
  speed: 1,
  easing: 'smooth',
  loop: 'pingpong',
  start: ZERO_POSE,
  end: ZERO_POSE,
  focusDepth: 0.5,
  depthIntensity: 0.6,
};

/** Full-strength preset amounts. */
export const MAX_DOLLY = 0.25;
export const MAX_PAN = 0.15;
export const ORBIT_YAW = 0.14;
export const ORBIT_PITCH = 0.05;
export const ORBIT_DOLLY = 0.05;
export const WIGGLE_RADIUS = 0.04;

const ONE_WAY_END: Record<Exclude<PresetId, 'orbit' | 'wiggle'>, Partial<CameraPose>> = {
  pushIn: { dolly: MAX_DOLLY },
  pullOut: { dolly: -MAX_DOLLY },
  panLeft: { x: -MAX_PAN },
  panRight: { x: MAX_PAN },
  panUp: { y: MAX_PAN },
  panDown: { y: -MAX_PAN },
};

export function isClosedPath(p: PresetId): boolean {
  return p === 'orbit' || p === 'wiggle';
}

function lerpPose(a: CameraPose, b: CameraPose, u: number): CameraPose {
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    dolly: a.dolly + (b.dolly - a.dolly) * u,
    yaw: a.yaw + (b.yaw - a.yaw) * u,
    pitch: a.pitch + (b.pitch - a.pitch) * u,
  };
}

function oneWayProgress(m: MotionSettings, t: number): number {
  const c = Math.min(1, Math.max(0, t));
  const raw = m.loop === 'pingpong' ? (c < 0.5 ? 2 * c : 2 - 2 * c) : c;
  return ease(raw, m.easing);
}

/** Camera pose at t (0..1 of the whole clip). */
/** Pose at clip time t (0..1). Speed n plays the whole move n times within the clip. */
export function poseAt(m: MotionSettings, t: number): CameraPose {
  const n = Math.max(1, Math.round(m.speed ?? 1));
  return poseOnce(m, n === 1 || t >= 1 ? t : (t * n) % 1);
}

function poseOnce(m: MotionSettings, t: number): CameraPose {
  if (m.mode === 'startEnd') return lerpPose(m.start, m.end, oneWayProgress(m, t));

  const s = m.strength;
  const a = 2 * Math.PI * t;
  if (m.preset === 'orbit') {
    return {
      x: 0,
      y: 0,
      dolly: s * ORBIT_DOLLY * (1 - Math.cos(a)) / 2,
      yaw: s * ORBIT_YAW * Math.sin(a),
      pitch: s * ORBIT_PITCH * Math.sin(2 * a),
    };
  }
  if (m.preset === 'wiggle') {
    return {
      x: s * (WIGGLE_RADIUS * Math.cos(a) - WIGGLE_RADIUS),
      y: s * WIGGLE_RADIUS * Math.sin(a),
      dolly: 0,
      yaw: 0,
      pitch: 0,
    };
  }
  const end = { ...ZERO_POSE, ...ONE_WAY_END[m.preset] };
  return lerpPose(ZERO_POSE, end, s * oneWayProgress(m, t));
}
