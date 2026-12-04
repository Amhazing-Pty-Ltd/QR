// The MCP tool's output must SCAN, not just exist: the PNG is unpacked here
// with Node's own zlib and read back with an independent decoder (jsQR).
import jsQR from "jsqr";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { handleRpc, MAKE_QR_TOOL, MCP_PROTOCOL_VERSIONS } from "../worker/mcp";

/** Decode a 1-bit palette PNG (what worker/png.ts writes) to RGBA. */
function decodePng(png: Buffer) {
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  let at = 8;
  let width = 0;
  let palette: number[] = [];
  const idat: Buffer[] = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      expect([data[8], data[9]]).toEqual([1, 3]);
    } else if (type === "PLTE") palette = [...data];
    else if (type === "IDAT") idat.push(data);
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = Math.ceil(width / 8) + 1;
  const rgba = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const idx = (raw[y * stride + 1 + (x >> 3)] >> (7 - (x & 7))) & 1;
      rgba.set([...palette.slice(idx * 3, idx * 3 + 3), 255], (y * width + x) * 4);
    }
  return { width, rgba };
}

const call = (args: Record<string, unknown>) => handleRpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "make_qr_code", arguments: args } });

describe("MCP make_qr_code", () => {
  it("returns a PNG that scans back to the normalised address, at the size asked", async () => {
    for (const size of [512, 1024]) {
      const res = (await call({ url: "example.com/menu?x=1", size })) as { result: { content: { type: string; data?: string; text?: string }[] } };
      const img = res.result.content.find((c) => c.type === "image")!;
      const { width, rgba } = decodePng(Buffer.from(img.data!, "base64"));
      expect(width).toBe(size);
      expect(jsQR(rgba, width, width)?.data).toBe("https://example.com/menu?x=1");
    }
  });

  it("uses the colours asked for and returns SVG text with only numbers and colours in it", async () => {
    const res = (await call({ url: "https://example.com", foreground: "#123456", background: "#FFFFEE" })) as { result: { content: { type: string; text?: string }[]; structuredContent: { svg: string } } };
    const svg = res.result.structuredContent.svg;
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
    expect(svg).toContain('fill="#123456"');
    expect(svg).toContain('fill="#ffffee"');
    expect(svg.replace(/https?:\/\/www\.w3\.org\/2000\/svg/, "")).not.toMatch(/example|<script|on\w+=/i);
  });

  it("refuses unsafe or broken input as a tool error the model can read", async () => {
    for (const args of [{ url: "javascript:alert(1)" }, { url: "data:text/html,hi" }, { url: "https://a@b.example" }, {}, { url: "https://x.example", foreground: "red" }, { url: "https://x.example", size: 99999 }, { url: "https://x.example", extra: 1 }, { url: "https://x.example/" + "a".repeat(3000) }]) {
      const res = (await call(args)) as { result: { isError?: boolean; content: { type: string }[] } };
      expect(res.result.isError, JSON.stringify(args).slice(0, 60)).toBe(true);
      expect(res.result.content.every((c) => c.type === "text")).toBe(true);
    }
  });

  it("speaks the protocol: initialize, tools/list, ping, unknown methods and notifications", async () => {
    const init = (await handleRpc({ jsonrpc: "2.0", id: "a", method: "initialize", params: { protocolVersion: "1999-01-01" } })) as { result: { protocolVersion: string; capabilities: unknown } };
    expect(init.result.protocolVersion).toBe(MCP_PROTOCOL_VERSIONS[0]);
    expect(init.result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(await handleRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })).toEqual({ jsonrpc: "2.0", id: 2, result: { tools: [MAKE_QR_TOOL] } });
    expect(await handleRpc({ jsonrpc: "2.0", id: 3, method: "ping" })).toEqual({ jsonrpc: "2.0", id: 3, result: {} });
    expect(await handleRpc({ jsonrpc: "2.0", id: 4, method: "resources/list" })).toMatchObject({ error: { code: -32601 } });
    expect(await handleRpc({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "delete_everything" } })).toMatchObject({ error: { code: -32602 } });
    expect(await handleRpc({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await handleRpc({ jsonrpc: "1.0", id: 6, method: "ping" })).toMatchObject({ error: { code: -32600 } });
  });
});
