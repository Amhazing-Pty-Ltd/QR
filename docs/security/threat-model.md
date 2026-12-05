# Threat model

What QR holds, who might want it, how they could try to get it, and what
stops them. Each threat has an id (T1 to T21) that matches a block of checks
in the security suite, `tests/security/run.mjs`, so every claim here has a
test that fails if the claim stops being true.

Method: list the assets, draw the trust boundaries, then walk each boundary
with STRIDE (spoofing, tampering, repudiation, information disclosure, denial
of service, elevation of privilege). First written 4 December 2026 with the
first release on `dev`. Review it whenever a route, a table or a third party
is added.

## Assets

| Asset | Where it lives | Harm if exposed or changed |
|---|---|---|
| Account: name, email address | D1 `user` | Identifies a person, and an email address is phishing fuel |
| Saved codes: label and URL | D1 `saved_code` | A URL can be private in itself (a document share link, an unlisted video) |
| Profile: display name, default code, colours | D1 `profile` | Low on its own |
| Shared codes | D1 `profile.handle`, `profile.share_by_default`, `code_share` (code, owner, short name, show-name flag) | Public by the owner's choice: anyone can see a shared code's label, address and style at `/@handle/name`, and the list at `/@handle`. The owner's display name only if they opted in. Unshared codes must stay invisible |
| Sessions | D1 `session` (token), browser cookie (token + HMAC signature) | Whoever holds a valid cookie *is* the user |
| `BETTER_AUTH_SECRET`, Google client secret | Worker secrets (never in git) | Forge sessions, or pose as the app to Google |
| The deploy path | GitHub repo, Cloudflare account, Harry's Google, GitHub and Cloudflare logins | Ship any code to everyone: the largest single risk |
| Our domain's reputation | qr.amhazing.com | Used to lend trust to someone else's phishing |

Deliberately **not** held, so they can't leak: passwords or password hashes
(Google sign-in only), Google access, refresh and ID tokens, profile photos,
IP addresses and browser strings of sessions, analytics, and the addresses
people turn into codes without saving them (codes are made in the browser).

## Actors

| Actor | What they might try |
|---|---|
| Anonymous visitor, including automated scanners | Reach data without signing in, find endpoints nobody meant to expose |
| Signed-in user | Read or change *other* users' codes and profiles |
| Malicious website | Act through a signed-in visitor's browser (CSRF, clickjacking, framing) |
| Supply-chain attacker | Ship hostile code inside an npm package or GitHub Action |
| Insider or platform | Cloudflare as processor, or anyone holding Harry's credentials |

## Trust boundaries

```
 Browser (untrusted input)            Cloudflare edge                     Cloudflare D1 (Oceania)
 ┌───────────────────────┐   HTTPS    ┌──────────────────────────────┐    ┌──────────────────────┐
 │ PWA: React, QR drawn   │ ─────────▶ │ Static assets + _headers CSP  │    │ user, session,        │
 │ on-device, service     │            │ Worker /api/*:                │──▶ │ account, verification,│
 │ worker (no API cache)  │ ◀───────── │  origin check → auth allowlist│    │ saved_code, profile   │
 └───────────────────────┘            │  → session → per-user SQL     │    └──────────────────────┘
            │                          └──────────────────────────────┘
            │ OAuth redirect (openid email profile only)    │
            ▼                                                ▼
     accounts.google.com  ◀──── code exchange ─────── Worker (client secret)
```

Every arrow into the Worker is untrusted. The Worker is the only thing that
talks to D1, and it decides who the user is from the signed session cookie
alone, never from anything else in the request.

## Threats and controls

