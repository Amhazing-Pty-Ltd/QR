# Threat model

What QR holds, who might want it, how they could try to get it, and what
stops them. Each threat has an id (T1 to T17) that matches a block of checks
in the security suite, `tests/security/run.mjs`, so every claim here has a
test that fails if the claim stops being true.

Method: list the assets, draw the trust boundaries, then walk each boundary
with STRIDE (spoofing, tampering, repudiation, information disclosure, denial
of service, elevation of privilege). Reviewed 4 December 2026 against commit
on `dev`; review again whenever a route, a table or a third party is added.

## Assets

| Asset | Where it lives | Harm if exposed or changed |
|---|---|---|
| Account: name, email address | D1 `user` | Identifies a person; email is phishing fuel |
| Saved codes: label and URL | D1 `saved_code` | A URL can be private in itself (a document share link, an unlisted video) |
| Profile: display name, default code, colours | D1 `profile` | Low on its own |
| Sessions | D1 `session` (token), browser cookie (token + HMAC signature) | Whoever holds a valid cookie *is* the user |
| `BETTER_AUTH_SECRET`, Google client secret | Worker secrets (never in git) | Forge sessions; impersonate the app to Google |
| The deploy path | GitHub repo, Cloudflare account, Harry's Google, GitHub and Cloudflare logins | Ship any code to everyone: the largest single risk |
| Our domain's reputation | qr.amhazing.com | Used to lend trust to someone else's phishing |

Deliberately **not** held, so they can't leak: passwords or password hashes
(Google sign-in only), Google access, refresh and ID tokens, profile photos,
IP addresses and browser strings of sessions, analytics, and the addresses
people turn into codes without saving them (codes are made in the browser).

## Actors

- **Anonymous visitor**: anyone on the internet, including automated scanners.
- **Signed-in user**: may be curious or hostile towards *other* users' data.
- **Malicious website**: a page a signed-in user visits that tries to act
  through their browser (CSRF, clickjacking, framing).
- **Supply-chain attacker**: a compromised npm package or GitHub Action.
- **Insider or platform**: Cloudflare as processor; anyone holding Harry's
  credentials.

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
| T1 | Script injection, clickjacking, MIME sniffing (T, I) | Strict CSP (`script-src 'self'`, no inline scripts, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`), `nosniff`, HSTS, Permissions-Policy; deny-all CSP and `no-store` on API responses | Suite T1; `public/_headers`; `tests/policy.test.ts` |
| T2 | Library endpoints nobody meant to expose: password sign-up, password reset, update-user, list-sessions (S, E) | Default-deny allowlist in front of Better Auth: five endpoints exist, everything else is 404 | Suite T2 (15 endpoints probed); `AUTH_HTTP_ALLOWLIST` |
| T3 | Reaching data without signing in; forged cookies (S, I) | Session middleware before every data route; signed cookies | Suite T3 |
| T4 | Session theft by script or over plain HTTP (S) | `HttpOnly`, `SameSite=Lax`, `Secure` and the `__Secure-` prefix on HTTPS; seven-day expiry | Suite T4 (Secure checked against the deployed site) |
| T5 | Cross-site request forgery: another site makes the user's browser save, delete or sign out (T) | Exact `Origin` match against `APP_URL` on every non-GET request, plus Better Auth's own origin check, plus SameSite cookies | Suite T5; mutation test: removing the check fails five T5 checks |
| T6 | Malformed or oversized requests crash the Worker or leak internals (D, I) | JSON only (415 otherwise), 16 KB body cap, object bodies only, errors as one plain sentence with no stack | Suite T6 |
| T7 | Stored XSS through a saved URL or label; SQL injection (T, E) | Server-side validation: http(s) only, no credentials in URLs, no control or bidi characters, length caps; React escapes all text, no HTML sinks anywhere; parameterised SQL only | Suite T7; `shared/validate.test.ts`; policy tests forbid `innerHTML`, `eval` and interpolated SQL; e2e proves a hostile label never runs |
| T8 | One user reading or changing another's codes (IDOR), or moving ownership with extra JSON fields (E, I) | User id comes from the session and is in every `WHERE`; unknown and not-yours both answer the same 404; only named fields are read from a body | Suite T8; mutation test: dropping the `user_id` predicate fails three T8 checks |
| T9 | Injection through profile settings; dangling references (T) | Style accepts four known keys of fixed shape; the default code must be the user's own; deleting it clears the default (`ON DELETE SET NULL`) | Suite T9 |
| T10 | Using the app as free storage (D) | 200 codes per user, URL and label length caps | Suite T10 |
| T11 | Data export leaking secrets (I) | Export is built from named fields, never whole rows | Suite T11 |
| T12 | A database leak exposing more than it must (I) | Google tokens, avatar, session IP and browser string are dropped before storage (Better Auth database hooks); OAuth token encryption on as well; session cookies need the Worker secret to forge | Suite T12; policy test on `minimise` |
| T13 | A copied cookie outliving sign-out (S) | Sign-out deletes the session row | Suite T13 |
| T14 | Deleted accounts leaving data behind (I) | One `DELETE` cascades to sessions, sign-in links, profile and codes | Suite T14 (checks every table) |
| T15 | The demo sign-in reaching production, or demo accounts piling up (E, D) | Demo needs `DEMO_LOGINS=1` and a non-production `ENVIRONMENT`; production config has neither (policy test); each demo account is new and isolated, on a `.invalid` domain no real account can have; deleted after 24 hours | Suite T15; `tests/policy.test.ts` |
| T16 | Brute force and floods (D) | Workers Rate Limiting: 10 sign-in starts a minute per address, 60 writes a minute per user | Suite T16 |
| T17 | The dev site being indexed or found (I) | `robots.txt` disallows all and `X-Robots-Tag: noindex` off production; dev host never linked | Suite T17 |

### Abuse cases that controls can only reduce

- **"Quishing" (QR phishing).** Anyone can make a code that points at a
  phishing page; so can every QR generator. What QR does: it encodes the
  address *directly* (no redirect through our domain, no link shortener), so
  our domain never appears in someone else's scam and there is no open
  redirect to abuse; it shows the exact destination under every code; and it
  refuses the `user@host` disguise and invisible bidi characters.
- **Private URLs in saved codes.** A saved share link is a credential for
  someone else's document. We minimise what else we hold, protect the rows as
  above, and say so plainly on the privacy page. End-to-end encrypting saved
  codes (key derived on the device) is a possible later step; see the
  residual risks in [assessment.md](assessment.md).
- **Account takeover upstream.** Someone who controls a user's Google account
  controls their QR account. That is the user's Google security, outside our
  reach; we keep sessions to seven days and make sign-out real.
- **Pre-registration takeover.** Classic attack: register a victim's email
  with a password first, wait for them to sign in with Google, and the
  accounts get linked. Not possible here: there is no public password
  sign-up (T2), account linking is off, and demo accounts use `.invalid`.
