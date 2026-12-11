import { ASPECTS, coverCrop, overscanFor } from '../src/framing/aspect';
import { DEFAULT_MOTION, poseAt } from '../src/camera/tracks';
import { reachRatio } from '../src/render/math';
import type { MotionSettings, PresetId } from '../src/types';

test('ASPECTS sizes', () => {
  expect(ASPECTS['9:16']).toMatchObject({ w: 1080, h: 1920, slug: '9x16' });
  expect(ASPECTS['4:5']).toMatchObject({ w: 1080, h: 1350 });
  expect(ASPECTS['1:1']).toMatchObject({ w: 1080, h: 1080 });
  expect(ASPECTS['16:9']).toMatchObject({ w: 1920, h: 1080 });
});
test('coverCrop centers landscape photo into 9:16', () => {
  const c = coverCrop(4000, 3000, 1080, 1920, { x: 0, y: 0 }, 1);
  expect(c.sh).toBe(3000);
  expect(c.sw).toBeCloseTo(3000 * 1080 / 1920);
  expect(c.sx).toBeCloseTo((4000 - c.sw) / 2);
});
test('coverCrop pan stays inside the image', () => {
  const c = coverCrop(4000, 3000, 1080, 1920, { x: 1, y: 0 }, 1);
  expect(c.sx + c.sw).toBeCloseTo(4000);
});
test('coverCrop clamps pan beyond range', () => {
  const c = coverCrop(4000, 3000, 1080, 1920, { x: -5, y: 5 }, 1);
  expect(c.sx).toBeCloseTo(0);
  expect(c.sy + c.sh).toBeCloseTo(3000);
});
test('coverCrop zoom shrinks the source rect', () => expect(coverCrop(4000, 3000, 1080, 1080, { x: 0, y: 0 }, 2).sw).toBeCloseTo(1500));
test('overscan is 1 for zero strength', () => expect(overscanFor({ ...DEFAULT_MOTION, strength: 0 }, 1)).toBeCloseTo(1));
test('rest pose reach is exactly the frame', () => expect(reachRatio({ x: 0, y: 0, dolly: 0, yaw: 0, pitch: 0 }, 0.5, 0.6, 9 / 16, 1)).toBeCloseTo(1));
const presets: PresetId[] = ['pushIn', 'pullOut', 'panLeft', 'panRight', 'panUp', 'panDown', 'orbit', 'wiggle'];
for (const aspect of [9 / 16, 16 / 9]) for (const focusDepth of [0, 0.5, 1]) {
  test(`no preset at full strength reaches past the photo (aspect ${aspect.toFixed(2)}, focus ${focusDepth})`, () => {
    for (const preset of presets) {
      const m: MotionSettings = { ...DEFAULT_MOTION, preset, strength: 1, focusDepth, depthIntensity: 1 };
      const o = overscanFor(m, aspect);
      for (let i = 0; i <= 40; i++) expect(reachRatio(poseAt(m, i / 40), focusDepth, 1, aspect, o)).toBeLessThanOrEqual(1 + 1e-6);
    }
  });
}
test('overscan stays modest at default settings', () => {
  for (const preset of presets) expect(overscanFor({ ...DEFAULT_MOTION, preset, strength: 0.5 }, 9 / 16)).toBeLessThan(1.35);
});
test('overscan grows with orbit strength', () =>
  expect(overscanFor({ ...DEFAULT_MOTION, preset: 'orbit', strength: 1 }, 1)).toBeGreaterThan(overscanFor({ ...DEFAULT_MOTION, preset: 'orbit', strength: 0.3 }, 1)));
test('overscan covers pull out', () =>
  expect(overscanFor({ ...DEFAULT_MOTION, preset: 'pullOut', strength: 1 }, 1)).toBeGreaterThanOrEqual(1.25));

import { withinOverscanBudget, MAX_EDIT_OVERSCAN } from '../src/framing/aspect';
import { ZERO_POSE } from '../src/camera/tracks';
const se = (end: Partial<MotionSettings['end']>, focusDepth = 0.5): MotionSettings =>
  ({ ...DEFAULT_MOTION, mode: 'startEnd', start: ZERO_POSE, end: { ...ZERO_POSE, ...end }, focusDepth, depthIntensity: 1 });
test('start & end moves within limits fit the zoom budget', () => {
  expect(withinOverscanBudget(se({ x: 0.05, dolly: 0.1 }), 9 / 16)).toBe(true);
});
test('extreme start & end moves exceed the zoom budget', () => {
  expect(withinOverscanBudget(se({ x: 0.3, yaw: 0.25, dolly: -0.3 }, 1), 9 / 16)).toBe(false);
});
test('budget means no reveal at that zoom', () => {
  const m = se({ x: 0.1, y: -0.05, yaw: 0.05 }, 0);
  if (withinOverscanBudget(m, 9 / 16)) {
    const o = overscanFor(m, 9 / 16);
    expect(o).toBeLessThanOrEqual(MAX_EDIT_OVERSCAN);
    for (let i = 0; i <= 40; i++) expect(reachRatio(poseAt(m, i / 40), 0, 1, 9 / 16, o)).toBeLessThanOrEqual(1 + 1e-6);
  }
});
