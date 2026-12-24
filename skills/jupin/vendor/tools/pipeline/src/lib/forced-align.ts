/**
 * ⭐ 强制对齐兜底（Qwen 返回等分 / 缺失时间戳时用）。
 *
 * 模型与 Python 环境是**内容生产机**上的依赖，不进 API 容器：
 *   FORCED_ALIGN_PYTHON  Python 解释器（含 ctc-forced-aligner / torch / onnxruntime）
 *   FORCED_ALIGN_MODEL   ONNX 模型路径（ctc_forced_aligner 的 1.2GB 模型）
 *
 * ⚠️ 配置缺失 / 对齐失败都**抛错**，不静默退回等分。
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { ROOT } from '../../../env.mjs'
import type { AlignmentSegment } from './fishaudio'

const SCRIPT = resolve(process.env.JUPIN_ASSET_DIR || resolve(ROOT, 'assets'), 'forced-align.py')

export interface ForcedAlignment {
  segments: AlignmentSegment[]
  audioDuration: number
}

interface PythonWord {
  text: string
  start: number
  end: number
}

function pythonOf(): string {
  return process.env.FORCED_ALIGN_PYTHON || resolve(ROOT, '.venv-align/bin/python')
}

function modelOf(): string {
  return process.env.FORCED_ALIGN_MODEL || resolve(ROOT, '.tools/forced-align.onnx')
}

export function forcedAlignReady(): boolean {
  return existsSync(pythonOf()) && existsSync(modelOf())
}

export async function forceAlign(audioPath: string, text: string): Promise<ForcedAlignment> {
  const py = pythonOf()
  const model = modelOf()
  if (!existsSync(py)) throw new Error('强制对齐缺少 Python 环境（FORCED_ALIGN_PYTHON=' + py + '）')
  if (!existsSync(model)) throw new Error('强制对齐缺少 ONNX 模型（FORCED_ALIGN_MODEL=' + model + '）')
  if (!existsSync(audioPath)) throw new Error('强制对齐找不到音频：' + audioPath)

  const words = await new Promise<PythonWord[]>((resolvePromise, reject) => {
    execFile(
      py,
      [SCRIPT],
      {
        cwd: ROOT,
        timeout: 240_000,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...process.env,
          FORCED_ALIGN_MODEL: model,
          FORCED_ALIGN_AUDIO: audioPath,
          FORCED_ALIGN_TEXT: text,
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error('强制对齐失败：' + String(stderr || err.message).trim().split('\n').slice(-3).join(' ')))
          return
        }
        try {
          const parsed = JSON.parse(String(stdout).trim()) as PythonWord[]
          if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('没有词')
          resolvePromise(parsed)
        } catch (e) {
          reject(new Error('强制对齐输出不是 JSON：' + (e as Error).message))
        }
      },
    )
  })

  const segments: AlignmentSegment[] = words.map((w) => ({
    text: String(w.text),
    start: Number(w.start),
    end: Number(w.end),
  }))
  const last = segments[segments.length - 1]
  if (!last || !(last.end > 0)) throw new Error('强制对齐时间轴为空')
  return { segments, audioDuration: last.end }
}
