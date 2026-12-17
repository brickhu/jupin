import { describe, expect, it } from 'vitest'

import { voiceFeedbackKeyOf, voiceFeedbackSrcOf } from './voice-feedback'

const parts = (standard: number, accuracy: number, fluency: number) => ({ standard, accuracy, fluency })

describe('voiceFeedbackKeyOf', () => {
  it('首次 / 刷新最佳取最高维，保留最佳取最低维', () => {
    const p = parts(72, 91, 80)
    expect(voiceFeedbackKeyOf({ firstEver: true, isUpdate: false, parts: p })).toBe('first-accuracy')
    expect(voiceFeedbackKeyOf({ firstEver: false, isUpdate: true, parts: p })).toBe('newhigh-accuracy')
    expect(voiceFeedbackKeyOf({ firstEver: false, isUpdate: false, parts: p })).toBe('keep-standard')
  })

  it('平分按「地道 → 精准 → 流利」固定顺序', () => {
    expect(voiceFeedbackKeyOf({ firstEver: true, isUpdate: false, parts: parts(88, 88, 88) })).toBe('first-standard')
    expect(voiceFeedbackKeyOf({ firstEver: false, isUpdate: false, parts: parts(88, 88, 88) })).toBe('keep-standard')
    expect(voiceFeedbackKeyOf({ firstEver: false, isUpdate: true, parts: parts(88, 88, 88) })).toBe('newhigh-standard')
  })

  it('首次优先于比较，不使用 previousBest 的其它字段', () => {
    expect(voiceFeedbackKeyOf({ firstEver: true, isUpdate: true, parts: parts(1, 2, 3) })).toBe('first-fluency')
  })

  it('缺字段 / 非有限数 / 空 parts 返回 null，不伪造一条语音', () => {
    expect(voiceFeedbackKeyOf({ firstEver: false, isUpdate: false, parts: null })).toBeNull()
    expect(voiceFeedbackKeyOf({ firstEver: false, isUpdate: false, parts: {} })).toBeNull()
    expect(voiceFeedbackKeyOf({ firstEver: true, isUpdate: false, parts: { standard: NaN, accuracy: 70 } })).toBe('first-accuracy')
  })

  it('key → 包内路径只认 9 个合法值', () => {
    expect(voiceFeedbackSrcOf('newhigh-fluency')).toBe('/assets/voice-feedback/newhigh-fluency.mp3')
    expect(voiceFeedbackSrcOf('keep-accuracy')).toBe('/assets/voice-feedback/keep-accuracy.mp3')
    expect(voiceFeedbackSrcOf('../evil')).toBe('')
    expect(voiceFeedbackSrcOf('')).toBe('')
  })
})
