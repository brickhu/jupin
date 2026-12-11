#!/usr/bin/env python3
"""CTC 强制对齐：已知文本 + 音频 → 每词起止。

只由 forced-align.ts 调用；输入通过环境变量传，避免命令行转义问题：
  FORCED_ALIGN_MODEL   ONNX 模型路径
  FORCED_ALIGN_AUDIO   音频路径
  FORCED_ALIGN_TEXT    原句
输出 stdout：JSON [{text,start,end}]（秒，相对音频开头）
"""
import json
import os
import sys

import subprocess
import numpy as np

from ctc_forced_aligner import (
    Alignment,
    generate_emissions,
    get_alignments,
    get_spans,
    postprocess_results,
    preprocess_text,
)

model_path = os.environ.get("FORCED_ALIGN_MODEL", "")
audio_path = os.environ.get("FORCED_ALIGN_AUDIO", "")
text = os.environ.get("FORCED_ALIGN_TEXT", "")
if not model_path or not audio_path or not text:
    print("missing FORCED_ALIGN_MODEL / FORCED_ALIGN_AUDIO / FORCED_ALIGN_TEXT", file=sys.stderr)
    sys.exit(2)

alignment = Alignment(model_path)
# 统一解码成 16k 单声道 float32 —— 不依赖 librosa / soundfile
pcm = subprocess.run(
    ["ffmpeg", "-v", "error", "-i", audio_path, "-f", "f32le", "-ac", "1", "-ar", "16000", "pipe:1"],
    check=True,
    stdout=subprocess.PIPE,
).stdout
wav = np.frombuffer(pcm, dtype=np.float32)
emissions, stride = generate_emissions(alignment.model, wav)
tokens, text_starred = preprocess_text(text, romanize=True, language="eng")
segments, scores, blank = get_alignments(emissions, tokens, alignment.tokenizer)
spans = get_spans(tokens, segments, blank)
words = postprocess_results(text_starred, spans, stride, scores)
print(json.dumps(words, ensure_ascii=False))
