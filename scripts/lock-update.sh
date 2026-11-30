#!/usr/bin/env bash
# HUMAN ONLY. Re-records the checksums of every `lock` entry. Needs an interactive terminal.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! ( : </dev/tty ) 2>/dev/null; then
  echo "Refusing to run: this script needs a human at an interactive terminal." >&2
  exit 1
fi
printf 'This re-records the lock checksums. Type UPDATE-LOCKS to continue: ' >/dev/tty
read -r answer </dev/tty
[ "$answer" = "UPDATE-LOCKS" ] || { echo "Aborted." >&2; exit 1; }

if command -v sha256sum >/dev/null 2>&1; then SHA=(sha256sum); else SHA=(shasum -a 256); fi
tmp=$(mktemp)
chmod 644 "$tmp"
bash scripts/lock-list.sh lock | while IFS= read -r f; do "${SHA[@]}" "$f"; done > "$tmp"
mv "$tmp" locks/locks.sha256
bash scripts/lock-install.sh --permissions-only
echo "Locks updated: $(wc -l < locks/locks.sha256 | tr -d ' ') files recorded."
