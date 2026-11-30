#!/usr/bin/env bash
# Prints every file covered by the manifest, one per line.
# Usage: lock-list.sh [lock]   (no argument = lock + guard entries)
set -euo pipefail
cd "$(dirname "$0")/.."
MODES="${1:-lock|guard}"
grep -Ev '^[[:space:]]*(#|$)' locks/LOCKED_FILES.txt | while read -r mode path _; do
  [[ "$mode" =~ ^($MODES)$ ]] || continue
  if [ -d "$path" ]; then
    find "$path" -type f ! -name .DS_Store
  elif [ -f "$path" ]; then
    echo "$path"
  else
    echo "lock-list: missing path: $path" >&2
    exit 1
  fi
done | sort -u
