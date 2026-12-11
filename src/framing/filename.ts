import type { AspectId, MotionSettings } from '../types';
import { ASPECTS } from './aspect';

/** `<original-name>-<preset|custom>-<ratio>.mp4` */
export function exportFilename(original: string, m: MotionSettings, aspect: AspectId): string {
  const base = original.replace(/\.[^./\\]+$/, '') || 'photo';
  const move = m.mode === 'startEnd' ? 'custom' : m.preset;
  return `${base}-${move}-${ASPECTS[aspect].slug}.mp4`;
}
