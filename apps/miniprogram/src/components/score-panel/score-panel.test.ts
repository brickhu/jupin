import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const WXML = readFileSync(new URL('./score-panel.wxml', import.meta.url), 'utf-8')
const WXSS = readFileSync(new URL('./score-panel.wxss', import.meta.url), 'utf-8')
const TS = readFileSync(new URL('./score-panel.ts', import.meta.url), 'utf-8')

/**
 * ⭐⭐ 守的是**出分面板的结构**（稿 `588:1791` score-update / `588:1814` score-nonupdate）。
 *
 * ⚠️⚠️ 最容易做错的一条：**五个分项在稿里是「五个色块」（上标签 12px / 下分数 14px）**，
 *    **不是进度条**。进度条是"另一个界面的语言"——而且它逼着用户去比长度，
 *    色块是"一眼扫过五个数"。
 *
 * ⚠️ 这是**静态**检查（读源码文本）。
 */
describe('出分面板的结构（Figma 588:1791 / 588:1814）', () => {
  it('⭐⭐ 五个分项是**色块**，不是进度条', () => {
    expect(WXML.includes('sp-part'), '找不到分项色块').toBe(true)
    // 反向：不许再出现"按百分比撑宽的进度条"
    expect(/width:\{\{item\.pct\}\}%/.test(WXML), '又出现了进度条 ⇒ 稿里是色块').toBe(false)
    expect(WXML.includes('barCls'), '还在用进度条的颜色类').toBe(false)
  })

  it('⭐ 两态共用同一套分项（更新/保留都画五个块）', () => {
    // 分项块只允许出现一次（不在 wx:if 的分支里各写一份）
    const n = (WXML.match(/class="sp-part"/g) ?? []).length
    expect(n, '分项块被写了两份 ⇒ 两态会漂').toBe(1)
  })

  it('⭐ 分数 20px/400 + success 色（稿 #20b99a = 我们的 success）', () => {
    const rule = /\.sp-score\s*\{([^}]*)\}/.exec(WXSS)?.[1] ?? ''
    expect(rule.includes('font-size: 40rpx'), '分数不是稿里的 20px').toBe(true)
    expect(rule.includes('var(--tk-success'), '分数不是 success 色').toBe(true)
    // ⚠️ 两态**都是绿的** —— 稿里"保留"那态不是橙色
    expect(WXSS.includes('text-warn') || TS.includes('text-warn'), '又给"保留"上了橙色（稿里两态都是绿的）').toBe(false)
  })

  it('⭐ 战绩胶囊就是「确认」这一步（稿里没有单独的确认按钮）', () => {
    const at = WXML.indexOf('sp-record')
    const tag = WXML.slice(WXML.lastIndexOf('<view', at), WXML.indexOf('>', at))
    expect(tag.includes('bindtap="onConfirm"'), '战绩胶囊没接确认 ⇒ 出分面板没有结算出口').toBe(true)
  })

  it('⭐ 句子逐词上色，且间距靠 margin（不是"词自带空格"）', () => {
    const m = /<text([^>]*)>\{\{item\.text\}\}<\/text>/.exec(WXML)?.[1] ?? ''
    expect(m, '找不到逐词那一行').not.toBe('')
    expect(/\b(mr-|px-|pr-)/.test(m), '逐词没有 margin ⇒ 真机上会连成一串').toBe(true)
  })

  /**
   * ⭐⭐ 面板的**四句文案**（用户 2026-10-15 给了两张图，逐句对过）：
   *
   * | 状态 | 胶囊 | 下句 |
   * |---|---|---|
   * | 更新 | 「更新战绩: {前高} → {新分}」 | 「超越前高{差值}分，🍪 + N」 |
   * | 保留 | 「**保留最佳战绩: {前高}**」（⚠️ 不写本次分、不给箭头） | 「这次发挥不如之前，继续加油」 |
   *
   * ⚠️ 保留那格**只说前高**是有意的：写出"76.5 → 95.3"等于提醒用户这把退步了，
   *    而这一格要传达的是「你的最佳还在」。
   * ⚠️ 涨了多少**去尾零**（图上写「超越前高5分」，不是「5.0 分」）；饼干 `+` 后有空格。
   */
  it('⭐⭐ 胶囊文案（图上的两句）', () => {
    expect(TS.includes("'更新战绩: '"), '更新的胶囊不是图上的形状').toBe(true)
    expect(TS.includes("'保留最佳战绩: '"), '保留的胶囊不是图上的形状').toBe(true)
    expect(TS.includes("'保留战绩，'"), '旧文案又回来了（那是"从新到前高"的箭头版）').toBe(false)
  })

  it('⭐⭐ 下句文案（图上的两句）+ 差值去尾零', () => {
    expect(TS.includes("'超越前高' + deltaText("), '更新的小字没走去尾零的差值').toBe(true)
    expect(TS.includes("'这次发挥不如之前，继续加油'"), '保留的小字不是图上的话').toBe(true)
    expect(TS.includes("'本次未能超越'"), '旧文案又回来了').toBe(false)
    expect(/Number\.isInteger\(r\) \? String\(r\)/.test(TS), 'deltaText 没去尾零').toBe(true)
  })

  it('⭐⭐ 五维下面要有 AI 锐评那一格（图上画在那儿），且拿不到就不渲染', () => {
    const wxml = readFileSync(new URL('./score-panel.wxml', import.meta.url), 'utf-8')
    expect(wxml.includes('wx:if="{{aiComment}}"'), '锐评没按"没有就不渲染"处理').toBe(true)
    expect(wxml.includes('{{aiComment}}'), '锐评没画出来').toBe(true)
    const flow = readFileSync(new URL('../participate-flow/participate-flow.wxml', import.meta.url), 'utf-8')
    expect(flow.includes('aiComment="{{panelComment}}"'), '流程没把它传进面板').toBe(true)
  })

  /**
   * ⭐⭐ **没拿到饼干时那句「再高 N 分就能攻克」**（prd §7.6 / plan B101）。
   *
   * ⚠️ 它要求服务端的 `cookies.passLine`（攻克线）传进来；差值必须走
   *    shared 的 `pointsToConquer()`（0.1 粒度向上取整），不能在这里自己减。
   * 逻辑本身的断言在 `lib/cookie-note.test.ts`（纯函数），这里只守接线。
   */
  it('⭐⭐ 饼干小字要拿到 passLine，且差额只走 lib/cookie-note（不自己算）', () => {
    expect(TS.includes('cookieNoteOf'), '面板没走 cookie-note 那句').toBe(true)
    expect(TS.includes('passLine'), '面板没声明/使用 passLine').toBe(true)
    expect(TS.includes('cookieSuffix'), '旧的 cookieSuffix 还留着（两处口径会漂）').toBe(false)
    const flow = readFileSync(new URL('../participate-flow/participate-flow.wxml', import.meta.url), 'utf-8')
    expect(flow.includes('passLine="{{panelPassLine}}"'), '流程没把 passLine 传进面板').toBe(true)
  })
})
