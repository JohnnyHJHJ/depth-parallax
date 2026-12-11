import { MAX_Z, NEAR_SOFT, zForDepth, cameraFromPose, windowFrustum } from '../src/render/math';
import { ZERO_POSE } from '../src/camera/tracks';

test('focus depth sits at z=0', () => expect(zForDepth(0.6, 0.6, 1)).toBeCloseTo(0));
test('farther is negative z, linear in intensity', () => {
  expect(zForDepth(0, 1, 1)).toBeCloseTo(-MAX_Z);
  expect(zForDepth(0, 1, 0.5)).toBeCloseTo(-MAX_Z / 2);
});
test('nearer is positive z, increasing, softly capped below NEAR_SOFT', () => {
  expect(zForDepth(0.7, 0.5, 1)).toBeGreaterThan(0);
  expect(zForDepth(1, 0.5, 1)).toBeGreaterThan(zForDepth(0.7, 0.5, 1));
  expect(zForDepth(1, 0, 1)).toBeLessThan(NEAR_SOFT);
});
test('zero pose looks straight at origin', () => {
  const c = cameraFromPose(ZERO_POSE, 3);
  c.position.forEach((v, i) => expect(v).toBeCloseTo([0, 0, 3][i]));
  c.target.forEach(v => expect(v).toBeCloseTo(0));
});
test('dolly moves closer', () => expect(cameraFromPose({ ...ZERO_POSE, dolly: 0.25 }, 4).position[2]).toBeCloseTo(3));
test('yaw orbits around target at same distance', () => {
  const c = cameraFromPose({ ...ZERO_POSE, yaw: 0.1 }, 3);
  expect(Math.hypot(...c.position)).toBeCloseTo(3);
  expect(c.position[0]).toBeGreaterThan(0);
});
test('pan translates both camera and target', () => {
  const c = cameraFromPose({ ...ZERO_POSE, x: 0.1 }, 3);
  expect(c.position[0]).toBeCloseTo(0.1);
  expect(c.target[0]).toBeCloseTo(0.1);
});
test('window frustum at rest is symmetric', () => {
  const f = windowFrustum([0, 0, 4], 2, 1, 0.1);
  expect(f.left).toBeCloseTo(-f.right);
  expect(f.right).toBeCloseTo(2 * 0.1 / 4);
  expect(f.top).toBeCloseTo(0.1 / 4);
});
test('window frustum shifts opposite to camera offset', () => {
  const f = windowFrustum([0.5, 0, 4], 2, 1, 0.1);
  expect(f.left).toBeCloseTo((-2 - 0.5) * 0.1 / 4);
  expect(f.right).toBeCloseTo((2 - 0.5) * 0.1 / 4);
});
