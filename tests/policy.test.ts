// Static security policy: things that must stay true of the code and the
// deploy config, checked on every `npm test` without a running server.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUTH_HTTP_ALLOWLIST, demoEnabled, minimise } from "../worker/auth";
import type { Env } from "../worker/env";

const stripJsonc = (s: string) => s.replace(/^\s*\/\/.*$/gm, "");
const wrangler = JSON.parse(stripJsonc(readFileSync("wrangler.jsonc", "utf8")));
const prod = wrangler.env.production;

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(p) && !p.endsWith(".test.ts") ? [p] : [];
  });
}
const source = [...files("src", /\.tsx?$/), ...files("worker", /\.ts$/), ...files("shared", /\.ts$/)];

describe("deploy configuration", () => {
  it("production never offers demo accounts", () => {
    expect(prod.vars.DEMO_LOGINS).toBeUndefined();
    expect(prod.vars.ENVIRONMENT).toBe("production");
  });
  it("production serves only qr.amhazing.com over https, from its own database", () => {
    expect(prod.vars.APP_URL).toBe("https://qr.amhazing.com");
    expect(prod.routes).toEqual([{ pattern: "qr.amhazing.com", custom_domain: true }]);
    expect(prod.d1_databases[0].database_id).not.toBe(wrangler.d1_databases[0].database_id);
  });
  it("dev is a separate Worker on its own host", () => {
    expect(wrangler.name).toBe("qr-amhazing-dev");
    expect(prod.name).toBe("qr-amhazing");
    expect(wrangler.vars.APP_URL).toBe("https://qr-dev.amhazing.com");
  });
  it("rate limiters exist in both environments with separate namespaces", () => {
    const ids = [...wrangler.ratelimits, ...prod.ratelimits].map((r: { namespace_id: string }) => r.namespace_id);
    expect(prod.ratelimits.map((r: { name: string }) => r.name).sort()).toEqual(["RL_AUTH", "RL_PUBLIC", "RL_WRITE"]);
    expect(wrangler.ratelimits.map((r: { name: string }) => r.name).sort()).toEqual(["RL_AUTH", "RL_PUBLIC", "RL_WRITE"]);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("only the API, robots.txt and shared-code pages run the Worker; everything else is static", () => {
    // Dev: the Worker fronts everything (to stamp noindex). Production: assets skip it.
    expect(wrangler.assets.run_worker_first).toBe(true);
    expect(wrangler.env.production.assets.run_worker_first).toEqual(["/api/*", "/robots.txt", "/mcp", "/@*", "/%40*"]);
    expect(wrangler.env.production.assets.directory).toBe(wrangler.assets.directory);
  });
});

describe("auth hardening", () => {
  const env = (o: Partial<Env>) => ({ ENVIRONMENT: "dev", ...o }) as Env;
  it("demo accounts are refused in production even if switched on by mistake", () => {
    expect(demoEnabled(env({ DEMO_LOGINS: "1", ENVIRONMENT: "production" }))).toBe(false);
    expect(demoEnabled(env({ DEMO_LOGINS: "1" }))).toBe(true);
    expect(demoEnabled(env({}))).toBe(false);
  });
  it("the HTTP allowlist has no password, profile-edit or account-management endpoint", () => {
    for (const e of AUTH_HTTP_ALLOWLIST) expect(e).not.toMatch(/email|password|update|delete|list|revoke|link|token|change/);
  });
  it("Google's tokens, avatar, IP and browser string are dropped before storage", () => {
    expect(minimise.account({ accessToken: "a", refreshToken: "r", idToken: "i", providerId: "google" })).toEqual({ accessToken: null, refreshToken: null, idToken: null, providerId: "google" });
    expect(minimise.user({ image: "https://lh3.googleusercontent.com/x", name: "A" })).toEqual({ image: null, name: "A" });
    expect(minimise.session({ ipAddress: "203.0.113.1", userAgent: "UA", token: "t" })).toEqual({ ipAddress: null, userAgent: null, token: "t" });
  });
});

describe("code hygiene", () => {
  it("no HTML injection sinks anywhere in the app", () => {
    const hits = source.filter((f) => /dangerouslySetInnerHTML|\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write\(/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
  it("no eval or Function constructor", () => {
    const hits = source.filter((f) => /\beval\(|new Function\(/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
  it("SQL is never built by string interpolation (parameters only)", () => {
    const hits = source.filter((f) => /prepare\(\s*`[^`]*\$\{/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
  it("static pages ship a strict CSP", () => {
    const h = readFileSync("public/_headers", "utf8");
    expect(h).toMatch(/script-src 'self';/);
    expect(h).toMatch(/frame-ancestors 'none'/);
  });
});
