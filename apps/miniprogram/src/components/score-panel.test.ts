import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const PANEL_TS = read('./score-panel/score-panel.ts')
const PANEL_WXML = read('./score-panel/score-panel.wxml')
const BAR_TS = read('./score-bar/score-bar.ts')
const BAR_WXML = read('./score-bar/score-bar.wxml')

/**
 * ⭐ 三个测评维度的分值条颜色只认 assessment token（用户 2026-12-17 定）：
 *   韵律(standard) → assessment.accent、精准(accuracy) → assessment.accuracy、流利(fluency) → assessment.fluency。
 *   ⚠️ 不能再用 inline 的 var(--colors-energy/accent/success) 旧配色。
 */
describe('测评维度分值条颜色 → bg-assessment-*', () => {
  it('⭐ 三个维度分别映射到 assessment 的颜色 key', () => {
    expect(PANEL_TS).toContain("standard: 'accent'")
    // 按参考稿画面色：精准用 #EF7203（assessment.fluency 的色值）、流利用 #21B99B（assessment.accuracy）
    expect(PANEL_TS).toContain("accuracy: 'fluency'")
    expect(PANEL_TS).toContain("fluency: 'accuracy'")
    expect(PANEL_TS).not.toContain('var(--colors-energy)')
    expect(PANEL_TS).not.toContain('rgba(139,92,246')
  })

  it('⭐ score-bar 直接用 bg-assessment-* 工具类（填充 + 同色低透明轨道）', () => {
    for (const cls of ['bg-assessment-accent', 'bg-assessment-accuracy', 'bg-assessment-fluency']) {
      expect(BAR_WXML.split(cls).length - 1).toBeGreaterThanOrEqual(2)
    }
    expect(BAR_WXML).not.toContain('background:{{track}}')
    expect(BAR_WXML).not.toContain('background:{{color}}')
    expect(BAR_WXML).not.toContain('style="background:')
    expect(BAR_TS).toContain('tone: { type: String')
    expect(BAR_TS).not.toContain('color: { type: String')
    expect(BAR_TS).not.toContain('track: { type: String')
    expect(PANEL_WXML).toContain('tone="{{item.tone}}"')
    expect(PANEL_WXML).not.toContain('color="{{item.color}}"')
  })
})
