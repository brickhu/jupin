#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "$#" -lt 1 ]; then
  echo "用法：prepare.sh <输入文本文件> [draft.json]" >&2
  exit 2
fi
input="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
shift
args=(prepare --input "$input")
if [ "$#" -ge 1 ] && [ -n "$1" ]; then
  draft="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
  args+=(--out "$draft")
fi
exec "$DIR/common.sh" "${args[@]}"
