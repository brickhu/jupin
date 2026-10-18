import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const WXML = readFileSync(new URL('./arena.wxml', import.meta.url), 'utf-8')
const TS = readFileSync(new URL('./arena.ts', import.meta.url), 'utf-8')

/**
 * ⭐⭐ 守的是**竞技场页不再展示批语**（prd §7.2b，2026-10-18 收敛）。
 *
 * 批语只有两处：
 *   · 出分面板（`components/score-panel`）—— 这一把的批语；
 *   · 竞技档案页（`pages/participation`）—— 被采纳那把的批语。
 * 本页原来也画一条 `record.bestComment`（与档案页完全同源）—— 同一件事两处，
 * 已删。⚠️ 这条测试是**反向守门**：谁把这块加回来，这里就红。
 */
describe('竞技场页不再展示批语（只在出分面板 + 竞技档案两处）', () => {
  it('⭐⭐ arena.wxml 里没有批语块', () => {
    expect(WXML.includes('remark'), 'arena.wxml 里又出现了 remark').toBe(false)
    expect(WXML.includes('AI 锐评'), 'arena.wxml 里又挂了一块 AI 锐评').toBe(false)
  })

  it('⭐⭐ arena.ts 里没有 remark 数据、也不再取 bestComment', () => {
    expect(TS.includes('remark'), 'arena.ts 里又出现了 remark').toBe(false)
    expect(TS.includes('bestComment'), 'arena.ts 又从参与记录取最佳批语了').toBe(false)
  })
})
