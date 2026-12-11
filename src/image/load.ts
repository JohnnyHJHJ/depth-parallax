import { chooseWorkingSize, detectEnv } from '../platform/capabilities';

function isHeic(file: File): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

async function decode(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob, { imageOrientation: 'from-image' });
}

/** Decode a photo (HEIC via lazy-loaded decoder if needed), apply EXIF orientation, downscale to working size. */
export async function loadImageFile(file: File): Promise<{ bitmap: ImageBitmap; name: string }> {
  let full: ImageBitmap;
  try {
    full = await decode(file);
  } catch (err) {
    if (!isHeic(file)) throw new Error(`Couldn't open "${file.name}". Try a JPEG, PNG, WebP or HEIC photo.`);
    const { default: heic2any } = await import('heic2any');
    const out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 });
    full = await decode(Array.isArray(out) ? out[0] : out);
  }
  const { w, h } = chooseWorkingSize(full.width, full.height, detectEnv());
  if (w === full.width && h === full.height) return { bitmap: full, name: file.name };
  const bitmap = await createImageBitmap(full, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  full.close();
  return { bitmap, name: file.name };
}
