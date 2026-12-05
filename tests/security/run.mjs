// Security regression suite: attacks the RUNNING app the way an attacker
// would, and fails if any one of them works. Each check is named after the
// threat it covers in docs/security/threat-model.md (T-ids).
//
//   Local (full suite, needs `npm run serve` with DEMO_LOGINS=1):
//     node tests/security/run.mjs
//   Against the deployed dev site (skips the checks that need direct DB access):
//     node tests/security/run.mjs https://qr-dev.amhazing.com
//   Against production (demo sign-in is off there, so anonymous checks only):
//     node tests/security/run.mjs https://qr.amhazing.com
//
// Exits non-zero on any FAIL. Every request is an ordinary HTTPS request to
// our own app, at a handful per second: this is a test, not a load or scan.

import { execFileSync } from "node:child_process";
import { inflateSync } from "node:zlib";
import jsQR from "jsqr";

const BASE = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE);
const DB = "qr-amhazing-dev";
// Locally the limiter keys on cf-connecting-ip, which a local client may set;
// give each run its own address so reruns inside a minute don't trip it.
// (On Cloudflare the edge sets this header and a client cannot.)
const RUN_IP = `198.51.100.${Math.floor(Math.random() * 200) + 20}`;

let failures = 0;
// A crash mid-suite (say, a planted bug deleted a test user) must read as a
// failure, never as a short green run.
process.on("uncaughtException", (e) => {
  console.log(`FAIL  [crash] suite stopped early: ${e.message}`);
  process.exit(1);
});
let passes = 0;
const check = (ok, id, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  [${id}] ${label}${!ok && detail ? `\n        ${detail}` : ""}`);
  if (ok) passes++;
  else failures++;
};
const skip = (id, label, why) => console.log(`SKIP  [${id}] ${label} (${why})`);

function sql(command) {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", DB, "--local", "--json", "--command", command], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return JSON.parse(out)[0].results;
}

/** A user agent with its own cookie jar. */
class Agent {
  constructor(name, ip = RUN_IP) {
    this.name = name;
    this.ip = ip;
    this.cookies = new Map();
  }
  cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  async req(method, path, { json, body, origin = BASE, headers = {}, keepCookies = true } = {}) {
    const h = new Headers(headers);
    if (origin !== null) h.set("origin", origin);
    if (LOCAL) h.set("cf-connecting-ip", this.ip);
    if (this.cookies.size) h.set("cookie", this.cookieHeader());
    if (json !== undefined) {
      h.set("content-type", "application/json");
      body = JSON.stringify(json);
    }
    const res = await fetch(BASE + path, { method, headers: h, body, redirect: "manual" });
    if (keepCookies)
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(";");
        const i = pair.indexOf("=");
        const k = pair.slice(0, i).trim();
        const v = pair.slice(i + 1);
        if (/max-age=0/i.test(c) || v === "") this.cookies.delete(k);
        else this.cookies.set(k, v);
      }
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, headers: res.headers, text, data, setCookies: res.headers.getSetCookie() };
  }
  async demo() {
    const r = await this.req("POST", "/api/demo-login", { json: {} });
    if (r.status !== 200) throw new Error(`${this.name}: demo sign-in failed (${r.status} ${r.text})`);
    const me = await this.req("GET", "/api/me");
    this.email = me.data.user.email;
    if (LOCAL) this.id = sql(`SELECT id FROM "user" WHERE email = '${this.email}'`)[0].id;
    return r;
  }
}

// The rules robots.txt gives to every crawler (`User-agent: *` groups, RFC
// 9309). Cloudflare prepends its own managed file on the zone, with
// `Disallow: /` groups for AI crawlers, so a whole-file search for
// `Disallow: /` matches their lines, not ours.
function rulesForAllCrawlers(text) {
  const rules = [];
  let agents = [];
  let inRules = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "user-agent") {
      if (inRules) { agents = []; inRules = false; }
      agents.push(m[2].trim());
    } else if (key === "allow" || key === "disallow") {
      inRules = true;
      if (agents.includes("*")) rules.push(`${key}: ${m[2].trim()}`);
    }
  }
  return rules;
}

/** A well-formed handle nobody has (well-formed, so it reaches the database). */
const randomHandle = (prefix = "t") => `${prefix}-${Buffer.from(crypto.getRandomValues(new Uint8Array(6))).toString("hex")}`;


// ------------------------------------------------------------ MCP helpers
/** One JSON-RPC message to /mcp, sent the way an MCP client sends it: no Origin. */
const mcp = (agent, message, opts = {}) =>
  agent.req("POST", "/mcp", { origin: null, json: message, headers: { accept: "application/json, text/event-stream" }, ...opts });

/** Read the 1-bit palette PNG the MCP tool returns and decode the QR in it. */
function scanPng(b64) {
  const png = Buffer.from(b64, "base64");
  let at = 8, width = 0, palette = [];
  const idat = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") width = data.readUInt32BE(0);
    else if (type === "PLTE") palette = [...data];
    else if (type === "IDAT") idat.push(data);
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = Math.ceil(width / 8) + 1;
  const rgba = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const i = (raw[y * stride + 1 + (x >> 3)] >> (7 - (x & 7))) & 1;
      rgba.set([...palette.slice(i * 3, i * 3 + 3), 255], (y * width + x) * 4);
    }
  return { width, text: jsQR(rgba, width, width)?.data ?? null };
}

/** T20 checks that need no account, so they run against production too. */
async function mcpAnonymousChecks() {
  const client = new Agent("mcp-client");
  const init = await mcp(client, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "suite", version: "1" } } });
  check(init.status === 200 && init.data?.result?.protocolVersion === "2025-06-18" && init.data.result.capabilities?.tools, "T20", "an MCP client (no Origin, no cookie) can initialise", `${init.status} ${init.text.slice(0, 120)}`);
  check(init.setCookies.length === 0 && /no-store/.test(init.headers.get("cache-control") ?? ""), "T20", "the MCP endpoint sets no cookies and is never cached");
  const evil = await mcp(client, { jsonrpc: "2.0", id: 1, method: "tools/list" }, { origin: "https://evil.example" });
  check(evil.status === 403 && !evil.text.includes("make_qr_code"), "T20", "a web page on another origin can't drive the MCP server (DNS rebinding)", `${evil.status}`);
  const list = await mcp(client, { jsonrpc: "2.0", id: 2, method: "tools/list" });
  const tools = list.data?.result?.tools ?? [];
  check(tools.length === 1 && tools[0].name === "make_qr_code" && tools[0].annotations?.readOnlyHint === true, "T20", "exactly one tool, make_qr_code, marked read-only", tools.map((t) => t.name).join(","));
  const call = await mcp(client, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "make_qr_code", arguments: { url: "example.com/mcp?x=1", size: 512 } } });
  const img = call.data?.result?.content?.find((c) => c.type === "image");
  const scanned = img ? scanPng(img.data) : { width: 0, text: null };
  check(scanned.text === "https://example.com/mcp?x=1" && scanned.width === 512, "T20", "the tool's PNG scans back to the normalised address, at the size asked", `${scanned.width} ${scanned.text}`);
  const bad = await mcp(client, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "make_qr_code", arguments: { url: "javascript:alert(1)" } } });
  check(bad.data?.result?.isError === true && !bad.data.result.content.some((c) => c.type === "image"), "T20", "a javascript: address is refused as a tool error, no image", bad.text.slice(0, 120));
  const gets = await Promise.all(["GET", "DELETE"].map((m) => client.req(m, "/mcp", { origin: null })));
  check(gets.every((r) => r.status === 405), "T20", "only POST is served (no event stream, no sessions)", gets.map((r) => r.status).join(","));
}

const noLeak = (text) => !/D1_ERROR|SQLITE|at [\w.]+ \(|node_modules|stack/i.test(text);

// ------------------------------------------------------------ T1 headers
{
  const page = await fetch(`${BASE}/`);
  const csp = page.headers.get("content-security-policy") ?? "";
  check(/script-src 'self'(;|$)/.test(csp) && !/script-src[^;]*unsafe/.test(csp), "T1", "page CSP allows scripts from this origin only (no unsafe-inline/eval)", csp);
  check(/frame-ancestors 'none'/.test(csp) && page.headers.get("x-frame-options") === "DENY", "T1", "page cannot be framed (clickjacking)");
  check(/object-src 'none'/.test(csp) && /base-uri 'none'/.test(csp), "T1", "no plugins, no <base> hijack");
  check(page.headers.get("x-content-type-options") === "nosniff", "T1", "page: nosniff");
  check(!!page.headers.get("referrer-policy"), "T1", "page: referrer policy set");
  const pp = page.headers.get("permissions-policy") ?? "";
  check(/microphone=\(\)/.test(pp) && /geolocation=\(\)/.test(pp) && /payment=\(\)/.test(pp), "T1", "page: powerful features switched off", pp);
  check(/(^|[ ,])camera=\(self\)(,|$)/.test(pp), "T21", "the camera is allowed for this site's own pages only (never a framed or other origin)", pp);
  check(/max-age=\d{7,}/.test(page.headers.get("strict-transport-security") ?? ""), "T1", "page: HSTS at least ~4 months");
  const api = await fetch(`${BASE}/api/auth-config`);
  check(api.headers.get("cache-control") === "no-store", "T1", "API responses are never cached");
  check(/default-src 'none'/.test(api.headers.get("content-security-policy") ?? ""), "T1", "API responses carry a deny-all CSP");
  const html = await page.text();
  check(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), "T1", "built index.html has no inline scripts (CSP would block them anyway)");
}

// ------------------------------------------------------------ T2 auth surface
{
  const anon = new Agent("anon");
  const hidden = [
    ["POST", "/api/auth/sign-up/email", { email: "victim@gmail.com", password: "x".repeat(40), name: "x" }],
    ["POST", "/api/auth/sign-in/email", { email: "victim@gmail.com", password: "x".repeat(40) }],
    ["POST", "/api/auth/request-password-reset", { email: "victim@gmail.com" }],
    ["POST", "/api/auth/forget-password", { email: "victim@gmail.com" }],
    ["POST", "/api/auth/reset-password", { newPassword: "x".repeat(40) }],
    ["POST", "/api/auth/update-user", { name: "x" }],
    ["POST", "/api/auth/delete-user", {}],
    ["POST", "/api/auth/change-email", { newEmail: "x@example.com" }],
    ["POST", "/api/auth/change-password", { newPassword: "x".repeat(40), currentPassword: "y" }],
    ["GET", "/api/auth/list-sessions"],
    ["POST", "/api/auth/revoke-sessions", {}],
    ["GET", "/api/auth/list-accounts"],
    ["POST", "/api/auth/link-social", { provider: "google" }],
    ["POST", "/api/auth/get-access-token", { providerId: "google" }],
    ["GET", "/api/auth/sign-in/social"],
  ];
  const open = [];
  for (const [m, p, json] of hidden) {
    const r = await anon.req(m, p, json ? { json } : {});
    if (r.status !== 404) open.push(`${m} ${p} -> ${r.status}`);
  }
  check(open.length === 0, "T2", `${hidden.length} Better Auth endpoints we don't use all answer 404`, open.join("; "));
  const cfg = await anon.req("GET", "/api/auth-config");
  check(cfg.status === 200 && typeof cfg.data?.google === "boolean", "T2", "auth-config reachable and minimal");
}

