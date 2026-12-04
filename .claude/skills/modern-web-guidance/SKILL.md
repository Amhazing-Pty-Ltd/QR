---
name: modern-web-guidance
description: |
  Current web-platform best practice for HTML, CSS and client-side JS, vendored from Google Chrome's Modern Web Guidance (209 guides with browser-support data and fallbacks). Read the matching guide BEFORE building or changing web UI: dialogs, drawers, popovers, menus, tabs, forms and validation, autofill, dark mode, layout, container queries, view transitions, scroll-driven animation, typography, images, Core Web Vitals, accessibility, security headers, passkeys, web components. Model training data is full of legacy patterns, so do not write these from memory.
  Not for: Worker/API routes, D1/SQL, wrangler config, CI, build tooling, prose.
---

# Modern Web Guidance (house copy)

Coding agents reach for the patterns that dominate their training data, which
means hand-rolled JavaScript for things HTML and CSS now do natively and
better: a `div` with `role="dialog"` where `<dialog>` gives focus trapping, an
inert page and Escape for free; a scroll listener where a scroll-driven
animation would do. These guides are the correction. They are written by the
Chrome, Edge, Firefox and MDN teams and kept current.

The guides in `guides/` are **verbatim upstream files** (Apache-2.0, see
`LICENSE` and `UPSTREAM.json` for the exact commit). This `SKILL.md` and
`guides/INDEX.md` are ours.

## How to use it

1. **Find the guide.** Grep `guides/INDEX.md` for the UI pattern or platform
   feature in plain words (`drawer`, `dialog`, `validation`, `dark mode`,
   `image priority`). One line per guide: id, title, summary. Split a
   multi-feature task into separate lookups. Leave framework names out.
2. **Read it in full**, plus the broad guide for the discipline when the work
   is substantial (`html`, `css`, `forms`, `accessibility`, `performance`,
   `security`, `color`, `typography`). Lines marked MANDATORY and the
   DO/DON'T lists are the point of the guide.
3. **Apply it, adapted to the stack.** The guides are vanilla HTML/CSS/JS.
   In Astro, component `<script>` blocks are already client-side modules; in
   React, call `showModal()` through a ref and generate ids with `useId()`.
   Keep the modern feature when adapting, and keep the guide's fallback.
4. **Cross-check before finishing.** Re-read the guide's MANDATORY lines
   against what you wrote, then verify the house way: drive the built page
   and look at screenshots. A guide followed from memory is not followed.
5. **Say which guides shaped the change** in the devlog fragment (ids only).
   No topic covered? Carry on without one, and don't force an unrelated guide.

## Never run the upstream CLI

Upstream's own skill tells the agent to run
`npx -y modern-web-guidance@latest search|retrieve|legacy-scan`. We don't:

- It is an unpinned package fetched and executed at task time, which is the
  npm supply-chain exposure our maintenance policy exists to avoid.
- Remote sessions can't run it anyway. The auto-mode classifier refused it
  twice on 20261115, in a compound command and as a single plain one.

So where a guide says `retrieve "<id>"`, read `guides/**/<id>.md` (ids are
unique; the index gives the path). There is no local `legacy-scan`: audit a
codebase by reading its components against the matching guides.

## Browser support policy (house default)

- **Baseline Widely Available**: use freely, no fallback.
- **Baseline Newly Available or Limited**: allowed only as progressive
  enhancement. The page must work without it, the feature is gated
  (`@supports`, feature detection), and the fallback is the guide's
  lightweight one. No polyfill dependencies.
- The site must stay usable with JavaScript off wherever it is today (forms
  POST natively, nav links reachable).
- A project's `CLAUDE.md` may state a different policy, and that wins.

## Where the house rules win

The guides are general advice. These standing decisions override them:

- **Dark mode follows `prefers-color-scheme` with no toggle and no JS**
  (ruling 20260825). Use `dark-mode` for the mechanics and ignore
  `dark-mode-toggle`.
- **Fonts are self-hosted** (`@fontsource/*`). No third-party font CDNs,
  whatever a typography guide's example shows.
- **No new runtime dependencies** for something a guide solves natively, and
  none for a fallback either.
- **Tailwind tokens stay semantic.** Component-level CSS a guide needs goes
  in `global.css` beside the component's comment, not into `dark:` variants.
- **Built-in AI and WebMCP guides are experiments**, not for a production
  site without Harry asking.
- Prose is out of scope here. That is the voice gate's job.

## Refreshing the copy

The master lives in md-claude `skills/modern-web-guidance/`. To update:

```sh
git clone --depth 1 --branch <tag> https://github.com/GoogleChrome/modern-web-guidance <dir>
node tools/modern-web-guidance/refresh.mjs <dir>
```

Review the diff stat, commit, then re-copy the whole folder into each project
that carries it (www-template first). Never edit a guide in place: a
disagreement with upstream goes in "Where the house rules win" above.
