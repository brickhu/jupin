import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { intervalTextOf, progressCellsOf, progressTextOf } from '../lib/vocab-review-view'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const WXML = read(DIR + 'vocab-review.wxml')
const TS = read(DIR + 'vocab-review.ts')

describe('复习页设计稿的 4 个状态', () => {
  it('练习页页面内边距 = px-6', () => {
    expect(WXML).toContain('class="px-6 pb-[60rpx] min-h-[100vh] box-border flex flex-col"')
  })

  it('选择态 / 对错反馈', () => {
    expect(WXML).toContain('{{copy.vocabQuizPrompt}}')
    expect(WXML).toContain('copy.choiceCorrect')
    expect(WXML).toContain('copy.choiceWrong')
    expect(WXML).toContain('copy.nextOne')
    expect(WXML).toContain('copy.viewResult')
    expect(WXML).toContain('frontSenses')
    expect(WXML).toContain('current.options')
  })

  it('汇总页：每张卡一行 + 完成复习；结算在完成复习时才触发', () => {
    expect(WXML).toContain('resultRows')
    expect(WXML).toContain('完成复习')
    expect(TS).toContain('showResult()')
    expect(TS).toContain('onFinishReview')
    expect(TS).toContain('settleAndFinish()')
    /** 最后一张的 onNext 只到汇总，不直接结算 */
    const onNext = TS.slice(TS.indexOf('onNext()'), TS.indexOf('showResult() {'))
    expect(onNext).toContain('this.showResult()')
    expect(onNext).not.toContain('settleAndFinish')
  })

  it('选择后播正确 / 错误音效（先停题面发音）', () => {
    expect(TS).toContain('playFeedbackSound')
    expect(TS).toContain('playFeedbackSound(correct)')
    expect(TS).toContain('stopAudio()\n    playFeedbackSound')
    expect(existsSync(new URL('../../../assets/correct.wav', import.meta.url))).toBe(true)
    expect(existsSync(new URL('../../../assets/wrong.wav', import.meta.url))).toBe(true)
  })

  it('进度条：已答绿/红，当前格高亮，未答灰', () => {
    expect(progressCellsOf(4, [true, false, null, null], 2, 'answering')).toEqual([
      'success',
      'error',
      'current',
      'pending',
    ])
    expect(progressCellsOf(2, [true, false], 1, 'done')).toEqual(['success', 'error'])
  })

  it('间隔文案至少 1 天；进度不越界', () => {
    expect(intervalTextOf(1)).toBe('1 天后')
    expect(intervalTextOf(16)).toBe('16 天后')
    expect(intervalTextOf(0)).toBe('1 天后')
    expect(progressTextOf(0, 12)).toBe('1 / 12')
    expect(progressTextOf(11, 12)).toBe('12 / 12')
    expect(progressTextOf(4, 0)).toBe('0 / 0')
  })
})
