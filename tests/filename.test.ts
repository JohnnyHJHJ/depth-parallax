import { exportFilename } from '../src/framing/filename';
import { DEFAULT_MOTION } from '../src/camera/tracks';

test('filename', () => expect(exportFilename('IMG_0042.HEIC', { ...DEFAULT_MOTION, preset: 'pushIn' }, '9:16')).toBe('IMG_0042-pushIn-9x16.mp4'));
test('filename custom', () => expect(exportFilename('beach.jpg', { ...DEFAULT_MOTION, mode: 'startEnd' }, '4:5')).toBe('beach-custom-4x5.mp4'));
test('filename without extension', () => expect(exportFilename('photo', DEFAULT_MOTION, '1:1')).toBe('photo-pushIn-1x1.mp4'));
