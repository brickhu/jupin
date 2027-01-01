import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  CONFIRM_SCORE_GAP_MS,
  SCORE_BAR_MS,
  SCORE_LEAD_MS,
  SCORE_ROLL_MS,
  WORD_FILL_MS,
  WORD_STAGGER_MS,
  confirmRevealTimeline,
} from './confirm-reveal'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')

describe('confirmRevealTimeline —— confirm 入场时间轴', () => {
  it('⭐ 词动画全部结束后才到分数面板，footer 与分数同一刻出现', () => {
    const t = confirmRevealTimeline(10)
    // 第 10 个词：9×60 开始、240ms 结束 = 780
    expect(t.scoreMs).toBe((10 - 1) * WORD_STAGGER_MS + WORD_FILL_MS + CONFIRM_SCORE_GAP_MS)
    expect(t.scoreMs).toBe(860)
    // footer 与底部分数同一刻淡入：不等分值条（180 + 760）也不等总分滚轮（180 + 900）
    expect(t.footerMs).toBe(t.scoreMs)
    expect(t.footerMs).toBeLessThan(t.scoreMs + SCORE_LEAD_MS + SCORE_BAR_MS)
    expect(t.footerMs).toBeLessThan(t.scoreMs + SCORE_LEAD_MS + SCORE_ROLL_MS)
  })

  it('一个词与零个词也给出合法、不倒退的时间轴', () => {
    expect(confirmRevealTimeline(1)).toEqual({ scoreMs: 320, footerMs: 320 })
    expect(confirmRevealTimeline(0)).toEqual({ scoreMs: 80, footerMs: 80 })
    // 词越多，后面越晚；同输入稳定
    expect(confirmRevealTimeline(4).scoreMs).toBeGreaterThan(confirmRevealTimeline(3).scoreMs)
    expect(confirmRevealTimeline(5)).toEqual(confirmRevealTimeline(5))
    // 非法输入按 0 处理，不能变成 NaN 传给 animation-delay
    expect(confirmRevealTimeline(Number.NaN)).toEqual(confirmRevealTimeline(0))
  })

  it('⭐ 时长常量与实现同源：词动画 60/240、分数同拍 180、总分滚 900', () => {
    const sentenceItem = read('../components/sentence-item/sentence-item.wxml')
    const uno = read('../../uno.config.mjs')
    const panel = read('../components/score-panel/score-panel.ts')
    const panelWxml = read('../components/score-panel/score-panel.wxml')
    expect(sentenceItem).toContain(`transition-delay:0ms,{{reveal ? index * ${WORD_STAGGER_MS} : 0}}ms`)
    expect(sentenceItem).toContain(`transition-duration:260ms,${WORD_FILL_MS}ms`)
    expect(sentenceItem).not.toContain('animation-delay')
    expect(uno).not.toContain('word-fill')
    // 分值条：挂载后 60ms 写 width 的定时 + 120ms delay = 180ms；总分：90ms 定时 + 90ms delay = 180ms
    expect(panel).toContain('const BAR_LEAD_MS = 120')
    expect(panelWxml).toContain('delay="{{item.delay + revealDelay}}"')
    expect(panelWxml).toContain('revealDelay + 90')
    expect(SCORE_LEAD_MS).toBe(120 + 60)
    expect(SCORE_LEAD_MS).toBe(90 + 90)
  })
})
