// The QR matrix and its SVG path: pure code, shared by the app (which draws
// codes in the browser) and the Worker's MCP tool (which draws them for
// Claude). Rendering goes through our own code, coloured only with validated
// #rrggbb values.
import qrcode from "qrcode-generator";
import type { QrStyle } from "./types";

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
