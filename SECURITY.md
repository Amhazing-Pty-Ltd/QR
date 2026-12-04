# Security policy

QR holds people's names, email addresses and saved web addresses, so we take
reports seriously and answer them.

## Reporting a vulnerability

Please report privately through GitHub:
**Security → Report a vulnerability** on this repository
(<https://github.com/Amhazing-Pty-Ltd/QR/security/advisories/new>).

Please don't open a public issue for a security problem. Include what you
found, the steps to reproduce it, and what an attacker could do with it.

## What to expect

- An acknowledgement within five business days (we're in Australia, so
  allow for the time zone).
- A first assessment within ten business days, telling you whether we accept
  the report and roughly when a fix will ship.
- Credit in the advisory when it's published, if you'd like it.

## Scope

In scope: this repository's code and the live site at <https://qr.amhazing.com>.

Out of scope: denial of service, volume testing, social engineering,
physical attacks, issues in Google's or Cloudflare's own services, and
reports from automated scanners without a demonstrated impact.

QR codes pointing at phishing pages are a problem for every QR generator.
We encode addresses directly and never redirect through our domain, so a
report that QR can encode a malicious address is not a vulnerability.

## Testing safely

The whole app runs locally with a demo sign-in (see the README), so please
test against your own copy:

- Don't run scanners or fuzzers against qr.amhazing.com.
- Don't access, change or delete data that isn't yours. If you reach someone
  else's data by accident, stop, don't keep it, and tell us.
- Use accounts you own.

We won't pursue or support legal action against anyone who follows these
rules in good faith while researching and reporting a problem.

## How we check it ourselves

The method, the threat model and the automated tests behind them are in
[docs/security/](docs/security/assessment.md).
