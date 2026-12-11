import { createStore, needsRelayer, needsDepth, initialState } from '../src/state';
import type { AppState } from '../src/state';

const base = (): AppState => initialState();

test('split change needs relayer but not depth', () => {
  const a = base();
  const b = { ...a, split: { count: 3 as const, splitDepth: null } };
  expect(needsRelayer(a, b)).toBe(true);
  expect(needsDepth(a, b)).toBe(false);
});
test('motion change needs neither', () => {
  const a = base();
  const b = { ...a, motion: { ...a.motion, strength: 0.2 } };
  expect(needsRelayer(a, b)).toBe(false);
  expect(needsDepth(a, b)).toBe(false);
});
test('new file needs depth', () => {
  const a = base();
  expect(needsDepth(a, { ...a, file: { bitmap: {} as ImageBitmap, name: 'x' } })).toBe(true);
});
test('switching to own depth map needs depth', () => {
  const a = base();
  expect(needsDepth(a, { ...a, userDepth: {} as File })).toBe(true);
});
test('invert only matters with own depth map', () => {
  const a = base();
  expect(needsDepth(a, { ...a, userDepthInvert: true })).toBe(false);
  const u = { ...a, userDepth: {} as File };
  expect(needsDepth(u, { ...u, userDepthInvert: true })).toBe(true);
});
test('new depth needs relayer', () => {
  const a = base();
  expect(needsRelayer(a, { ...a, depth: { width: 1, height: 1, data: new Float32Array(1) } })).toBe(true);
});
test('store notifies with prev', () => {
  const s = createStore(base());
  let seen = 0;
  s.subscribe((n, p) => { seen = n.fps - p.fps; });
  s.set({ fps: 60 });
  expect(seen).toBe(30);
});
test('unsubscribe stops notifications', () => {
  const s = createStore(base());
  let calls = 0;
  const off = s.subscribe(() => { calls++; });
  off();
  s.set({ fps: 60 });
  expect(calls).toBe(0);
});
