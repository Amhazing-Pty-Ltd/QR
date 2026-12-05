# How we assess QR's security

QR keeps other people's data: their name and email address from Google, a
profile, and a list of saved web addresses that works like a set of
bookmarks. This document sets out how we decide whether that data is safe and
how we keep checking. It is written so the same method can be reused on the
next app that holds personal data.

The threat model (assets, attackers and the seventeen threats we test for) is
in [threat-model.md](threat-model.md).

## What "safe against cracking" can honestly mean

No test proves an app has no vulnerabilities. What we can do is make five
claims and back each one with evidence that someone else can re-run:

1. **We hold as little as possible**, so a breach exposes little.
2. **We have written down what an attacker would want and how they would try
   to get it**, so the defences are aimed rather than general.
3. **Every defence has a test that fails if the defence stops working**, and
   the tests run on every push.
4. **The tests have been shown to catch real mistakes**: we broke the code on
   purpose and watched them fail.
5. **Independent checks look for what our own tests can't**: static analysis,
   dependency advisories, a human review before each release and, because the
   code is open source, anyone who reads it.

If any of the five is missing, "we think it's secure" is an opinion. With all
five it is a claim with evidence, and it says exactly where the evidence
stops.

## Step 1: shrink the target

The cheapest defence is not holding the data. Choices made for that reason:

| Choice | What it removes |
|---|---|
| Google sign-in only | No passwords or password hashes to steal, no reset emails to intercept |
| Google's tokens dropped before they reach the database | A leak can't be turned into access to anyone's Google account |
| Profile photo, session IP address and browser string dropped | Less to identify or track a person with |
| Codes drawn in the browser | Addresses people only *make* codes for never reach us |
| Your own logo stays on the device | No uploaded images to store, scan or leak. The file is redrawn on a canvas, so EXIF data such as a photo's location is dropped, and only PNG, JPEG and WebP are read (no SVG, which can carry script) |
| Sharing is per code and off until switched on (share-by-default is a setting, also off) | Nothing becomes public by accident. A public handle is the owner's choice, and it shows nothing until they share a code |
| The scanner decodes on the device and only a bookmarked address is sent | No camera frames, photos or scan history reach us. Wi-Fi passwords and other text read from a code stay on the phone. A bookmark holds a label, an address and a date, because carrying an address from the phone to another device is the point of it |
| A restore only adds, and ignores ids, shares and the handle in the file | A crafted file can't reach another account or publish anything |
| No redirect or link shortener | No open redirect, no click tracking, our domain is never inside someone else's code |
| No analytics, no third-party scripts or fonts | No one else's code runs on the page, and no visitor data goes to anyone else |
| Data held in Australia (Cloudflare D1, Oceania) | Plain answer to "where is my data" |
| Delete account removes everything in one step | Old accounts don't accumulate |

What is left to protect: name, email address, display name, saved labels and
addresses, bookmarked addresses, colour preferences, which codes are shared (and under what handle), and live sessions.

## Step 2: model the threats

See [threat-model.md](threat-model.md). The short version: the attacker we
design hardest against is **another signed-in user** trying to read or change
someone else's saved codes, because that is the most likely real attack on a
multi-user app and the most damaging. Next come a **malicious website** acting
through a signed-in user's browser, and **injection** through the one thing
users type in.

## Step 3: a control for each threat, mapped to a standard

We map controls to the OWASP Application Security Verification Standard
(ASVS 5.0) and the OWASP Top 10 (2025) so a reviewer can check coverage
against something other than our own list. Test ids refer to
`tests/security/run.mjs`.

| ASVS 5.0 chapter | What QR does | Top 10:2025 | Tests |
|---|---|---|---|
| V1 Encoding and sanitisation | React escapes all output. No HTML from strings anywhere (a policy test enforces it), and parameterised SQL only | A05 Injection | T7, policy tests |
| V2 Validation and business logic | Server-side validation of every field, a 200-code quota and length caps | A06 Insecure design | T7, T9, T10 |
| V3 Web frontend security | CSP with `script-src 'self'`, no framing, HSTS, `nosniff`, Permissions-Policy, CORP | A02 Security misconfiguration | T1 |
| V4 API and web service | JSON only, size cap, Origin check on every write, no CORS | A01 Broken access control | T5, T6 |
| V6 Authentication | Google only. Library endpoints we don't use answer 404 | A07 Authentication failures | T2 |
| V7 Session management | Signed, HttpOnly, SameSite and Secure cookies, a seven-day expiry and a sign-out that ends the session | A07 | T3, T4, T13 |
| V8 Authorisation | Owner id from the session in every query. Not-yours looks like not-found | A01 | T8, T9 |
| V10 OAuth and OIDC | Minimal scopes, state and PKCE handled by Better Auth, account linking off | A07 | T2 (linking blocked) |
| V11 Cryptography | No home-made crypto. Session cookies are HMAC-signed with a Worker secret, and OAuth token encryption is on | A04 Cryptographic failures | T3 (forged cookie) |
| V13 Configuration | Secrets live only in Worker secrets, a test checks the production config, and no stack trace is ever returned | A02 | policy tests, T6 |
| V14 Data protection | Data minimisation, `no-store` on the API, and the service worker never caches an API response | A04 | T12, e2e |
| V15 Secure coding and architecture | Pinned dependencies, one-week install cooldown, weekly audit, CodeQL | A03 Supply chain failures, A08 Integrity failures | CI |
| V16 Logging and error handling | Errors return one plain sentence, and Worker logs are on | A09 Logging and alerting failures, A10 Exceptional conditions | T6 |

