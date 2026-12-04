// QR's MCP server: one tool, make_qr_code, for Claude Code and other MCP
// clients. Walkthrough: docs/mcp/README.md.
//
// It speaks MCP's Streamable HTTP transport in its simplest form: every
// message is one POST of a JSON-RPC 2.0 object to /mcp, and every answer is
// plain JSON (no event stream, no session id). That is enough for a server
// whose only job is a tool that takes input and returns output.
//
// Security shape (threat T20): no sign-in and no cookies read, so it can't
// touch anyone's account; nothing is stored; input goes through the same
// validation as the app; a foreign Origin is refused (DNS rebinding); bodies
// are capped; calls are rate-limited per address.
import { MAX_URL_LENGTH } from "../shared/limits";
import { makeMatrix, pathData, QrTooLongError, QUIET_ZONE } from "../shared/qr-core";
import { PNG_SIZES, type PngSize, type QrStyle } from "../shared/types";
import { normaliseUrl, parseStyle, scanWarning } from "../shared/validate";
import type { Env } from "./env";
import { matrixToPng } from "./png";

/** Versions this server answers to. A client asking for another gets the newest. */
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_BODY_BYTES = 16_384;

type Json = Record<string, unknown>;
type RpcId = string | number;

export const MAKE_QR_TOOL = {
  name: "make_qr_code",
  title: "Make a QR code",
  description:
    "Make a QR code for a web address (http or https). Returns the code as a PNG image, the same code as SVG text you can save to a .svg file, and the exact address it opens. Nothing is stored, and no account is needed.",
  inputSchema: {
    type: "object",
    properties: {
      url: { type: "string", maxLength: MAX_URL_LENGTH, description: "The web address, e.g. https://example.com/menu. A bare domain gets https://." },
      foreground: { type: "string", pattern: "^#[0-9a-fA-F]{6}$", description: "Code colour as #rrggbb. Default #000000. Keep it darker than the background." },
      background: { type: "string", pattern: "^#[0-9a-fA-F]{6}$", description: "Background colour as #rrggbb. Default #ffffff." },
      errorCorrection: { type: "string", enum: ["L", "M", "Q", "H"], description: "How much damage the code survives. Default M." },
      size: { type: "integer", enum: [...PNG_SIZES], description: "PNG width and height in pixels. Default 512." },
    },
    required: ["url"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
} as const;

const rpcResult = (id: RpcId, result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id: RpcId | null, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
const toolError = (text: string) => ({ content: [{ type: "text", text }], isError: true });

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The tool itself. Problems with the input come back as a tool error the model can read and fix. */
export async function makeQrCode(args: Json): Promise<Json> {
  const url = normaliseUrl(args.url);
  if (!url.ok) return toolError(url.error);
  const known = new Set(["url", "foreground", "background", "errorCorrection", "size"]);
  const extra = Object.keys(args).filter((k) => !known.has(k));
  if (extra.length) return toolError(`Unknown argument: ${extra[0].slice(0, 40)}.`);
  const style = parseStyle({ fg: args.foreground ?? "#000000", bg: args.background ?? "#ffffff", ecc: args.errorCorrection ?? "M", logo: false, size: args.size ?? 512 });
  if (!style.ok) return toolError(style.error);
  const s: QrStyle = style.value;
  let matrix;
  try {
    matrix = makeMatrix(url.value, s);
  } catch (e) {
    if (e instanceof QrTooLongError) return toolError(e.message);
    throw e;
  }
  const total = matrix.count + QUIET_ZONE * 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${s.bg}"/><path fill="${s.fg}" d="${pathData(matrix, false)}"/></svg>`;
  const png = await matrixToPng(matrix, s, s.size as PngSize);
  const warning = scanWarning(s);
  return {
    content: [
      { type: "text", text: `QR code for ${url.value} (${s.size} px PNG, error correction ${s.ecc}).${warning ? ` Warning: ${warning}` : ""} The SVG follows the image.` },
      { type: "image", data: base64(png), mimeType: "image/png" },
      { type: "text", text: svg },
    ],
    structuredContent: { url: url.value, size: s.size, errorCorrection: s.ecc, svg },
  };
}

/** One JSON-RPC message in, one answer out (or null for a notification). */
export async function handleRpc(msg: Json): Promise<Json | null> {
  const id = msg.id as RpcId | undefined;
  const isRequest = typeof msg.method === "string" && (typeof id === "string" || typeof id === "number");
  if (msg.jsonrpc !== "2.0") return rpcError(id ?? null, -32600, "Invalid request: jsonrpc must be \"2.0\".");
  // Notifications (no id) and answers to our requests need no reply.
  if (!isRequest) return typeof msg.method === "string" || "result" in msg || "error" in msg ? null : rpcError(null, -32600, "Invalid request.");
  const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Json;

  switch (msg.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return rpcResult(id!, {
        protocolVersion: MCP_PROTOCOL_VERSIONS.includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "qr-amhazing", title: "QR (qr.amhazing.com)", version: "0.1.0" },
        instructions: "Use make_qr_code to turn a web address into a QR code. Save the SVG text to a .svg file when the user wants a file.",
      });
    }
    case "ping":
      return rpcResult(id!, {});
    case "tools/list":
      return rpcResult(id!, { tools: [MAKE_QR_TOOL] });
    case "tools/call": {
      if (params.name !== MAKE_QR_TOOL.name) return rpcError(id!, -32602, "Unknown tool.");
      const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? (params.arguments as Json) : {};
      return rpcResult(id!, await makeQrCode(args));
    }
    default:
      return rpcError(id!, -32601, "Method not found.");
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** POST /mcp. The caller has already rate-limited. */
export async function handleMcp(req: Request, env: Env): Promise<Response> {
  // DNS rebinding: a web page must not be able to drive the server. MCP
  // clients like Claude Code send no Origin; a browser always does.
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(env.APP_URL).origin) return json(rpcError(null, -32600, "Request refused: foreign origin."), 403);
  if (req.method === "GET" || req.method === "DELETE") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return json(rpcError(null, -32700, "Send JSON."), 415);
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return json(rpcError(null, -32600, "That request is too large."), 413);
  let msg: unknown;
  try {
    msg = JSON.parse(text);
  } catch {
    return json(rpcError(null, -32700, "Parse error."), 400);
  }
  // Batches were dropped from MCP in 2025-06-18; one message per request.
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return json(rpcError(null, -32600, "Send one JSON-RPC object."), 400);
  const answer = await handleRpc(msg as Json);
  return answer ? json(answer) : new Response(null, { status: 202 });
}
