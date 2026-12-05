// Hard limits, enforced on the server and mirrored in the UI. Every value a
// user can send has a ceiling: unbounded input is how a small app gets used
// as free storage or knocked over.
export const MAX_CODES_PER_USER = 200;
/** Bookmarks from the scanner, per user. */
export const MAX_BOOKMARKS_PER_USER = 500;
export const MAX_URL_LENGTH = 2048;
export const MAX_LABEL_LENGTH = 80;
export const MAX_NAME_LENGTH = 60;
/**
 * Public handles (qr.amhazing.com/@handle): 3 to 30 lowercase letters, digits
 * and single hyphens, starting and ending with a letter or digit.
 */
export const HANDLE_PATTERN = /^(?=.{3,30}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A shared code's short name (/@handle/name): the same alphabet, 1 to 40 characters. */
export const SHARE_NAME_PATTERN = /^(?=.{1,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_SHARE_NAME_LENGTH = 40;
/**
 * Handles nobody can take: words that would let a page pass itself off as
 * ours or as an official notice. Checked after lower-casing.
 */
export const RESERVED_HANDLES = new Set([
  "about", "account", "admin", "administrator", "amhazing", "api", "app", "auth", "billing", "contact", "help", "login", "logout",
  "me", "moderator", "official", "privacy", "qr", "root", "security", "settings", "share", "signin", "signup", "staff", "support",
  "system", "terms", "www",
]);
/** Restoring from a data export: the file's size cap (200 codes at the longest URL fit well inside). */
export const MAX_IMPORT_BYTES = 1_048_576;
/** Demo accounts (dev site and local only) are deleted after this long. */
export const DEMO_ACCOUNT_TTL_HOURS = 24;
/** Reserved TLD (RFC 2606): no real mailbox or Google account can ever have it. */
export const DEMO_EMAIL_DOMAIN = "demo.invalid";
