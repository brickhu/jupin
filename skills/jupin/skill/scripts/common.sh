#!/usr/bin/env bash
set -euo pipefail
SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export JUPIN_HOME="$SKILL_DIR/workspace"
export JUPIN_ENV_DIR="$SKILL_DIR/env"
export JUPIN_ASSET_DIR="$SKILL_DIR/scripts/assets"
export JUPIN_TIPS_PROMPT_FILE="$SKILL_DIR/prompts/tips.md"
if [ -x "$SKILL_DIR/scripts/runtime/align-venv/bin/python" ]; then
  export FORCED_ALIGN_PYTHON="$SKILL_DIR/scripts/runtime/align-venv/bin/python"
fi
if [ -f "$SKILL_DIR/scripts/runtime/forced-align.onnx" ]; then
  export FORCED_ALIGN_MODEL="$SKILL_DIR/scripts/runtime/forced-align.onnx"
fi
mkdir -p "$JUPIN_HOME"
exec node "$SKILL_DIR/scripts/engine/jupin.mjs" "$@"
