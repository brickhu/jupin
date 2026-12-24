#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "$#" -lt 1 ]; then
  echo "用法：build.sh <编号如 1,3 或 all> [draft.json]" >&2
  exit 2
fi
pick="$1"
if [ "$#" -ge 2 ] && [ -n "$2" ]; then
  draft="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
else
  draft="$(cd "$DIR/.." && pwd)/workspace/.jupin/draft.json"
fi
exec "$DIR/common.sh" build --draft "$draft" --pick "$pick"
