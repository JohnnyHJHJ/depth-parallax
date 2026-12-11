import type { EasingKind } from '../types';

/** Maps t in 0..1 (clamped) to eased progress 0..1. */
export function ease(t: number, kind: EasingKind): number {
  const x = Math.min(1, Math.max(0, t));
  switch (kind) {
    case 'linear':
      return x;
    case 'easeInOut':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'smooth':
      return x * x * x * (x * (6 * x - 15) + 10);
  }
}
