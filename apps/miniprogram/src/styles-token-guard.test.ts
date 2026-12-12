import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * ⭐ 样式 token 守门 —— 只守**能用 token 表达**的那部分。
 *
 * 背景：UnoCSS 在 `uno.config.mjs` 里定义了 colors / spacing / fontSize /
 * borderRadius，并把它们导成 `--colors-*` 变量。但手写 WXSS 里长期混着
 * 「值正好等于刻度、却写死成 rpx」的写法 —— 改主题不算数、深色也不跟。
 *
 * 刻度：spacing 是完整 8rpx 网格（1..20 单位），font 是 4rpx 网格，radius 是 8/20/32/40。
 * ⚠️ 仍**不**要求 width / height / line-height / transform 这些一次性几何值走 token：
 *    它们不是间距刻度，套进来只会制造假语义。
 *
 * ⚠️ 只守**主题语义色**：奖牌 / 分数 / 录音态 / 浅色底 / 灰阶是固定设计色，
 *    不再为它们造 token（主题做减法），组件里直接写 hex 是允许的。
 *
 * ⚠️ 读源码先剥注释、再剥 `var(...)`：
 *    - 注释里会举例子（写 `#21b99b` 说明"这是 success"），不剥会误报；
 *    - `var(--colors-x, 兜底)` 的兜底**本来就该是**具体值（有专门的测试要求带兜底），
 *      必须连同变量一起剥掉再判。
 */

const SRC = fileURLToPath(new URL('.', import.meta.url))

// 与 uno.config.mjs 的刻度保持一致：spacing 是完整 8rpx 网格，font 是 4rpx 网格
const FONT_SCALE = new Set([20, 24, 28, 32, 36, 40, 44, 48, 56, 60, 72, 96])
const RADIUS_SCALE = new Set([8, 20, 32, 40, 9999])
const SPACE_SCALE = new Set([8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 88, 96, 104, 112, 120, 128, 136, 144, 152, 160])

/** 已 token 化的色值（与 uno.config.mjs 的 rawTheme 一致；写死即违规） */
const TOKEN_HEX = new Set([
  // 只守**原有主题语义色**；固定设计色（奖牌/分数/录音态/浅色底/灰阶）不再造 token，
  // 它们在各自组件里直接写 hex —— 主题保持精简，不为一次性色值加变量。
  '#21b99b', // success
  '#ef7203', // accent
  '#2b142c', // primary
  '#e2e2e2', // surface.strong
  '#f6f6f6', // surface
  '#fefeff', // page
  '#fbca58', // warning
  '#ff4c4c', // error
  '#f1eef1', // page.on（暗色）
  '#ffffff', // on
])

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

/** 剥注释（WXSS 的块注释 + WXML 的 <!-- -->） */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
}

/** 把 `var(...)`（含嵌套 / 多行）替换成 VAR —— 兜底值不参与判断 */
function stripVars(text: string): string {
  let out = ''
  let i = 0
  for (;;) {
    const idx = text.indexOf('var(', i)
    if (idx < 0) return out + text.slice(i)
    out += text.slice(i, idx) + 'VAR'
    let depth = 0
    let j = idx
    for (; j < text.length; j++) {
      if (text[j] === '(') depth++
      else if (text[j] === ')') {
        depth--
        if (depth === 0) break
      }
    }
    i = j + 1
  }
}

const SOURCE = walk(SRC).filter(
  (f) => (f.endsWith('.wxss') || f.endsWith('.wxml')) && !f.endsWith('icons.wxss'),
)

/**
 * 声明扫描：font-size / border-radius / padding·margin·gap。
 * ⚠️ 用 `[^;}]+` 跨行匹配（多行声明是合法的），但不会越过下一条声明。
 */
const DECL = /(?:^|[;{])\s*(font-size|border-radius|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?|gap|row-gap|column-gap)\s*:\s*([^;}]+)/g

describe('样式 token：能用主题刻度的，不许写死', () => {
  it('⭐ WXSS 里刻度值必须走 --fontSize / --borderRadius / --spacing', () => {
    const bad: string[] = []
    for (const file of SOURCE.filter((f) => f.endsWith('.wxss'))) {
      const code = stripVars(stripComments(readFileSync(file, 'utf8')))
      for (const m of code.matchAll(DECL)) {
        const prop = m[1] ?? ''
        const value = m[2] ?? ''
        // safe-area 双声明必须写字面量（env/constant 不认 token 计算）
        if (value.includes('safe-area-inset-bottom')) continue
        const scale = prop === 'font-size' ? FONT_SCALE : prop === 'border-radius' ? RADIUS_SCALE : SPACE_SCALE
        for (const r of value.matchAll(/(\d+)rpx/g)) {
          if (scale.has(Number(r[1]))) {
            bad.push(relative(SRC, file) + `  ${prop}: ${r[0]}（应走 token）`)
          }
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })

  it('⭐ 已 token 化的色值不许写死（语义色 + 固定设计色）', () => {
    const bad: string[] = []
    for (const file of SOURCE.filter((f) => f.endsWith('.wxss'))) {
      const code = stripVars(stripComments(readFileSync(file, 'utf8')))
      for (const m of code.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
        if (TOKEN_HEX.has(m[0].toLowerCase())) {
          bad.push(relative(SRC, file) + `  ${m[0]}（应走对应 --colors-* token）`)
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })

  it('⭐ WXML 内联 style 里不许出现裸 hex', () => {
    const bad: string[] = []
    for (const file of SOURCE.filter((f) => f.endsWith('.wxml'))) {
      const code = stripVars(stripComments(readFileSync(file, 'utf8')))
      for (const m of code.matchAll(/style="([^"]*)"/g)) {
        for (const hex of (m[1] ?? '').matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
          bad.push(relative(SRC, file) + `  style 里的 ${hex[0]}`)
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })
})
