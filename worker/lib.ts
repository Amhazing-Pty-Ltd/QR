import type { Context } from "hono";
import { SHARE_SLUG_BYTES } from "../shared/limits";
import type { Auth } from "./auth";
import type { Env } from "./env";

export interface Vars {
  auth: Auth;
  userId: string;
  user: { id: string; name: string; email: string };
}

export type AppContext = Context<{ Bindings: Env; Variables: Vars }>;

export const now = () => new Date().toISOString();

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Random, unguessable id. Authorisation never relies on it being secret. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * A share-link slug: 18 bytes from the CSPRNG as base64url (24 characters,
 * 144 bits). Unlike a row id, this one IS the credential: holding it is what
 * lets a stranger see the code, so it must be unguessable.
 */
export function newSlug(): string {
  const b = crypto.getRandomValues(new Uint8Array(SHARE_SLUG_BYTES));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** JSON body or a 400/415. Never trust content-type to match the body. */
export async function readJson(c: AppContext, maxBytes = 16_384): Promise<Record<string, unknown>> {
  const type = c.req.header("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) throw new HttpError(415, "Send JSON.");
  const text = await c.req.text();
  if (text.length > maxBytes) throw new HttpError(413, "That request is too large.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "That request isn't valid JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Send a JSON object.");
  return body as Record<string, unknown>;
}

/** Workers Rate Limiting; a missing binding (e.g. an old local runtime) allows the request. */
export async function rateLimit(limiter: RateLimit | undefined, key: string): Promise<void> {
  if (!limiter) return;
  const { success } = await limiter.limit({ key });
  if (!success) throw new HttpError(429, "Too many requests. Wait a minute and try again.");
}

export function clientIp(c: AppContext): string {
  return c.req.header("cf-connecting-ip") ?? "unknown";
}
