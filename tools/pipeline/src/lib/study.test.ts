import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ chatJson: vi.fn() }))

vi.mock('./llm', () => ({ chatJson: mocks.chatJson }))

import {
  MAX_STUDY_TIPS,
  MAX_STUDY_TIPS_CHARS,
  STUDY_SYSTEM,
  generateStudy,
  normalizeStudyTips,
} from './study'

describe('学习建议：每行一条编号文本', () => {
  it('空串 / 缺省都合法；每条建议单独一行，条目内部多余空白归一', () => {
    expect(normalizeStudyTips(undefined)).toEqual({ text: '', errors: [] })
    expect(normalizeStudyTips(null)).toEqual({ text: '', errors: [] })
    expect(normalizeStudyTips('  ')).toEqual({ text: '', errors: [] })
    expect(normalizeStudyTips('1.   foo\n  bar\n2. baz').text).toBe('1. foo bar\n2. baz')
    expect(normalizeStudyTips('1. a 2. b').text).toBe('1. a\n2. b')
  })

  it('最多 5 条、总长不超过 120 字符，编号必须连续且每条非空', () => {
    expect(normalizeStudyTips('1. a 2. b 3. c 4. d 5. e').errors).toEqual([])
    expect(normalizeStudyTips('1. a 2. b 3. c 4. d 5. e 6. f').errors.join('')).toContain('最多 ' + MAX_STUDY_TIPS + ' 条')
    expect(normalizeStudyTips('1. a 3. b').errors.join('')).toContain('连续')
    expect(normalizeStudyTips('1. a 2. ').errors.join('')).toContain('为空')
    expect(normalizeStudyTips('只有一条没有编号').errors.join('')).toContain('编号罗列')
    expect(normalizeStudyTips(['a']).errors.join('')).toContain('必须是字符串')
    expect(normalizeStudyTips('1. ' + '长'.repeat(MAX_STUDY_TIPS_CHARS)).errors.join('')).toContain('最多 ' + MAX_STUDY_TIPS_CHARS + ' 个字符')
  })

  it('提示词明确最多 5 条、可为空、只写有效知识点', () => {
    expect(STUDY_SYSTEM).toContain('最多 ' + MAX_STUDY_TIPS + ' 条')
    expect(STUDY_SYSTEM).toContain('空字符串')
    expect(STUDY_SYSTEM).toContain('不要为了凑数硬写')
    expect(STUDY_SYSTEM).toContain('不要复述朗读标记')
    expect(STUDY_SYSTEM).toContain('每条单独一行')
  })
})

describe('generateStudy：一次调用只返回 reading + tips', () => {
  beforeEach(() => {
    mocks.chatJson.mockReset()
  })

  it('一次模型调用同时生成读法和建议，输出归一为单段编号文本', async () => {
    mocks.chatJson.mockResolvedValue({
      reading: '**Short** and sweet.',
      tips: '1. Short 读清楚。\n2. sweet 的 /t/ 不爆破。',
    })
    const out = await generateStudy('Short and sweet.')
    expect(mocks.chatJson).toHaveBeenCalledTimes(1)
    const messages = mocks.chatJson.mock.calls[0]![0] as Array<{ role: string; content: string }>
    expect(messages[0]!.content).toContain('最多 5 条')
    expect(messages[1]!.content).toBe('原句：Short and sweet.')
    expect(out).toEqual({
      reading: '**Short** and sweet.',
      tips: '1. Short 读清楚。\n2. sweet 的 /t/ 不爆破。',
    })
  })

  it('读法改字或建议超限时带错误反馈重试一次；仍不合规就报错', async () => {
    mocks.chatJson
      .mockResolvedValueOnce({ reading: 'Short and sweet!', tips: '1. ok' })
      .mockResolvedValueOnce({ reading: 'Short and sweet.', tips: '' })
    const out = await generateStudy('Short and sweet.')
    expect(mocks.chatJson).toHaveBeenCalledTimes(2)
    const retryMessages = mocks.chatJson.mock.calls[1]![0] as Array<{ content: string }>
    expect(retryMessages[1]!.content).toContain('没有通过校验')
    expect(out).toEqual({ reading: 'Short and sweet.', tips: '' })

    mocks.chatJson.mockReset()
    mocks.chatJson.mockResolvedValue({ reading: 'Wrong text.', tips: '1. ok' })
    await expect(generateStudy('Short and sweet.')).rejects.toThrow(/两次都没有通过校验/)
    expect(mocks.chatJson).toHaveBeenCalledTimes(2)
  })
})
