import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const PLAYER_WXML = read('./player.wxml')
const PLAYER_TS = read('./player.ts')

/**
 * ⭐ confirm 的入场顺序（用户 2026-12-17 定）：
 *   逐词上色 → 底部分数（三个分值条与总分滚轮同拍）→ footer 的确认按钮。
 *   时间轴在 lib/confirm-reveal.ts 按词数算；这里看守门接线别断。
 */
describe('confirm 入场顺序', () => {
  it('⭐ 分数块用 checkScoreDelayMs 的 animation-delay；score-panel 拿同一个 revealDelay', () => {
    expect(PLAYER_WXML).toContain("'opacity-100 translate-y-0 animate-sl-body-in'")
    expect(PLAYER_WXML).toContain('style="animation-delay:{{checkScoreDelayMs}}ms"')
    expect(PLAYER_WXML).toContain('revealDelay="{{checkScoreDelayMs}}"')
  })

  it('⭐ footer 从 confirm 起就占位（不存在 wx:if 才创建），按 checkFooterDelayMs 淡入；到点前不可点', () => {
    expect(PLAYER_WXML).toContain('wx:elif="{{phase === \'confirm\'}}"')
    expect(PLAYER_WXML).toContain(
      'class="w-full animate-sl-body-in {{checkFooterReady ? \'\' : \'pointer-events-none\'}}"',
    )
    expect(PLAYER_WXML).toContain('style="animation-delay:{{checkFooterDelayMs}}ms"')
    // 占位是真的存在：footer 内容（分隔线 / 对比行 / 确认按钮）仍在 confirm 分支内
    expect(PLAYER_WXML).toContain('bind:press="onConfirm"')
    // 到点前不能点确认（WXML 之外再一道 JS 门）
    expect(PLAYER_TS).toContain('if (this.data.checkBusy || !this.data.checkFooterReady) return')
  })

  it('⭐ 时间轴按词数算并写进 data；footer 到点由计时器解禁；离开 confirm / 卸载要清掉', () => {
    expect(PLAYER_TS).toContain('const timeline = confirmRevealTimeline(check.wordClasses.length)')
    expect(PLAYER_TS).toContain('patch.checkScoreDelayMs = timeline.scoreMs')
    expect(PLAYER_TS).toContain('patch.checkFooterDelayMs = timeline.footerMs')
    expect(PLAYER_TS).toContain('if (firstReveal) this.armConfirmFooterReveal(timeline.footerMs)')
    expect(PLAYER_TS).toContain('const firstReveal = this.data.scratch.confirmRevealKey !== revealKey')
    expect(PLAYER_TS).toContain('patch.checkFooterReady = false')
    expect(PLAYER_TS).toContain('this.setData({ checkFooterReady: true })')
    expect(PLAYER_TS).toContain('this.stopConfirmFooterReveal()')
    // 独立计时器字段 + 清除函数（不是裸 setTimeout 之后没人管）
    expect(PLAYER_TS).toContain('checkFooterTimer: null as ReturnType<typeof setTimeout> | null')
  })
})
