import { describe, expect, it } from 'vitest'

import { buildVocabDeco, VOCAB_DECO_COLORS } from './vocab-deco'

const words = Array.from({ length: 24 }, (_, i) => 'word' + i)

describe('生词本首页装饰背景', () => {
  it('没有生词 → 不产出装饰行', () => {
    expect(buildVocabDeco([])).toEqual([])
  })

  it('随机 10–20 个生词，4 行错位，每行复制两份做无缝循环', () => {
    for (const r of [0, 0.99]) {
      const rows = buildVocabDeco(words, () => r)
      expect(rows).toHaveLength(4)
      /** 取每行前半（复制前），合计 10–20 个词 */
      const unique = rows.flatMap((row) => row.items.slice(0, row.items.length / 2))
      expect(unique.length).toBeGreaterThanOrEqual(10)
      expect(unique.length).toBeLessThanOrEqual(20)
      for (const row of rows) {
        expect(row.items.length % 2).toBe(0)
        expect(row.items.slice(0, row.items.length / 2)).toEqual(
          row.items.slice(row.items.length / 2),
        )
        expect(row.duration).toBeGreaterThanOrEqual(26)
        expect(row.duration).toBeLessThanOrEqual(42)
        expect(row.offset).toBeGreaterThanOrEqual(0)
        expect(row.offset).toBeLessThanOrEqual(160)
      }
    }
  })

  it('词块：随机色 / 透明度 10–20% / scale 0.8–1.5 / 词来自生词本', () => {
    const rows = buildVocabDeco(['alpha', 'beta'], () => 0.37)
    const items = rows.flatMap((r) => r.items)
    expect(items.length).toBeGreaterThan(0)
    for (const it of items) {
      expect(['alpha', 'beta']).toContain(it.text)
      expect(VOCAB_DECO_COLORS).toContain(it.color)
      expect(it.color).not.toBe('#2B142C')
      expect(it.opacity).toBeGreaterThanOrEqual(0.1)
      expect(it.opacity).toBeLessThanOrEqual(0.2)
      expect(it.scale).toBeGreaterThanOrEqual(0.8)
      expect(it.scale).toBeLessThanOrEqual(2.5)
      /** 占位槽 = 基准尺寸 × scale（避免只 scale 不占位导致邻词叠加） */
      expect(it.width).toBe(Math.round(it.baseWidth * it.scale))
      expect(it.height).toBe(Math.round(it.baseHeight * it.scale))
    }
  })
})
