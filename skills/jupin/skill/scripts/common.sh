#!/usr/bin/env bash
set -euo pipefail
SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export JUPIN_HOME="$SKILL_DIR"
# 生产资料目录：当前工作区根（git 顶层，回退 cwd）下的 .jupin；避免写工作区外。
if [ -z "${JUPIN_DATA_DIR:-}" ]; then
  JUPIN_WORKSPACE_ROOT="$(git -C "$PWD" rev-parse --show-toplevel 2>/dev/null || pwd)"
  export JUPIN_DATA_DIR="$JUPIN_WORKSPACE_ROOT/.jupin"
fi
export JUPIN_ENV_DIR="$SKILL_DIR/env"
export JUPIN_ASSET_DIR="$SKILL_DIR/scripts/assets"
export JUPIN_READING_PROMPT_FILE="$SKILL_DIR/prompts/reading.md"
export JUPIN_LESSON_PROMPT_FILE="$SKILL_DIR/prompts/lesson.md"
export JUPIN_REVIEW_PROMPT_FILE="$SKILL_DIR/prompts/review.md"
if [ -x "$SKILL_DIR/scripts/runtime/align-venv/bin/python" ]; then
  export FORCED_ALIGN_PYTHON="$SKILL_DIR/scripts/runtime/align-venv/bin/python"
fi
if [ -f "$SKILL_DIR/scripts/runtime/forced-align.onnx" ]; then
  export FORCED_ALIGN_MODEL="$SKILL_DIR/scripts/runtime/forced-align.onnx"
fi
mkdir -p "$JUPIN_DATA_DIR"
exec node "$SKILL_DIR/scripts/engine/jupin.mjs" "$@"
