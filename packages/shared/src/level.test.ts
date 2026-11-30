import { describe, expect, it } from 'vitest'
import {
  DIFFICULTY_WEIGHTS,
  LEVEL_LABEL,
  LEVEL_ORDER,
  difficultyFromScores,
  normalizeLevel,
  normalizeScores,
  weightedScoreOf,
} from './level'

describe('档位（CEFR 六档：0 A1 / 1 A2 / 2 B1 / 3 B2 / 4 C1 / 5 C2）', () => {
  it('六档都认得出来，CEFR 标签与顺序对得上', () => {
    for (const d of LEVEL_ORDER) expect(normalizeLevel(d)).toBe(d)
    expect(LEVEL_ORDER).toEqual([0, 1, 2, 3, 4, 5])
    expect(LEVEL_ORDER.map((d) => LEVEL_LABEL[d])).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])
  })

  it('数字字符串也认 —— JSON 被人手改过之后很容易变成字符串形式的档位', () => {
    expect(normalizeLevel('0')).toBe(0)
    expect(normalizeLevel('5')).toBe(5)
  })

  it('CEFR 字符串也认（大小写不敏感）—— 正文 JSON 可以写 "B1"', () => {
    for (const [s, v] of [['A1', 0], ['a2', 1], ['B1', 2], ['b2', 3], ['C1', 4], ['c2', 5]] as const) {
      expect(normalizeLevel(s)).toBe(v)
    }
  })

  it('旧正文里的 easy/medium/hard 走显式映射（老内容还在 CDN 上）', () => {
    // ⚠️ 原来那三档是 初级 / 中级 / 高级，对应 CEFR 的 A2 / B1 / B2 ——
    //    老内容的「初级」其实是初高中词汇，不是 A1。
    expect(normalizeLevel('easy')).toBe(1)
    expect(normalizeLevel('medium')).toBe(2)
    expect(normalizeLevel('hard')).toBe(3)
  })

  // ⚠️ 刻意钉死：认不出时补一个默认值，会让**没评过级**的句子看起来评过级
  it('认不出的一律 null，绝不补默认档位', () => {
    for (const v of [undefined, null, '', 'A0', 'C3', 6, -1, 1.5, '6', '-1', {}, [], '初', true]) {
      expect(normalizeLevel(v)).toBeNull()
    }
    // ⚠️ 首尾空白**容忍**（手改 JSON 很常见）：' B1 ' 认得出
    expect(normalizeLevel(' B1 ')).toBe(2)
  })
})

/**
 * ⭐ 三个判据分 → 一个档位 —— **这是全项目唯一的算术**。
 *
 * ⚠️⚠️ 下面几个用例不是随便挑的数：它们是**用户给的锚点句**算出来的分。
 *    锚点能不能落位，全看这段公式；所以钉在这里，而不是钉在提示词里
 *    （提示词是「让模型给对分」，公式是「分对了就一定对档」）。
 * ⚠️ 边界一律**左闭右开**：1.5 → A2、2.5 → B1、3.5 → B2、4.5 → C1、5.5 → C2。
 */
describe('判据分 → 档位（词汇×5 + 发音×3 + 长度×2，除 10）', () => {
  it('权重是 [词汇, 发音, 长度] = [5, 3, 2]（改动它 = 全库档位都要重跑）', () => {
    expect(DIFFICULTY_WEIGHTS).toEqual([5, 3, 2])
  })

  it('加权分与档位对得上', () => {
    const cases: Array<[number[], number, number]> = [
      // [词汇, 发音, 长度]          加权分  档位
      [[1, 1, 1], 1.0, 0],   // 全最低 → A1
      [[1, 2, 1], 1.3, 0],   // 「Don't count the days, make the days count.」
      [[2, 1, 2], 1.7, 1],   // 「The best way to predict the future is to invent it.」
      [[3, 2, 3], 2.7, 2],   // 「Although the internet has made it easier…」
      [[2, 4, 2], 2.6, 2],   // FDR 那句 —— **必须是 B1**（用户明确不接受更高）
      [[4, 3, 3], 3.5, 3],   // 「Companies that fail to adapt…」
      [[5, 4, 4], 4.5, 4],   // 「The assumption that human behavior is governed…」
      // ⚠️ 绕口令：词汇 2（A2）+ 发音 5 ⇒ 2.9 —— **必须还是 B1**
      //    （用户 2026-09：高中词汇也到不了 C1）
      [[2, 5, 2], 2.9, 2],
      [[6, 6, 6], 6.0, 5],   // 全满 → C2（上限）
    ]
    for (const [scores, score, level] of cases) {
      expect(weightedScoreOf(scores), JSON.stringify(scores) + ' 的加权分').toBe(score)
      expect(difficultyFromScores(scores), JSON.stringify(scores) + ' 的档位').toBe(level)
    }
  })

  it('切分点是 1.5 / 2.5 / 3.5 / 4.5 / 5.5（等价于「score 四舍五入到整数」）', () => {
    expect(weightedScoreOf([3, 2, 2])).toBe(2.5)
    expect(difficultyFromScores([2, 3, 1])).toBe(1) // 2.3 → A2
    expect(difficultyFromScores([3, 2, 2])).toBe(2) // 2.5 → B1
    expect(difficultyFromScores([3, 3, 3])).toBe(2) // 3.0 → B1
    expect(difficultyFromScores([4, 3, 3])).toBe(3) // 3.5 → B2
    expect(difficultyFromScores([4, 4, 4])).toBe(3) // 4.0 → B2
    expect(difficultyFromScores([5, 4, 4])).toBe(4) // 4.5 → C1
    expect(difficultyFromScores([5, 5, 5])).toBe(4) // 5.0 → C1（C2 要 5.5 以上）
    expect(difficultyFromScores([6, 5, 5])).toBe(5) // 5.5 → C2
  })

  it('三个分必须是 1–6 的整数，认不出就是 null（绝不补齐、绝不夹到边界）', () => {
    for (const v of [
      undefined, null, [], [1, 2], [1, 2, 3, 4], [0, 3, 3], [7, 3, 3], [1.5, 3, 3],
      ['1', '2', 'x'], {}, '333', true,
    ]) {
      expect(normalizeScores(v), JSON.stringify(v) + ' 应当认不出').toBeNull()
      expect(difficultyFromScores(v), JSON.stringify(v) + ' 不应当有档位').toBeNull()
    }
    // ⚠️ 数字字符串认：JSON 被人手改过一轮之后很容易变成字符串
    expect(normalizeScores(['1', '2', '3'])).toEqual([1, 2, 3])
    // ⚠️ 6 是合法分（C2 那一档）
    expect(normalizeScores([6, 6, 6])).toEqual([6, 6, 6])
  })
})
