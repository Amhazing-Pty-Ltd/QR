// Your own centre logo. It never leaves the device: the file is read in the
// browser, redrawn onto a small canvas (which also drops EXIF data such as a
// phone photo's location) and kept in this browser's storage. Shared pages
// and other devices show the Amhazing bulb.

const KEY = "qr.logo.v1";
/** Bigger than any phone photo needs to be read; the result is 256 px square. */
export const MAX_LOGO_FILE_BYTES = 10 * 1024 * 1024;
export const LOGO_PIXELS = 256;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

export function loadLogo(): string | null {
  try {
    const v = localStorage.getItem(KEY);
    return v && v.startsWith("data:image/png;base64,") ? v : null;
  } catch {
    return null;
  }
}

/** Returns false when the browser won't keep it (private mode, storage full). */
export function storeLogo(dataUrl: string | null): boolean {
  try {
    if (dataUrl) localStorage.setItem(KEY, dataUrl);
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

/** Read an image file and return it as a 256 px square PNG data URL, centred, transparent around it. */
export async function prepareLogo(file: File): Promise<string> {
  if (!LOGO_TYPES.includes(file.type)) throw new Error("Use a PNG, JPEG or WebP image.");
  if (file.size > MAX_LOGO_FILE_BYTES) throw new Error("That image is over 10 MB. Use a smaller one.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error("That file couldn't be read as an image.");
    }
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("That file couldn't be read as an image.");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = LOGO_PIXELS;
    const ctx = canvas.getContext("2d")!;
    const scale = Math.min(LOGO_PIXELS / img.naturalWidth, LOGO_PIXELS / img.naturalHeight);
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, Math.floor((LOGO_PIXELS - w) / 2), Math.floor((LOGO_PIXELS - h) / 2), w, h);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}
