import { describe, expect, it } from 'vitest'
import { INSTRUCTION_MAX, instructionProblem, normalizeInstruction } from './instruction'

describe('表达指令（instruction）', () => {
  it('正常的一句原样收下（压掉多余空白）', () => {
    expect(normalizeInstruction('Calm and encouraging, steady pace.')).toBe(
      'Calm and encouraging, steady pace.',
    )
    expect(normalizeInstruction('  Calm   and clear,  slow slightly.  ')).toBe(
      'Calm and clear, slow slightly.',
    )
  })

  it('空 / 非字符串 / 超长 ⇒ null（不补默认值）', () => {
    expect(normalizeInstruction(undefined)).toBeNull()
    expect(normalizeInstruction(null)).toBeNull()
    expect(normalizeInstruction('   ')).toBeNull()
    expect(normalizeInstruction(42)).toBeNull()
    expect(normalizeInstruction('a'.repeat(INSTRUCTION_MAX + 1))).toBeNull()
    expect(normalizeInstruction('a'.repeat(INSTRUCTION_MAX))).toHaveLength(INSTRUCTION_MAX)
  })

  it('不许写口音 / 语种 / 音色 —— 口音是音色的事（prd §8.2）', () => {
    expect(normalizeInstruction('Read with an American accent.')).toBeNull()
    expect(normalizeInstruction('British female voice, calm.')).toBeNull()
    expect(normalizeInstruction('Say it in Mandarin.')).toBeNull()
    expect(normalizeInstruction('Use a warm male voice.')).toBeNull()
  })

  it('不许写人设 / 背景故事 / 表演腔', () => {
    expect(normalizeInstruction('You are a Victorian gentleman reading a poem.')).toBeNull()
    expect(normalizeInstruction('Whisper softly, then laugh.')).toBeNull()
    expect(normalizeInstruction('Act as a Shakespearean actor.')).toBeNull()
  })

  it('合法的"有画面感"仍然收：场景感不是人设', () => {
    expect(normalizeInstruction('Calm and warm, as if sharing a secret with a friend.')).toBe(
      'Calm and warm, as if sharing a secret with a friend.',
    )
    expect(normalizeInstruction("Confident, slight pause after 'future', stress 'invent'.")).toBe(
      "Confident, slight pause after 'future', stress 'invent'.",
    )
  })

  it('instructionsProblem 说清为什么不行（给管理台看）', () => {
    expect(instructionProblem('Calm and clear.')).toBeNull()
    expect(instructionProblem('')).toMatch(/为空/)
    expect(instructionProblem('x'.repeat(INSTRUCTION_MAX + 1))).toMatch(/太长/)
    expect(instructionProblem('with an American accent')).toMatch(/口音/)
  })
})
