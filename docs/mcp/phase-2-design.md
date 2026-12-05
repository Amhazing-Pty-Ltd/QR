# MCP phase 2: tools on your own account (design, not built)

Phase 1 gave Claude Code a tool that needs no account. Phase 2 lets Claude
act on your QR account: save a code, list your codes, share one. This page
is the design to agree before any code is written. Nothing here is live.

## Decisions (Harry, 20261205)

1. Which tools: list and save first. Sharing comes later.
2. Sharing needs its own scope, granted separately, so Claude can't share
   without asking.
3. How long a grant lasts: access tokens for one hour, refresh tokens for 30
   days, and every grant listed in your profile with a button to revoke it.

Phase 2 is planned for v0.3, after the scanner and bookmarks, and may move
to v0.4 so it doesn't hold the rest of the release up.

## The tools

| Tool | Does | Scope | Annotations |
|---|---|---|---|
| `list_my_codes` | Your saved codes: label, address, whether shared, short name | `codes:read` | read-only |
| `save_code` | Saves a new code to your account (same checks and 200-code limit as the app) | `codes:write` | not read-only, not destructive |
| `share_code` | Turns sharing on or off for one of your codes and returns its public address | `codes:share` | not read-only, open-world |

No delete tool, no profile or handle changes, no restore. Those stay in the
app, where you can see what you're doing. `make_qr_code` stays public and
unchanged.

## How sign-in works

MCP uses OAuth 2.1. When Claude Code first calls a protected tool, the
server answers 401 and points to its metadata. Claude Code then opens a
browser, you sign in with Google as usual, see a consent screen naming the
client and the scopes, and approve. From then on each call carries a bearer
token scoped to your account.

The pieces QR would add:

- Protected resource metadata at `/.well-known/oauth-protected-resource`
  (RFC 9728), naming QR as its own authorisation server.
- Authorisation server metadata at
  `/.well-known/oauth-authorization-server` (RFC 8414).
- Authorise, token and revoke endpoints, with PKCE required and the
  `resource` parameter checked (RFC 8707), so a token minted for QR is
  refused anywhere else and vice versa.
- Client registration. Claude Code registers itself. The current spec
  prefers a client ID metadata document, with dynamic registration (RFC
  7591) as the fallback. We accept only redirect addresses on `localhost`
  or `127.0.0.1` (where Claude Code listens) and `https` addresses.
- A consent screen in the app listing the client's name, the scopes and
  a warning that a registered name is not proof of who made the client.

Candidate library: `@better-auth/oauth-provider`, which sits on the Better
Auth we already run. Check its version against ours and read its threat
notes before choosing it. A hand-built version is the fallback, as it was
for phase 1.

## Threat block T22 (draft)

| Threat | Control | Check |
|---|---|---|
| A malicious client tricks you into a grant | Consent screen shows the client and every scope, and nothing is granted without a click | e2e: consent screen text, no token without approval |
| A token used for another server, or another server's token used here | `resource` bound at issue, audience checked on every call | Suite: token with the wrong audience is 401 |
| Code interception on the redirect | PKCE S256 only, codes single-use and short-lived | Suite: replayed code and missing verifier both fail |
| A redirect to an attacker's address | Redirects must match the registration exactly, and only loopback or `https` are registered | Suite: mismatched redirect refused |
| A token outliving your intent | Short access tokens, revoke in the profile, deleting the account ends every grant | Suite: revoked and deleted-account tokens are 401 |
| A tool reaching another account | Every query scoped by the token's user id, same 404 as not-found | Suite: two accounts, cross-account calls fail |
| Claude publishing something you didn't mean to | `codes:share` is a separate scope and the tool says what it will publish | Suite: share tool refused without the scope |
| Token theft from the database | Store only hashes of tokens and refresh tokens | Suite: no plain token in D1 |
| Abuse | Per-account rate limit on the protected tools, plus the existing per-address one | Suite T16-style check |

Every row gets a mutation proof, as T18 to T21 did. (T21 went to the scanner, which shipped first.)

## What stays the same

The session cookie still never reaches `/mcp`. Protected tools read a bearer
token and nothing else, and a request carrying both is answered from the
token alone. The public `make_qr_code` tool keeps working with no token.

## Order of work, once agreed

1. Threat block T22 in `threat-model.md` and its suite block, failing.
2. Metadata and the OAuth endpoints, then the consent screen.
3. `list_my_codes`, proved with Claude Code end to end.
4. `save_code`, then `share_code` if agreed.
5. Grants listed and revocable in the profile, and the privacy page updated.
6. A section in `README.md` here on connecting and revoking.
