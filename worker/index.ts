import { Hono } from "hono";
import { DEMO_ACCOUNT_TTL_HOURS, DEMO_EMAIL_DOMAIN, HANDLE_PATTERN, SHARE_NAME_PATTERN } from "../shared/limits";
import type { AuthConfig } from "../shared/types";
import { AUTH_HTTP_ALLOWLIST, createAuth, demoEnabled, googleEnabled } from "./auth";
import { sharedList, sharedView } from "./data";
import { handleMcp } from "./mcp";
import type { Env } from "./env";
import { clientIp, HttpError, newId, rateLimit, type Vars } from "./lib";
import { bookmarks } from "./routes/bookmarks";
import { codes } from "./routes/codes";
import { me } from "./routes/me";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// Errors leave as a short sentence. No stack, no SQL, no library internals.
app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  console.error("unhandled", err instanceof Error ? `${err.name}: ${err.message}` : "non-error thrown");
  return c.json({ error: "Something went wrong on our side." }, 500);
});

// ------------------------------------------------------------ every API response

app.use("*", async (c, next) => {
  await next();
  const h = c.res.headers;
  h.set("cache-control", "no-store");
  h.set("x-content-type-options", "nosniff");
  h.set("referrer-policy", "no-referrer");
  h.set("x-frame-options", "DENY");
  h.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
  h.set("cross-origin-resource-policy", "same-origin");
  if (c.env.APP_URL.startsWith("https://")) h.set("strict-transport-security", "max-age=31536000");
  // Off production, nothing is indexed. In production the share API is still
  // kept out: a shared code is for the people sent the link, not for search.
  if (c.env.ENVIRONMENT !== "production" || c.req.path.startsWith("/api/share/")) h.set("x-robots-tag", "noindex, nofollow");
});

// ------------------------------------------------------------ cross-site request forgery

/**
 * Any request that can change something must come from our own pages. The
 * browser sets Origin on every POST/PUT/DELETE and a page cannot forge it, so
 * comparing it with APP_URL stops another site submitting on a signed-in
 * user's behalf. Session cookies are also SameSite=Lax (Better Auth default);
 * this is the second, independent layer.
 */
app.use("/api/*", async (c, next) => {
  const m = c.req.method;
  if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS") {
    if (c.req.header("origin") !== new URL(c.env.APP_URL).origin) throw new HttpError(403, "Request refused: it didn't come from this site.");
  }
  await next();
});

app.use("/api/*", async (c, next) => {
  c.set("auth", createAuth(c.env));
  await next();
});

// ------------------------------------------------------------ public

app.get("/robots.txt", (c) => {
  const body = c.env.ENVIRONMENT === "production" ? "User-agent: *\nDisallow: /api/\n" : "User-agent: *\nDisallow: /\n";
  return c.text(body);
});

/** Better Auth, behind an allowlist: only the endpoints our pages use exist. */
app.on(["GET", "POST"], "/api/auth/*", async (c) => {
  const sub = c.req.path.slice("/api/auth".length);
  if (!AUTH_HTTP_ALLOWLIST.has(`${c.req.method} ${sub}`)) throw new HttpError(404, "Not found.");
  if (sub === "/sign-in/social") await rateLimit(c.env.RL_AUTH, `ip:${clientIp(c)}`);
  return c.get("auth").handler(c.req.raw);
});

app.get("/api/auth-config", (c) => c.json<AuthConfig>({ google: googleEnabled(c.env), demo: demoEnabled(c.env) }));

/**
 * Throwaway demo account, for reviewing the dev site before Google sign-in is
 * set up. Each click makes a NEW isolated account (never a shared one, so no
 * visitor sees another's codes) on a reserved .invalid domain no real Google
 * account can have, with a random password nobody ever sees. Accounts older
 * than DEMO_ACCOUNT_TTL_HOURS are deleted on each new sign-in. Off in
 * production regardless of configuration.
 */
