# QR (qr.amhazing.com)

A QR code generator PWA with Google sign-in, saved codes and a default code.
Open source (GPL-3.0), and the worked example of how Amhazing assesses the
security of an app that holds personal data: `docs/security/`.

House conventions live in `Amhazing-Pty-Ltd/md-claude` (`CLAUDE.md` and
`knowledge/`). This file covers what is specific to this repo.

**This repository is public.** Nothing personal goes in it: no email
addresses, no account ids, no `personal-voice` skill or profile, no secrets.
D1 database ids and the dev hostname are in `wrangler.jsonc` by necessity;
that's accepted, and the dev site is `noindex` and never linked.

## Repo class and workflow

App class: `dev` → dev site, `main` → production, **two environments**.

| Env | Worker | Host | D1 (Oceania) |
|---|---|---|---|
| dev | `qr-amhazing-dev` | `qr-dev.amhazing.com` | `qr-amhazing-dev` |
| production | `qr-amhazing` (`--env production`) | `qr.amhazing.com` | `qr-amhazing` |

No CI deploy yet: deploys are manual, one plain command each, from a verified
tree:

```bash
npm run build && npx wrangler deploy                       # dev site, from dev
npm run build && npx wrangler deploy --env production      # production, from main after "ff"
```

Before any deploy: `git fetch origin dev && git merge-base --is-ancestor origin/dev HEAD`.
Every ff opens with `npx wrangler d1 migrations list qr-amhazing --remote --env production`.
After a deploy, check the footer build stamp and run the security suite
against the deployed host (below).

Land verified work on `dev`; Harry reviews the dev site and says "ff". Never
ff, cut or bump versions unasked. No pull requests.

## Ground rules

- **Hold as little as possible.** Google tokens, avatar, session IP and user
  agent are dropped by `databaseHooks` in `worker/auth.ts`. A new field that
  stores personal data needs a reason in `docs/security/assessment.md`.
- **Default-deny auth surface.** `AUTH_HTTP_ALLOWLIST` in `worker/auth.ts`
  lists the only Better Auth routes reachable over HTTP. Adding one means a
  new T2 check.
- **Every query is scoped by the session's user id.** Not-yours answers the
  same 404 as not-found.
- **Every new route gets a T-block in `tests/security/run.mjs`**, and one
  mutation proven against it (break the control, watch the suite fail, put it
  back). Update `docs/security/threat-model.md` in the same commit.
- **Demo sign-in never reaches production.** It needs `DEMO_LOGINS=1` and a
  non-production `ENVIRONMENT`; `tests/policy.test.ts` fails if the
  production config gains either.
- **Shared means public, by choice** (ruling: Harry, 20261204). Addresses
  are memorable (`/@handle/name`) and guessable; the control is that nothing
  is shared until the owner switches it on, per code or with the
  share-by-default setting (off). Every miss is one identical 404, including
  a handle with nothing shared; `noindex` and `no-store`; the views are
  hand-built (`sharedView`, `sharedList` in `worker/data.ts`). A new field on
  a public view needs a T18 check that it carries nothing more.
- **A restore only adds.** It never takes ids, owners, shares, the handle or
  share-by-default from the file. Anything new in the export format must be
  decided for the restore too.
- **The MCP server never reads a session** (`worker/mcp.ts`, T20). It is
  public: Origin refused if foreign, the app's validation, body cap, rate
  limit, nothing stored. A tool that touches an account is phase 2 and needs
  OAuth and its own threat block first. Walkthrough: `docs/mcp/README.md`.
- **The scanner never sends what it sees** (`src/scan.ts`,
  `shared/scan.ts`, T21). Frames are decoded in the tab, the camera stops on
  a result or on close, and a scan never opens anything by itself. Only an
  address the owner bookmarks reaches the server, through `normaliseUrl`.
  Wi-Fi passwords and other scanned text stay on the device.
  `Permissions-Policy: camera=(self)`, and nothing wider.
- **The service worker never caches `/api`** (`navigateFallbackDenylist` and
  no runtime caching). The e2e drive checks the cache.

## Commands

```bash
npm install
cp .dev.vars.example .dev.vars          # once (the session hook does this)
npm run db:local                        # migrations to local D1
npm run build && npm run serve          # Worker + SPA on http://localhost:8787
npm run lint && npm test                # tsc -b; vitest + voice gate
npm run test:security                   # 154 checks, needs the server running
node tests/security/run.mjs https://qr-dev.amhazing.com   # same suite, deployed (DB checks skip)
npm run e2e                             # Playwright drive; screenshots in e2e/shots/
```

Look at the screenshots before landing UI work. Kill the dev server by PID or
with `fuser -k 8787/tcp`, never `pkill -f`; stray `workerd` processes can
keep the port, so check `pgrep -f 'workerd serve'`.

## Secrets (wrangler secret put, never in git)

`BETTER_AUTH_SECRET` (generate with `openssl rand -base64 48`, check it's
non-empty before `secret put`), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
Google sign-in switches on when both Google values are set. Authorised
redirects: `https://qr-dev.amhazing.com/api/auth/callback/google` and
`https://qr.amhazing.com/api/auth/callback/google`. Rotating
`BETTER_AUTH_SECRET` signs everyone out (session cookies are HMAC-signed with
it).

## Migrations

