// Hard limits, enforced on the server and mirrored in the UI. Every value a
// user can send has a ceiling: unbounded input is how a small app gets used
// as free storage or knocked over.
export const MAX_CODES_PER_USER = 200;
export const MAX_URL_LENGTH = 2048;
export const MAX_LABEL_LENGTH = 80;
export const MAX_NAME_LENGTH = 60;
/** Share links: 18 random bytes, base64url, so 24 characters and 144 bits. */
export const SHARE_SLUG_BYTES = 18;
export const SHARE_SLUG_PATTERN = /^[A-Za-z0-9_-]{24}$/;
/** Restoring from a data export: the file's size cap (200 codes at the longest URL fit well inside). */
export const MAX_IMPORT_BYTES = 1_048_576;
/** Demo accounts (dev site and local only) are deleted after this long. */
export const DEMO_ACCOUNT_TTL_HOURS = 24;
/** Reserved TLD (RFC 2606): no real mailbox or Google account can ever have it. */
export const DEMO_EMAIL_DOMAIN = "demo.invalid";
