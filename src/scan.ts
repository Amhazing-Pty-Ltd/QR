// Reading QR codes on the device. Nothing here sends a frame or a result
// anywhere: decoding runs in this tab, from the camera or a chosen picture.
//
// Android Chrome has a built-in reader (BarcodeDetector). iPhones and most
// desktops don't, so jsQR (pure JavaScript, bundled, no network) does the work
// there. It is imported only when the scanner opens, so the rest of the app
// doesn't carry it.

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: { new (opts: { formats: string[] }): BarcodeDetectorLike; getSupportedFormats(): Promise<string[]> };
  }
}

export type Decoder = (canvas: HTMLCanvasElement, thorough?: boolean) => Promise<string | null>;

let decoder: Promise<Decoder> | null = null;

/** The fastest reader this browser has. Pass `?reader=js` to force jsQR (for testing). */
export function getDecoder(): Promise<Decoder> {
  decoder ??= (async () => {
    const forceJs = new URLSearchParams(window.location.search).get("reader") === "js";
    const BD = window.BarcodeDetector;
    if (!forceJs && BD) {
      try {
        if ((await BD.getSupportedFormats()).includes("qr_code")) {
          const det = new BD({ formats: ["qr_code"] });
          return async (canvas) => (await det.detect(canvas))[0]?.rawValue ?? null;
        }
      } catch {
        // Fall through to jsQR.
      }
    }
    const { default: jsQR } = await import("jsqr");
    return async (canvas, thorough = false) => {
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      // Live frames: normal codes only, to keep up. A picture: light-on-dark too.
      return jsQR(data, width, height, { inversionAttempts: thorough ? "attemptBoth" : "dontInvert" })?.data ?? null;
    };
  })();
  return decoder;
}

/** Draw a video frame or picture onto `canvas`, no wider or taller than `max` pixels. */
export function drawScaled(canvas: HTMLCanvasElement, src: CanvasImageSource, w: number, h: number, max: number): void {
  const scale = Math.min(1, max / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(src, 0, 0, canvas.width, canvas.height);
}

/** Read a code from a picture file. Tries full size, then smaller (jsQR does better on smaller images of big photos). */
export async function decodeFile(file: File): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  try {
    const decode = await getDecoder();
    const canvas = document.createElement("canvas");
    for (const max of [1600, 800]) {
      drawScaled(canvas, bitmap, bitmap.width, bitmap.height, max);
      const text = await decode(canvas, true);
      if (text) return text;
    }
    return null;
  } finally {
    bitmap.close();
  }
}

/** Why the camera didn't start, in a sentence. */
export function cameraError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Camera access was turned down. Allow it in your browser's settings, or scan a photo instead.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found. Scan a photo instead.";
  if (name === "NotReadableError") return "The camera is in use by another app. Close it and try again, or scan a photo instead.";
  return "The camera didn't start. Scan a photo instead.";
}
