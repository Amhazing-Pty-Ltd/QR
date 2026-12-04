// Proves the codes SCAN, not just that they render: each matrix is rasterised
// and read back with an independent decoder (jsQR), including with the centre
// logo punched out of it.
import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE, type QrStyle } from "../shared/types";
import { fileNameFor, logoBox, makeMatrix, pathData, QrTooLongError, QUIET_ZONE, type Matrix } from "./qr";

function decode(m: Matrix, logo: boolean, cell = 6): string | null {
  const total = m.count + QUIET_ZONE * 2;
  const px = total * cell;
  const data = new Uint8ClampedArray(px * px * 4).fill(255);
  const hole = logo ? logoBox(m.count) : null;
  for (let r = 0; r < m.count; r++)
    for (let c = 0; c < m.count; c++) {
      const inHole = hole && r >= hole.start && r < hole.start + hole.size && c >= hole.start && c < hole.start + hole.size;
      if (!m.dark[r][c] || inHole) continue;
      for (let y = 0; y < cell; y++)
        for (let x = 0; x < cell; x++) {
          const i = (((r + QUIET_ZONE) * cell + y) * px + (c + QUIET_ZONE) * cell + x) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
    }
  return jsQR(data, px, px)?.data ?? null;
}

const style = (s: Partial<QrStyle>): QrStyle => ({ ...DEFAULT_STYLE, ...s });

describe("QR matrix", () => {
  it.each(["L", "M", "Q", "H"] as const)("round-trips a URL at level %s", (ecc) => {
    const url = "https://qr.amhazing.com/some/page?with=query&and=more#frag";
    expect(decode(makeMatrix(url, style({ ecc })), false)).toBe(url);
  });

  it("still scans with the centre logo cut out (level H)", () => {
    for (const url of ["https://example.com/", "https://example.com/" + "a".repeat(120), "https://xn--bcher-kva.example/path"]) {
      expect(decode(makeMatrix(url, style({ ecc: "H", logo: true })), true)).toBe(url);
    }
  });

  it("refuses data too long for the level with a readable error", () => {
    expect(() => makeMatrix("https://example.com/" + "a".repeat(3000), style({ ecc: "H" }))).toThrow(QrTooLongError);
  });

  it("path data only contains numbers and path commands", () => {
    const d = pathData(makeMatrix("https://example.com/<script>", style({})), false);
    expect(d).toMatch(/^[Mhvz0-9 -]+$/);
  });
});

describe("fileNameFor", () => {
  it("uses the host, safe characters only", () => {
    expect(fileNameFor("https://www.example.com/a/b", "png")).toBe("qr-www-example-com.png");
    expect(fileNameFor("not a url", "svg")).toBe("qr-code.svg");
  });
});
