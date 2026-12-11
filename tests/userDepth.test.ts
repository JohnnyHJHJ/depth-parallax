import { depthFromPixels } from '../src/depth/userDepth';

test('depthFromPixels white=near=1', () => {
  const px = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
  const d = depthFromPixels(px, 2, 1, 2, 1, false);
  expect(d.data[0]).toBeCloseTo(1);
  expect(d.data[1]).toBeCloseTo(0);
});
test('depthFromPixels invert', () => {
  const px = new Uint8ClampedArray([255, 255, 255, 255]);
  expect(depthFromPixels(px, 1, 1, 1, 1, true).data[0]).toBeCloseTo(0);
});
test('depthFromPixels uses luminance for RGB', () => {
  const px = new Uint8ClampedArray([0, 255, 0, 255]);
  expect(depthFromPixels(px, 1, 1, 1, 1, false).data[0]).toBeCloseTo(0.7152, 2);
});
test('depthFromPixels resamples to photo size, other aspect', () => {
  const d = depthFromPixels(new Uint8ClampedArray(4 * 4 * 1).fill(128), 4, 1, 3, 5, false);
  expect(d.width).toBe(3);
  expect(d.height).toBe(5);
  expect(d.data.length).toBe(15);
  expect(d.data[7]).toBeCloseTo(128 / 255, 2);
});
test('depthFromPixels bilinear gradient', () => {
  const px = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
  const d = depthFromPixels(px, 2, 1, 3, 1, false);
  expect(d.data[1]).toBeCloseTo(0.5, 1);
});
