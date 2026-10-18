import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const WXML = readFileSync(new URL('./arena-card.wxml', import.meta.url), 'utf-8')
const WXSS = readFileSync(new URL('./arena-card.wxss', import.meta.url), 'utf-8')
const TS = readFileSync(new URL('./arena-card.ts', import.meta.url), 'utf-8')

/**
 * ⭐⭐ 守的是**句子卡的排版**（结构与数值来自 Figma `539:860` 的 `sentence_card`）。
 *
 * ⚠️ 最要命的一条是**词与词之间的空格**：
 *    逐词渲染（为了点词发音）时，如果靠"让每个词自带一个尾随空格"（`w + ' '`）来排，
 *    **小程序渲染 `<text>` 会把结尾的空格吃掉** ⇒ 真机上是一串 `Everythingshouldbemadeas`，
 *    而模拟器/类型/测试**全都看不出来**（只能靠肉眼看设计图对比）。
 *    ⇒ 间距必须由 **margin/padding 类**给（全仓库逐词都这么排，见 score-panel）。
 */
describe('句子卡的排版（Figma 539:860）', () => {
  /** 逐词那一行的属性（⚠️ 不能拿 indexOf('{{item}}') 定位 —— 它先命中 data-w="{{item}}"） */
  const wordTag = /<text([^>]*)>\{\{item\}\}<\/text>/.exec(WXML)?.[1] ?? ''

  it('⭐⭐ 逐词靠 margin 排，不靠"词自带空格"', () => {
    expect(wordTag, '找不到逐词的 text 行').not.toBe('')
    expect(
      /\b(mr-|px-|pr-)/.test(wordTag),
      '逐词那一行没有 margin/padding 类 ⇒ 词会连成一串（尾随空格会被渲染器吃掉）',
    ).toBe(true)
    // 反向：不许再往词尾拼空格
    expect(
      /w\s*\+\s*' '\s*\)|item\s*\+\s*' '/.test(TS),
      '又出现了"词尾拼空格"的排法 ⇒ 真机上词会连成一串',
    ).toBe(false)
  })

  it('⭐ 卡内四块用 gap 拉开（稿 VERTICAL gap=16 ⇒ 32rpx）', () => {
    const card = WXSS.slice(WXSS.indexOf('.ac-card'), WXSS.indexOf('.ac-lg'))
    expect(card.includes('display: flex')).toBe(true)
    expect(card.includes('gap: 32rpx'), '卡内没有 gap ⇒ 四块的间距靠各写各的 margin，必漂').toBe(true)
  })

  it('⭐ 句子 20px/400（稿），不是加粗的 22px', () => {
    expect(wordTag.includes('text-40rpx'), '句子字号不是 40rpx（稿 20px）').toBe(true)
    expect(wordTag.includes('font-semibold'), '句子被加粗了 —— 稿里是 400（常规）').toBe(false)
  })

  it('⭐ 译文 12px（24rpx）', () => {
    expect(WXML).toContain('text-24rpx leading-[1.5] block ac-faint')
  })

  /**
   * ⭐⭐ 参与区胶囊：**三组贴两边（space-between）且左右各内缩 8**。
   *
   * ⚠️ 这两个数来自稿子的**两处**（外层 `button` 的 pad 左右 0 + 内层 `Frame 13/15` 的 pad 左右 8），
   *    只看外层就会写成 pad 0 ⇒ 两颗圆**顶到胶囊圆角上被切掉**（真机上就是这个样子）。
   */
  it('⭐ 参与区胶囊：space-between + 左右各内缩 8', () => {
    const pill = readFileSync(new URL('../btn-record/btn-record.wxss', import.meta.url), 'utf-8')
    /** ⚠️ 要取**最后一条** `.br-line` —— 第一条是 `.br-fill, .br-line` 的共享规则（那里是 center） */
    const all = [...pill.matchAll(/\.br-line\s*\{([^}]*)\}/g)]
    const rule = (all[all.length - 1]?.[1] as string) ?? ''
    expect(rule, '找不到 .br-line').not.toBe('')
    expect(rule.includes('justify-content: space-between'), '三组没有贴两边').toBe(true)
    expect(rule.includes('padding: 0 16rpx'), '左右没内缩 ⇒ 圆会被胶囊圆角切掉').toBe(true)
  })

  /**
   * ⭐⭐ 守的是**"边框浓度表达读过没有"**（用户 2026-10-15 定）：
   *   默认 **10%**、**参与过 ⇒ 100%**。
   *
   * ⚠️ 三个必须同时在的点（少一个就是"看起来改了、其实没生效"）：
   *   ① wxss 有默认 10% 的 `color-mix`（且**前面有一条降级声明** —— 不认 color-mix 的引擎靠它）；
   *   ② 有 `.ac-card.ac-joined { border-color: currentColor }`（100%）；
   *   ③ wxml 真的按 `entry.joined` 加上那个类 —— 否则 ② 永远不会命中。
   */
  it('⭐⭐ 边框：默认 10%、参与过 100%（三处缺一不可）', () => {
    const card = WXSS.slice(WXSS.indexOf('.ac-card'), WXSS.indexOf('.ac-lg'))
    expect(card.includes('color-mix(in srgb, currentColor 10%, transparent)'), '默认不是 10%').toBe(true)
    /**
     * ⚠️⚠️ 降级声明必须是**紧邻的上一条、同一个属性名**（`border-color`）——
     *    写成 `border` 简写不算：不认 color-mix 的引擎丢掉的是**那一条声明**，
     *    没有同属性降级时那句样式会**静默消失**（一圈边框全没）。
     *    `wxss-color-mix.test.ts` 也会拦（我第一版就是被它拦下的）。
     */
    expect(
      /border-color: rgba\(128, 128, 128, 0\.1\);\s*\n\s*border-color: color-mix/.test(WXSS),
      '降级声明不是"紧邻 + 同属性" ⇒ 老引擎上边框会整个消失',
    ).toBe(true)
    expect(/\n\.ac-card\.ac-joined \{\s*border-color: currentColor;/.test(WXSS), '参与过的满色边框没了').toBe(true)
    expect(WXML.includes("entry.joined ? 'ac-joined' : ''"), 'wxml 没按 joined 加类 ⇒ 满色边框永远不出现').toBe(true)
  })

  it('⚠️ `joined` 必须在 Entry 里声明（wxml 一直在用它，TS 原来不知道）', () => {
    expect(TS.includes('joined?: boolean'), 'Entry 没声明 joined ⇒ 宿主忘了传也不报错').toBe(true)
  })

  /**
   * ⭐⭐ **难度 chip + 今日卡的理由行**（prd §7.1 / plan B100）。
   *
   * - 难度 chip 在**正文上方**，22rpx、currentColor 20% 底 —— **列表 / 详情都有**；
   * - 理由行只在**今日卡**（传了 `entry.reason` 时），画在**参与区下方**；
   *   详情 / 列表不传 ⇒ 不会多出一行。
   */
  it('⭐⭐ 难度 chip 在正文上方、22rpx、currentColor 20% 底（带降级）', () => {
    expect(WXML.includes('ac-diff'), '找不到难度 chip').toBe(true)
    expect(WXML.includes('{{difficultyText}}'), 'chip 没画出来').toBe(true)
    /** chip 必须在正文（逐词 text）之前 */
    const chipAt = WXML.indexOf('ac-diff')
    const wordsAt = WXML.indexOf('wx:for="{{words}}"')
    expect(chipAt).toBeGreaterThan(-1)
    expect(wordsAt).toBeGreaterThan(-1)
    expect(chipAt, '难度 chip 不在正文上方').toBeLessThan(wordsAt)
    const diffRule = /\.ac-diff\s*\{([^}]*)\}/.exec(WXSS)?.[1] ?? ''
    expect(diffRule.includes('font-size: 22rpx'), 'chip 不是 22rpx').toBe(true)
    expect(
      diffRule.includes('background: color-mix(in srgb, currentColor 20%, transparent)'),
      'chip 底色不是 currentColor 20%',
    ).toBe(true)
    /** ⚠️ color-mix 前面必须有同属性降级（wxss-color-mix.test.ts 也会拦） */
    expect(
      /background: rgba\(128, 128, 128, 0\.2\);\s*\n\s*background: color-mix/.test(diffRule),
      'chip 的 color-mix 没有同属性降级 ⇒ 老引擎上整个底色消失',
    ).toBe(true)
    expect(TS.includes('LEVEL_LABEL'), '难度文案没走 shared 的 LEVEL_LABEL').toBe(true)
  })

  it('⭐ 理由行只在今日卡：渲染 entry.reason，且位于参与区下方', () => {
    expect(TS.includes('reason?: string'), 'Entry 没声明 reason').toBe(true)
    expect(WXML.includes('wx:if="{{entry.reason}}"'), '理由行没有"没有就不渲染"的处理').toBe(true)
    const reasonAt = WXML.indexOf('entry.reason')
    const recordAt = WXML.indexOf('btn-record')
    expect(reasonAt).toBeGreaterThan(-1)
    expect(recordAt).toBeGreaterThan(-1)
    expect(reasonAt, '理由行应在参与区下方').toBeGreaterThan(recordAt)
  })

  /**
   * ⭐⭐ 守的是**"参与过"只有一处表达**（用户 2026-10-15 定：角标去掉）。
   *
   * ⚠️⚠️ 它原来有两处：**.ac-check 右下角的小勾** + 现在这条**边框浓度**。
   *    同一件事画两遍正是仓库那条元规则要防的（"两个都画等于同一件事说两遍"）。
   *    ⇒ 边框是整张卡的属性，扫列表时比角落一个小勾更显眼 —— 留下边框，去掉小勾。
   *    ⚠️ 这条守门的价值是**防回潮**：谁哪天觉得"角落再放个勾更清楚"就会被它拦下。
   */
  it('⭐⭐ 参与过只由边框表达（没有第二个角标）', () => {
    expect(WXML.includes('ac-check'), '「已参与」角标又回来了 ⇒ 与边框浓度重复').toBe(false)
    expect(WXSS.includes('.ac-check'), '角标样式还在（没人用就是死CSS）').toBe(false)
    /** 而边框那套必须还在（否则"参与过"就没人表达了） */
    expect(WXSS.includes('color-mix(in srgb, currentColor 10%, transparent)')).toBe(true)
    expect(WXSS.includes('.ac-card.ac-joined')).toBe(true)
  })
})
