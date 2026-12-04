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
  check(/camera=\(\)/.test(page.headers.get("permissions-policy") ?? ""), "T1", "page: powerful features switched off");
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
  for (const id of ["T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12", "T13", "T14", "T16"]) skip(id, "signed-in checks", "need demo sign-in; run against dev");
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
  const stolen = bob.cookieHeader();
  const gone = await bob.req("DELETE", "/api/me", { json: { confirm: "DELETE" } });
  const replay = await fetch(`${BASE}/api/me`, { headers: { cookie: stolen } });
  check(gone.status === 200 && replay.status === 401, "T14", "deleting the account ends every session at once");
  if (LOCAL) {
    const left = sql(`SELECT (SELECT COUNT(*) FROM "user" WHERE id = '${bob.id}') + (SELECT COUNT(*) FROM saved_code WHERE user_id = '${bob.id}') + (SELECT COUNT(*) FROM profile WHERE user_id = '${bob.id}') + (SELECT COUNT(*) FROM session WHERE userId = '${bob.id}') + (SELECT COUNT(*) FROM account WHERE userId = '${bob.id}') AS n`)[0].n;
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
