import type { DepthMap, Layer, LayerSet, SplitOptions } from '../types';
import { splitLayers } from './split';
import { dilateMask, extendDepth } from './maskOps';
import { inpaintImage } from './inpaint';

/** Pixels beyond the nearer layers' mask that still get replaced (removes the subject's colour fringe). */
const FRINGE = 3;

export type Progress = (p: { stage: string; fraction: number }) => void;

/** Split into depth layers; fill what nearer layers hide in each farther layer (image and depth). Back to front. */
export async function buildLayerSet(image: ImageData, depth: DepthMap, opts: SplitOptions, onProgress: Progress): Promise<LayerSet> {
  const { width: w, height: h } = image;
  const { alphas } = splitLayers(depth, opts);
  const radius = Math.round(0.012 * Math.max(w, h));
  const layers: Layer[] = [];
  for (let k = 0; k < alphas.length; k++) {
    if (k === alphas.length - 1) {
      layers.push({ image, alpha: alphas[k], depth });
      break;
    }
    const covered = new Uint8Array(w * h);
    for (let j = k + 1; j < alphas.length; j++) {
      const a = alphas[j];
      for (let i = 0; i < covered.length; i++) if (a[i] > 0.5) covered[i] = 1;
    }
    const hole = dilateMask(covered, w, h, radius);
    const sub: Progress = p => onProgress({ stage: p.stage, fraction: (k + p.fraction) / (alphas.length - 1) });
    const filled = await inpaintImage(image, hole, sub);
    // The model sees a wide hole (no subject-coloured fringe as context), but only pixels under the
    // nearer layers plus a thin fringe are replaced, so what's visible at rest stays the original photo.
    const write = dilateMask(covered, w, h, FRINGE);
    for (let i = 0; i < write.length; i++) {
      if (write[i]) continue;
      filled.data[i * 4] = image.data[i * 4];
      filled.data[i * 4 + 1] = image.data[i * 4 + 1];
      filled.data[i * 4 + 2] = image.data[i * 4 + 2];
    }
    layers.push({ image: filled, alpha: alphas[k], depth: extendDepth(depth, write) });
  }
  return { width: w, height: h, layers };
}
