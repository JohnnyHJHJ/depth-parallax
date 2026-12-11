import { ease } from '../src/camera/easing';

for (const k of ['linear', 'easeInOut', 'smooth'] as const) {
  test(`${k} endpoints`, () => {
    expect(ease(0, k)).toBeCloseTo(0);
    expect(ease(1, k)).toBeCloseTo(1);
  });
}
test('linear midpoint', () => expect(ease(0.5, 'linear')).toBeCloseTo(0.5));
test('easeInOut symmetric', () => expect(ease(0.25, 'easeInOut')).toBeCloseTo(1 - ease(0.75, 'easeInOut')));
test('clamps', () => {
  expect(ease(-1, 'linear')).toBe(0);
  expect(ease(2, 'smooth')).toBe(1);
});
