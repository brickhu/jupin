import { describe, it, expect } from 'vitest'
import { createGenerator } from 'unocss'
import unoConfig, {
  assertWxssSafe,
  downgradeColorSyntax,
  escapeWxml,
  makeEscapeMap,
} from './uno.config.mjs'

describe('assertWxssSafe', () => {
  it('干净产物直接通过', () => {
    expect(() => assertWxssSafe('.p-4{padding:32rpx;color:rgba(1, 2, 3, 0.5)}')).not.toThrow()
  })
  it('拦住未降级的颜色语法', () => {
    expect(() => assertWxssSafe('.x{color:rgb(79 70 229 / 0.1)}')).toThrow(/Color 4/)
  })
  it('拦住反斜杠转义选择器', () => {
    expect(() => assertWxssSafe('.hover\\:bg-red:hover{}')).toThrow(/转义/)
  })
  it('拦住 :not(#\\#) 特异性 hack（StyleX 那类产物）', () => {
    expect(() => assertWxssSafe('.x:not(#\\#){color:red}')).toThrow(/特异性/)
  })
})

describe('downgradeColorSyntax', () => {
  it('把空格分隔 + 斜杠 alpha 降级成 rgba', () => {
    expect(downgradeColorSyntax('a{color:rgb(79 70 229 / 0.1)}'))
      .toBe('a{color:rgba(79, 70, 229, 0.1)}')
  })

  it('alpha 是 var() 时括号不能丢', () => {
    expect(downgradeColorSyntax('a{color:rgb(255 255 255 / var(--un-bg-opacity))}'))
      .toBe('a{color:rgba(255, 255, 255, var(--un-bg-opacity))}')
  })

  it('无 alpha 的三元组也补上逗号', () => {
    expect(downgradeColorSyntax('rgb(1 2 3)')).toBe('rgb(1, 2, 3)')
  })

  it('对传统 rgba(1, 2, 3, 0.5) 是 no-op（可反复调用）', () => {
    const legacy = '.x{color:rgba(1, 2, 3, 0.5);border-color:rgba(147, 197, 253, 0.5)}'
    expect(downgradeColorSyntax(legacy)).toBe(legacy)
    expect(downgradeColorSyntax(downgradeColorSyntax(legacy))).toBe(legacy)
  })

  it('不动无关的 rgb 字样', () => {
    expect(downgradeColorSyntax('.bg-rgb-text{}')).toBe('.bg-rgb-text{}')
  })
})

