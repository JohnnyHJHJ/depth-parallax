import type { DepthMap } from '../types';
import { resampleGrid } from './resample';

/** Bilinear-resample an RGBA image to dstW×dstH depth using Rec.709 luminance; white = near = 1 unless inverted. */
export function depthFromPixels(
  rgba: Uint8ClampedArray, srcW: number, srcH: number, dstW: number, dstH: number, invert: boolean,
): DepthMap {
  const lum = new Float32Array(srcW * srcH);
  for (let i = 0; i < lum.length; i++) {
    lum[i] = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
  }
  const data = resampleGrid(lum, srcW, srcH, dstW, dstH);
  if (invert) for (let i = 0; i < data.length; i++) data[i] = 1 - data[i];
  return { width: dstW, height: dstH, data };
}

/** Load a user-supplied depth image and fit it to the photo's working size. */
export async function loadUserDepth(file: File, w: number, h: number, invert: boolean): Promise<DepthMap> {
  const bmp = await createImageBitmap(file);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  const px = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
  const d = depthFromPixels(px, bmp.width, bmp.height, w, h, invert);
  bmp.close();
  return d;
}
