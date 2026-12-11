import { withFallback } from '../src/platform/fallback';

test('uses the primary result when it works', async () => {
  let fell = false;
  expect(await withFallback(async () => 1, async () => { fell = true; return 2; })).toBe(1);
  expect(fell).toBe(false);
});
test('falls back when the primary throws', async () => {
  expect(await withFallback(async () => { throw new Error('gpu'); }, async () => 2)).toBe(2);
});
test('reports the fallback error if both fail', async () => {
  await expect(withFallback(async () => { throw new Error('gpu'); }, async () => { throw new Error('wasm'); })).rejects.toThrow('wasm');
});
