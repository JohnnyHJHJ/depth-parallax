import { poseAt, isClosedPath, ZERO_POSE, DEFAULT_MOTION } from '../src/camera/tracks';
import type { MotionSettings } from '../src/types';

const m = (o: Partial<MotionSettings>): MotionSettings => ({ ...DEFAULT_MOTION, ...o });

test('closed paths are seamless', () => {
  for (const p of ['orbit', 'wiggle'] as const) {
    const a = poseAt(m({ preset: p, strength: 1 }), 0), b = poseAt(m({ preset: p, strength: 1 }), 1);
    for (const k of ['x', 'y', 'dolly', 'yaw', 'pitch'] as const) expect(b[k]).toBeCloseTo(a[k], 9);
  }
});
test('closed paths actually move mid-way', () => {
  for (const p of ['orbit', 'wiggle'] as const) {
    const q = poseAt(m({ preset: p, strength: 1 }), 0.25);
    expect(Math.abs(q.x) + Math.abs(q.y) + Math.abs(q.yaw) + Math.abs(q.pitch)).toBeGreaterThan(0.01);
  }
});
test('isClosedPath', () => {
  expect(isClosedPath('orbit')).toBe(true);
  expect(isClosedPath('pushIn')).toBe(false);
});
test('pushIn at full strength ends at dolly 0.25', () => expect(poseAt(m({ preset: 'pushIn', strength: 1, loop: 'off' }), 1).dolly).toBeCloseTo(0.25));
test('pullOut ends at dolly -0.25', () => expect(poseAt(m({ preset: 'pullOut', strength: 1, loop: 'off' }), 1).dolly).toBeCloseTo(-0.25));
test('panRight x at full strength is 0.15', () => expect(poseAt(m({ preset: 'panRight', strength: 1, loop: 'off' }), 1).x).toBeCloseTo(0.15));
test('panUp moves y', () => expect(poseAt(m({ preset: 'panUp', strength: 1, loop: 'off' }), 1).y).toBeCloseTo(0.15));
test('strength scales linearly', () => expect(poseAt(m({ preset: 'panRight', strength: 0.5, loop: 'off' }), 1).x).toBeCloseTo(0.075));
test('pingpong peaks at middle and returns', () => {
  const s = m({ preset: 'pushIn', strength: 1, loop: 'pingpong' });
  expect(poseAt(s, 0.5).dolly).toBeCloseTo(0.25);
  expect(poseAt(s, 1)).toEqual(poseAt(s, 0));
});
test('startEnd ignores strength', () => {
  const end = { x: 0.1, y: 0, dolly: 0.2, yaw: 0.05, pitch: 0 };
  const s = m({ mode: 'startEnd', start: ZERO_POSE, end, strength: 0.1, loop: 'off' });
  expect(poseAt(s, 1)).toEqual(end);
});
test('easing applied to one-way moves', () => {
  const s = m({ preset: 'panRight', strength: 1, loop: 'off', easing: 'easeInOut' });
  expect(poseAt(s, 0.25).x).toBeLessThan(0.15 * 0.25);
});