// ------------------------------------------------------------ T3 unauthenticated
{
  const anon = new Agent("anon");
  const paths = [
    ["GET", "/api/me"],
    ["GET", "/api/codes"],
    ["GET", "/api/bookmarks"],
    ["POST", "/api/bookmarks", { url: "https://example.com" }],
    ["GET", "/api/me/export"],
    ["POST", "/api/codes", { label: "x", url: "https://example.com" }],
    ["PUT", "/api/me/profile", { displayName: "x" }],
    ["DELETE", "/api/me", { confirm: "DELETE" }],
  ];
  const bad = [];
  for (const [m, p, json] of paths) {
    const r = await anon.req(m, p, json ? { json } : {});
    if (r.status !== 401) bad.push(`${m} ${p} -> ${r.status}`);
  }
  check(bad.length === 0, "T3", "every data route refuses an anonymous caller with 401", bad.join("; "));
  const forged = new Agent("forged");
  forged.cookies.set("better-auth.session_token", "forged.token");
  check((await forged.req("GET", "/api/me")).status === 401, "T3", "a forged session cookie is refused");
}

// ------------------------------------------------------------ production (demo sign-in off)
// With no throwaway accounts, only an anonymous visitor's checks can run. They
// stay read-only: nothing here writes a row to the production database. The
// signed-in checks run against dev, which serves the same code.
if ((await new Agent("cfg").req("GET", "/api/auth-config")).data?.demo !== true) {
  const anon = new Agent("anon");
  const demo = await anon.req("POST", "/api/demo-login", { json: {} });
  check(demo.status === 404, "T15", "demo sign-in does not exist on this host", `${demo.status}`);
  // The session gate sits in front of the catch-all, so an anonymous caller
  // gets the same 401 for a made-up path as for a real one.
  const unknown = await anon.req("GET", "/api/admin");
  const real = await anon.req("GET", "/api/codes");
  check(unknown.status === 401 && unknown.text === real.text && noLeak(unknown.text), "T6", "an anonymous caller can't tell made-up API paths from real ones", `${unknown.status} ${unknown.text}`);
  const page = await fetch(`${BASE}/`);
  check(!page.headers.get("x-robots-tag"), "T17", "production pages are indexable (no noindex header)");
  const robots = await (await fetch(`${BASE}/robots.txt`)).text();
  const all = rulesForAllCrawlers(robots);
  check(all.includes("disallow: /api/") && !all.includes("disallow: /"), "T17", "robots.txt keeps crawlers out of /api only", all.join("; "));
  // Shared codes, read-only: a made-up handle is a plain 404 kept out of
  // search, and shared pages carry noindex even though the rest of the site doesn't.
  const fake = await anon.req("GET", `/api/share/${randomHandle()}`);
  const fakeOne = await anon.req("GET", `/api/share/${randomHandle()}/menu`);
  check(fake.status === 404 && fake.data?.error === "Not found." && fake.text === fakeOne.text && /noindex/.test(fake.headers.get("x-robots-tag") ?? ""), "T18", "an unknown handle or shared code is a plain 404, kept out of search", `${fake.status} ${fake.text}`);
  const sharePages = await Promise.all([`/@${randomHandle()}`, `/@${randomHandle()}/menu`].map((p) => fetch(`${BASE}${p}`, { redirect: "manual" })));
  check(sharePages.every((r) => r.status === 200 && /noindex/.test(r.headers.get("x-robots-tag") ?? "")), "T18", "shared-code pages answer 200 at the address as typed (no redirect) and carry noindex in production too");
  await mcpAnonymousChecks();
  for (const id of ["T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12", "T13", "T14", "T16", "T19", "T21"]) skip(id, "signed-in checks", "need demo sign-in; run against dev");
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

// Two real (demo) users for the rest of the suite.
const alice = new Agent("alice");
const bob = new Agent("bob");
const signIn = await alice.demo();
await bob.demo();

// ------------------------------------------------------------ T4 session cookie
{
  const sc = signIn.setCookies.find((c) => /session_token=/.test(c)) ?? "";
  check(/HttpOnly/i.test(sc), "T4", "session cookie is HttpOnly (script can't read it)", sc.replace(/=[^;]+/, "=…"));
  check(/SameSite=Lax/i.test(sc), "T4", "session cookie is SameSite=Lax");
  if (BASE.startsWith("https://")) {
    check(/;\s*Secure/i.test(sc) && /^__Secure-/.test(sc), "T4", "session cookie is Secure with the __Secure- prefix");
  } else skip("T4", "Secure cookie flag", "local http");
  check(alice.email.endsWith("@demo.invalid"), "T4", "demo accounts use the reserved .invalid domain");
}

// ------------------------------------------------------------ T5 CSRF
{
  const evil = await alice.req("POST", "/api/codes", { json: { label: "csrf", url: "https://example.com" }, origin: "https://evil.example" });
  check(evil.status === 403, "T5", "write from another site's Origin is refused", `${evil.status}`);
  const none = await alice.req("POST", "/api/codes", { json: { label: "csrf", url: "https://example.com" }, origin: null });
  check(none.status === 403, "T5", "write with no Origin header is refused", `${none.status}`);
  const nul = await alice.req("POST", "/api/codes", { json: { label: "csrf", url: "https://example.com" }, origin: "null" });
  check(nul.status === 403, "T5", 'write with Origin "null" (sandboxed iframe) is refused', `${nul.status}`);
  const sibling = await alice.req("POST", "/api/codes", { json: { label: "csrf", url: "https://example.com" }, origin: BASE.replace("://", "://evil.") });
  check(sibling.status === 403, "T5", "write from a look-alike subdomain origin is refused", `${sibling.status}`);
  const so = await alice.req("POST", "/api/auth/sign-out", { json: {}, origin: "https://evil.example", keepCookies: false });
  const still = await alice.req("GET", "/api/me");
  check(so.status === 403 && still.status === 200, "T5", "cross-site sign-out is refused and the session survives");
  const del = await alice.req("DELETE", "/api/me", { json: { confirm: "DELETE" }, origin: "https://evil.example" });
  check(del.status === 403 && (await alice.req("GET", "/api/me")).status === 200, "T5", "cross-site account deletion is refused");
  const list = await alice.req("GET", "/api/codes");
  check(!list.data.some((c) => c.label === "csrf"), "T5", "no forged write landed");
}

// ------------------------------------------------------------ T6 request shape
{
  const plain = await alice.req("POST", "/api/codes", { body: JSON.stringify({ label: "x", url: "https://example.com" }), headers: { "content-type": "text/plain" } });
  check(plain.status === 415, "T6", "non-JSON content type is refused (415)", `${plain.status}`);
  const broken = await alice.req("POST", "/api/codes", { body: "{not json", headers: { "content-type": "application/json" } });
  check(broken.status === 400 && noLeak(broken.text), "T6", "malformed JSON is a clean 400 with no internals", broken.text);
  const arr = await alice.req("POST", "/api/codes", { json: [1, 2] });
  check(arr.status === 400, "T6", "a JSON array instead of an object is refused");
  const huge = await alice.req("POST", "/api/codes", { json: { label: "x", url: "https://example.com", pad: "x".repeat(40_000) } });
  check(huge.status === 413, "T6", "an oversized body is refused (413)", `${huge.status}`);
  const unknown = await alice.req("GET", "/api/admin");
  check(unknown.status === 404 && noLeak(unknown.text), "T6", "unknown API paths are a plain 404");
}

// ------------------------------------------------------------ T7 input validation (stored XSS / injection)
{
  const bad = {
    "javascript: URL": "javascript:alert(document.cookie)",
    "mixed-case javascript:": "JaVaScRiPt:alert(1)",
    "data: URL": "data:text/html,<script>alert(1)</script>",
    "credentials in URL": "https://bank.example@evil.example/",
    "bidi override": "https://example.com/‮gnp.exe",
    "no domain": "https://intranet/",
    "over-long URL": "https://example.com/" + "a".repeat(2100),
  };
  for (const [name, url] of Object.entries(bad)) {
    const r = await alice.req("POST", "/api/codes", { json: { label: "x", url } });
    check(r.status === 400, "T7", `refuses ${name}`, `${r.status} ${r.text}`);
  }
  for (const [name, label] of Object.entries({ "empty label": "  ", "over-long label": "x".repeat(81), "object label": { $gt: "" }, "array label": ["x"] })) {
    const r = await alice.req("POST", "/api/codes", { json: { label, url: "https://example.com" } });
    check(r.status === 400, "T7", `refuses ${name}`, `${r.status}`);
  }
  const xss = "<img src=x onerror=alert(1)>";
  const r1 = await alice.req("POST", "/api/codes", { json: { label: xss, url: "https://example.com/xss" } });
  check(r1.status === 201 && r1.data.label === xss, "T7", "markup in a label is stored as literal text (rendering escapes it; e2e proves no script runs)");
  const sqli = "x'); DROP TABLE saved_code; --";
  const r2 = await alice.req("POST", "/api/codes", { json: { label: sqli, url: "https://example.com/sqli?id=1' OR '1'='1" } });
  const after = await alice.req("GET", "/api/codes");
  check(r2.status === 201 && after.status === 200 && after.data.some((c) => c.label === sqli), "T7", "SQL in a label is stored literally and the table survives (parameterised queries)");
}

// ------------------------------------------------------------ T8 access control between users (IDOR)
{
  const mine = await alice.req("POST", "/api/codes", { json: { label: "Alice private", url: "https://example.com/alice-only" } });
  const id = mine.data.id;
  const bobList = await bob.req("GET", "/api/codes");
  check(!bobList.data.some((c) => c.id === id || /alice/i.test(c.url)), "T8", "Bob's list never contains Alice's codes");
  const put = await bob.req("PUT", `/api/codes/${id}`, { json: { label: "pwned", url: "https://evil.example" } });
  check(put.status === 404, "T8", "Bob can't edit Alice's code (404, not 403: no confirming it exists)", `${put.status}`);
  const del = await bob.req("DELETE", `/api/codes/${id}`);
  check(del.status === 404, "T8", "Bob can't delete Alice's code", `${del.status}`);
  const def = await bob.req("PUT", "/api/me/profile", { json: { defaultCodeId: id } });
  check(def.status === 404, "T8", "Bob can't point his default at Alice's code", `${def.status}`);
  const ghost = await bob.req("PUT", "/api/codes/00000000000000000000000000000000", { json: { label: "x" } });
  check(ghost.status === 404 && put.text === ghost.text, "T8", "someone else's id and a non-existent id get identical answers");
  const still = await alice.req("GET", "/api/codes");
  const code = still.data.find((c) => c.id === id);
  check(code?.label === "Alice private" && code?.url === "https://example.com/alice-only", "T8", "Alice's code is untouched after Bob's attempts");
  const bobExport = await bob.req("GET", "/api/me/export");
  check(bobExport.status === 200 && !bobExport.text.includes("alice-only") && !bobExport.text.includes(alice.email), "T8", "Bob's export holds nothing of Alice's");

  // Mass assignment: extra fields in the body must not move ownership or ids.
  const mass = await alice.req("PUT", `/api/codes/${id}`, { json: { label: "Renamed", user_id: bob.id ?? "x", userId: bob.id ?? "x", id: "chosen-id", createdAt: "1970-01-01" } });
  check(mass.status === 200 && mass.data.id === id && mass.data.label === "Renamed" && mass.data.createdAt !== "1970-01-01", "T8", "extra fields (user_id, id, createdAt) are ignored");
  const bobAfter = await bob.req("GET", "/api/codes");
  check(!bobAfter.data.some((c) => c.id === id), "T8", "ownership didn't move to Bob via mass assignment");
  if (LOCAL) {
    const owner = sql(`SELECT user_id FROM saved_code WHERE id = '${id}'`)[0]?.user_id;
    check(owner === alice.id, "T8", "database confirms Alice still owns the code");
  }
  alice.codeId = id;
}

// ------------------------------------------------------------ T9 profile
{
  const r = await alice.req("PUT", "/api/me/profile", { json: { displayName: "Alice", defaultCodeId: alice.codeId, style: { fg: "#112233", bg: "#ffffff", ecc: "Q", logo: false, evil: "x" } } });
  check(r.status === 200 && r.data.defaultCodeId === alice.codeId && !("evil" in r.data.style), "T9", "profile saves; unknown style keys are dropped");
  const css = await alice.req("PUT", "/api/me/profile", { json: { style: { fg: "red;background:url(//evil.example)" } } });
  check(css.status === 400, "T9", "CSS injection through a colour is refused");
  const huge = await alice.req("PUT", "/api/me/profile", { json: { style: { size: 100000 } } });
  check(huge.status === 400, "T9", "only the three PNG sizes are accepted (no 100,000-pixel canvas)", `${huge.status}`);
  await alice.req("DELETE", `/api/codes/${alice.codeId}`);
  const me = await alice.req("GET", "/api/me");
  check(me.data.profile.defaultCodeId === null, "T9", "deleting the default code clears the default (no dangling reference)");
}

// ------------------------------------------------------------ T10 quotas (resource abuse)
if (LOCAL) {
  const have = sql(`SELECT COUNT(*) AS n FROM saved_code WHERE user_id = '${alice.id}'`)[0].n;
  const need = 199 - have;
  const values = Array.from({ length: need }, (_, i) => `('seed${Date.now()}${i}', '${alice.id}', 'seed ${i}', 'https://example.com/${i}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`);
  if (need > 0) sql(`INSERT INTO saved_code (id, user_id, label, url, created_at, updated_at) VALUES ${values.join(",")}`);
  const r200 = await alice.req("POST", "/api/codes", { json: { label: "200th", url: "https://example.com/200" } });
  const r201 = await alice.req("POST", "/api/codes", { json: { label: "201st", url: "https://example.com/201" } });
  check(r200.status === 201 && r201.status === 409, "T10", "the 200-code quota holds (200th saves, 201st is refused)", `${r200.status}/${r201.status}`);
} else skip("T10", "quota", "needs direct database access");

// ------------------------------------------------------------ T11 data export
{
  const r = await alice.req("GET", "/api/me/export");
  check(r.status === 200 && /attachment/.test(r.headers.get("content-disposition") ?? ""), "T11", "export downloads as a file");
  check(!/password|accessToken|refreshToken|idToken|"token"|ipAddress|userAgent/i.test(r.text), "T11", "export carries no secrets: no password hash, tokens or session data");
}

// ------------------------------------------------------------ T12 data minimisation
if (LOCAL) {
  const rows = sql(`SELECT u.image, s.ipAddress, s.userAgent FROM "user" u JOIN session s ON s.userId = u.id WHERE u.id = '${alice.id}'`);
  check(rows.length > 0 && rows.every((x) => x.image === null && x.ipAddress === null && x.userAgent === null), "T12", "no avatar URL, IP address or browser string is stored");
  const tokens = sql(`SELECT COUNT(*) AS n FROM account WHERE accessToken IS NOT NULL OR refreshToken IS NOT NULL OR idToken IS NOT NULL`)[0].n;
  check(tokens === 0, "T12", "no OAuth tokens are stored for any account");
} else skip("T12", "data minimisation", "needs direct database access");

// ------------------------------------------------------------ T13 sign-out really ends the session
{
  const tmp = new Agent("tmp");
  await tmp.demo();
  const stolen = tmp.cookieHeader();
  await tmp.req("POST", "/api/auth/sign-out", { json: {} });
  const replay = await fetch(`${BASE}/api/me`, { headers: { cookie: stolen } });
  check(replay.status === 401, "T13", "a copied session cookie stops working after sign-out", `${replay.status}`);
}

// ------------------------------------------------------------ T14 account deletion
{
  const noConfirm = await bob.req("DELETE", "/api/me", { json: {} });
  check(noConfirm.status === 400 && (await bob.req("GET", "/api/me")).status === 200, "T14", "deletion needs the explicit confirmation");
  await bob.req("POST", "/api/codes", { json: { label: "Bob's", url: "https://example.com/bob" } });
  await bob.req("POST", "/api/bookmarks", { json: { url: "https://example.com/bob-bookmark" } });
  const stolen = bob.cookieHeader();
  const gone = await bob.req("DELETE", "/api/me", { json: { confirm: "DELETE" } });
  const replay = await fetch(`${BASE}/api/me`, { headers: { cookie: stolen } });
  check(gone.status === 200 && replay.status === 401, "T14", "deleting the account ends every session at once");
  if (LOCAL) {
    const left = sql(`SELECT (SELECT COUNT(*) FROM "user" WHERE id = '${bob.id}') + (SELECT COUNT(*) FROM saved_code WHERE user_id = '${bob.id}') + (SELECT COUNT(*) FROM bookmark WHERE user_id = '${bob.id}') + (SELECT COUNT(*) FROM profile WHERE user_id = '${bob.id}') + (SELECT COUNT(*) FROM session WHERE userId = '${bob.id}') + (SELECT COUNT(*) FROM account WHERE userId = '${bob.id}') AS n`)[0].n;
    check(left === 0, "T14", "no row of Bob's survives in any table", `${left} rows left`);
  }
}

// ------------------------------------------------------------ T15 demo-account fence and clean-up
{
  const cfg = await new Agent("x").req("GET", "/api/auth-config");
  check(cfg.data.demo === true, "T15", "demo sign-in is on here (local or dev), as configured");
  if (LOCAL) {
    sql(`UPDATE "user" SET createdAt = '2020-01-01T00:00:00.000Z' WHERE id = '${alice.id}'`);
    await new Agent("trigger").demo();
    const left = sql(`SELECT COUNT(*) AS n FROM "user" WHERE id = '${alice.id}'`)[0].n;
    check(left === 0, "T15", "demo accounts older than a day are deleted, with their data");
  }
}

// ------------------------------------------------------------ T16 brute force / flooding
{
  // Per account: 60 writes a minute. Keyed on the user, so it holds whatever
  // addresses the caller sends from, and it is the check that proves the
  // limiter is live on Cloudflare's edge. Locally the count is exact. On the
  // edge it is per location and synced late: measured 20261204, the first 429
  // came at write 171 of 300, 35 s in, at one of two locations. So remotely
  // this proves the brake engages, not the number. Batches of ten in
  // parallel, up to 300 small writes to one throwaway account.
  const busy = new Agent("busy");
  await busy.demo();
  let hit = 0;
  for (let n = 1; n <= 300 && !hit; n += 10) {
    const batch = await Promise.all(Array.from({ length: 10 }, (_, i) => busy.req("PUT", "/api/me/profile", { json: { displayName: `Busy ${n + i}` } })));
    for (const [i, r] of batch.entries()) {
      if (r.status === 429) hit ||= n + i;
      else if (r.status !== 200) throw new Error(`profile write ${n + i} answered ${r.status}`);
    }
  }
  if (LOCAL) check(hit === 61, "T16", "writes are rate limited per account (60 a minute, exact locally)", hit ? `first 429 at write ${hit}` : "no 429 in 300 writes");
  else check(hit > 0, "T16", "the per-account write limit engages on the edge", "no 429 in 300 writes");
  if (hit) console.log(`        first 429 at write ${hit}`);
  await busy.req("DELETE", "/api/me", { json: { confirm: "DELETE" } });

  // Per address: 10 sign-in starts a minute. Only checkable where the client
  // chooses its address. Requests from a cloud session leave through a
  // rotating pool of addresses and land at several Cloudflare locations, so
  // no single key reaches the limit (which is also why a per-address limit is
  // weak against an attacker with a pool; see the assessment's residual risks).
  if (LOCAL) {
    const flood = new Agent("flood", `198.51.100.${Math.floor(Math.random() * 10) + 1}`);
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await flood.req("POST", "/api/demo-login", { json: {}, keepCookies: false })).status);
    check(codes.includes(429), "T16", "sign-in attempts are rate limited per address (10 a minute)", codes.join(","));
  } else skip("T16", "sign-in rate limit per address", "the client's address isn't fixed from here; checked locally");
}

