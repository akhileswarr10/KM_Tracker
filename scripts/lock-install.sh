#!/usr/bin/env bash
# Run once per clone (human). Enables the git hook and makes protected files read-only.
set -euo pipefail
cd "$(dirname "$0")/.."
chmod +x scripts/*.sh .githooks/pre-commit .claude/hooks/block-locked.mjs
if [ "${1:-}" != "--permissions-only" ]; then
  git rev-parse --git-dir >/dev/null 2>&1 || git init
  git config core.hooksPath .githooks
  echo "Git hooks enabled (.githooks)."
fi
bash scripts/lock-list.sh | while IFS= read -r f; do chmod a-w "$f"; done
echo "Protected files are now read-only."
