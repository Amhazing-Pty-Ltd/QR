# Changelog

All notable changes to QR. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- "Get" in the footer: a code for the app's own address
  (always `https://qr.amhazing.com/`, never the dev site) with copy, share and
  PNG, so you can hand the app to someone from your screen.
- Scanner: "Scan" opens the camera (or scan a photo). Decoding runs on the
  device and nothing opens until you choose. The result shows the address
  with the owner's part of the domain in bold and warns about http, other
  alphabets, bare numbers, link shorteners and unusual ports. `javascript:`,
  `data:`, `file:` and the `user@host` disguise are never offered as links.
  Wi-Fi codes show the network and a copy-password button; other text can be
  copied. A home-screen shortcut opens straight to the scanner.
- Bookmarks: save a scanned address to your account and it shows up on every
  device you sign in on, so a code scanned on the phone can be opened on the
  computer. Up to 500, filterable, included in the data download and the
  restore. The list refreshes when you come back to the tab.

### Changed

- The installed app checks for a new version whenever it comes back to the
  foreground and hourly while open, not only when loaded fresh, so a deploy
  reaches a phone that keeps the app in the background.
- `Permissions-Policy` allows the camera for this site's own pages
  (`camera=(self)`); it was off everywhere.
- Security suite: new block T21 (scanner and bookmarks); T1, T3 and T14
  extended. The MCP phase 2 draft's threat block is renumbered T22.

### Deploy steps

- Apply migration 0005 (`bookmark` table) to each database before its deploy:
  `npx wrangler d1 migrations apply qr-amhazing-dev --remote`, and for
  production `npx wrangler d1 migrations apply qr-amhazing --remote --env production`.

## [0.2.0] - 2026-12-05

Sharing at memorable addresses, restore from a download, your own logo, and
an MCP server so Claude Code can make QR codes. Production since the ff of
20261205; release branch `v0.2.0`.

### Added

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

### Deploy steps (done 20261205)

Migrations 0003 and 0004 applied to `qr-amhazing` before the ff, then deployed
with `run_worker_first` gaining `/mcp`, `/@*` and `/%40*` and the `RL_PUBLIC`
limiter created from `wrangler.jsonc`. Suite in production mode: 27 passed.
qr.amhazing.com is on dash.amhazing.com's uptime monitor.

## [0.1.0] - 2026-12-04

The baseline: a QR code generator PWA with Google accounts, saved codes and a
default code, assessed and tested for security. First production release
(the ff of 20261204, `main` at 1d8883c); release branch `v0.1.0`.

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

### Deploy steps (done 20261204)

Migrations 0001 and 0002 on `qr-amhazing`, `BETTER_AUTH_SECRET` shipped with
the first deploy through `--secrets-file` (stored as `secret_text`), Google
secrets added by Harry, build stamp and headers checked, suite production
mode 18 passed.
