import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { VOICE_FEEDBACK_KEYS, voiceFeedbackOf, voiceFeedbackSrcOf } from './voice-feedback'

const parts = (standard: number, accuracy: number, fluency: number) => ({ standard, accuracy, fluency })
const keyOf = (p: Parameters<typeof voiceFeedbackOf>[0]) => voiceFeedbackOf(p)?.key ?? null

describe('voiceFeedbackOf —— 确认页反馈：三维分 → 6 类', () => {
  it('⭐ 三项都 ≥90 → excellence（压过「最高维」）', () => {
    expect(keyOf(parts(90, 92, 95))).toBe('excellence')
    expect(keyOf(parts(100, 100, 100))).toBe('excellence')
    // 只要有一项不到 90 就不算「全 ≥90」，回到最高维
    expect(keyOf(parts(89.9, 95, 92))).toBe('very-accurate')
  })

  it('⭐ 最高维：地道 / 精准 / 流利 各对应一句；同分按 地道→精准→流利', () => {
    expect(keyOf(parts(85, 70, 76))).toBe('impressive-accent')
    expect(keyOf(parts(70, 85, 76))).toBe('very-accurate')
    expect(keyOf(parts(70, 76, 85))).toBe('very-fluent')
    expect(keyOf(parts(80, 80, 80))).toBe('impressive-accent')
    expect(keyOf(parts(70, 80, 80))).toBe('very-accurate')
  })

  it('⭐ 全部低于 60 → not-bad；全部低于 40 更优先 → keep-it-up', () => {
    expect(keyOf(parts(59, 40, 20))).toBe('not-bad')
    expect(keyOf(parts(39, 20, 30))).toBe('keep-it-up')
    // 边界：40 不算「低于 40」→ not-bad；60 不算「低于 60」→ 最高维
    expect(keyOf(parts(40, 39, 20))).toBe('not-bad')
    expect(keyOf(parts(60, 59, 20))).toBe('impressive-accent')
    // 低分档压过「最高维」：不能因为地道 50 最高就夸地道
    expect(keyOf(parts(50, 45, 40))).toBe('not-bad')
  })

  it('缺字段 / 非有限数 / 空 parts 返回 null；缺维时不做「全部」判断', () => {
    expect(voiceFeedbackOf(null)).toBeNull()
    expect(voiceFeedbackOf({})).toBeNull()
    expect(keyOf({ standard: Number.NaN, accuracy: 70 })).toBe('very-accurate')
    expect(keyOf({ standard: 95, accuracy: 92 })).toBe('impressive-accent')
    expect(keyOf({ accuracy: 95, fluency: 92 })).toBe('very-accurate')
  })

  it('⭐ 每个类别都带面板的 emoji + 文案（用户给的六句）', () => {
    const copy = (s: number, a: number, f: number) => {
      const v = voiceFeedbackOf(parts(s, a, f))
      return [v?.emoji, v?.text]
    }
    expect(copy(95, 95, 95)).toEqual(['💯', '太惊艳了！'])
    expect(copy(95, 70, 70)).toEqual(['👍', '口音很地道！'])
    expect(copy(70, 70, 95)).toEqual(['👍', '很流利！'])
    expect(copy(70, 95, 70)).toEqual(['👍', '很精准！'])
    expect(copy(55, 50, 45)).toEqual(['👏', '还不错！'])
    expect(copy(35, 30, 39)).toEqual(['💪', '继续加油！'])
  })

  it('key → 包内路径只认 6 个合法值', () => {
    expect(voiceFeedbackSrcOf('excellence')).toBe('/assets/voice-feedback/excellence.mp3')
    expect(voiceFeedbackSrcOf('impressive-accent')).toBe('/assets/voice-feedback/impressive-accent.mp3')
    expect(voiceFeedbackSrcOf('keep-it-up')).toBe('/assets/voice-feedback/keep-it-up.mp3')
    expect(voiceFeedbackSrcOf('newhigh-fluency')).toBe('')
    expect(voiceFeedbackSrcOf('../evil')).toBe('')
    expect(voiceFeedbackSrcOf('')).toBe('')
  })
})

describe('人声资产与 key 一一对应', () => {
  it('⭐ 6 个 key 的 mp3 都在包内，manifest 的 clips 也正好是这 6 个', () => {
    for (const key of VOICE_FEEDBACK_KEYS) {
      const file = fileURLToPath(new URL('../assets/voice-feedback/' + key + '.mp3', import.meta.url))
      expect(existsSync(file), '缺音频：' + key + '.mp3').toBe(true)
    }
    const manifest = JSON.parse(
      readFileSync(fileURLToPath(new URL('../assets/voice-feedback/manifest.json', import.meta.url)), 'utf-8'),
    ) as { clips: { key: string }[] }
    expect(manifest.clips.map((c) => c.key).sort()).toEqual([...VOICE_FEEDBACK_KEYS].sort())
  })
})
