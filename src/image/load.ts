import { chooseWorkingSize, detectEnv } from '../platform/capabilities';

function isHeic(file: File): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** Displayed (EXIF-oriented) size, read without decoding the full pixel data. */
async function naturalSize(blob: Blob): Promise<{ w: number; h: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await new Promise<void>((ok, fail) => { img.onload = () => ok(); img.onerror = () => fail(new Error('decode')); });
    return { w: img.naturalWidth, h: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Decode straight to the working size so a 48 MP photo never exists as a full-size bitmap. */
async function decodeToWorkingSize(blob: Blob): Promise<ImageBitmap> {
  const { w: nw, h: nh } = await naturalSize(blob);
  const { w, h } = chooseWorkingSize(nw, nh, detectEnv());
  return createImageBitmap(blob, { imageOrientation: 'from-image', resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
}

/** Decode a photo (HEIC via lazy-loaded decoder if needed), apply EXIF orientation, downscale to working size. */
export async function loadImageFile(file: File): Promise<{ bitmap: ImageBitmap; name: string }> {
  try {
    return { bitmap: await decodeToWorkingSize(file), name: file.name };
  } catch {
    if (!isHeic(file)) throw new Error(`Couldn't open "${file.name}". Try a JPEG, PNG, WebP or HEIC photo.`);
    const { default: heic2any } = await import('heic2any');
    const out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 });
    return { bitmap: await decodeToWorkingSize(Array.isArray(out) ? out[0] : out), name: file.name };
  }
}
