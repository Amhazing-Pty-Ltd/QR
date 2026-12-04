// A QR code as a PNG, made in the Worker without a canvas. Two colours, so the
// image is a 1-bit palette PNG (index 0 = background, 1 = code colour), and
// the pixel rows are compressed with the runtime's own zlib
// (CompressionStream "deflate" is the zlib format PNG's IDAT wants).
import { QUIET_ZONE, type Matrix } from "../shared/qr-core";
import type { QrStyle } from "../shared/types";

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

async function zlib(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Exactly `size` pixels square: whole-pixel modules, the remainder added to the quiet zone. */
export async function matrixToPng(m: Matrix, style: QrStyle, size: number): Promise<Uint8Array> {
  const total = m.count + QUIET_ZONE * 2;
  const cell = Math.max(1, Math.floor(size / total));
  const width = Math.max(size, cell * total);
  const pad = Math.floor((width - cell * total) / 2);
  const stride = Math.ceil(width / 8) + 1; // a filter byte (0 = none) starts each row
  const raw = new Uint8Array(stride * width);
  for (let y = 0; y < width; y++) {
    const r = Math.floor((y - pad) / cell) - QUIET_ZONE;
    if (r < 0 || r >= m.count || y < pad) continue;
    for (let x = pad; x < pad + cell * total; x++) {
      const c = Math.floor((x - pad) / cell) - QUIET_ZONE;
      if (c >= 0 && c < m.count && m.dark[r][c]) raw[y * stride + 1 + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, width);
  ihdr.set([1, 3, 0, 0, 0], 8); // bit depth 1, palette, deflate, adaptive filter, no interlace
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("PLTE", new Uint8Array([...rgb(style.bg), ...rgb(style.fg)])),
    chunk("IDAT", await zlib(raw)),
    chunk("IEND", new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
