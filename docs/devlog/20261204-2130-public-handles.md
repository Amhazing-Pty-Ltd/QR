- 20261204 @2130 — Sharing reworked to Harry's model (ruling, same day):
  memorable addresses `/@handle/name`, a public handle chosen in the profile,
  sharing off per code until switched on, a "share new codes by default"
  setting (off), and `/@handle` listing the shared codes with a filter. The
  short name is its own field, starting from the label. The random `/s/`
  slugs from earlier in the day never reached production; migration 0004 is
  additive (0003's rows have no name and count as unshared). Shared means
  public and guessable by design, so the threat model now treats it as a
  decision; the controls are opt-in, owner scoping, identical 404s
  (including a handle with nothing shared), reserved handles, a unique index
  for handle races, hand-built views and noindex. Gotcha: the asset server
  307s `/@x` to `/%40x`; the Worker now serves the shell for both. T18
  rewritten (127 checks locally, 20 production-mode), five mutation proofs,
  e2e drive updated with screenshots 10–17. Next: logo upload (on the
  device), then the MCP walkthrough for Claude Code.
