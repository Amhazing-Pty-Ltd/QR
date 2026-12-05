// Input validation shared by the Worker (the authority) and the UI (for
// friendly messages). Every check here is also asserted in validate.test.ts
// and, for the server, in the security suite.
import { HANDLE_PATTERN, MAX_LABEL_LENGTH, MAX_NAME_LENGTH, MAX_SHARE_NAME_LENGTH, MAX_URL_LENGTH, RESERVED_HANDLES, SHARE_NAME_PATTERN } from "./limits";
import { DEFAULT_STYLE, PNG_SIZES, type Ecc, type PngSize, type QrStyle } from "./types";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

// C0 and C1 control characters, plus the Unicode bidi overrides that can make
// a URL or label read differently from what it is ("Trojan Source").
export const CONTROL = /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/;

/**
 * Normalise what a person typed into an http(s) URL, or explain why not.
 * Only http: and https: are allowed: a saved "javascript:" or "data:" URL
 * rendered as a link is stored XSS, and other schemes are not what a QR code
 * for a web page is for.
 */
export function normaliseUrl(input: unknown): Result<string> {
  if (typeof input !== "string") return { ok: false, error: "Enter a web address." };
  const raw = input.trim();
  if (!raw) return { ok: false, error: "Enter a web address." };
  if (raw.length > MAX_URL_LENGTH) return { ok: false, error: `Web addresses can be up to ${MAX_URL_LENGTH} characters.` };
  if (CONTROL.test(raw)) return { ok: false, error: "That address contains hidden control characters." };

  // "example.com/page" -> "https://example.com/page". Anything with its own
  // scheme keeps it, so "javascript:alert(1)" is rejected below, not rewritten.
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
  const candidate = hasScheme ? raw : `https://${raw}`;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, error: "That doesn't look like a web address." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "Only http and https addresses can be made into codes here." };
  }
  // "https://bank.example@evil.example" shows a trusted name and goes elsewhere.
  if (url.username || url.password) {
    return { ok: false, error: "Addresses with a user name or password in them aren't allowed." };
  }
  if (!url.hostname || (!url.hostname.includes(".") && url.hostname !== "localhost")) {
    return { ok: false, error: "That address is missing its domain, like example.com." };
  }
  const href = url.href;
  if (href.length > MAX_URL_LENGTH) return { ok: false, error: `Web addresses can be up to ${MAX_URL_LENGTH} characters.` };
  return { ok: true, value: href };
}

/** Trim, collapse whitespace, refuse control characters, cap the length. */
export function cleanText(input: unknown, max: number, what: string, required: boolean): Result<string> {
  if (input === undefined || input === null) input = "";
  if (typeof input !== "string") return { ok: false, error: `${what} must be text.` };
  if (CONTROL.test(input)) return { ok: false, error: `${what} contains hidden control characters.` };
  const value = input.replace(/\s+/g, " ").trim();
  if (required && !value) return { ok: false, error: `${what} can't be empty.` };
  if (value.length > max) return { ok: false, error: `${what} can be up to ${max} characters.` };
  return { ok: true, value };
}

export const cleanLabel = (v: unknown) => cleanText(v, MAX_LABEL_LENGTH, "The label", true);
export const cleanDisplayName = (v: unknown) => cleanText(v, MAX_NAME_LENGTH, "Your display name", false);

/**
 * A public handle, lower-cased. Handles are public by design (they are the
 * address of your shared codes), so the rules are about being readable and
 * not passing for us, not about secrecy.
 */
export function cleanHandle(input: unknown): Result<string> {
  if (typeof input !== "string") return { ok: false, error: "Your handle must be text." };
  const value = input.trim().replace(/^@/, "").toLowerCase();
  if (!HANDLE_PATTERN.test(value)) return { ok: false, error: "Handles are 3 to 30 letters, numbers or single hyphens, like jo-smith." };
  if (RESERVED_HANDLES.has(value)) return { ok: false, error: "That handle is reserved. Pick another." };
  return { ok: true, value };
}

/** A shared code's short name, lower-cased. */
export function cleanShareName(input: unknown): Result<string> {
  if (typeof input !== "string") return { ok: false, error: "The short name must be text." };
  const value = input.trim().toLowerCase();
  if (!SHARE_NAME_PATTERN.test(value)) return { ok: false, error: `Short names are up to ${MAX_SHARE_NAME_LENGTH} letters, numbers or single hyphens, like menu.` };
  return { ok: true, value };
}

/** A short name made from a label: "Café menu (winter)" -> "cafe-menu-winter". Never empty. */
export function shareNameFrom(label: string): string {
  const base = label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_SHARE_NAME_LENGTH)
    .replace(/^-+|-+$/g, "");
  return base || "code";
}

const HEX = /^#[0-9a-f]{6}$/;
const ECC = new Set<Ecc>(["L", "M", "Q", "H"]);

/** Accept only the five known keys with known shapes; anything else is dropped. */
export function parseStyle(input: unknown): Result<QrStyle> {
  if (input === undefined || input === null) return { ok: true, value: { ...DEFAULT_STYLE } };
  if (typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "The style is malformed." };
  const s = input as Record<string, unknown>;
  const fg = typeof s.fg === "string" ? s.fg.toLowerCase() : DEFAULT_STYLE.fg;
  const bg = typeof s.bg === "string" ? s.bg.toLowerCase() : DEFAULT_STYLE.bg;
  if (!HEX.test(fg) || !HEX.test(bg)) return { ok: false, error: "Colours must look like #1a2b3c." };
  const ecc = (s.ecc ?? DEFAULT_STYLE.ecc) as Ecc;
  if (!ECC.has(ecc)) return { ok: false, error: "Error correction must be L, M, Q or H." };
  const logo = s.logo === undefined ? DEFAULT_STYLE.logo : s.logo;
  if (typeof logo !== "boolean") return { ok: false, error: "The logo setting must be true or false." };
  // Styles saved before size existed have none: they get the default.
  const size = s.size === undefined ? DEFAULT_STYLE.size : s.size;
  if (!PNG_SIZES.includes(size as PngSize)) return { ok: false, error: "The PNG size must be 512, 1024 or 2048." };
  // A centre logo hides modules, so it needs the highest error correction.
  return { ok: true, value: { fg, bg, ecc: logo ? "H" : ecc, logo, size: size as PngSize } };
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Why a style may not scan, or null. Scanners expect dark modules on a light ground. */
export function scanWarning(style: QrStyle): string | null {
  if (luminance(style.fg) > luminance(style.bg)) return "Light modules on a dark background won't scan on many phones. Swap the colours.";
  if (contrast(style.fg, style.bg) < 4) return "The colours are too close together for some phones to read. Use more contrast.";
  return null;
}

/** Pull the first http(s) URL out of shared text (Android often shares "Title https://…"). */
export function firstUrlIn(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = text.match(/https?:\/\/[^\s<>"]+/i);
  return m ? m[0] : null;
}
