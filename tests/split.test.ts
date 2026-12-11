import { otsuThreshold, splitLayers } from '../src/layers/split';

const map = (vals: number[], w = vals.length) => ({ width: w, height: vals.length / w, data: Float32Array.from(vals) });
const bimodal = map([...Array(50).fill(0.2), ...Array(50).fill(0.8)], 10);

test('otsu splits bimodal between modes', () => {
  const t = otsuThreshold(bimodal.data).threshold;
  expect(t).toBeGreaterThan(0.2);
  expect(t).toBeLessThan(0.8);
});
test('otsu separation is 0 for constant input', () => expect(otsuThreshold(new Float32Array(10).fill(0.4)).separation).toBe(0));
test('auto on bimodal gives 2 layers', () => {
  const r = splitLayers(bimodal, { count: 'auto', splitDepth: null });
  expect(r.alphas).toHaveLength(2);
  expect(r.thresholds).toHaveLength(1);
});
test('auto on uniform depth gives 1 layer', () => expect(splitLayers(map(Array(100).fill(0.5), 10), { count: 'auto', splitDepth: null }).alphas).toHaveLength(1));
test('auto on smooth gradient (no clear subject) gives 1 layer', () =>
  expect(splitLayers(map(Array.from({ length: 400 }, (_, i) => (i % 20) / 19), 20), { count: 'auto', splitDepth: null }).alphas).toHaveLength(1));
test('back layer alpha is all 1', () => expect(Array.from(splitLayers(bimodal, { count: 2, splitDepth: null }).alphas[0]).every(v => v === 1)).toBe(true));
test('front alpha ~1 on near pixels, ~0 on far, away from edge', () => {
  const a = splitLayers(bimodal, { count: 2, splitDepth: null }).alphas[1];
  expect(a[99]).toBeGreaterThan(0.95);
  expect(a[0]).toBeLessThan(0.05);
});
test('count 3 gives ascending thresholds', () => {
  const r = splitLayers(map(Array.from({ length: 300 }, (_, i) => [0.1, 0.5, 0.9][i % 3]), 30), { count: 3, splitDepth: null });
  expect(r.alphas).toHaveLength(3);
  expect(r.thresholds[0]).toBeLessThan(r.thresholds[1]);
});
test('splitDepth overrides the first threshold', () => expect(splitLayers(bimodal, { count: 2, splitDepth: 0.3 }).thresholds[0]).toBeCloseTo(0.3));