describe('生成的 WXSS 满足小程序约束', () => {
  const gen = async (source) => {
    const uno = await createGenerator(unoConfig)
    const { css, matched } = await uno.generate(source, { preflights: true })
    return { raw: css, css: downgradeColorSyntax(css), matched }
  }

  it('产物里没有 CSS Color 4 颜色语法（老 WebView 会整条丢弃）', async () => {
    const { raw, css } = await gen('<view class="bg-brand_10 text-white_80 border-black_20">')
    expect(/rgb\(\s*[\d.]+\s+[\d.]+\s+[\d.]+\s*\//.test(raw)).toBe(true) // 前提：UnoCSS 确实这么输出
    expect(/rgb\(\s*[\d.]+\s+[\d.]+\s+[\d.]+\s*\//.test(css)).toBe(false)
    // ⚠️ oklch 继续禁（比 color-mix 更新、更没底）
    expect(/oklch/.test(css)).toBe(false)
    /**
     * ⚠️⚠️ color-mix 从 2026-10 起**允许**（用户拍板）：
     *    按钮 fill 的高光要**从 --btn-bg 实时算一个更亮的同色**，因为未来卡片里的
     *    按钮要配 themeFromHash 的**动态主题色**（每篇一个色相）—— 构建期算不出来。
     * ⚠️ 代价是退出了「Skyline ∩ WebView」的交集保证；所以**用它的地方必须留一条
     *    降级声明**（老引擎丢掉 color-mix 那条、保留前一条）——
     *    这条规矩由 src/wxss-color-mix.test.ts 守着。
     *    注意本用例只扫 UnoCSS 产物；color-mix 出现在**组件 WXSS**里，所以这里不会命中。
     */
    expect(/color-mix/.test(css)).toBe(false) // 产物里仍然不许有（只有组件手写 WXSS 可用）
  })

  it('变体用 __ 分隔，产出的是 WXSS 支持的普通伪类选择器', async () => {
    const { css } = await gen('<view class="active__opacity-50 hover__bg-gray-100">')
    expect(css).toContain('.active__opacity-50:active')
    expect(css).toContain('.hover__bg-gray-100:hover')
  })

  it('任意值里的 [] 被转义掉，不留反斜杠（WXSS 不支持转义选择器）', async () => {
    const { css } = await gen('<view class="w-[420rpx] mt-[-8rpx]">')
    expect(css).toContain('width:420rpx')
    expect(css).toContain('margin-top:-8rpx')
    expect(css).not.toMatch(/\\[[\]]/) // 没有 \[ 或 \]
  })

  it('间距/字号/圆角：数字刻度走 rawTheme，可直接用工具类或 CSS 变量', async () => {
    const { css } = await gen(
      '<view class="p-4 gap-2 mt-[calc(var(--spacing-2)_+_var(--spacing-1))] text-[length:calc(var(--fontSize-xl)_+_var(--spacing-1))] rounded-[calc(var(--borderRadius-md)_*_2)]">',
    )
    // 新 Numbers 刻度（设计 px ×2 = rpx）
    expect(css).toContain('--spacing-1:8rpx')
    expect(css).toContain('--spacing-2:16rpx')
    expect(css).toContain('--spacing-4:32rpx')
    // 精确键直接出 rpx；派生值显式引用变量
    expect(css).toContain('padding:32rpx')
    expect(css).toContain('gap:16rpx')
    expect(css).toContain('margin-top:calc(var(--spacing-2) + var(--spacing-1))')
    expect(css).toContain('font-size:calc(var(--fontSize-xl) + var(--spacing-1))')
    expect(css).toContain('border-radius:calc(var(--borderRadius-md) * 2)')
    expect(css).toContain('--spacing-3:24rpx')
    expect(css).toContain('--spacing-10:80rpx')
    expect(css).toContain('--lineHeight-tight:32rpx')
    expect(css).toContain('--lineHeight-normal:35.2rpx')
    expect(css).toContain('--lineHeight-loose:48rpx')
  })

  it('fontSize 元组生成合法 line-height，不是 lineHeight', async () => {
    const { css } = await gen('<view class="text-sm text-xs">')
    expect(css).toContain('font-size:28rpx')
    expect(css).toContain('line-height:36rpx')
    expect(css).toContain('line-height:32rpx')
    // preflight 会导出 --lineHeight-* 自定义属性；这里禁的是写错成 lineHeight 的 CSS 属性
    expect(css).not.toMatch(/(?:^|[;{])lineHeight:/)
  })

  it('Opacity 设计刻度：opacity-10..90 走 --opacity-*；0/100 仍走 Uno 默认', async () => {
    const { css } = await gen(
      '<view class="opacity-10 opacity-50 opacity-90 opacity-0 opacity-100">',
    )
    expect(css).toContain('--opacity-10:0.1')
    expect(css).toContain('--opacity-50:0.5')
    expect(css).toContain('--opacity-90:0.9')
    expect(css).toContain('.opacity-50{opacity:var(--opacity-50);}')
    expect(css).toContain('.opacity-90{opacity:var(--opacity-90);}')
    expect(css).toContain('.opacity-0{opacity:0;}')
    expect(css).toContain('.opacity-100{opacity:1;}')
  })

  it('原生透明度：text-primary/20 通过 RGB 通道', async () => {
    const { css } = await gen('<view class="text-primary/20 bg-page-on/10">')
    expect(css).toContain('rgba(var(--colors-primary-rgb), 0.2)')
    expect(css).toContain('rgba(var(--colors-page-on-rgb), 0.1)')
    expect(css).toContain('--colors-primary-rgb:59, 49, 39')
  })

  it('逐词评分背景：四档直接用 score 色 /20（含 score-normal）；词块 px-[0.14em]（无 py）+ flex gap-[1px]', async () => {
    const { css } = await gen(
      '<view class="flex flex-wrap gap-[1px] bg-score-bad/20 bg-score-low/20 bg-score-high/20 bg-score-normal/20 ' +
        'px-[0.14em]">',
    )
    expect(css).toContain('rgba(var(--colors-score-bad-rgb), 0.2)')
    expect(css).toContain('rgba(var(--colors-score-low-rgb), 0.2)')
    expect(css).toContain('rgba(var(--colors-score-high-rgb), 0.2)')
    // ⭐ normal 也走 score 自己的颜色变量（hex 有 -rgb 通道，/20 直接产出 alpha）
    expect(css).toContain('rgba(var(--colors-score-normal-rgb), 0.2)')
    expect(css).toContain('--colors-score-normal-rgb:10, 113, 120')
    // 评分不再用内阴影 / 下划线：只有背景色
    expect(css).not.toContain('inset -1px')
    // 词块只左右内边距各 0.14em（没有上下 padding）· flex 的词块间距 1px
    expect(css).toContain('padding-left:0.14em')
    expect(css).toContain('padding-right:0.14em')
    expect(css).not.toContain('padding-top')
    expect(css).not.toContain('padding-bottom')
    expect(css).not.toContain('padding:1px')
    expect(css).toContain('gap:1px')
    // ⚠️ 不能再退回 page-on：词块底色只认 score.normal
    expect(css).not.toContain('background-color:rgba(var(--colors-page-on-rgb), 0.2)')
  })

  it('结果页逐词上色：animate-word-fill 产出透明→自身底色的 keyframe，时长 240ms ease-out', async () => {
    const { css } = await gen('<view class="animate-word-fill bg-score-high/20">')
    expect(css).toMatch(/@keyframes\s+word-fill\s*\{\s*from\s*\{\s*background-color:\s*transparent\s*;?\s*\}\s*\}/)
    expect(css).toMatch(/\.animate-word-fill\s*\{\s*animation:\s*word-fill 240ms ease-out both\s*;?\s*\}/)
    // 只写 from ⇒ 终点是词块自己的 score 色（bg-score-*/20）；不能在 keyframe 里写死颜色
    const kf = css.match(/@keyframes\s+word-fill\s*\{[^]*?\}\}/)?.[0] ?? ''
    expect(kf).toContain('background-color:transparent')
    expect(kf).not.toMatch(/rgba\(|var\(|#[0-9a-fA-F]{3,6}/)
  })

  it('测评维度色：bg-assessment-* 直接用 theme.colors.assessment 的变量', async () => {
    const { css } = await gen(
      '<view class="bg-assessment-accent bg-assessment-accuracy bg-assessment-fluency bg-assessment-accent/16">',
    )
    expect(css).toContain('rgba(var(--colors-assessment-accent-rgb), var(--un-bg-opacity))')
    expect(css).toContain('rgba(var(--colors-assessment-accuracy-rgb), var(--un-bg-opacity))')
    expect(css).toContain('rgba(var(--colors-assessment-fluency-rgb), var(--un-bg-opacity))')
    expect(css).toContain('rgba(var(--colors-assessment-accent-rgb), 0.16)')
    expect(css).toContain('--colors-assessment-accent-rgb:138, 56, 245')
    expect(css).toContain('--colors-assessment-fluency-rgb:239, 114, 3')
    expect(css).toContain('--colors-assessment-accuracy-rgb:33, 185, 155')
  })

  it('没用到的类不产出（按需生成）', async () => {
    const { matched } = await gen('<view class="flex">')
    expect(matched.has('flex')).toBe(true)
    expect(matched.has('grid')).toBe(false)
    expect([...matched].every((t) => !t.startsWith('p-'))).toBe(true)
  })
})

describe('类名转义链路 —— WXML 与 WXSS 必须对得上', () => {
  /**
   * ⭐ 这是本集成最容易静默失效的地方：
   *   预设把 CSS 选择器改写成 .pb-_lfl_60rpx_lfr_，但源码那一半要靠
   *   unplugin-transform-class 插件改写 —— 我们是自己调 Node API，没有那个插件。
   *   少了这半边，WXML 里写 class="pb-[60rpx]" 就永远匹配不上，且**不报任何错**。
   */

  it('任意值/小数/方括号被改写，且改写后的名字真的能在 CSS 里找到', async () => {
    const wxml = '<view class="pb-[60rpx] p-2.5 leading-[1.6] mt-[-8rpx] flex"></view>'
    const uno = await createGenerator(unoConfig)
    const { css, matched } = await uno.generate(wxml, { preflights: false })
    const { code, hits } = escapeWxml(wxml, makeEscapeMap(matched))

    expect(hits).toBe(4) // 只有前四个需要转义，flex 不需要
    expect(code).toContain('pb-_lfl_60rpx_lfr_')
    expect(code).toContain('p-2_dl_5')
    expect(code).toContain('leading-_lfl_1_dl_6_lfr_')

    // ⭐ 核心不变量：WXML 里出现的每个类名，CSS 里都有对应选择器
    for (const cls of [...code.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/))) {
      expect(css).toContain('.' + cls)
    }
  })

  it('placeholder-class / hover-class 也改写成 WXSS 选择器', () => {
    const map = new Map([
      ['text-page-on/50', 'text-page-on_sl_50'],
      ['opacity-85', 'opacity-85'],
    ])
    const wxml = '<input placeholder-class="text-page-on/50" hover-class="opacity-85" />'
    const { code, hits } = escapeWxml(wxml, map)
    expect(hits).toBe(2)
    expect(code).toContain('placeholder-class="text-page-on_sl_50"')
    expect(code).toContain('hover-class="opacity-85"')
  })

  it('插值表达式本身的 . : ( ) 一个都不能碰（碰了模板就废）', () => {
    const wxml = `<view class="flex {{health.pending ? '' : (health.ok ? 'a' : 'b')}}"></view>`
    const { code, hits } = escapeWxml(wxml, new Map([['flex', 'FLEX']]))
    expect(hits).toBe(1)
    // health.pending 里的点、三元里的 ? : ( ) 全部原样
    expect(code).toBe(`<view class="FLEX {{health.pending ? '' : (health.ok ? 'a' : 'b')}}"></view>`)
  })

  it('但插值里引号中的条件类名要一起改写（否则同样匹配不上）', () => {
    const wxml = `<view class="{{running ? 'bg-[#bbb]' : 'bg-[#111]'}}"></view>`
    const uno = unoConfig
    const { code, hits } = escapeWxml(
      wxml,
      new Map([
        ['bg-[#bbb]', 'bg-_lfl__wn_bbb_lfr_'],
        ['bg-[#111]', 'bg-_lfl__wn_111_lfr_'],
      ]),
    )
    expect(hits).toBe(2)
    expect(code).toBe(`<view class="{{running ? 'bg-_lfl__wn_bbb_lfr_' : 'bg-_lfl__wn_111_lfr_'}}"></view>`)
    expect(uno).toBeTruthy()
  })

  it('条件类名改写后仍能在 CSS 里找到', async () => {
    const wxml = `<view class="{{ok ? 'bg-[#111]' : 'bg-[#bbb]'}}"></view>`
    const uno = await createGenerator(unoConfig)
    const { css, matched } = await uno.generate(wxml, { preflights: false })
    const { code } = escapeWxml(wxml, makeEscapeMap(matched))
    for (const lit of code.matchAll(/'([^']*)'/g)) {
      if (lit[1]) expect(css).toContain('.' + lit[1])
    }
  })

  it('只在整 token 精确命中时替换，不做子串替换', () => {
    const { code } = escapeWxml('<view class="flex flex-col"></view>', new Map([['flex', 'X']]))
    expect(code).toBe('<view class="X flex-col"></view>')
  })

  it('比较运算的右操作数不算类名（否则守卫会误报）', async () => {
    const wxml = `<view class="flex {{phase === 'submitting' ? 'opacity-50' : ''}}"></view>`
    const uno = await createGenerator(unoConfig)
    const { matched } = await uno.generate(wxml, { preflights: false })
    // 'submitting' 是判断条件，不该出现在「WXML 使用的类名」里
    expect(matched.has('submitting')).toBe(false)
    expect(matched.has('opacity-50')).toBe(true)
    expect(matched.has('flex')).toBe(true)
  })

  it('语义类名不在映射里 → 原样保留', () => {
    const { code, hits } = escapeWxml('<view class="card hero"></view>', makeEscapeMap(['flex']))
    expect(code).toBe('<view class="card hero"></view>')
    expect(hits).toBe(0)
  })

  it('不需要转义的类名不进映射（避免无谓改写）', () => {
    const map = makeEscapeMap(['flex', 'p-4', 'text-30rpx', 'bg-brand_10', 'active__opacity-50'])
    expect(map.size).toBe(0)
  })
})

describe('Skyline 子集约束（见 docs/research/skyline-evaluation.md）', () => {
  it('拦住 Skyline 不支持的三种选择器', () => {
    expect(() => assertWxssSafe('*{box-sizing:border-box}')).toThrow(/通配/)
    expect(() => assertWxssSafe('.btn[disabled]{opacity:.5}')).toThrow(/属性选择器/)
    expect(() => assertWxssSafe('.x:hover{color:red}')).toThrow(/:hover/)
  })

  it('不误伤 calc() 里的乘号', () => {
    expect(() => assertWxssSafe('.w{width:calc(100% - 2 * 3px)}')).not.toThrow()
  })
})
