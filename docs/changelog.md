# Changelog

All notable changes to QR. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- QR code generator PWA: codes drawn on the device from any http(s) address,
  PNG (chosen size) and SVG downloads, copy and share, colours, error
  correction and an optional centre logo, with a warning when colours may not
  scan. Installable, works offline, accepts pages shared to it.
- Google sign-in (Better Auth) with saved codes, labels, edit and delete, a
  default code that opens with the app, display name and default style.
- Download my data (JSON) and delete my account.
- Demo sign-in on local and dev only: a fresh isolated account per visit,
  deleted after 24 hours.
- Privacy page, `security.txt`, `SECURITY.md`.
- Security assessment method and threat model (`docs/security/`), the
  security suite (`npm run test:security`, T1–T17), unit tests, Playwright
  e2e drive, CI, CodeQL and a weekly dependency audit.
- Sharing at memorable addresses: choose a public handle in your profile,
  switch sharing on per code (off by default), and it lives at
  `/@handle/name` with an editable short name taken from its label.
  `/@handle` lists your shared codes with a filter. "Share new codes by
  default" setting, off by default. Display name only on opt-in. Pages show
  the address and never redirect. Suite block T18. (Replaces the random
  `/s/<slug>` links built earlier the same day, which never reached
  production.)
- Restore from a download: "Restore from a download" in Profile and data adds
  the file's codes and settings, skipping duplicates, ignoring ids, shares
  and the handle, within the 200-code limit. Suite block T19.
- Quick filter on Your codes, by label or address.
- MCP server for Claude Code at `/mcp`: one tool, `make_qr_code`, returning a
  PNG and SVG text. No account, nothing stored, its own Origin check, the
  app's validation and a per-address limit. Suite block T20. Walkthrough in
  `docs/mcp/README.md`, proven with a real Claude Code run.
- Your own centre logo (PNG, JPEG or WebP) in place of the bulb. It is
  redrawn at 256 px on the device, which drops EXIF data, kept in the
  browser's storage and never uploaded. Shared pages keep the bulb.
- PNG size is part of the saved default style.

### Changed

- The Amhazing bulb is on by default for new visitors and new profiles.
- A PNG download is exactly the size picked (2048 used to come out 2009
  pixels): whole-pixel modules, with the remainder added to the quiet zone.

### Deploy steps

First ff done 20261204 (main at 1d8883c, production live). Done: migrations
0001 and 0002 on `qr-amhazing`, `BETTER_AUTH_SECRET` (shipped with the first
deploy through `--secrets-file`, stored as `secret_text`), deploy, build stamp
and headers checked, suite production mode 18 passed. Google secrets added
by Harry the same day; Google accepts production's sign-in request. Still
open:

1. Add qr.amhazing.com to dash.amhazing.com's `shared/monitors.ts`.
2. **Before the next ff:** apply migrations 0003 (`code_share`) and 0004
   (handles, short names, share-by-default) to production:
   `npx wrangler d1 migrations apply qr-amhazing --remote --env production`.
   Safe under the code now serving: a new table and new columns nothing in
   it reads.
3. Production's `run_worker_first` gains `/mcp`, `/@*` and `/%40*` with the
   deploy (committed in `wrangler.jsonc`). After the ff, run the suite in
   production mode: the T18 and T20 anonymous checks only pass once the
   release is live.
4. The next production deploy creates the `RL_PUBLIC` limiter (namespace
   7313) from `wrangler.jsonc`; nothing to provision by hand.
