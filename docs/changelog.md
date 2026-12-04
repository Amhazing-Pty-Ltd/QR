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

Production, at the first ff (dev was done on 20261204):

1. `npx wrangler d1 migrations list qr-amhazing --remote --env production`,
   then `npx wrangler d1 migrations apply qr-amhazing --remote --env production`
   (0001, 0002).
2. `BETTER_AUTH_SECRET` for production: generate with
   `openssl rand -base64 48`, check it's non-empty, then
   `npx wrangler secret put BETTER_AUTH_SECRET --env production`.
3. `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` with
   `npx wrangler secret put ... --env production` (and without `--env` for dev).
4. `npm run build && npx wrangler deploy --env production` from `main`.
5. Check the footer build stamp, then run
   `node tests/security/run.mjs https://qr.amhazing.com`.
6. Add qr.amhazing.com to dash.amhazing.com's `shared/monitors.ts`.
