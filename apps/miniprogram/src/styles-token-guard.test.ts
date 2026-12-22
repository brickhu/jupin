import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// @ts-expect-error —— uno.config.mjs 是 Node 侧配置，没有类型声明
import { rawTheme } from '../uno.config.mjs'

/**
 * ⭐ 样式 token 守门 —— 只守**能用 token 表达**的那部分。
 *
 * 背景：UnoCSS 在 `uno.config.mjs` 里定义了 colors / spacing / fontSize /
 * borderRadius，并把它们导成 `--colors-*` 变量。但手写 WXSS 里长期混着
 * 「值正好等于刻度、却写死成 rpx」的写法 —— 改主题不算数、深色也不跟。
 *
 * 刻度：spacing 是 8rpx 网格（0..20 单位），fontSize / borderRadius / 语义色都来自
 * `rawTheme`（即 jupin-design.fig 的 Numbers / Colors 变量），不再手抄一份常量。
 * ⚠️ width / height / size 另用 Numbers / Size（rawTheme.size → Uno theme.width/height），
 *    不与 spacing 混用；line-height / transform 这类一次性几何值仍不走这套。
 *
 * ⚠️ 只守 rawTheme 里正式 token 化的颜色；设计变量之外的一次性固定色仍可写 hex。
 *
 * ⚠️ 读源码先剥注释、再剥 `var(...)`：
 *    - 注释里会举例子（写 `#21b99b` 说明"这是 success"），不剥会误报；
 *    - `var(--colors-x, 兜底)` 的兜底**本来就该是**具体值（有专门的测试要求带兜底），
 *      必须连同变量一起剥掉再判。
 */

const SRC = fileURLToPath(new URL('.', import.meta.url))

/**
 * 刻度 / 语义色直接读 rawTheme —— 原来这里是手抄常量，换设计变量后会悄悄失真。
 */
const rpxScale = (node: unknown): Set<number> =>
  new Set(
    [...JSON.stringify(node).matchAll(/(\d+(?:\.\d+)?)rpx/g)].map((m) => Number(m[1] ?? 0)),
  )
const hexValues = (node: unknown, out = new Set<string>()): Set<string> => {
  if (typeof node === 'string') {
    if (/^#[0-9a-f]{3,8}$/i.test(node)) out.add(node.toLowerCase())
  } else if (node && typeof node === 'object') {
    for (const child of Object.values(node)) hexValues(child, out)
  }
  return out
}

const FONT_SCALE = rpxScale(rawTheme.fontSize)
const RADIUS_SCALE = rpxScale(rawTheme.borderRadius)
const SPACE_SCALE = rpxScale(rawTheme.spacing)

/** 已 token 化的色值（与 uno.config.mjs 的 rawTheme 一致；写死即违规） */
const TOKEN_HEX = hexValues(rawTheme.colors)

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

  it('⭐ WXML 的 padding / margin / gap 正好等于 spacing 刻度时，必须写数字 token', () => {
    const bad: string[] = []
    const UTIL = /(?<![\w-])-?(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-\[(\d+(?:\.\d+)?)(rpx|px)\]/g
    for (const file of SOURCE.filter((f) => f.endsWith('.wxml'))) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const m of code.matchAll(UTIL)) {
        const n = Number(m[1] ?? 0)
        const rpx = m[2] === 'rpx' ? n : n * 2
        if (SPACE_SCALE.has(rpx)) {
          bad.push(relative(SRC, file) + `  ${m[0]} → 应走 spacing-${rpx / 8}`)
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })
})