// ------------------------------------------------------------ T18 shared codes
// Sharing is public by the owner's choice: /@handle lists their shared codes
// and /@handle/name shows one. The controls are that nothing is shared until
// the owner switches it on for that code, that only the owner can switch it,
// and that the public view carries nothing but what they chose to publish.
{
  const carol = new Agent("carol");
  const dave = new Agent("dave");
  await carol.demo();
  await dave.demo();
  const anon = new Agent("anon-share");
  const get = (path) => anon.req("GET", `/api/share/${path}`);
  const handle = randomHandle("carol");

  const before = (await carol.req("GET", "/api/me")).data.profile;
  check(before.handle === null && before.shareByDefault === false, "T18", "a new account has no handle and doesn't share by default");
  const made = await carol.req("POST", "/api/codes", { json: { label: "Carol's menu", url: "https://example.com/menu" } });
  const other = await carol.req("POST", "/api/codes", { json: { label: "Carol unshared", url: "https://example.com/private-carol" } });
  const id = made.data.id;
  check(made.data.share === null && other.data.share === null, "T18", "a new code is not shared until its owner says so");
  const noHandle = await carol.req("PUT", `/api/codes/${id}/share`, { json: {} });
  check(noHandle.status === 409 && (await carol.req("GET", "/api/codes")).data.every((c) => c.share === null), "T18", "sharing needs a handle first", `${noHandle.status}`);

  // Handles: shape, reserved words, one owner each.
  const bad = await Promise.all(["ab", "-x-", "has space", "a".repeat(31), "admin", "Amhazing", 42].map((h) => carol.req("PUT", "/api/me/profile", { json: { handle: h } })));
  check(bad.every((r) => r.status === 400 && noLeak(r.text)), "T18", "malformed and reserved handles are refused", bad.map((r) => r.status).join(","));
  const set = await carol.req("PUT", "/api/me/profile", { json: { handle: `@${handle.toUpperCase()}`, displayName: "Carol C" } });
  check(set.status === 200 && set.data.handle === handle, "T18", "a handle is stored lower-case, without the @", `${set.status} ${set.text.slice(0, 120)}`);
  const grab = await dave.req("PUT", "/api/me/profile", { json: { handle: handle.toUpperCase() } });
  check(grab.status === 409 && noLeak(grab.text) && (await dave.req("GET", "/api/me")).data.profile.handle === null, "T18", "Dave can't take Carol's handle, in any case", `${grab.status}`);
  const contested = randomHandle("race");
  const race = await Promise.all([carol, dave].map((u) => u.req("PUT", "/api/me/profile", { json: { handle: contested } })));
  check(race.map((r) => r.status).sort().join(",") === "200,409", "T18", "two people claiming one handle at once: exactly one gets it", race.map((r) => r.status).join(","));
  await carol.req("PUT", "/api/me/profile", { json: { handle } });
  await dave.req("PUT", "/api/me/profile", { json: { handle: null } });

  // A handle on its own publishes nothing.
  const empty = await get(handle);
  const nobody = await get(randomHandle());
  check(empty.status === 404 && empty.text === nobody.text, "T18", "a handle with nothing shared looks exactly like no handle at all");

  const on = await carol.req("PUT", `/api/codes/${id}/share`, { json: {} });
  check(on.status === 200 && on.data?.share?.name === "carol-s-menu" && on.data.share.showName === false, "T18", "sharing takes a short name from the label, display name hidden", `${on.status} ${on.text.slice(0, 160)}`);
  const view = await get(`${handle}/carol-s-menu`);
  check(view.status === 200 && JSON.stringify(Object.keys(view.data ?? {}).sort()) === JSON.stringify(["handle", "label", "name", "sharedBy", "style", "url"]), "T18", "a shared code carries exactly handle, name, label, url, style and sharedBy", Object.keys(view.data ?? {}).join(","));
  check(view.data?.sharedBy === null && view.data?.url === "https://example.com/menu", "T18", "no name is shown unless the owner opts in");
  const list = await get(handle);
  const itemKeys = (list.data?.codes ?? []).map((c) => Object.keys(c).sort().join(","));
  check(list.status === 200 && JSON.stringify(Object.keys(list.data ?? {}).sort()) === JSON.stringify(["codes", "handle", "style"]) && itemKeys.length === 1 && itemKeys[0] === "label,name,url", "T18", "the handle's page lists name, label and url of shared codes only", `${list.status} ${itemKeys.join("|")}`);
  for (const r of [view, list]) {
    check(!r.text.includes(id) && !r.text.includes(carol.email) && !r.text.includes("Demo visitor") && !/createdAt|user/i.test(r.text) && !r.text.includes("private-carol"), "T18", "public views carry no ids, email, account name, timestamps or unshared codes");
    check(/no-store/.test(r.headers.get("cache-control") ?? "") && /noindex/.test(r.headers.get("x-robots-tag") ?? ""), "T18", "public views are no-store and noindex");
  }

  const named = await carol.req("PUT", `/api/codes/${id}/share`, { json: { showName: true } });
  check(named.data?.share?.showName === true && named.data.share.name === "carol-s-menu" && (await get(`${handle}/carol-s-menu`)).data?.sharedBy === "Carol C", "T18", "opting in shows the chosen display name and keeps the address");
  const badFlag = await carol.req("PUT", `/api/codes/${id}/share`, { json: { showName: "yes" } });
  const badNames = await Promise.all(["", "Has Space", "../me", "a".repeat(41), 7].map((n) => carol.req("PUT", `/api/codes/${id}/share`, { json: { name: n } })));
  check(badFlag.status === 400 && badNames.every((r) => r.status === 400), "T18", "bad short names and flags are refused", `${badFlag.status} ${badNames.map((r) => r.status).join(",")}`);
  const clash = await carol.req("PUT", `/api/codes/${other.data.id}/share`, { json: { name: "carol-s-menu" } });
  check(clash.status === 409 && (await carol.req("GET", "/api/codes")).data.find((c) => c.id === other.data.id)?.share === null, "T18", "two of your codes can't share one address", `${clash.status}`);
  const renamed = await carol.req("PUT", `/api/codes/${id}/share`, { json: { name: "Menu" } });
  check(renamed.data?.share?.name === "menu" && (await get(`${handle}/carol-s-menu`)).status === 404 && (await get(`${handle}/menu`)).status === 200, "T18", "renaming moves the address; the old one answers 404");

  // Only the owner can share, rename or stop.
  const steal = await dave.req("PUT", `/api/codes/${other.data.id}/share`, { json: {} });
  const ghost = await dave.req("PUT", "/api/codes/00000000000000000000000000000000/share", { json: {} });
  check(steal.status === 404 && steal.text === ghost.text, "T18", "Dave can't share Carol's code (404, same as no such code)", `${steal.status}`);
  await dave.req("PUT", "/api/me/profile", { json: { handle: randomHandle("dave") } });
  const stealWithHandle = await dave.req("PUT", `/api/codes/${id}/share`, { json: { name: "mine" } });
  const revokeOthers = await dave.req("DELETE", `/api/codes/${id}/share`);
  check(stealWithHandle.status === 404 && revokeOthers.status === 404 && (await get(`${handle}/menu`)).status === 200, "T18", "Dave can't rename or stop Carol's share", `${stealWithHandle.status} ${revokeOthers.status}`);
  const forged = await carol.req("PUT", `/api/codes/${other.data.id}/share`, { json: {}, origin: "https://evil.example" });
  const forgedHandle = await carol.req("PUT", "/api/me/profile", { json: { handle: randomHandle() }, origin: "https://evil.example" });
  check(forged.status === 403 && forgedHandle.status === 403, "T18", "sharing or changing the handle from another site's page is refused (CSRF)", `${forged.status} ${forgedHandle.status}`);
  const anonShare = await anon.req("PUT", `/api/codes/${id}/share`, { json: {} });
  check(anonShare.status === 401, "T18", "sharing needs a session", `${anonShare.status}`);

  // Every miss looks the same.
  const misses = await Promise.all(
    [`${handle}/nope`, randomHandle(), `${randomHandle()}/menu`, `${handle.toUpperCase()}/menu`, "ab", `${handle}/..%2F..%2Fapi%2Fme`, "..%2F..%2Fapi%2Fme", `${handle}/%27%20OR%201=1--`, `${handle}/carol-unshared`].map(get),
  );
  check(misses.every((r) => r.status === 404 && r.text === misses[0].text && noLeak(r.text)), "T18", "unknown, unshared, malformed and traversal addresses get identical 404s", misses.map((r) => r.status).join(","));
  const pages = await Promise.all([`/@${handle}`, `/@${handle}/menu`, `/%40${handle}/menu`].map((p) => fetch(`${BASE}${p}`, { redirect: "manual" })));
  check(pages.every((r) => r.status === 200 && /noindex/.test(r.headers.get("x-robots-tag") ?? "") && /text\/html/.test(r.headers.get("content-type") ?? "")), "T18", "the shared pages answer 200 as typed (no redirect) and are noindex", pages.map((r) => r.status).join(","));

  // Share new codes by default: off unless switched on, and never without a handle.
  const badDefault = await carol.req("PUT", "/api/me/profile", { json: { shareByDefault: "yes" } });
  check(badDefault.status === 400, "T18", "shareByDefault must be a real boolean", `${badDefault.status}`);
  await carol.req("PUT", "/api/me/profile", { json: { shareByDefault: true } });
  const auto1 = await carol.req("POST", "/api/codes", { json: { label: "Menu", url: "https://example.com/m2" } });
  check(auto1.data?.share?.name === "menu-2" && auto1.data.share.showName === false && (await get(`${handle}/menu-2`)).status === 200, "T18", "with share-by-default on, a new code is shared at a free name (menu-2)", auto1.text.slice(0, 160));
  await carol.req("PUT", "/api/me/profile", { json: { shareByDefault: false } });
  const auto2 = await carol.req("POST", "/api/codes", { json: { label: "Quiet", url: "https://example.com/q" } });
  check(auto2.data?.share === null, "T18", "switched back off, new codes are private again");

  // Stop sharing, change or clear the handle, delete: each takes the address down.
  const off = await carol.req("DELETE", `/api/codes/${auto1.data.id}/share`);
  check(off.status === 200 && off.data?.share === null && (await get(`${handle}/menu-2`)).status === 404 && !(await get(handle)).text.includes("m2"), "T18", "stop sharing: the address answers 404 and leaves the list at once");
  const newHandle = randomHandle("carol");
  await carol.req("PUT", "/api/me/profile", { json: { handle: newHandle } });
  check((await get(`${handle}/menu`)).status === 404 && (await get(handle)).status === 404 && (await get(`${newHandle}/menu`)).status === 200, "T18", "changing the handle moves every address; the old ones answer 404");
  await carol.req("PUT", "/api/me/profile", { json: { handle: "" } });
  check((await get(`${newHandle}/menu`)).status === 404 && (await get(newHandle)).status === 404, "T18", "clearing the handle takes every shared code offline");
  await carol.req("PUT", "/api/me/profile", { json: { handle: newHandle } });
  await carol.req("DELETE", `/api/codes/${id}`);
  check((await get(`${newHandle}/menu`)).status === 404, "T18", "deleting a code takes its address down");
  if (LOCAL) check(sql(`SELECT COUNT(*) AS n FROM code_share WHERE code_id = '${id}'`)[0].n === 0, "T18", "database: no share row outlives its code");

  await carol.req("PUT", `/api/codes/${other.data.id}/share`, { json: {} });
  check((await get(`${newHandle}/carol-unshared`)).status === 200, "T18", "(setup) a last shared code");
  await carol.req("DELETE", "/api/me", { json: { confirm: "DELETE" } });
  check((await get(`${newHandle}/carol-unshared`)).status === 404 && (await get(newHandle)).status === 404, "T18", "deleting the account takes every address down");
  const reuse = await dave.req("PUT", "/api/me/profile", { json: { handle: newHandle } });
  check(reuse.status === 200 && (await get(`${newHandle}/carol-unshared`)).status === 404, "T18", "a freed handle can be taken, and Carol's codes don't come with it");
  if (LOCAL) check(sql(`SELECT COUNT(*) AS n FROM code_share WHERE user_id = '${carol.id}'`)[0].n === 0, "T18", "database: no share row outlives its account");
  await dave.req("PUT", "/api/me/profile", { json: { handle: null } });

  // Scraping at speed: the public routes are limited per address.
  if (LOCAL) {
    const guesser = new Agent("guesser", `203.0.113.${Math.floor(Math.random() * 200) + 20}`);
    let hit = 0;
    for (let n = 1; n <= 130 && !hit; n += 10) {
      const batch = await Promise.all(Array.from({ length: 10 }, (_, i) => guesser.req("GET", `/api/share/${randomHandle()}${i % 2 ? "/menu" : ""}`)));
      for (const [i, r] of batch.entries()) if (r.status === 429) hit ||= n + i;
    }
    check(hit === 121, "T18", "share lookups are rate limited per address (120 a minute, exact locally)", hit ? `first 429 at ${hit}` : "no 429 in 130");
  } else skip("T18", "share lookup rate limit per address", "the client's address isn't fixed from here; checked locally");
  globalThis.dave = dave;
}

