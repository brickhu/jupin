/**
 * ⭐ **对齐数据 → `articles.timing.items`**（逐词时间戳）。
 *
 * 为什么单独一个文件：这条转换有**两个调用方**，而它有一条必须共用的判据 ——
 *   · `tools/admin/server.ts`：生成标准音之后立刻入库（对齐只在那一刻有）；
 *   · `tools/backfill-timings.ts`：拿盘上 TTS 缓存回填历史句子（不重新合成）。
 *
 * ⚠️ **段数必须与切词一一对应**（`plainWordsOf`，与客户端切词同源）：
 *    对不上就返回 null、**宁可不上报** —— 错位的逐词高亮比"没有时间戳"更糟
 *    （没有时会退回按词数等分，至少不会指错词）。
 */
import { plainWordsOf } from '@jushuo/shared'

import type { AlignmentSegment } from './fishaudio'

export interface TimingItem {
  startMs: number
  endMs: number
}

/**
 * @param alignment TTS 的对齐结果（`Alignment`；只用到 `segments`）
 * @returns 与 `plainWordsOf(text)` 逐项对齐的时间戳；对不上就是 null
 */
export function timingItemsOf(text: string, alignment: { segments: AlignmentSegment[] }): TimingItem[] | null {
  const words = plainWordsOf(text)
  const segments = alignment.segments
  if (words.length === 0 || segments.length !== words.length) return null
  return segments.map((seg) => ({
    startMs: Math.max(0, Math.round(seg.start * 1000)),
    endMs: Math.max(0, Math.round(seg.end * 1000)),
  }))
}
