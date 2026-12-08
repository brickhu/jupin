import { describe, expect, it } from 'vitest'

import { normalizeTiming } from './article-timing'

/**
 * ⚠️ 这条测试是为一个真实事故加的：MySQL JSON 列经驱动回来**可能是字符串**，
 * 而 `normalizeTiming` 当时只认真对象 ⇒ 一律 null。本机因为
 * `content/audio/<id>.json` 兜底还在，完全看不出问题；云端没有那份文件，
 * 于是 `audio.timing` 恒为 null（真机逐词高亮只能估算、渐变光不跟拍）。
 */
const sample = {
  items: [
    { startMs: 0, endMs: 400 },
    { startMs: 400, endMs: 900 },
  ],
  frameMs: 100,
  levels: [0.1, 0.6, 0.9],
}

describe('normalizeTiming', () => {
  it('对象形态正常解析（含 levels）', () => {
    const t = normalizeTiming(sample)
    expect(t?.items.length).toBe(2)
    expect(t?.frameMs).toBe(100)
    expect(t?.levels?.length).toBe(3)
  })

  it('⭐ JSON 字符串也要能解析（驱动回来的就是字符串）', () => {
    const t = normalizeTiming(JSON.stringify(sample))
    expect(t?.items.length).toBe(2)
    expect(t?.levels?.length).toBe(3)
  })

  it('坏 JSON / 空 items ⇒ null（不抛）', () => {
    expect(normalizeTiming('{not json')).toBeNull()
    expect(normalizeTiming({ items: [] })).toBeNull()
    expect(normalizeTiming(null)).toBeNull()
  })

  it('⭐ 只有包络、没有逐词时间戳也算有 timing（管理台新增的句子就是这样）', () => {
    const t = normalizeTiming({ items: [], frameMs: 100, levels: [0, 0.4, 1] })
    expect(t).not.toBeNull()
    expect(t?.items).toEqual([])
    expect(t?.levels).toEqual([0, 0.4, 1])
    expect(t?.frameMs).toBe(100)
  })

  it('⭐ **零长度的词要留下**（`endMs === startMs`）：丢掉它会让条数与词数对不上，整句退回等分', () => {
    const t = normalizeTiming({
      items: [
        { startMs: 0, endMs: 160 },
        { startMs: 2000, endMs: 2000 },
        { startMs: 2560, endMs: 2960 },
      ],
    })
    expect(t?.items.length).toBe(3)
    expect(t?.items[1]).toEqual({ startMs: 2000, endMs: 2000 })
  })

  it('非法条目被丢掉；levels 非法就不给（只留 items）', () => {
    const t = normalizeTiming({
      items: [{ startMs: 10, endMs: 5 }, { startMs: 0, endMs: 300 }],
      frameMs: 0,
      levels: [2, -1],
    })
    expect(t?.items.length).toBe(1)
    expect(t?.levels).toBeUndefined()
  })
})
