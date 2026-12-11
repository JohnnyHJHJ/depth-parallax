import type { DepthMap } from '../types';

/** Bilinear-resample an RGBA image to dstW×dstH depth using Rec.709 luminance; white = near = 1 unless inverted. */
export function depthFromPixels(
  rgba: Uint8ClampedArray, srcW: number, srcH: number, dstW: number, dstH: number, invert: boolean,
): DepthMap {
  const lum = new Float32Array(srcW * srcH);
  for (let i = 0; i < lum.length; i++) {
    lum[i] = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
  }
  const data = new Float32Array(dstW * dstH);
  for (let y = 0; y < dstH; y++) {
    const fy = Math.min(srcH - 1, Math.max(0, ((y + 0.5) * srcH) / dstH - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(srcH - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < dstW; x++) {
      const fx = Math.min(srcW - 1, Math.max(0, ((x + 0.5) * srcW) / dstW - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(srcW - 1, x0 + 1), tx = fx - x0;
      const top = lum[y0 * srcW + x0] * (1 - tx) + lum[y0 * srcW + x1] * tx;
      const bot = lum[y1 * srcW + x0] * (1 - tx) + lum[y1 * srcW + x1] * tx;
      const v = top * (1 - ty) + bot * ty;
      data[y * dstW + x] = invert ? 1 - v : v;
    }
  }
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