app.post("/api/demo-login", async (c) => {
  if (!demoEnabled(c.env)) throw new HttpError(404, "Not found.");
  await rateLimit(c.env.RL_AUTH, `ip:${clientIp(c)}`);
  // Better Auth stores dates as ISO-8601 TEXT. Compare text with text: a
  // number here compares as "less than any text" in SQLite and deletes nothing.
  const cutoff = new Date(Date.now() - DEMO_ACCOUNT_TTL_HOURS * 3600_000).toISOString();
  await c.env.DB.prepare('DELETE FROM "user" WHERE email LIKE ?1 AND createdAt < ?2')
    .bind(`%@${DEMO_EMAIL_DOMAIN}`, cutoff)
    .run();
  const res = await c.get("auth").api.signUpEmail({
    body: { name: "Demo visitor", email: `demo-${newId()}@${DEMO_EMAIL_DOMAIN}`, password: newId() + newId() },
    asResponse: true,
  });
  if (!res.ok) throw new HttpError(503, "Couldn't start a demo account just now.");
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json", "set-cookie": res.headers.get("set-cookie") ?? "" } });
});

/**
 * Shared codes are public by their owner's choice: /@handle lists them and
 * /@handle/name shows one. Nothing is shared until the owner turns it on for
 * that code. Unknown handles, handles with nothing shared, unshared names and
 * malformed input all answer the same 404, and the shape is checked before
 * the database is asked anything. Rate-limited per address to slow scraping.
 */
app.get("/api/share/:handle", async (c) => {
  await rateLimit(c.env.RL_PUBLIC, `ip:${clientIp(c)}`);
  const handle = c.req.param("handle");
  const view = HANDLE_PATTERN.test(handle) ? await sharedList(c.env.DB, handle) : null;
  if (!view) throw new HttpError(404, "Not found.");
  return c.json(view);
});

app.get("/api/share/:handle/:name", async (c) => {
  await rateLimit(c.env.RL_PUBLIC, `ip:${clientIp(c)}`);
  const { handle, name } = c.req.param();
  const view = HANDLE_PATTERN.test(handle) && SHARE_NAME_PATTERN.test(name) ? await sharedView(c.env.DB, handle, name) : null;
  if (!view) throw new HttpError(404, "Not found.");
  return c.json(view);
});

/**
 * The MCP server for Claude Code and other MCP clients (docs/mcp/). Outside
 * /api on purpose: it never reads the session cookie, so the signed-in
 * middleware and the cookie-based Origin rule don't apply. It runs its own
 * Origin check (DNS rebinding) and shares the public per-address limit.
 */
app.all("/mcp", async (c) => {
  await rateLimit(c.env.RL_PUBLIC, `mcp:${clientIp(c)}`);
  return handleMcp(c.req.raw, c.env);
});

// ------------------------------------------------------------ signed in

app.use("/api/*", async (c, next) => {
  const session = await c.get("auth").api.getSession({ headers: c.req.raw.headers });
  if (!session) throw new HttpError(401, "Please sign in.");
  c.set("userId", session.user.id);
  c.set("user", { id: session.user.id, name: session.user.name, email: session.user.email });
  await next();
});

app.route("/api/me", me);
app.route("/api/codes", codes);
app.route("/api/bookmarks", bookmarks);

app.all("/api/*", () => {
  throw new HttpError(404, "Not found.");
});

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith("/api/") || pathname === "/robots.txt" || pathname === "/mcp") return app.fetch(req, env, ctx);
    // Shared-code pages (/@handle, /@handle/name) get the app shell straight
    // away. Left to the asset server, "@" is canonicalised to "%40" with a 307,
    // which uglifies the address people were told to type.
    const shared = pathname.startsWith("/@") || pathname.toLowerCase().startsWith("/%40");
    const res = shared ? await env.ASSETS.fetch(new Request(new URL("/", req.url), req)) : await env.ASSETS.fetch(req);
    // In production only shared pages reach here (see wrangler.jsonc
    // run_worker_first) and they stay out of search. Off production, every page does.
    if (env.ENVIRONMENT === "production" && !shared) return res;
    const out = new Response(res.body, res);
    out.headers.set("x-robots-tag", "noindex, nofollow");
    return out;
  },
} satisfies ExportedHandler<Env>;
