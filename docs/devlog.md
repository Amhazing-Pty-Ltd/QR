# Devlog

Narrative history of QR. New entries are fragments in `docs/devlog/` (see its
README); the next release session rolls them into `## Done`.

## Ideas / backlog

- Pin GitHub Actions to commit SHAs instead of version tags (residual risk in
  `docs/security/assessment.md`).
- Run an OWASP ZAP baseline scan against a local copy before the first cut.
- Optional end-to-end encryption of saved codes, key held on the device.
- A log query for suspicious patterns (many 404s on `/api/codes/*`, 403
  Origin refusals) in dash.amhazing.com's monitors.
- Split the JS bundle (561 KB, 173 KB gzip; Vite warns over 500 KB).
- CI deploy to the dev Worker once a least-privilege token exists for it.
- Tighten `style-src` by dropping `'unsafe-inline'` if Mantine allows it.

## Done
