import { frameTimestampsUs, bitrateFor } from '../src/export/frames';
import { pickH264Codec } from '../src/platform/capabilities';

test('frame count and spacing', () => {
  const t = frameTimestampsUs(3, 30);
  expect(t).toHaveLength(90);
  expect(t[0]).toBe(0);
  expect(t[1]).toBe(33333);
});
test('no duplicate end frame (loop-safe)', () => expect(frameTimestampsUs(5, 60).at(-1)).toBeLessThan(5_000_000));
test('60 fps count', () => expect(frameTimestampsUs(15, 60)).toHaveLength(900));
test('bitrate', () => {
  expect(bitrateFor(1080, 1920, 30)).toBe(16_000_000);
  expect(bitrateFor(1080, 1920, 60)).toBe(24_000_000);
  expect(bitrateFor(1080, 1080, 30)).toBe(9_000_000);
  expect(bitrateFor(640, 640, 30)).toBe(8_000_000);
});
test('picks first supported codec', async () => expect(await pickH264Codec(1080, 1920, 30, async c => c.codec === 'avc1.4d0034')).toBe('avc1.4d0034'));
test('prefers High profile when supported', async () => expect(await pickH264Codec(1080, 1920, 30, async () => true)).toBe('avc1.640034'));
test('null when nothing supported', async () => expect(await pickH264Codec(1080, 1920, 30, async () => false)).toBeNull());
test('null when the check throws', async () => expect(await pickH264Codec(1080, 1920, 30, async () => { throw new Error('no'); })).toBeNull());