Chapters V5 (file handling), V9 (self-contained tokens) and V17 (WebRTC) don't
apply: QR takes no uploads, issues no JWTs and has no real-time media.

### Two details worth knowing

- **A stolen database is not a set of logins.** Better Auth signs the session
  cookie: the browser holds `token.signature`, where the signature is an HMAC
  made with `BETTER_AUTH_SECRET`. The database holds only the token. Someone
  with a copy of D1 but not the Worker secret can't build a cookie the Worker
  will accept. If the secret itself ever leaks, rotating it signs everyone out.
- **The auth library is behind an allowlist.** Better Auth ships dozens of
  endpoints (password sign-up, reset, change email, list sessions and more).
  Turning a feature off in its options is not the same as the route not
  existing, so the Worker only passes five named routes to it and answers 404
  to the rest. T2 probes fifteen of the others on every run.

## Step 4: prove the tests have teeth

A security test that never fails is decoration. Each important control was
broken on purpose, the suite was run, and the failure was recorded:

| Mutation | Result |
|---|---|
| Dropped `AND user_id = ?` from the single-code lookup | T8 failed three checks (another user's code could be read and changed) |
| Removed the Origin check middleware | T5 failed (cross-site writes, sign-out and deletion got through) |
| Demo account clean-up compared a number with Better Auth's ISO date text | T15 caught it: no old demo account was ever deleted. This was a real bug, found by the test, now fixed |
| Removed the per-account limit on profile writes | T16 failed (no 429 in 300 writes) |
| Added an `id` field to the public view of a shared code | T18 failed: the view must carry exactly what the owner chose |
| Let a code be shared with no handle set | T18 failed twice |
| A handle with nothing shared answered 200 with an empty list | T18 failed five checks: an empty handle must look like no handle |
| Let reserved handles (admin, amhazing) through | T18 failed |
| Restore took the file's handle and share-by-default | T19 failed |
| Restore ignored the 200-code limit | T19 failed (205 codes went in) |
| MCP server: removed the Origin check | T20 failed: another site's page could drive the tool |
| MCP tool: skipped URL validation | T20 failed three checks (a `javascript:` code was drawn) |
| MCP: removed the rate limit | T20 failed (no 429 in 130 calls) |
| Bookmarks: dropped the owner predicate from delete | T21 failed three checks (another account could delete a bookmark) |
| Bookmarks: skipped URL validation | T21 failed (`javascript:` and the other unsafe addresses got through) |
| Bookmarks: doubled the per-account cap | T21 failed (the 501st bookmark went in) |
| Removed the `noindex` header the Worker adds to dev pages | T17 failed. The first version of T17 only read robots.txt and passed on the live dev site while crawlers were in fact allowed (see below) |

The last row is the lesson in miniature. Cloudflare's managed robots.txt
for the amhazing.com zone is placed in front of ours, and its
`User-agent: * / Allow: /` group wins a tie with our `Disallow: /`. The test
looked for our line, found it, and passed. Checking the live site, rather
than trusting the test, showed the gap, and the test now checks the header
that does the work.

The same file then caught the test out the other way. Cloudflare's managed
robots.txt also carries `Disallow: /` groups for AI crawlers, so on the first
production run the check "no `Disallow: /` anywhere" failed on a correct
file. Worse, the dev check "`Disallow: /` somewhere" would have passed even
with our line gone. Both now read only the rules for `User-agent: *`, and the
parser was shown to pass on both live files and fail on copies with our rule
added or removed.

Re-run a mutation after any change to the code it protects. It takes a
minute: make the change, `npm run test:security`, put it back.

## Step 5: layers of verification

| Layer | What it catches | When | Status |
|---|---|---|---|
| Unit tests (`npm test`, 57 tests) | Validation rules, QR output scans back, production config, banned code patterns | Every push (CI) | Running |
| Security suite (`npm run test:security`, 140 checks) | T1 to T20 against a running Worker | Every push (CI), against the dev site after each deploy, and the anonymous checks against production | Running |
| Browser drive (`npm run e2e`) | A hostile label never runs, no CSP violations, the offline cache holds no personal data, and codes on screen scan | Before landing UI work | Running |
| CodeQL (`security-extended`) | Data flow from input to dangerous sinks | Every push to `dev` and `main`, weekly | Running |
| Dependency audit | Known advisories in shipped packages | Weekly, and on every lockfile change | Running |
| Install cooldown | A freshly compromised package version | Every `npm install` (`--before` a week ago, exact pins) | House practice |
| OWASP ZAP baseline scan | Missing headers and common misconfigurations, from outside | Before each release, against a local copy only | Planned |
| Pre-release review sweep | Logic mistakes no tool sees | Before every release (house rule) | Each release |
| Lucky (weekly security routine) | Exposed secrets, header drift, new advisories, lookalike domains | Weekly | QR added to her inventory |
| Open source and a disclosure route | Anything we missed | Always: see [SECURITY.md](../../SECURITY.md) | Live |
| Independent penetration test | A skilled human's view | If QR ever holds more sensitive data or gets significant use | Not yet warranted |

## Residual risks (what we accept, and why)

| Risk | Why it remains | What would change it |
|---|---|---|
| Saved addresses are readable by anyone with database access (us, Cloudflare as processor) | Encrypting them on the device would mean users lose their codes when they lose their key | If users start saving sensitive share links, add device-held keys as an opt-in |
| `style-src 'unsafe-inline'` in the CSP | The component library sets inline styles. Script is still locked to our own files, and no user text is ever rendered as HTML | A CSS-only theme or nonce support |
| Rate limits on the edge are loose | Workers Rate Limiting counts per Cloudflare location and syncs late. Measured against the dev site: 300 writes to one account in a minute were refused from write 171 the first time, at only one of the two locations the requests landed on, and from write 185 the second. A flood from many addresses also gets the sign-in limit from each. That makes the limits a brake on floods, not a quota, and there are no passwords to guess | Abuse showing up in logs, or a quota that must hold exactly (that would need a counter in D1 or a Durable Object) |
| GitHub Actions are pinned to version tags, not commit hashes | The action repositories can't be checked from the session that built this | Pin to SHAs on the next pass through CI |
| No alerting on suspicious patterns | Worker logs are on, but nothing pages anyone | Once there are real users, add a log query to the dashboard's monitors |
| Account security of Harry's Google, GitHub and Cloudflare logins | Whoever holds them can ship any code | Hardware security keys on all three (recommended now) |
| Shared codes are public and guessable | A decision, not a gap (Harry, 20261204): the address is meant to be easy to tell someone, so anyone who knows or guesses it sees the code, and `/@handle` lists them all. The UI says so where you switch sharing on. A code that must stay private should not be shared | Unlisted or token links as a separate option, if anyone needs private sharing |
| Handles can be scraped by guessing | Lookups are limited to 120 a minute per address, and handles with nothing shared look like no handle | Stronger limits if scraping shows in logs |
| Changing a handle breaks every link sent before | Old handles aren't kept, so a freed handle can go to someone else. The profile warns before you change it | Redirects from old handles, if people ask (with the impersonation risk that brings) |
| Two restores at the same moment can pass the 200-code limit by one file's worth | The count is checked, then rows are inserted. The per-account write limit keeps it to a handful of requests | A limit enforced in the database, if storage abuse ever appears |
| QR codes can be used for phishing | True of every QR generator | We encode addresses directly and show the destination, so our domain never lends trust to a scam |

## Release gate

Before Harry says "ff" for a release that touches the Worker, auth or data:

- [ ] `npm run lint && npm test && npm run build` green
- [ ] `npm run test:security` green against a local Worker, run twice
- [ ] `npm run e2e` green, screenshots looked at
- [ ] Security suite green against the dev site: `node tests/security/run.mjs https://qr-dev.amhazing.com`
- [ ] `npm run audit:prod` clean, and CodeQL has no open alerts
- [ ] Any new route has a T-block in the suite, and one mutation proven against it
- [ ] Threat model updated if a route, table or third party was added
- [ ] Production config still has no `DEMO_LOGINS` (policy test)
- [ ] Remote migrations listed and applied before the ff
- [ ] After the ff: headers and the footer build stamp checked on qr.amhazing.com

## Privacy law (not legal advice)

QR is designed as if the Australian Privacy Principles apply in full, whether
or not the small-business exemption covers Amhazing. In practice that means:
collect only what the app needs (APP 3), say plainly what we hold and why on
the privacy page (APP 1 and 5), let people get a copy of their data and
delete it themselves (APP 12 and 13), and keep it secure (APP 11). If personal
data were ever exposed, the Notifiable Data Breaches scheme sets out who must
be told and how fast. The first steps would be to rotate `BETTER_AUTH_SECRET`
(signs everyone out), find what was reached in the Worker logs, and assess
whether serious harm is likely. Get advice before relying on any of this.

## Reusing this method

For the next app that holds personal data: copy this file and the threat
model, change the tables, and keep the five steps in the same order. The order
matters. Shrinking what you hold first makes every later step smaller.
