import { dilateMask, extendDepth } from '../src/layers/maskOps';

test('dilate grows a single pixel to a (2r+1) square', () => {
  const m = new Uint8Array(25); m[12] = 1;
  expect(dilateMask(m, 5, 5, 1).reduce((a, b) => a + b, 0)).toBe(9);
});
test('dilate radius 0 is identity', () => {
  const m = Uint8Array.from([0, 1, 0, 0]);
  expect(dilateMask(m, 2, 2, 0)).toEqual(m);
});
test('dilate clips at borders', () => {
  const m = new Uint8Array(9); m[0] = 1;
  expect(dilateMask(m, 3, 3, 1).reduce((a, b) => a + b, 0)).toBe(4);
});
test('extendDepth fills holes from the far (smaller) side', () => {
  const d = { width: 5, height: 1, data: Float32Array.from([0.2, 0.9, 0.9, 0.9, 0.3]) };
  const out = extendDepth(d, Uint8Array.from([0, 1, 1, 1, 0]));
  for (const i of [1, 2, 3]) expect(out.data[i]).toBeLessThanOrEqual(Math.fround(0.3));
  expect(out.data[0]).toBeCloseTo(0.2);
  expect(out.data[4]).toBeCloseTo(0.3);
});
test('extendDepth leaves map unchanged with empty hole', () => {
  const d = { width: 2, height: 1, data: Float32Array.from([0.1, 0.4]) };
  expect(extendDepth(d, new Uint8Array(2)).data).toEqual(d.data);
});
test('extendDepth with all-hole map keeps it finite', () => {
  const d = { width: 2, height: 1, data: Float32Array.from([0.1, 0.4]) };
  expect(Array.from(extendDepth(d, Uint8Array.from([1, 1])).data).every(Number.isFinite)).toBe(true);
});
test('extendDepth does not mutate input', () => {
  const d = { width: 3, height: 1, data: Float32Array.from([0.2, 0.9, 0.3]) };
  extendDepth(d, Uint8Array.from([0, 1, 0]));
  expect(d.data[1]).toBeCloseTo(0.9);
});

import { boxBlur } from '../src/layers/maskOps';
test('boxBlur keeps constant fields and averages a step', () => {
  expect(Array.from(boxBlur(new Float32Array(9).fill(0.5), 3, 3, 1))).toEqual(Array(9).fill(0.5));
  const b = boxBlur(Float32Array.from([0, 0, 1, 1]), 4, 1, 1);
  expect(b[1]).toBeCloseTo(1 / 3);
  expect(b[2]).toBeCloseTo(2 / 3);
});