// ------------------------------------------------------------ T19 restore from a data export
// A restore only ever adds to the caller's own account, through the same
// validation as a typed code. Ids, owners and share links in the file are
// ignored, so a file can't reach into another account or publish anything.
{
  const erin = new Agent("erin");
  await erin.demo();
  const dave = globalThis.dave;
  const daveCode = await dave.req("POST", "/api/codes", { json: { label: "Dave's", url: "https://example.com/dave" } });
  const daveHandle = randomHandle("dave");
  await dave.req("PUT", "/api/me/profile", { json: { handle: daveHandle } });
  const daveShare = await dave.req("PUT", `/api/codes/${daveCode.data.id}/share`, { json: {} });
  const daveExport = (await dave.req("GET", "/api/me/export")).data;
  check(Array.isArray(daveExport?.savedCodes) && daveExport.savedCodes.length === 1, "T19", "an export is the restore format", JSON.stringify(daveExport?.savedCodes?.length));

  const file = {
    ...daveExport,
    profile: { displayName: "Erin E", handle: "erin-e", shareByDefault: true, style: { fg: "#112233", bg: "#ffffff", ecc: "Q", logo: false }, defaultCodeId: "file-id-2" },
    savedCodes: [
      ...daveExport.savedCodes, // carries Dave's id and his share
      { id: "file-id-2", label: "Erin's site", url: "example.org/erin", user_id: dave.id ?? "x", userId: dave.id ?? "x", share: { name: daveShare.data.share.name, showName: true } },
      { id: "file-id-3", label: "Script", url: "javascript:alert(1)" },
      { id: "file-id-4", label: "<img src=x onerror=alert(1)>", url: "data:text/html,hi" },
      { id: "file-id-5", label: "", url: "https://example.org/nolabel" },
      { id: "file-id-6", label: "Erin's site", url: "https://example.org/erin" }, // same as file-id-2 after normalising
    ],
  };
  const r = await erin.req("POST", "/api/me/import", { json: file });
  check(r.status === 200 && r.data.added === 2 && r.data.invalid === 3 && r.data.duplicates === 1 && r.data.overLimit === 0, "T19", "a restore adds the valid codes and counts the rest", r.text.slice(0, 160));
  const mine = (await erin.req("GET", "/api/codes")).data;
  check(mine.length === 2 && mine.every((c) => c.share === null), "T19", "restored codes are never shared, whatever the file says");
  check(!mine.some((c) => c.id === daveCode.data.id || c.id.startsWith("file-id")), "T19", "restored codes get new ids, not the file's");
  check(mine.every((c) => /^https:\/\//.test(c.url)) && !mine.some((c) => /javascript|data:|onerror/.test(c.url + c.label)), "T19", "every restored code passed the normal URL and label checks");
  const erinsSite = mine.find((c) => c.label === "Erin's site");
  check(r.data.profile.displayName === "Erin E" && r.data.profile.style.ecc === "Q" && r.data.profile.defaultCodeId === erinsSite?.id, "T19", "the profile is restored and the default follows its code to the new id");
  check(r.data.profile.handle === null && r.data.profile.shareByDefault === false, "T19", "a restore never sets a handle or switches on share-by-default");

  const daveAfter = (await dave.req("GET", "/api/codes")).data;
  check(daveAfter.length === 1 && daveAfter[0].share?.name === daveShare.data.share.name, "T19", "the file's owner is untouched: Dave's code and its share are still his");
  const daveLink = await new Agent("anon-restore").req("GET", `/api/share/${daveHandle}/${daveShare.data.share.name}`);
  check(daveLink.data?.url === "https://example.com/dave" && daveLink.data?.sharedBy === null, "T19", "a share in the file doesn't move Dave's address or change its settings");
  if (LOCAL) {
    const owners = sql(`SELECT DISTINCT user_id FROM saved_code WHERE user_id IN ('${erin.id}', '${dave.id}') AND url LIKE '%example.org%'`).map((x) => x.user_id);
    check(owners.length === 1 && owners[0] === erin.id, "T19", "database: every restored row belongs to the caller");
  }

  // Someone else's real code id as the default: ignored, not linked.
  const sneaky = await erin.req("POST", "/api/me/import", { json: { profile: { defaultCodeId: daveCode.data.id }, savedCodes: [] } });
  check(sneaky.status === 200 && sneaky.data.profile.defaultCodeId === erinsSite?.id, "T19", "a default pointing at someone else's code is ignored");

  const again = await erin.req("POST", "/api/me/import", { json: file });
  check(again.data?.added === 0 && again.data?.duplicates === 3, "T19", "restoring the same file twice adds nothing", again.text.slice(0, 120));

  // Quota: a file can't push an account past the per-account limit.
  const many = Array.from({ length: 205 }, (_, i) => ({ label: `Bulk ${i}`, url: `https://example.net/${i}` }));
  const bulk = await erin.req("POST", "/api/me/import", { json: { savedCodes: many } });
  const count = (await erin.req("GET", "/api/codes")).data.length;
  check(bulk.status === 200 && bulk.data.added === 198 && bulk.data.overLimit === 7 && count === 200, "T19", "a restore stops at the 200-code limit", `${bulk.text.slice(0, 120)} total ${count}`);

  // Shape and size.
  const notExport = await erin.req("POST", "/api/me/import", { json: { savedCodes: "lots" } });
  const empty = await erin.req("POST", "/api/me/import", { json: {} });
  check(notExport.status === 400 && empty.status === 400 && noLeak(notExport.text), "T19", "a file that isn't an export is refused plainly", `${notExport.status} ${empty.status}`);
  const huge = await erin.req("POST", "/api/me/import", { body: JSON.stringify({ savedCodes: [], pad: "x".repeat(1_100_000) }), headers: { "content-type": "application/json" } });
  check(huge.status === 413, "T19", "a restore over 1 MB is refused", `${huge.status}`);
  const forged = await erin.req("POST", "/api/me/import", { json: file, origin: "https://evil.example" });
  check(forged.status === 403, "T19", "a restore from another site's page is refused (CSRF)", `${forged.status}`);
  const anon = await new Agent("anon-import").req("POST", "/api/me/import", { json: file });
  check(anon.status === 401, "T19", "a restore needs a session", `${anon.status}`);

  await erin.req("DELETE", "/api/me", { json: { confirm: "DELETE" } });
  await dave.req("DELETE", "/api/me", { json: { confirm: "DELETE" } });
}

// ------------------------------------------------------------ T20 MCP server
// A tool anyone can call without an account. The controls: it never reads a
// session, stores nothing, validates like the app, refuses foreign origins,
// and is capped and rate-limited.
{
  await mcpAnonymousChecks();
  const client = new Agent("mcp-client-2");
  const malformed = await Promise.all([
    client.req("POST", "/mcp", { origin: null, body: "{not json", headers: { "content-type": "application/json" } }),
    client.req("POST", "/mcp", { origin: null, json: [{ jsonrpc: "2.0", id: 1, method: "ping" }] }),
    client.req("POST", "/mcp", { origin: null, body: "ping", headers: { "content-type": "text/plain" } }),
    client.req("POST", "/mcp", { origin: null, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", pad: "x".repeat(20_000) }), headers: { "content-type": "application/json" } }),
  ]);
  check(malformed.map((r) => r.status).join(",") === "400,400,415,413" && malformed.every((r) => noLeak(r.text)), "T20", "bad JSON, batches, wrong content type and oversized bodies are refused plainly", malformed.map((r) => r.status).join(","));
  const unknown = await mcp(client, { jsonrpc: "2.0", id: 9, method: "resources/read", params: { uri: "file:///etc/passwd" } });
  const otherTool = await mcp(client, { jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "list_codes", arguments: {} } });
  check(unknown.data?.error?.code === -32601 && otherTool.data?.error?.code === -32602, "T20", "no resources or other tools exist to reach", `${unknown.text.slice(0, 80)} ${otherTool.text.slice(0, 80)}`);
  const sneaky = await Promise.all(
    [{ url: "data:text/html,<script>alert(1)</script>" }, { url: "https://bank.example@evil.example/" }, { url: "https://x.example", foreground: "url(#x)" }, { url: "https://x.example", size: 100000 }, { url: "https://x.example/" + "a".repeat(3000) }].map((args, i) =>
      mcp(client, { jsonrpc: "2.0", id: 20 + i, method: "tools/call", params: { name: "make_qr_code", arguments: args } }),
    ),
  );
  check(sneaky.every((r) => r.data?.result?.isError === true && noLeak(r.text)), "T20", "the tool applies the app's validation (schemes, user@host, colours, size, length)", sneaky.map((r) => r.data?.result?.isError).join(","));

  // A signed-in browser's cookie gets the MCP tool nothing: it never reads the session.
  const before = (await alice.req("GET", "/api/codes")).data.length;
  const withCookie = await mcp(alice, { jsonrpc: "2.0", id: 30, method: "tools/call", params: { name: "make_qr_code", arguments: { url: "https://example.com/cookie" } } });
  const after = (await alice.req("GET", "/api/codes")).data.length;
  check(withCookie.status === 200 && after === before && !withCookie.text.includes(alice.email ?? "@@"), "T20", "a session cookie changes nothing: the tool stores nothing and shows no account data");
  if (LOCAL) {
    const tag = sql("SELECT COUNT(*) AS n FROM saved_code WHERE url LIKE '%example.com/mcp%' OR url LIKE '%example.com/cookie%'")[0].n;
    check(tag === 0, "T20", "database: no MCP call left a row behind");
  }

  if (LOCAL) {
    const flood = new Agent("mcp-flood", `203.0.113.${Math.floor(Math.random() * 200) + 20}`);
    let hit = 0;
    for (let n = 1; n <= 130 && !hit; n += 10) {
      const batch = await Promise.all(Array.from({ length: 10 }, () => mcp(flood, { jsonrpc: "2.0", id: 1, method: "ping" })));
      for (const [i, r] of batch.entries()) if (r.status === 429) hit ||= n + i;
    }
    check(hit === 121, "T20", "MCP calls are rate limited per address (120 a minute, exact locally)", hit ? `first 429 at ${hit}` : "no 429 in 130");
  } else skip("T20", "MCP rate limit per address", "the client's address isn't fixed from here; checked locally");
}

// ------------------------------------------------------------ T21 scanner bookmarks
// Scanning happens on the device; only an address the owner bookmarks reaches
// us. Bookmarks follow the saved-code rules: the session's user id in every
// query, http(s) only with the same validation, a per-account cap, and
// not-yours answers exactly like not-found.
{
  const frank = new Agent("frank");
  const grace = new Agent("grace");
  await frank.demo();
  await grace.demo();
  const first = await frank.req("POST", "/api/bookmarks", { json: { url: "https://shop.example.com.au/menu?t=4" } });
  check(first.status === 201 && first.data.label === "shop.example.com.au" && first.data.url === "https://shop.example.com.au/menu?t=4", "T21", "a bookmark saves, labelled with its host by default", first.text.slice(0, 160));
  const second = await frank.req("POST", "/api/bookmarks", { json: { url: "https://example.org/second", label: "Second" } });
  const again = await frank.req("POST", "/api/bookmarks", { json: { url: "https://shop.example.com.au/menu?t=4", label: "Cafe menu" } });
  const list = (await frank.req("GET", "/api/bookmarks")).data;
  check(again.status === 200 && again.data.id === first.data.id && list.length === 2 && list[0].id === first.data.id && list[0].label === "Cafe menu", "T21", "scanning the same address again moves it to the top, with no second copy", JSON.stringify(list.map((b) => b.label)));

  const refused = [];
  for (const [name, json] of [
    ["a javascript: address", { url: "javascript:alert(document.cookie)" }],
    ["a data: address", { url: "data:text/html,<script>alert(1)</script>" }],
    ["a file: address", { url: "file:///etc/passwd" }],
    ["a fake name before the host", { url: "https://www.mybank.com.au@evil.example/" }],
    ["a direction-changing character", { url: "https://example.com/\u202Egnp.exe" }],
    ["an over-long address", { url: `https://example.com/${"a".repeat(2100)}` }],
    ["an over-long label", { url: "https://example.com/l", label: "x".repeat(81) }],
    ["a label with control characters", { url: "https://example.com/c", label: "a\u0000b" }],
    ["no address", { label: "nothing" }],
  ]) {
    const r = await frank.req("POST", "/api/bookmarks", { json });
    if (r.status !== 400 || !noLeak(r.text)) refused.push(`${name}: ${r.status}`);
  }
  check(refused.length === 0, "T21", "bookmarks take the same address and label checks as saved codes", refused.join("; "));

  const mass = await frank.req("POST", "/api/bookmarks", { json: { url: "https://example.org/mass", id: "chosen-id", user_id: grace.id ?? "x", userId: grace.id ?? "x", createdAt: "1970-01-01" } });
  check(mass.status === 201 && mass.data.id !== "chosen-id" && mass.data.createdAt !== "1970-01-01", "T21", "id, owner and date in a body are ignored");

  const graceList = (await grace.req("GET", "/api/bookmarks")).data;
  check(Array.isArray(graceList) && graceList.length === 0, "T21", "another account's list never contains Frank's bookmarks");
  const theirs = await grace.req("DELETE", `/api/bookmarks/${first.data.id}`);
  const ghost = await grace.req("DELETE", "/api/bookmarks/0000000000000000000000000000dead");
  const rename = await grace.req("PUT", `/api/bookmarks/${first.data.id}`, { json: { label: "Grace's now" } });
  check(theirs.status === 404 && rename.status === 404 && theirs.text === ghost.text, "T21", "someone else can't delete or rename a bookmark, and it reads as not found");
  const still = (await frank.req("GET", "/api/bookmarks")).data.find((b) => b.id === first.data.id);
  check(still?.label === "Cafe menu", "T21", "Frank's bookmark is untouched after those attempts");
  const forged = await frank.req("POST", "/api/bookmarks", { json: { url: "https://example.org/csrf" }, origin: "https://evil.example" });
  check(forged.status === 403, "T21", "a bookmark can't be saved from another site's page (CSRF)", `${forged.status}`);

  const exp = await frank.req("GET", "/api/me/export");
  const graceExp = await grace.req("GET", "/api/me/export");
  check(exp.data?.bookmarks?.length === 3 && !graceExp.text.includes("shop.example.com.au"), "T21", "your download holds your bookmarks and nobody else's", `${exp.data?.bookmarks?.length}`);
  const restore = await grace.req("POST", "/api/me/import", {
    json: {
      bookmarks: [
        ...exp.data.bookmarks,
        { id: "x", label: "Script", url: "javascript:alert(1)" },
        { label: "Duplicate", url: "https://shop.example.com.au/menu?t=4" },
      ],
    },
  });
  const graceAfter = (await grace.req("GET", "/api/bookmarks")).data;
  check(restore.status === 200 && restore.data.bookmarksAdded === 3 && graceAfter.length === 3 && !graceAfter.some((b) => exp.data.bookmarks.some((f) => f.id === b.id)), "T21", "a restore adds only valid, new bookmarks, with new ids", restore.text.slice(0, 160));
  const frankAfter = (await frank.req("GET", "/api/bookmarks")).data;
  check(frankAfter.length === 3, "T21", "restoring Frank's file into Grace's account leaves Frank's untouched");

  if (LOCAL) {
    // Quota: fill to the cap directly, then one more through the API.
    sql(`DELETE FROM bookmark WHERE user_id = '${frank.id}'`);
    const values = Array.from({ length: 499 }, (_, i) => `('bm-${RUN_IP}-${Date.now()}-${i}', '${frank.id}', 'seed', 'https://example.com/b${i}', '2026-01-01T00:00:00.000Z')`);
    for (let i = 0; i < values.length; i += 100) sql(`INSERT INTO bookmark (id, user_id, label, url, created_at) VALUES ${values.slice(i, i + 100).join(",")}`);
    const r500 = await frank.req("POST", "/api/bookmarks", { json: { url: "https://example.com/b-last" } });
    const r501 = await frank.req("POST", "/api/bookmarks", { json: { url: "https://example.com/b-over" } });
    const bump = await frank.req("POST", "/api/bookmarks", { json: { url: "https://example.com/b3" } });
    check(r500.status === 201 && r501.status === 409 && bump.status === 200, "T21", "the 500-bookmark cap holds, and re-scanning a kept address still works at the cap", `${r500.status}/${r501.status}/${bump.status}`);
    const owners = sql(`SELECT DISTINCT user_id FROM bookmark WHERE url LIKE 'https://shop.example.com.au%' AND user_id IN ('${frank.id}', '${grace.id}')`).map((x) => x.user_id).sort();
    check(owners.length === 1 && owners[0] === grace.id, "T21", "database: each bookmark row belongs to the account that saved it");
  } else skip("T21", "bookmark cap", "needs direct database access");
  await frank.req("DELETE", "/api/me", { json: { confirm: "DELETE" } });
  await grace.req("DELETE", "/api/me", { json: { confirm: "DELETE" } });
}

// ------------------------------------------------------------ T17 crawlers
{
  // robots.txt alone is not enough here: Cloudflare's managed robots.txt is
  // prepended on the zone, and its `User-agent: * / Allow: /` wins a tie with
  // our `Disallow: /`. The noindex header on every page is what keeps dev out.
  const robots = await (await fetch(`${BASE}/robots.txt`)).text();
  check(rulesForAllCrawlers(robots).includes("disallow: /"), "T17", "this non-production host's robots.txt asks crawlers to stay out", rulesForAllCrawlers(robots).join("; "));
  const noindex = [];
  for (const p of ["/", "/privacy", "/index.html", "/manifest.webmanifest", "/api/auth-config"]) {
    const tag = (await fetch(`${BASE}${p}`)).headers.get("x-robots-tag") ?? "";
    if (!/noindex/.test(tag)) noindex.push(`${p}: "${tag}"`);
  }
  check(noindex.length === 0, "T17", "every page and API response here carries X-Robots-Tag: noindex", noindex.join("; "));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
