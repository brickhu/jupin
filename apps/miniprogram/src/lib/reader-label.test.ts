import { describe, expect, it } from 'vitest'

import { readerLabelOf } from './reader-label'

/** 句屏跟读文案（prd §7.1c）：用户 2026-12-27 定的四种口径 */
describe('readerLabelOf —— N人跟读 / 点名关注的人', () => {
  it('没有关注的人跟读：保持 N人跟读', () => {
    expect(readerLabelOf(12, [])).toBe('12人跟读')
    expect(readerLabelOf(12, null)).toBe('12人跟读')
    expect(readerLabelOf(1)).toBe('1人跟读')
  })

  it('确认 0 人跟读 → 暂无人跟读（即使有脏的名字也不点名）', () => {
    expect(readerLabelOf(0, [])).toBe('暂无人跟读')
    expect(readerLabelOf(0)).toBe('暂无人跟读')
    expect(readerLabelOf(0, ['飞'])).toBe('暂无人跟读')
  })

  it('只有飞跟读（全句仅 1 人）→ 飞跟读过', () => {
    expect(readerLabelOf(1, ['飞'])).toBe('飞跟读过')
  })

  it('飞跟读、总共 9 人 → 飞和其他 8 人跟读', () => {
    expect(readerLabelOf(9, ['飞'])).toBe('飞和其他 8 人跟读')
  })

  it('飞、云跟读、总共 12 人 → 飞、云和其他 10 人跟读', () => {
    expect(readerLabelOf(12, ['飞', '云'])).toBe('飞、云和其他 10 人跟读')
  })

  it('最多点名两位：多了切掉；同名去重；空名过滤', () => {
    expect(readerLabelOf(20, ['飞', '云', '星'])).toBe('飞、云和其他 18 人跟读')
    expect(readerLabelOf(20, ['飞', '飞', '云'])).toBe('飞、云和其他 18 人跟读')
    expect(readerLabelOf(20, ['', '  ', '飞'])).toBe('飞和其他 19 人跟读')
    expect(readerLabelOf(20, ['', '  '])).toBe('20人跟读')
  })

  it('脏数据不让「其他」变负数：总人数 1 却给了两个名字，只点名一个', () => {
    expect(readerLabelOf(1, ['飞', '云'])).toBe('飞跟读过')
    expect(readerLabelOf(2, ['飞', '云'])).toBe('飞、云跟读过')
  })

  it('人数未知 → 空文案（不知道就不画；与确认 0 人的「暂无人跟读」分开）', () => {
    expect(readerLabelOf(null, ['飞'])).toBe('')
    expect(readerLabelOf(undefined, ['飞'])).toBe('')
    expect(readerLabelOf(-1, ['飞'])).toBe('')
  })
})
