#!/usr/bin/env bash
# Exit 0 only if every protected file is exactly as locked. Safe to run at any time.
set -uo pipefail
cd "$(dirname "$0")/.."
MANIFEST=locks/LOCKED_FILES.txt
SUMS=locks/locks.sha256
status=0

if command -v sha256sum >/dev/null 2>&1; then SHA=(sha256sum); else SHA=(shasum -a 256); fi

if [ ! -f "$MANIFEST" ] || [ ! -f "$SUMS" ]; then
  echo "LOCK ERROR: $MANIFEST or $SUMS is missing." >&2
  exit 1
fi

# 1. Every recorded file still has its recorded checksum.
if ! out=$("${SHA[@]}" -c "$SUMS" 2>&1); then
  echo "LOCK ERROR: protected files changed or missing:" >&2
  echo "$out" | grep -v ': OK$' | sed 's/^/  /' >&2
  status=1
fi

# 2. No new files have appeared inside locked directories.
while read -r mode path _; do
  [ "$mode" = lock ] && [ -d "$path" ] || continue
  while IFS= read -r f; do
    if ! awk -v f="$f" '{ $1=""; sub(/^ /,""); if ($0==f) found=1 } END { exit !found }' "$SUMS"; then
      echo "LOCK ERROR: unlisted file in locked directory: $f" >&2
      status=1
    fi
  done < <(find "$path" -type f ! -name .DS_Store)
done < <(grep -Ev '^[[:space:]]*(#|$)' "$MANIFEST")

# 3. Frozen directories: existing files may not be modified, renamed or deleted (new files are fine).
if git rev-parse --verify HEAD >/dev/null 2>&1; then
  while read -r mode path _; do
    [ "$mode" = freeze ] || continue
    changed=$(git diff HEAD --name-status --diff-filter=MDR -- "$path" 2>/dev/null)
    if [ -n "$changed" ]; then
      echo "LOCK ERROR: frozen files were changed:" >&2
      echo "$changed" | sed 's/^/  /' >&2
      status=1
    fi
  done < <(grep -Ev '^[[:space:]]*(#|$)' "$MANIFEST")
fi

[ "$status" -eq 0 ] && echo "lock-verify: OK"
exit "$status"
