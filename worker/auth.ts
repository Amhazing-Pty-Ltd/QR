import { betterAuth, type BetterAuthOptions } from "better-auth";
import type { Env } from "./env";

/** Demo accounts exist only off production, and only when switched on. */
export function demoEnabled(env: Env): boolean {
  return env.DEMO_LOGINS === "1" && env.ENVIRONMENT !== "production";
}

export function googleEnabled(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

/**
 * Better Auth endpoints reachable over HTTP. Everything else Better Auth
 * mounts under /api/auth (password sign-up, password reset, update-user,
 * list-sessions, delete-user ...) answers 404. A library's endpoints are
 * reachable whatever our own routes look like, so the default is deny.
 */
export const AUTH_HTTP_ALLOWLIST = new Set([
  "POST /sign-in/social",
  "GET /callback/google",
  "POST /sign-out",
  "GET /get-session",
  "GET /error",
]);

/**
 * Personal data Better Auth would otherwise keep that this app never uses:
 * Google's tokens, the user's avatar URL, and each session's IP address and
 * browser string. Exported for the unit test.
 */
export const minimise = {
  account: <T extends Record<string, unknown>>(a: T): T => ({ ...a, accessToken: null, refreshToken: null, idToken: null }),
  user: <T extends Record<string, unknown>>(u: T): T => ({ ...u, image: null }),
  session: <T extends Record<string, unknown>>(s: T): T => ({ ...s, ipAddress: null, userAgent: null }),
};

export function authOptions(env: Env): BetterAuthOptions {
  const socialProviders: BetterAuthOptions["socialProviders"] = {};
  if (googleEnabled(env)) {
    socialProviders.google = {
      clientId: env.GOOGLE_CLIENT_ID!,
      clientSecret: env.GOOGLE_CLIENT_SECRET!,
      // openid email profile only: no Google API access is ever requested.
      prompt: "select_account",
    };
  }
  return {
    appName: "QR",
    database: env.DB,
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [new URL(env.APP_URL).origin],
    // Email + password exists ONLY so the server can mint throwaway demo
    // accounts (worker/index.ts). Its HTTP endpoints are not on the allowlist.
    emailAndPassword: { enabled: demoEnabled(env), autoSignIn: true, minPasswordLength: 32 },
    socialProviders,
    account: {
      // One provider: nothing to link, so no linking (and no pre-registration
      // account takeover through it).
      accountLinking: { enabled: false },
      encryptOAuthTokens: true,
    },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    telemetry: { enabled: false },
    databaseHooks: {
      user: {
        create: { before: async (u) => ({ data: minimise.user(u) }) },
        update: { before: async (u) => ({ data: minimise.user(u) }) },
      },
      account: {
        create: { before: async (a) => ({ data: minimise.account(a) }) },
        update: { before: async (a) => ({ data: minimise.account(a) }) },
      },
      session: {
        create: { before: async (s) => ({ data: minimise.session(s) }) },
      },
    },
  };
}

export function createAuth(env: Env) {
  return betterAuth(authOptions(env));
}

export type Auth = ReturnType<typeof createAuth>;
