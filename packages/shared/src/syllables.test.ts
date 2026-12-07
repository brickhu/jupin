import { describe, expect, it } from 'vitest'

import { syllablesOfText, syllablesOfWord } from './syllables'

/**
 * ⭐ 音节数是**饼干金额的乘数**（prd §7.6：`得分 × 难度系数 × 音节数`）——
 *    算错不会崩，只会让每个人拿到的钱悄悄不对。所以边界要逐条钉住。
 */

describe('syllablesOfWord —— 元音组 + 词尾不发音的 e', () => {
  it('常见词', () => {
    expect(syllablesOfWord('simplicity')).toBe(4) // sim-plic-i-ty
    expect(syllablesOfWord('sophistication')).toBe(5) // so-phis-ti-ca-tion
    expect(syllablesOfWord('ultimate')).toBe(3) // ul-ti-mate
    expect(syllablesOfWord('is')).toBe(1)
    expect(syllablesOfWord('a')).toBe(1)
  })

  it('⭐ 词尾不发音的 e：make 是 1 拍，不是 2 拍', () => {
    expect(syllablesOfWord('make')).toBe(1)
    expect(syllablesOfWord('the')).toBe(1)
    expect(syllablesOfWord('are')).toBe(1)
    expect(syllablesOfWord('one')).toBe(1)
    expect(syllablesOfWord('free')).toBe(1) // 元音本来就是一组
  })

  it('⚠️ 三个例外不能减：元音 + e / 辅音 + le', () => {
    expect(syllablesOfWord('table')).toBe(2) // ta-ble
    expect(syllablesOfWord('people')).toBe(2) // peo-ple
    expect(syllablesOfWord('science')).toBe(1) // 规则法低估（实际 2），已知偏差
  })

  it('撇号与数字', () => {
    expect(syllablesOfWord("it's")).toBe(1)
    expect(syllablesOfWord("'s")).toBe(0) // 撇号残片不算拍
    expect(syllablesOfWord('2024')).toBe(1) // 数字串取下界
    expect(syllablesOfWord('USA')).toBe(2) // 规则法低估（实际 3），已知偏差
  })

  it('空词 = 0，不抛', () => {
    expect(syllablesOfWord('')).toBe(0)
    expect(syllablesOfWord('...')).toBe(0)
  })
})

describe('syllablesOfText —— 整句', () => {
  it('库里那句 5 词 B1 = 14 拍（与 CMU 词典一致）', () => {
    expect(syllablesOfText('Simplicity is the ultimate sophistication.')).toBe(14)
  })

  it('库里那句 22 词 B1 = 52 拍（规则法比 CMU 的 47 多 5，约 +11%）', () => {
    const text =
      'Innovation is not merely the introduction of novel technology; it requires the willingness ' +
      'to relinquish established practices and to tolerate prolonged uncertainty.'
    expect(syllablesOfText(text)).toBe(52)
  })

  it('标点 / 空格不计；空串 = 0', () => {
    expect(syllablesOfText('')).toBe(0)
    expect(syllablesOfText('   ...   ')).toBe(0)
    expect(syllablesOfText('Hello, world!')).toBe(3)
  })

  it('⭐ 纯函数：同一句永远同一个数（金额必须可复核）', () => {
    const text = 'The only thing we have to fear is fear itself.'
    expect(syllablesOfText(text)).toBe(syllablesOfText(text))
  })
})
