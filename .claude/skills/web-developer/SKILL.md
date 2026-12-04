---
name: web-developer
description: >-
  Coding conventions and operations for Harry's TypeScript web apps — React +
  Mantine + TinyBase offline-first PWAs served by Cloudflare Workers (Hono +
  Better Auth + D1), verified by driving the real built app with Playwright.
  Use for any web-app coding task: features, fixes, refactors, deployment, and
  browser verification.
activation:
  auto: true
  triggers:
    - file_exists: "package.json"
    - file_exists: "wrangler.toml"
---

# Web Developer

Distilled from SpellRR (spellrr.com) and the nx-wordsrr/C-wordsrr line. Read the
project's own CLAUDE.md first — it names the hot files, test accounts, and any
deviations. This skill carries the reusable stack knowledge and workflow.

## Preferred stack

- **Frontend**: React + Mantine, installable offline-first PWA
  (vite-plugin-pwa, `autoUpdate`).
- **Client data**: TinyBase store in IndexedDB, synced to a per-family/per-user
  **Cloudflare Durable Object**.
- **Backend**: Cloudflare Worker — **Hono** router + **Better Auth** + **D1**
  (SQLite). Shared types live in `shared/schema.ts`; mutations/queries
  centralised in one client lib (e.g. `src/lib/<domain>.ts`).
- **Tests**: Vitest for pure logic, co-located `*.test.ts`. UI is verified by
  driving the built app in a real browser (below), not by unit-testing components.
- **TypeScript everywhere**: `npm run lint` = `tsc -b --noEmit`.

## Workflow (per change)

1. Branch per task off `dev` (`feature/<name>`); worktree if parallel sessions.
2. Code the change. Keep register/registry files **additive** (one line per
   feature) so parallel tasks don't conflict.
3. **Verify**: `npm run lint && npm test && npm run build` — then for UI changes
   drive the built app with Playwright (recipe below). Only integrate to `dev`
   once green.
4. Update `docs/devlog.md` (newest-first, `- YYYYMMDD @HHMM — …`) and
   `docs/changelog.md` (`## Unreleased`).
5. Merge to `dev` (staging). The **user** says "ff" to deploy `dev → main` and
   "cut" to release. Never create PRs; never deploy or bump versions yourself.

**There is one cloud environment: production (`main`).** No `dev.*` site, no
Cloudflare preview deployments — `dev` is a branch, not a deployed environment.
Review is served **on localhost** and looked at there before the user's "ff",
so the local serve in step 3 is the only staging gate that exists. Never tell
the user to "check the dev site" — give them a `http://localhost:<port>` URL.

## Browser verification recipe (Playwright)

No e2e in CI; UI changes are proven by driving the real production bundle:

1. **Build**: `npm run build` (must be clean).
2. **Serve** on a *fresh* port:
   `nohup npx vite preview --port <PORT> --strictPort > /tmp/pv.log 2>&1 &`
   then poll `curl -s -o /dev/null -w "%{http_code}" http://localhost:<PORT>/`.
3. **Drive with Playwright** (global install — import by absolute path if
   needed, e.g. `/opt/node22/lib/node_modules/playwright/index.mjs`).
4. Enter via the app's **demo/no-login path** where one exists; wait for the
   client store to come online before asserting.
5. **Screenshot** key states to a scratch dir and relay them as evidence.
   Report a PASS/FAIL verdict plus what you observed.
6. **Clean up** with `fuser -k <PORT>/tcp` — **never** `pkill -f "vite preview"`
   (it has killed the agent's own shell). Prefer a fresh port each run.

```js
import { chromium } from "playwright"; // or absolute path to global install
const PORT = 4210;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1200, height: 950 }, locale: "en-AU" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", e.message));
await page.goto(`http://localhost:${PORT}`);
// ... drive the flow, screenshot key states ...
await b.close();
```

### Caveats learned the hard way
- **`vite preview` serves static files only — no Worker.** `/api/*` and `/sync`
  fail there. Anything needing auth/D1/the Worker must be tested against
  `wrangler dev` / `wrangler pages dev <outdir>` (there is no dev deploy to fall
  back on), **or by intercepting routes** in Playwright
  (`ctx.route("**/api/...", r => r.fulfill({ json: … }))`).
- Force locale with `newContext({ locale: "en-AU" })` to test region behaviour —
  containers often default to en-US.
- Mantine uppercases badge text via CSS (`innerText` returns the uppercased
  form) — match case-insensitively. `getByPlaceholder` is substring +
  case-insensitive; use `{ exact: true }` to disambiguate.
- Large lazy-loaded data (dictionary shards etc.) takes seconds on first load —
  wait before asserting.

## Cloudflare patterns

- **D1 migrations are NOT auto-applied.** After adding one, the user runs
  `wrangler d1 migrations apply <db> --remote [--env production]`. Two parallel
  tasks will both grab the next migration number — claim it, or name by feature
  and renumber at merge. Track "last applied" in the project CLAUDE.md.
- Secrets via `wrangler secret put` only — never in wrangler.toml or git.
- Deploys: Cloudflare Workers Builds auto-deploys on push to `main` → prod,
  and **that is the only environment** — non-production branch builds stay off.
  New sites are a **Worker + static assets** (`wrangler.jsonc` `assets` block,
  `run_worker_first: ["/api/*"]`, bindings in config), NOT a Pages project —
  `functions/` is silently dead on a Worker deployment, and the Workers Builds
  build command must be set explicitly (`wrangler deploy` doesn't build).
  First deploy of any new project/workflow is manual, and `main` must already
  hold a buildable tree before you connect the project to git.
- **Service worker staleness**: `autoUpdate` PWAs can serve an old shell after a
  deploy — hard refresh; version cached artifact filenames to invalidate
  (returning devices re-download only when the name changes).

## Data & content patterns

- **Frozen, append-only IDs** for generated data artifacts (dictionaries,
  content packs): builds must preserve existing id↔item mappings — never
  renumber (IDs are the analytics/research key). Only one task regenerates a
  given artifact.
- Layer **hand-curated overrides last** over machine-built data so they always
  win; keep the override build idempotent.
- Prefer **bundled TS data over a D1/admin CMS** for content that should stay
  offline-first and locally testable (no Worker/migration dependency).
- Feature/app **registers** (one array of entries + a `useEnabled…()` helper,
  CSV setting `absent = all on, "" = all off`) let UI menus and toggles derive
  automatically — adding a feature = one register entry + one component.
- Design a single **entitlement choke-point** (an "advanced functions" register)
  where a future paid plan can swap "all on" for entitlement checks.

## Compliance flags (kid-facing or data-collecting apps)

- Children's-data gates (COPPA / GDPR-K / Australian Privacy Act) must precede
  any real research collection or paid launch.
- Anonymous research telemetry pattern: random per-consenting-user ID held
  only on-device; events keyed to canonical content IDs; identity NEVER stored
  server-side; a server-side kill-switch env var.
- Re-confirm third-party data-source licences (SCOWL/WordNet/Tatoeba/etc.)
  before any paid tier.
