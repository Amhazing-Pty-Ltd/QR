// QR codes are made entirely in the browser: the address someone types never
// leaves their device unless they choose to save it. Rendering goes through
// our own code (no innerHTML anywhere): the matrix becomes one SVG path or a
// canvas, coloured only with validated #rrggbb values.
import qrcode from "qrcode-generator";
import type { QrStyle } from "../shared/types";

// The library's default byte encoder keeps only the low byte of each UTF-16
// unit. URLs are ASCII after normalisation, but encode UTF-8 properly anyway.
qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s));

export const QUIET_ZONE = 4; // modules of margin the QR standard asks for

export interface Matrix {
  count: number;
  dark: boolean[][];
}

export class QrTooLongError extends Error {}

export function makeMatrix(text: string, style: QrStyle): Matrix {
  const qr = qrcode(0, style.ecc);
  qr.addData(text, "Byte");
  try {
    qr.make();
  } catch {
    throw new QrTooLongError("That address is too long for a QR code at this error correction level. Try a lower level or a shorter address.");
  }
  const count = qr.getModuleCount();
  const dark = Array.from({ length: count }, (_, r) => Array.from({ length: count }, (_, c) => qr.isDark(r, c)));
  return { count, dark };
}

/** The square, in modules, cleared for a centre logo: 28% of the side, about 8% of the area, well inside what level H recovers (src/qr.test.ts proves it scans). */
export function logoBox(count: number): { start: number; size: number } | null {
  let size = Math.floor(count * 0.28);
  if (size % 2 !== count % 2) size += 1; // keep it centred on the module grid
  return { start: (count - size) / 2, size };
}

/** SVG path data for every dark module, skipping the logo hole when there is one. */
export function pathData(m: Matrix, logo: boolean): string {
  const hole = logo ? logoBox(m.count) : null;
  const inHole = (r: number, c: number) => !!hole && r >= hole.start && r < hole.start + hole.size && c >= hole.start && c < hole.start + hole.size;
  let d = "";
  for (let r = 0; r < m.count; r++) {
    for (let c = 0; c < m.count; c++) {
      if (m.dark[r][c] && !inHole(r, c)) d += `M${c + QUIET_ZONE} ${r + QUIET_ZONE}h1v1h-1z`;
    }
  }
  return d;
}

let bulbData: Promise<string> | null = null;
/** The centre logo as a data: URL, so a downloaded SVG is self-contained. */
export function bulbDataUrl(): Promise<string> {
  bulbData ??= fetch("/bulb.svg")
    .then((r) => r.text())
    .then((t) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(t)))}`);
  return bulbData;
}

/**
 * A standalone SVG file. Contains no user text at all: only numbers, validated
 * colours and the logo as a PNG or SVG data: URL that this app made itself.
 */
export async function toSvgFile(m: Matrix, style: QrStyle, logoSrc?: string | null): Promise<string> {
  const total = m.count + QUIET_ZONE * 2;
  let logo = "";
  const hole = style.logo ? logoBox(m.count) : null;
  if (hole) {
    const x = hole.start + QUIET_ZONE;
    logo = `<rect x="${x}" y="${x}" width="${hole.size}" height="${hole.size}" rx="1" fill="${style.bg}"/><image href="${logoSrc ?? (await bulbDataUrl())}" x="${x + 0.5}" y="${x + 0.5}" width="${hole.size - 1}" height="${hole.size - 1}"/>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${style.bg}"/><path fill="${style.fg}" d="${pathData(m, style.logo)}"/>${logo}</svg>\n`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("logo failed to load"));
    img.src = src;
  });
}

/** A PNG close to `size` pixels square, with every module a whole number of pixels. */
export async function toPngBlob(m: Matrix, style: QrStyle, size: number, logoSrc?: string | null): Promise<Blob> {
  const total = m.count + QUIET_ZONE * 2;
  // Whole-pixel modules stay crisp; the few pixels left over widen the quiet
  // zone evenly, so the file is exactly the size the user picked.
  const cell = Math.max(1, Math.floor(size / total));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.max(size, cell * total);
  const pad = Math.floor((canvas.width - cell * total) / 2);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(pad, pad);
  ctx.fillStyle = style.fg;
  ctx.fill(scalePath(m, style.logo, cell));
  const hole = style.logo ? logoBox(m.count) : null;
  if (hole) {
    const x = (hole.start + QUIET_ZONE) * cell;
    ctx.fillStyle = style.bg;
    ctx.fillRect(x, x, hole.size * cell, hole.size * cell);
    const img = await loadImage(logoSrc ?? "/bulb.svg");
    ctx.drawImage(img, x + cell / 2, x + cell / 2, (hole.size - 1) * cell, (hole.size - 1) * cell);
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG export failed"))), "image/png"));
}

function scalePath(m: Matrix, logo: boolean, cell: number): Path2D {
  const p = new Path2D();
  const hole = logo ? logoBox(m.count) : null;
  for (let r = 0; r < m.count; r++) {
    for (let c = 0; c < m.count; c++) {
      if (!m.dark[r][c]) continue;
      if (hole && r >= hole.start && r < hole.start + hole.size && c >= hole.start && c < hole.start + hole.size) continue;
      p.rect((c + QUIET_ZONE) * cell, (r + QUIET_ZONE) * cell, cell, cell);
    }
  }
  return p;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "https://www.example.com/a/b" -> "qr-www-example-com.png". Safe characters only. */
export function fileNameFor(url: string, ext: "png" | "svg"): string {
  let host = "code";
  try {
    host = new URL(url).hostname;
  } catch {
    /* keep the fallback */
  }
  return `qr-${host.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "code"}.${ext}`;
}