`migrations/` via `npx wrangler d1 migrations apply <db> --remote [--env production]`.
Highest in the repo: **0005** (the number to claim from, not what remote has;
`wrangler d1 migrations list <db> --remote` is the only authority). 0001 was
written from `getAuthTables()` of better-auth 1.7.28 by
`scripts/auth-schema.mjs`: regenerate and diff on any Better Auth upgrade.

## Hot shared files

`worker/auth.ts`, `worker/index.ts`, `worker/mcp.ts`, `worker/routes/`, `tests/security/run.mjs`, `migrations/`,
`package.json`, `docs/changelog.md`. Devlog entries are fragments in
`docs/devlog/`.

## Published prose

README, SECURITY.md and `docs/security/` go through the voice gate
(`tools/voice-check.mjs`, master copy in md-claude `skills/humanize/`, copy
verbatim, never fork), which runs in `npm test`. UI copy: Australian English,
plain, no exclamation marks.

## Gotchas found building it

- **`wrangler dev` rewrites the request's Origin and Host to the route in
  `wrangler.jsonc`** (`qr-dev.amhazing.com`), so the strict Origin check
  answered 403 to every local POST. The `serve` script passes
  `--local-upstream localhost:8787` to stop it. Don't remove it.
- **Better Auth stores dates in D1 as ISO text.** Compare against
  `new Date(...).toISOString()`, never a millisecond number: the demo
  clean-up deleted nothing until T15 caught it.
- **Mantine 9 filled buttons carry no `data-variant`**, so a selector for
  `[data-variant="filled"]` misses them. The dark-mode contrast fix in
  `src/styles.css` matches `:not([data-variant])` too.
- **A modal's reset effect must key on `opened` only.** Keyed on the profile
  data as well, it wiped "Profile saved." the moment the save refreshed it.
- **Locally, Workers Rate Limiting keys on a client-set `cf-connecting-ip`.**
  The suite uses a random address per run for that reason. On the edge the
  header is Cloudflare's and can't be spoofed.
- **On the edge the rate limits are a brake, not a quota.** Counters are per
  Cloudflare location and sync late: 300 writes to one account in a minute
  first hit a 429 at write 171, then 185, at one of two locations. T16
  asserts the exact 61st write locally and only that the limit engages
  remotely. A per-address limit can't be tested from a cloud session at all
  (its egress rotates addresses), so that check runs locally only.
- Workers static-asset `_headers` apply under `wrangler dev`, and still apply
  when the Worker returns `env.ASSETS.fetch()`, so T1 can test the CSP
  locally and on dev.
- **Cloudflare's managed robots.txt is prepended to ours** on the amhazing.com
  zone. Its `User-agent: * / Allow: /` group combines with our dev
  `Disallow: /`, and an Allow wins the tie, so robots.txt alone does not keep
  dev out of search. Dev runs the Worker in front of every asset
  (`run_worker_first: true`) to stamp `X-Robots-Tag: noindex`; production
  keeps assets Worker-free. T17 checks the header, not just robots.txt.
  The managed file also carries `Disallow: /` groups for AI crawlers, so
  T17 reads only the `User-agent: *` rules (`rulesForAllCrawlers`); a
  whole-file search fails a correct production file and passes a broken dev
  one.
- **`fetch` resolves `..` before it sends.** A traversal probe written as
  `/api/share/../../api/me` tested `/api/me`. Encode the slashes (`%2F`) to
  reach the route under test.
- **The asset server rewrites `/@name` to `/%40name` with a 307.** Left
  alone, a shared address changes in the bar and production's noindex rule
  misses it. The Worker serves the app shell itself for `/@*` and `/%40*`
  (both in production's `run_worker_first`), and T18 fetches with
  `redirect: "manual"` so a redirect fails the check.
- **Locally, check production-only behaviour with a second server**:
  `npx wrangler dev --port 8790 --local-upstream localhost:8790 --var
  ENVIRONMENT:production --var APP_URL:http://localhost:8790`, then
  `node tests/security/run.mjs http://localhost:8790`. `APP_URL` must match
  the port or every POST hits the Origin check first.
- **Mantine's Select dropdown races the accordion opening** in the e2e drive.
  Pick an option with the keyboard (ArrowDown, Enter), not a click.
- **A new Worker's first deploy can carry its secrets**:
  `npx wrangler deploy --env production --secrets-file <json>` (a private
  scratch file, deleted after). `wrangler secret put` refuses a Worker that
  doesn't exist yet. The deploy output lists the value as "Environment
  Variable (hidden)"; `wrangler secret list` confirms it is `secret_text`, so
  later deploys keep it.
- **The e2e drive tests the camera with a fake one.** Chromium's
  `--use-fake-device-for-media-stream --use-file-for-fake-video-capture=<y4m>`
  plays a video of a QR code into `getUserMedia`. Launch it with
  `channel: "chromium"`: the default headless shell answers every
  `getUserMedia` with NotSupportedError, fake device or not. `e2e/images.mjs` writes
  that Y4M and the test PNGs from scratch (no fixtures, no ffmpeg). A context
  without the `camera` permission gets the "turned down" path. Headless
  Chromium on Linux has no BarcodeDetector, so the drive exercises jsQR; add
  `?reader=js` to force jsQR on a phone that has the built-in reader.
