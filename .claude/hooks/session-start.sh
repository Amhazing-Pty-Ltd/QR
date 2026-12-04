#!/bin/bash
# SessionStart hook (Node/TypeScript). Resolves the project from this file's
# location, not $CLAUDE_PROJECT_DIR, which is the PARENT of the clones in a
# multi-repo session (md-claude CLAUDE.md, "multi-repo trap").
# 1. Installs dependencies if missing.
# 2. Creates .dev.vars and applies D1 migrations to the local database.
# 3. If the session branch is behind origin/dev, rebases onto it.

cd "$(dirname "${BASH_SOURCE[0]}")/../.." 2>/dev/null || exit 0

{ [ -d node_modules/vite ] || npm ci --no-audit --no-fund; } >/dev/null 2>&1 || true
[ -f .dev.vars ] || cp .dev.vars.example .dev.vars 2>/dev/null || true
npx wrangler d1 migrations apply qr-amhazing-dev --local >/dev/null 2>&1 || true

br=$(git symbolic-ref --short HEAD 2>/dev/null) || exit 0
case "$br" in dev|main) exit 0;; esac
git diff --quiet && git diff --cached --quiet || exit 0
git fetch origin dev >/dev/null 2>&1 || exit 0
git rev-parse --verify origin/dev >/dev/null 2>&1 || exit 0
if ! git merge-base --is-ancestor origin/dev HEAD 2>/dev/null; then
  if git rebase origin/dev >/dev/null 2>&1; then
    echo "[session-start] Rebased $br onto origin/dev; force-push with --force-with-lease before integrating."
  else
    git rebase --abort >/dev/null 2>&1
    echo "[session-start] $br is behind origin/dev; auto-rebase hit conflicts, rebase manually."
  fi
fi
exit 0
