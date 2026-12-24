#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "$#" -lt 2 ]; then
  echo "用法：push.sh <编号如 1,3 或 all> <环境如 dev 或 local,dev,prod>" >&2
  exit 2
fi
exec "$DIR/common.sh" push --ids "$1" --envs "$2"
