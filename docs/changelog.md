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

### Deploy steps

First ff done 20261204 (main at 1d8883c, production live). Done: migrations
0001 and 0002 on `qr-amhazing`, `BETTER_AUTH_SECRET` (shipped with the first
deploy through `--secrets-file`, stored as `secret_text`), deploy, build stamp
and headers checked, suite production mode 18 passed. Still open:

1. `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the `qr-amhazing` Worker
   (dashboard, type Secret). Until then production has no sign-in and
   `/api/auth-config` reports `"google":false`. Dev has them.
2. Add qr.amhazing.com to dash.amhazing.com's `shared/monitors.ts`.
