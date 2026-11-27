export const MAX_AVATAR_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_AVATAR_DIMENSION = 4096;
export const MAX_AVATAR_PIXELS = 16_777_216; // 16 MP
export const AVATAR_TEXTURE_SIZE = 512;

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_EXTENSIONS = /\.(png|jpe?g|webp)$/i;

export interface LoadedAvatarTexture {
  readonly id: string;
  readonly fileName: string;
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
}

export function validateAvatarFileMeta(file: { name: string; type: string; size: number }): string | null {
  if (file.size <= 0) {
    return 'Selected file is empty.';
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return 'Avatar file exceeds the 10 MB limit.';
  }
  const mimeOk = file.type ? ALLOWED_MIME_TYPES.has(file.type.toLowerCase()) : false;
  const extOk = ALLOWED_EXTENSIONS.test(file.name);
  if (!mimeOk && !extOk) {
    return 'Only static PNG, JPEG, or WebP images are supported (no SVG or GIF).';
  }
  if (file.type.toLowerCase().includes('svg') || /\.svg$/i.test(file.name)) {
    return 'SVG files are blocked for canvas and script safety.';
  }
  return null;
}

export async function decodeAndCropAvatarFile(
  file: File,
  idPrefix: string
): Promise<LoadedAvatarTexture> {
  const metaError = validateAvatarFileMeta(file);
  if (metaError) {
    throw new Error(metaError);
  }

  let sourceWidth = 0;
  let sourceHeight = 0;
  let bitmap: ImageBitmap | null = null;
  let imgEl: HTMLImageElement | null = null;
  let tempUrl: string | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      tempUrl = URL.createObjectURL(file);
      imgEl = await loadHtmlImage(tempUrl);
      sourceWidth = imgEl.naturalWidth;
      sourceHeight = imgEl.naturalHeight;
    }

    if (sourceWidth <= 0 || sourceHeight <= 0) {
      throw new Error('Decoded image has invalid dimensions.');
    }
    if (sourceWidth > MAX_AVATAR_DIMENSION || sourceHeight > MAX_AVATAR_DIMENSION) {
      throw new Error(
        `Image dimension (${sourceWidth}×${sourceHeight}) exceeds ${MAX_AVATAR_DIMENSION}px limit.`
      );
    }
    if (sourceWidth * sourceHeight > MAX_AVATAR_PIXELS) {
      throw new Error('Image pixel count exceeds 16 MP safety budget.');
    }

    const out = document.createElement('canvas');
    out.width = AVATAR_TEXTURE_SIZE;
    out.height = AVATAR_TEXTURE_SIZE;
    const ctx = out.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for avatar downsampling.');
    }

    // Center square cover crop
    const side = Math.min(sourceWidth, sourceHeight);
    const sx = Math.floor((sourceWidth - side) * 0.5);
    const sy = Math.floor((sourceHeight - side) * 0.5);

    const drawSource = bitmap ?? imgEl;
    if (!drawSource) {
      throw new Error('Failed to decode avatar image.');
    }
    ctx.drawImage(
      drawSource,
      sx,
      sy,
      side,
      side,
      0,
      0,
      AVATAR_TEXTURE_SIZE,
      AVATAR_TEXTURE_SIZE
    );

    return {
      id: `${idPrefix}-${Date.now()}`,
      fileName: file.name,
      canvas: out,
      width: sourceWidth,
      height: sourceHeight,
    };
  } finally {
    if (bitmap) {
      bitmap.close();
    }
    if (tempUrl) {
      URL.revokeObjectURL(tempUrl);
    }
  }
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error('Failed to decode image file. The file may be corrupted.'));
    };
    img.src = src;
  });
}
