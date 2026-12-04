- 20261204 @1820 — Share links, restore from a download, a quick filter on
  Your codes, PNG size in the saved style, bulb on by default. Sharing uses a
  random per-code slug (house public-share-links convention) rather than
  public usernames: nothing to enumerate, one code per link, revoke = delete
  the row. Migration 0003 adds `code_share` (cascades from code and user).
  New public route `GET /api/share/:slug` with its own per-address limiter
  `RL_PUBLIC` (120/min); production now runs the Worker for `/s/*` so shared
  pages get `noindex`. Restore: `POST /api/me/import`, 1 MB cap, adds only,
  ignores ids and slugs, holds the quota. Suite 70 → 110 checks locally (T18,
  T19, a T9 size check). Mutations proven: unscoped revoke (T18), no `/s/`
  noindex in production (T18, local server in production mode), no restore
  quota (T19). Found on the way: PNG downloads were never the size picked
  (2048 came out 2009) because cells round down; the canvas is now exact.
  Guides: no modern-web-guidance guide covers list filtering or file input;
  the copy-button guide shaped the share dialog (writeText, one status region
  for success and failure, no differing aria-label). Next: Harry reviews
  dev, then 0003 on production before the ff.
