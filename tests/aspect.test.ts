import { ASPECTS, coverCrop, overscanFor } from '../src/framing/aspect';
import { DEFAULT_MOTION } from '../src/camera/tracks';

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
test('overscan covers max pan', () => {
  const m = { ...DEFAULT_MOTION, preset: 'panRight' as const, strength: 1, loop: 'off' as const };
  expect(overscanFor(m, 1)).toBeGreaterThanOrEqual(1 + 0.15);
});
test('overscan grows with orbit strength', () =>
  expect(overscanFor({ ...DEFAULT_MOTION, preset: 'orbit', strength: 1 }, 1)).toBeGreaterThan(overscanFor({ ...DEFAULT_MOTION, preset: 'orbit', strength: 0.3 }, 1)));
test('overscan covers pull out', () =>
  expect(overscanFor({ ...DEFAULT_MOTION, preset: 'pullOut', strength: 1 }, 1)).toBeGreaterThanOrEqual(1.25));
