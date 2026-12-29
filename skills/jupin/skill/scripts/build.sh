#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "$#" -lt 1 ]; then
  echo "用法：build.sh <编号如 1,3 或 all> [draft.json]" >&2
  exit 2
fi
pick="$1"
args=(build --pick "$pick")
if [ "$#" -ge 2 ] && [ -n "$2" ]; then
  draft="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
  args+=(--draft "$draft")
fi
exec "$DIR/common.sh" "${args[@]}"
