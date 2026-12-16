import { describe, expect, it } from 'vitest'
import { scoreDigitsOf } from './score-digits'

describe('scoreDigitsOf —— 总分滚轮', () => {
  it('98.9 ⇒ 百位隐藏；十位 9、个位 8、十分位 9', () => {
    expect(scoreDigitsOf('98.9')).toEqual({ hundred: 0, tens: 9, ones: 8, tenths: 9, showHundred: false })
  })

  it('8.2 ⇒ 十位仍显示 0（从 00.0 起滚）', () => {
    expect(scoreDigitsOf('8.2')).toEqual({ hundred: 0, tens: 0, ones: 8, tenths: 2, showHundred: false })
  })

  it('100 ⇒ 多露百位；非常规输入按 0 处理', () => {
    expect(scoreDigitsOf('100')).toEqual({ hundred: 1, tens: 0, ones: 0, tenths: 0, showHundred: true })
    expect(scoreDigitsOf('—')).toEqual({ hundred: 0, tens: 0, ones: 0, tenths: 0, showHundred: false })
  })
})
