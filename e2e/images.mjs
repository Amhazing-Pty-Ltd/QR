// Test pictures of QR codes, made from scratch so the e2e drive needs no
// fixtures or image tools: a greyscale PNG for "Scan a photo" and a Y4M
// video for Chromium's fake camera (--use-file-for-fake-video-capture).
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { createRequire } from "node:module";

const qrcode = createRequire(import.meta.url)("qrcode-generator");

/** A white w x h greyscale image with a black-on-white code for `text` in the middle. */
function grey(text, w, h, cell) {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  const px = new Uint8Array(w * h).fill(255);
  const x0 = Math.floor((w - n * cell) / 2);
  const y0 = Math.floor((h - n * cell) / 2);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c))
        for (let y = 0; y < cell; y++) px.fill(0, (y0 + r * cell + y) * w + x0 + c * cell, (y0 + r * cell + y) * w + x0 + (c + 1) * cell);
  return px;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function writeQrPng(path, text, size = 400) {
  const px = grey(text, size, size, 6);
  const raw = Buffer.alloc(size * (size + 1));
  for (let y = 0; y < size; y++) raw.set(px.subarray(y * size, (y + 1) * size), y * (size + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // greyscale
  writeFileSync(path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

export function writeQrY4m(path, text, w = 640, h = 480) {
  const y = grey(text, w, h, 8);
  const uv = Buffer.alloc((w / 2) * (h / 2), 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), Buffer.from(y), uv, uv]);
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F30:1 Ip A1:1 C420jpeg\n`), frame, frame]));
}
