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

describe('speed', () => {
  const base = { ...DEFAULT_MOTION, preset: 'panRight' as const, strength: 1, loop: 'pingpong' as const };
  test('2x plays the move twice in the same clip', () => {
    const fast = { ...base, speed: 2 };
    for (const t of [0.1, 0.25, 0.4]) {
      const want = poseAt(base, t * 2);
      for (const got of [poseAt(fast, t), poseAt(fast, t + 0.5)])
        for (const k of ['x', 'y', 'dolly', 'yaw', 'pitch'] as const) expect(got[k]).toBeCloseTo(want[k], 9);
    }
  });
  test('closed paths still end where they start at any speed', () => {
    for (const preset of ['orbit', 'wiggle'] as const) for (const speed of [1, 2, 3, 4]) {
      const m = { ...base, preset, speed };
      const a = poseAt(m, 0), b = poseAt(m, 1);
      for (const k of ['x', 'y', 'dolly', 'yaw', 'pitch'] as const) expect(b[k]).toBeCloseTo(a[k]);
    }
  });
  test('one-way move still ends at its end pose', () => {
    const m = { ...base, loop: 'off' as const, speed: 3 };
    expect(poseAt(m, 1)).toEqual(poseAt({ ...m, speed: 1 }, 1));
  });
  test('default speed is 1', () => expect(DEFAULT_MOTION.speed).toBe(1));
});
