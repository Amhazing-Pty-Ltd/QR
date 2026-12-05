# QR

Type a web address, get a QR code. Sign in with Google to save the codes you
use often, give each one a label, and pick a default that opens with the app.
It installs as an app on a phone or computer, works offline, and accepts pages
shared to it from the browser.

Live at <https://qr.amhazing.com>. Made by Amhazing Pty Ltd and released as
open source under the GPL-3.0.

## What it does

- Makes a QR code from any http or https address, on your device. Shows the
  exact address under the code so you know what it opens.
- Downloads as PNG (choose the size) or SVG, and copies or shares the image.
- Colours, error-correction level, and the Amhazing bulb in the centre (on by
  default, and you can turn it off), or your own logo, which stays on your
  device. Warns you if the colours might not scan.
- Signed in: save codes with labels, edit or delete them, star one as your
  default, set a display name and a default style and PNG size.
- Share codes at an address you can say out loud: pick a public handle, then
  switch sharing on per code, and it lives at `qr.amhazing.com/@handle/name`.
  `/@handle` lists your shared codes with a filter. Sharing is off unless you
  turn it on, for each code or as a setting for new codes.
- Scan QR codes with the camera or from a photo. Nothing opens until you
  choose: the address shows first, with the part that says who owns it in
  bold, and warnings for the usual tricks (http, letters from another
  alphabet, bare numbers, link shorteners). Wi-Fi codes show the network and
  a copy-password button.
- Bookmark a scanned address and it shows up on every device you sign in on:
  scan on your phone, open it on your computer.
- Filter your saved codes by label or address.
- Download all your data as JSON, restore from that file later, or delete your
  account and everything in it.
- Installable PWA: share a page to it from your phone's share sheet and the
  code is ready.
- An MCP server for Claude Code: `claude mcp add --transport http qr
  https://qr.amhazing.com/mcp`, then ask for a code. How we built, tested and
  secured it, step by step: [docs/mcp/](docs/mcp/README.md).

## Privacy

QR keeps your name and email address (from Google), your display name, your
saved codes, the addresses you bookmark and your colour choices. It does not
keep a password, your Google tokens, your profile photo, your IP address, any
address you only make a code for without saving, or anything the scanner sees
unless you bookmark it. Camera frames never leave your device. There are no analytics and no third-party scripts.
Data is stored in Australia. The full statement is on the
[privacy page](https://qr.amhazing.com/privacy).

## Security

This app doubles as a worked example of how we assess an app that holds
other people's data:

- [How we assess it](docs/security/assessment.md): what "safe" can and can't
  mean, the controls mapped to OWASP ASVS 5.0, the residual risks and the
  release gate.
- [Threat model](docs/security/threat-model.md): assets, attackers, trust
  boundaries and seventeen threats, each with a test.
- `tests/security/run.mjs`: 140 automated attacks on a running copy, run on
  every push.

Found a problem? See [SECURITY.md](SECURITY.md).

## Run it yourself

Needs Node 22 or later.

```bash
npm install
cp .dev.vars.example .dev.vars     # local settings, demo sign-in on
npm run db:local                   # create the local database
npm run build && npm run serve     # http://localhost:8787
```

Locally there's a **Try a demo account** button, so you don't need a Google
client. Each demo sign-in makes a fresh, separate account that is deleted
after 24 hours. To try Google sign-in, add `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` to `.dev.vars` with
`http://localhost:8787/api/auth/callback/google` as an authorised redirect.

## Tests

| Command | What it checks |
|---|---|
| `npm run lint` | Type check of the app, Worker and shared code |
| `npm test` | Unit tests (validation, QR output scans back, config policy) and the prose check |
| `npm run test:security` | The security suite against `npm run serve` |
| `npm run e2e` | A real browser drives the built app, including offline, dark mode, and the scanner through a fake camera |
| `npm run audit:prod` | Known advisories in shipped dependencies |

## How it's built

React 19 and Mantine 9 for the app, a Hono Worker on Cloudflare for `/api`,
Better Auth for Google sign-in, Cloudflare D1 for storage, and
`vite-plugin-pwa` for the service worker. QR codes come from
`qrcode-generator`, which has no dependencies of its own. The scanner uses the
browser's own reader where there is one (Android Chrome) and `jsQR` elsewhere,
loaded only when you open it.

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).