| Id | Threat (STRIDE) | Control | Evidence |
|---|---|---|---|
| T1 | Script injection, clickjacking, MIME sniffing (T, I) | Strict CSP (`script-src 'self'`, no inline scripts, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`), `nosniff`, HSTS and Permissions-Policy. API responses get a deny-all CSP and `no-store` | Suite T1, `public/_headers`, `tests/policy.test.ts` |
| T2 | Library endpoints nobody meant to expose: password sign-up, password reset, update-user, list-sessions (S, E) | Default-deny allowlist in front of Better Auth: five endpoints exist, everything else is 404 | Suite T2 (15 endpoints probed), `AUTH_HTTP_ALLOWLIST` |
| T3 | Reaching data without signing in, or with a forged cookie (S, I) | Session middleware before every data route, and signed cookies | Suite T3 |
| T4 | Session theft by script or over plain HTTP (S) | `HttpOnly`, `SameSite=Lax`, and on HTTPS `Secure` with the `__Secure-` prefix. Sessions expire after seven days | Suite T4 (Secure checked against the deployed site) |
| T5 | Cross-site request forgery: another site makes the user's browser save, delete or sign out (T) | Exact `Origin` match against `APP_URL` on every non-GET request, plus Better Auth's own origin check, plus SameSite cookies | Suite T5. Mutation test: with the check removed, T5 fails |
| T6 | Malformed or oversized requests crash the Worker or leak internals (D, I) | JSON only (415 otherwise), 16 KB body cap (1 MB for a restore), object bodies only, errors as one plain sentence with no stack | Suite T6 |
| T7 | Stored XSS through a saved URL or label, or SQL injection (T, E) | Server-side validation: http(s) only, no credentials in URLs, no control or bidi characters, length caps. React escapes all text and there are no HTML sinks. SQL is parameterised | Suite T7, `shared/validate.test.ts`. Policy tests forbid `innerHTML`, `eval` and interpolated SQL. The e2e drive proves a hostile label never runs |
| T8 | One user reading or changing another's codes (IDOR), or moving ownership with extra JSON fields (E, I) | User id comes from the session and is in every `WHERE`. Unknown and not-yours both answer the same 404. Only named fields are read from a body | Suite T8. Mutation test: dropping the `user_id` predicate fails three T8 checks |
| T9 | Injection through profile settings, or dangling references (T) | Style accepts five known keys of fixed shape, and PNG size only from 512, 1024 or 2048 (no 100,000-pixel canvas). The default code must be the user's own, and deleting it clears the default (`ON DELETE SET NULL`) | Suite T9 |
| T10 | Using the app as free storage (D) | 200 codes per user, URL and label length caps | Suite T10 |
| T11 | Data export leaking secrets (I) | Export is built from named fields, never whole rows | Suite T11 |
| T12 | A database leak exposing more than it must (I) | Google tokens, avatar, session IP and browser string are dropped before storage by Better Auth database hooks, with OAuth token encryption on as well. Session cookies need the Worker secret to forge | Suite T12, policy test on `minimise` |
| T13 | A copied cookie outliving sign-out (S) | Sign-out deletes the session row | Suite T13 |
| T14 | Deleted accounts leaving data behind (I) | One `DELETE` cascades to sessions, sign-in links, profile and codes | Suite T14 (checks every table) |
| T15 | The demo sign-in reaching production, or demo accounts piling up (E, D) | Demo needs `DEMO_LOGINS=1` and a non-production `ENVIRONMENT`, and the production config has neither. Each demo account is new and isolated, on a `.invalid` domain no real account can have, and is deleted after 24 hours | Suite T15, `tests/policy.test.ts` |
| T16 | Brute force and floods (D) | Workers Rate Limiting: 10 sign-in starts a minute per address, 60 writes a minute per user. Exact locally, a brake rather than a quota on the edge (see the assessment's residual risks) | Suite T16: exact count locally, limit engages against dev |
| T17 | The dev site being indexed or found (I) | Off production the Worker fronts every request and sets `X-Robots-Tag: noindex` on pages and API alike. `robots.txt` asks crawlers to stay out too, but the zone's managed robots.txt is prepended and its `Allow: /` wins the tie, so the header is the control that counts. The dev host is never linked | Suite T17 (mutation-proven) |
| T18 | Shared codes: an unshared code becoming visible, someone else sharing, renaming or stopping your code, taking your handle, a public view carrying more than the owner chose, shared pages indexed, an address outliving its code, handle or account (S, I, E) | **Shared means public, by decision** (Harry, 20261204): the address is meant to be easy to say, so it is guessable, and the control is that nothing is shared until the owner switches it on for that code. Share-by-default is a profile setting, off unless switched on. Handles are unique (a database index, so two claims at once can't both win), lower-case, 3 to 30 characters, with reserved words (admin, amhazing, support and so on) refused. Owner routes are scoped by the session's user id like every other. A handle with nothing shared, an unknown handle, an unshared name and malformed input all answer one identical 404, so choosing a handle reveals nothing. The views are built field by field (handle, name, label, url, style, sharedBy; the list carries name, label and url per code) with no ids, email or timestamps, and the display name only on opt-in. `no-store` and `X-Robots-Tag: noindex` on the API and the `/@` pages in every environment, and the pages answer at the address as typed (no redirect). Stopping, renaming, changing or clearing the handle, and deleting the code or account each take the address down. Public lookups are limited to 120 a minute per address to slow scraping | Suite T18 (anonymous checks against production too). Mutation tests: an extra field in the view, sharing without a handle, a 200 for an empty handle and allowing reserved handles each fail it |
| T19 | Restore from a data download: a crafted file reaching another account, publishing a code, bypassing validation or the quota (T, E, D) | A restore only adds to the caller's own account. Every code goes through the same checks as a typed one. Ids, owners, shares, the handle and share-by-default in the file are ignored, a default code is linked only if it was restored or already the caller's, the 200-code limit holds, the body is capped at 1 MB, and it is a write like any other (Origin check, rate limit) | Suite T19. Mutation tests: with the quota check removed, or the file's handle taken, T19 fails |
| T20 | The MCP server (`POST /mcp`, tool `make_qr_code`): a web page driving it through the user's browser, the tool reaching an account, unsafe codes, abuse of a public endpoint (S, T, E, D) | Never reads the session cookie and stores nothing, so a call can't touch an account even from a signed-in browser. A request carrying a foreign `Origin` is refused (DNS rebinding), and MCP clients send none. Arguments go through the app's URL and style validation, and bad input returns as a tool error. Only `initialize`, `ping`, `tools/list` and `tools/call` exist. One JSON object per request, a 16 KB cap and JSON only. GET and DELETE answer 405. 120 calls a minute per address | Suite T20 (the anonymous checks run against production too). Mutation tests: removing the Origin check, skipping URL validation and removing the rate limit each fail it |
| T21 | The scanner and bookmarks: a hostile code opening something by itself, a look-alike address passing for a real site, the camera reachable from another origin, frames or scan results leaving the device, one user reading or changing another's bookmarks, storage abuse (S, T, I, E, D) | Codes are decoded in the tab (BarcodeDetector or bundled jsQR) and no frame is sent anywhere. The camera runs only while the viewfinder shows and stops on a result or on close. `Permissions-Policy: camera=(self)` keeps it from framed and other-origin pages. A scan never opens anything: the result screen shows the address with the owner's part of the domain in bold and warns about http, other alphabets (xn--), bare numbers, link shorteners and unusual ports. `javascript:`, `data:`, `file:` and the `user@host` disguise are never offered as links, and hidden characters are shown as marks. Only an address the owner bookmarks is sent to us, through the saved-code validation. Bookmarks are scoped by the session's user id, not-yours answers like not-found, the same address is kept once, 500 per account, and they cascade on account deletion. Wi-Fi passwords and other text stay on the device | Suite T21 (and T1, T3, T14 extended), `shared/scan.test.ts`, the e2e drive scans through a fake camera and a photo. Mutation tests: dropping the owner predicate on delete, skipping URL validation and doubling the cap each fail it |

### Abuse cases that controls can only reduce

- **"Quishing" (QR phishing).** Anyone can make a code that points at a
  phishing page, with this or any other QR generator. QR encodes the address
  *directly*, with no redirect through our domain and no link shortener, so
  our domain never appears in someone else's scam and there is no open
  redirect to abuse. It shows the exact destination under every code, and it
  refuses the `user@host` disguise and invisible bidi characters.
- **Scanning a hostile code.** The scanner can't tell a real code from a
  sticker pasted over it. It never opens anything by itself, bolds the part
  of the address that says who owns it, and warns about the usual tricks,
  but a look-alike name in plain Latin letters (`paypa1.com`) still gets
  through to the person's own judgement. That is the same limit the phone's
  own camera app has, with one more chance to look.
- **Shared links used to lend a scam our domain.** A shared page sits on
  qr.amhazing.com, so a phishing code shared through it borrows a little of
  our name. The page never redirects: it shows the address and a plain
  warning that we don't check where codes lead, and the visitor chooses
  whether to open it. Shared pages are not indexed, so they can't be found by
  searching, and handles that would pass for us are reserved. Reports go
  through [SECURITY.md](../../SECURITY.md), and a share can be killed by
  deleting its row.
- **Private URLs in saved codes.** A saved share link is a credential for
  someone else's document. We minimise what else we hold, protect the rows as
  above, and say so plainly on the privacy page. End-to-end encryption of
  saved codes, with the key held on the device, is a possible later step (see
  the residual risks in [assessment.md](assessment.md)).
- **Account takeover upstream.** Someone who controls a user's Google account
  controls their QR account. That's the user's Google security and outside
  our reach. We keep sessions to seven days and make sign-out real.
- **Pre-registration takeover.** The classic attack registers a victim's
  email with a password first, then waits for the victim to sign in with
  Google so the accounts get linked. Not possible here: there is no public
  password sign-up (T2), account linking is off, and demo accounts use
  `.invalid`.
