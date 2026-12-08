import { describe, expect, it } from 'vitest'

import { CEFR_LEVELS, LEVEL_RANK, levelAtRank, normalizeLevel, rankOf, sortLevels } from './level'

/**
 * 难度就是**一个 CEFR 标签**（A1..C2）—— 没有"三个判据分"，也没有加权算术。
 * 这些断言钉的是"读旧值"和"排序"两条：模型给什么就存什么，代码只校验。
 */
describe('档位标签（A1..C2）', () => {
  it('六档标签与顺序对得上', () => {
    expect([...CEFR_LEVELS]).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])
    expect(CEFR_LEVELS.map((l) => LEVEL_RANK[l])).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('标签本身认得（大小写不敏感、容忍首尾空白）', () => {
    for (const s of CEFR_LEVELS) expect(normalizeLevel(s)).toBe(s)
    expect(normalizeLevel(' b1 ')).toBe('B1')
    expect(normalizeLevel('c2')).toBe('C2')
  })

  it('旧数据的 0–5 数字映射成标签（只用于读旧库 / 旧 JSON）', () => {
    expect(normalizeLevel(0)).toBe('A1')
    expect(normalizeLevel(5)).toBe('C2')
    expect(normalizeLevel('2')).toBe('B1')
  })

  it('旧 ASCII 三档走显式映射（老内容还在 CDN 上）', () => {
    // ⚠️ 原来那三档是 初级 / 中级 / 高级 ⇒ A2 / B1 / B2（初级不是 A1）
    expect(normalizeLevel('easy')).toBe('A2')
    expect(normalizeLevel('medium')).toBe('B1')
    expect(normalizeLevel('hard')).toBe('B2')
  })

  // ⚠️ 认不出时补默认值 = 让"没评过级"的句子看起来评过级
  it('认不出的一律 null，绝不补默认档位', () => {
    for (const v of [undefined, null, '', 'A0', 'C3', 6, -1, 1.5, '6', '-1', {}, [], '初', true]) {
      expect(normalizeLevel(v)).toBeNull()
    }
  })

  it('序号 ↔ 标签可互相换算（排序/匹配用，不落库）', () => {
    for (const l of CEFR_LEVELS) expect(levelAtRank(rankOf(l)!)).toBe(l)
    expect(levelAtRank(6)).toBeNull()
    expect(rankOf('nope')).toBeNull()
  })

  it('sortLevels 由易到难、去重、丢掉认不出的', () => {
    expect(sortLevels(['C1', 'A1', 'B2', 'A1'])).toEqual(['A1', 'B2', 'C1'])
  })
})
