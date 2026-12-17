import { describe, expect, it } from 'vitest'

import {
  VOICE_STYLE_PROMPTS,
  buildSpeechInstruction,
  normalizeEmphasis,
  voiceStyleOf,
} from './voice-delivery'
import { INSTRUCTION_MAX, instructionProblem, normalizeInstruction } from './instruction'
import { TAG_NAMES } from './tags'

const QUOTE =
  "If you don't let people experience the consequences of their actions towards you, you will remain a safe place for their worst behavior"

describe('标准音演绎模板', () => {
  it('12 个共鸣标签都能归到受控风格；没有命中回退 neutral', () => {
    const expected: Record<string, string> = {
      燃: 'energize',
      成长: 'energize',
      自由: 'energize',
      治愈: 'soothe',
      爱: 'soothe',
      孤独: 'soothe',
      通透: 'reflect',
      智慧: 'reflect',
      时间: 'reflect',
      认知: 'explain',
      扎心: 'punch',
      幽默: 'playful',
    }
    expect(Object.keys(expected).sort()).toEqual([...TAG_NAMES].sort())
    for (const tag of TAG_NAMES) expect(voiceStyleOf([tag]), tag).toBe(expected[tag])
    expect(voiceStyleOf(['不是词表标签'])).toBe('neutral')
    expect(voiceStyleOf([])).toBe('neutral')
  })

  it('所有风格底稿本身都是合法 instruction', () => {
    for (const [id, prompt] of Object.entries(VOICE_STYLE_PROMPTS)) {
      expect(instructionProblem(prompt), id).toBeNull()
    }
  })

  it('强调词必须来自正文：逐字取原文大小写，最多两个，去重', () => {
    expect(normalizeEmphasis(QUOTE, ['consequences', 'worst behavior', 'behavior'])).toEqual([
      'consequences',
      'worst behavior',
    ])
    expect(normalizeEmphasis(QUOTE, ['consequences', 'CONSEQUENCES', 'not in quote'])).toEqual([
      'consequences',
    ])
    expect(normalizeEmphasis(QUOTE, ['"worst behavior".'])).toEqual(['worst behavior'])
    expect(normalizeEmphasis('A cat can scatter.', ['cat'])).toEqual(['cat'])
    expect(normalizeEmphasis('A cat can scatter.', ['at'])).toEqual([])
  })

  it('风格决定底稿，LLM 的强调词只追加停顿/重音句；成品合法且 ≤200 字符', () => {
    const instruction = buildSpeechInstruction(QUOTE, ['扎心'], ['consequences', 'worst behavior'])
    expect(instruction.startsWith(VOICE_STYLE_PROMPTS.punch)).toBe(true)
    expect(instruction).toContain('Take a short pause before "consequences" and stress it.')
    expect(instruction).toContain('Pause noticeably before "worst behavior" and put strong emphasis on those words.')
    expect(instructionProblem(instruction)).toBeNull()
    expect(instruction.length).toBeLessThanOrEqual(INSTRUCTION_MAX)
    expect(normalizeInstruction(instruction)).toBe(instruction)
  })

  it('没有强调词 / 假强调词 → 只有风格底稿', () => {
    expect(buildSpeechInstruction(QUOTE, ['治愈'], [])).toBe(VOICE_STYLE_PROMPTS.soothe)
    expect(buildSpeechInstruction(QUOTE, ['治愈'], ['not in quote'])).toBe(VOICE_STYLE_PROMPTS.soothe)
  })

  it('超长或撞禁词的强调词不会让整条 instruction 非法', () => {
    const long = buildSpeechInstruction(QUOTE, ['认知'], ['x'.repeat(80), 'voice'])
    expect(long).toBe(VOICE_STYLE_PROMPTS.explain)
    expect(instructionProblem(long)).toBeNull()
  })

})
