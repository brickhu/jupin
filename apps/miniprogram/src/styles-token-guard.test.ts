import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// @ts-expect-error —— uno.config.mjs 是 Node 侧配置，没有类型声明
import { rawTheme } from '../uno.config.mjs'

/**
 * ⭐ 样式 token 守门 —— 能用 token 表达的那部分，不许写死成数值。
 *
 * 背景：UnoCSS 在 `uno.config.mjs` 里定义了 colors / spacing / size / fontSize /
 * lineHeight / borderRadius / opacity，并把刻度导成 `--spacing-*` 等变量。
 * 但源码里长期混着「值正好等于刻度、却写死成 rpx / 旧数字类」的写法 ——
 * 改主题刻度不算数、深色也不跟，还会让同一套设计出现第二份数字。
 *
 * 刻度（值都从 rawTheme 读，换设计变量不需要改这里）：
 *   · 间距（padding / margin / gap）→ spacing 0–20（8rpx 一格），类名就是数字 `p-4`
 *   · 宽高 / size / min-max → Size 刻度，类名带 `n`：`w-1n`（旧 `w-64` 不是 token）
 *   · 字号 → fontSize `text-xxs..display`（见 font-size-syntax.test.ts）
 *   · 行高 → lineHeight `leading-tight/normal/loose`；圆角 → borderRadius
 *   · 透明度 → opacity-10..90；静态 inline opacity 走 `var(--opacity-*)`
 * ⚠️ 动态样式（`style="width:{{...}}"`、模板字符串里的几何值）与动画中间帧保留。
 * ⚠️ 只守 rawTheme 里正式 token 化的颜色；设计变量之外的一次性固定色仍可写 hex。
 *
 * ⚠️ 读源码先剥注释、再剥 `var(...)`：
 *    - 注释里会举例子（写 `#21b99b` 说明"这是 success"），不剥会误报；
 *    - `var(--colors-x, 兜底)` 的兜底**本来就该是**具体值（有专门的测试要求带兜底），
 *      必须连同变量一起剥掉再判。
 */

const SRC = fileURLToPath(new URL('.', import.meta.url))

const rpxOf = (v: unknown): number => Number(/^(\d+(?:\.\d+)?)rpx$/.exec(String(v))?.[1] ?? NaN)
const tokenByRpx = (node: unknown): Map<number, string> => {
  const out = new Map<number, string>()
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const raw = Array.isArray(v) ? v[0] : v
    if (typeof raw === 'string') out.set(rpxOf(raw), k)
  }
  return out
}

const FONT_BY_RPX = tokenByRpx(rawTheme.fontSize)
const LINE_BY_RPX = tokenByRpx(rawTheme.lineHeight)
const RADIUS_BY_RPX = tokenByRpx(rawTheme.borderRadius)
const SPACE_BY_RPX = tokenByRpx(rawTheme.spacing)
const SIZE_BY_RPX = new Map<number, string>()
for (const [k, v] of Object.entries(rawTheme.size as Record<string, string>)) {
  const rpx = rpxOf(v)
  // Size token 的公开写法一律带 n（`0.5n` 是 `0.5` 的规范名）
  const canonical = k.endsWith('n') ? k : k + 'n'
  if (!SIZE_BY_RPX.has(rpx) || canonical.endsWith('n')) SIZE_BY_RPX.set(rpx, canonical)
}
const OPACITY_VALUES = new Set(Object.values(rawTheme.opacity as Record<string, string>).map(Number))

const FONT_SCALE = new Set(FONT_BY_RPX.keys())
const RADIUS_SCALE = new Set(RADIUS_BY_RPX.keys())
const SPACE_SCALE = new Set(SPACE_BY_RPX.keys())
const SIZE_SCALE = new Set(SIZE_BY_RPX.keys())
const LINE_SCALE = new Set(LINE_BY_RPX.keys())

/** 已 token 化的色值（与 uno.config.mjs 的 rawTheme 一致；写死即违规） */
const hexValues = (node: unknown, out = new Set<string>()): Set<string> => {
  if (typeof node === 'string') {
    if (/^#[0-9a-f]{3,8}$/i.test(node)) out.add(node.toLowerCase())
  } else if (node && typeof node === 'object') {
    for (const child of Object.values(node)) hexValues(child, out)
  }
  return out
}
const TOKEN_HEX = hexValues(rawTheme.colors)

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

/** 剥注释（WXSS / TS 块注释、WXML 注释、TS 行注释），保留换行 */
function stripComments(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/gm, (m, p: string) => p + m.slice(p.length).replace(/[^\n]/g, ' '))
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
  (f) => (f.endsWith('.wxss') || f.endsWith('.wxml') || f.endsWith('.ts')) && !f.endsWith('icons.wxss'),
)
const WXML_SOURCE = SOURCE.filter((f) => f.endsWith('.wxml'))
const TS_SOURCE = SOURCE.filter(
  (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts'),
)
const CODE_SOURCE = [...WXML_SOURCE, ...TS_SOURCE]
const WXSS_SOURCE = SOURCE.filter((f) => f.endsWith('.wxss'))

const lineOf = (code: string, index: number): number => code.slice(0, index).split('\n').length
const at = (file: string, code: string, index: number): string =>
  relative(SRC, file) + ':' + lineOf(code, index)

const toRpx = (n: number, unit: string): number => (unit === 'px' ? n * 2 : n)

/**
 * 声明扫描：font-size / line-height / border-radius / padding·margin·gap / 宽高。
 * ⚠️ 用 `[^;}]+` 跨行匹配（多行声明是合法的），但不会越过下一条声明。
 */
const DECL = /(?:^|[;{])\s*(font-size|line-height|border-radius|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?|gap|row-gap|column-gap|width|height|min-width|max-width|min-height|max-height)\s*:\s*([^;}]+)/g

const scaleForDecl = (prop: string): Set<number> => {
  if (prop === 'font-size') return FONT_SCALE
  if (prop === 'line-height') return LINE_SCALE
  if (prop === 'border-radius') return RADIUS_SCALE
  if (/^(?:width|height|min-width|max-width|min-height|max-height)$/.test(prop)) return SIZE_SCALE
  return SPACE_SCALE
}

describe('样式 token：能用主题刻度的，不许写死', () => {
  it('⭐ WXSS 里刻度值必须走 --fontSize / --lineHeight / --borderRadius / --spacing / 尺寸变量', () => {
    const bad: string[] = []
    for (const file of WXSS_SOURCE) {
      const code = stripVars(stripComments(readFileSync(file, 'utf8')))
      for (const m of code.matchAll(DECL)) {
        const prop = m[1] ?? ''
        const value = m[2] ?? ''
        // safe-area 双声明必须写字面量（env/constant 不认 token 计算）
        if (value.includes('safe-area-inset-bottom')) continue
        const scale = scaleForDecl(prop)
        for (const r of value.matchAll(/(\d+(?:\.\d+)?)rpx/g)) {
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
    for (const file of WXSS_SOURCE) {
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
    for (const file of WXML_SOURCE) {
      const code = stripVars(stripComments(readFileSync(file, 'utf8')))
      for (const m of code.matchAll(/style="([^"]*)"/g)) {
        for (const hex of (m[1] ?? '').matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
          bad.push(relative(SRC, file) + `  style 里的 ${hex[0]}`)
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })

  it('⭐ WXML / TS 的 padding / margin / gap 正好等于 spacing 刻度时，必须写数字 token', () => {
    const bad: string[] = []
    const UTIL = /(?<![\w-])(-?)(p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-\[(\d+(?:\.\d+)?)(rpx|px)\](?![\w-])/g
    const VAR_UTIL = /(?<![\w-])(-?)(p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-\[var\(--spacing-([0-9]+(?:\.[0-9]+)?)\)\](?![\w-])/g
    for (const file of CODE_SOURCE) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const m of code.matchAll(UTIL)) {
        const rpx = toRpx(Number(m[3]), m[4] ?? 'rpx')
        if (SPACE_SCALE.has(rpx)) {
          bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应走 spacing-${Math.abs(rpx) / 8}`)
        }
      }
      for (const m of code.matchAll(VAR_UTIL)) {
        bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应直接写 spacing token ${m[1] ?? ''}${m[2]}-${m[3]}`)
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })

  it('⭐ WXML / TS 的宽高 / size / min-max 走 Size 刻度，不用旧数字类或任意值', () => {
    const bad: string[] = []
    const ARB = /(?<![\w-])(-?)((?:min-w|max-w|min-h|max-h|size|w|h))-\[(\d+(?:\.\d+)?)(rpx|px)\](?![\w-])/g
    const PLAIN = /(?<![\w-])(-?)((?:min-w|max-w|min-h|max-h|size|w|h))-(\d+(?:\.\d+)?)(?![\w./%-])/g
    for (const file of CODE_SOURCE) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const m of code.matchAll(ARB)) {
        const rpx = toRpx(Number(m[3]), m[4] ?? 'rpx')
        const token = SIZE_BY_RPX.get(rpx)
        if (token) {
          bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应写 ${m[1] ?? ''}${m[2]}-${token}`)
        }
      }
      for (const m of code.matchAll(PLAIN)) {
        const raw = Number(m[3])
        // `w-0.5` 是 Size/0.5 的旧别名（16rpx）；其它无单位纯数字是 1:1 rpx
        const rpx = raw === 0.5 ? 16 : raw
        const token = SIZE_BY_RPX.get(rpx)
        if (token) {
          bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应写 ${m[1] ?? ''}${m[2]}-${token}（旧数字写法不是 token）`)
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })

  it('⭐ WXML / TS 的 line-height 命中 Leading 刻度时走 leading-* token', () => {
    const bad: string[] = []
    const ARB = /(?<![\w-])leading-\[(\d+(?:\.\d+)?)(rpx|px)\](?![\w-])/g
    const LEGACY = /(?<![\w-])leading-(\d+(?:\.\d+)?)rpx(?![\w./%-])/g
    const tokenAt = (rpx: number): string | undefined =>
      LINE_BY_RPX.get(rpx === 35 ? 35.2 : rpx)
    for (const file of CODE_SOURCE) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const m of code.matchAll(ARB)) {
        const token = tokenAt(toRpx(Number(m[1]), m[2] ?? 'rpx'))
        if (token) bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应写 leading-${token}`)
      }
      for (const m of code.matchAll(LEGACY)) {
        const token = tokenAt(Number(m[1]))
        if (token) bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应写 leading-${token}`)
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })

  it('⭐ WXML / TS 的圆角命中 BorderRadius 刻度时走 rounded-* token', () => {
    const bad: string[] = []
    const ARB = /(?<![\w-])(-?)(rounded(?:-[tblr]{1,2})?)-\[(\d+(?:\.\d+)?)(rpx|px)\](?![\w-])/g
    const LEGACY = /(?<![\w-])rounded-(\d+(?:\.\d+)?)(?![\w./%-])/g
    for (const file of CODE_SOURCE) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const m of code.matchAll(ARB)) {
        const token = RADIUS_BY_RPX.get(toRpx(Number(m[3]), m[4] ?? 'rpx'))
        if (token) bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应写 ${m[1] ?? ''}${m[2]}-${token}`)
      }
      for (const m of code.matchAll(LEGACY)) {
        // 旧数字圆角：1 = 8rpx（同 spacing 数字刻度），命中 radius token 就必须换名
        const token = RADIUS_BY_RPX.get(Number(m[1]) * 8)
        if (token) bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应写 rounded-${token}`)
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })

  it('⭐ WXML / TS 的透明度走 opacity-10..90；任意值和非整十档都归到整十 token', () => {
    const bad: string[] = []
    const nearest = (v: number): number => Math.max(0, Math.min(100, Math.round(v / 10) * 10))
    const ARB = /(?<![\w-])opacity-\[(\d*\.?\d+)(%?)\](?![\w-])/g
    const PLAIN = /(?<![\w-])opacity-(\d+(?:\.\d+)?)(?![\w./%-])/g
    for (const file of CODE_SOURCE) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const m of code.matchAll(ARB)) {
        const n = Number(m[1])
        const pct = m[2] === '%' ? n : n <= 1 ? n * 100 : n
        bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应写 opacity-${nearest(pct)}`)
      }
      for (const m of code.matchAll(PLAIN)) {
        const n = Number(m[1])
        const valid = n === 0 || n === 100 || (n % 10 === 0 && n >= 10 && n <= 90)
        if (!valid) bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 应写 opacity-${nearest(n)}`)
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })

  it('⭐ 静态内联 opacity 也必须走 --opacity-* / opacity-* token（动态与动画中间帧除外）', () => {
    const bad: string[] = []
    // 静态小数透明度（0.35 / .6 等）：WXML / TS 样式串 / WXSS 都查
    // 只认 CSS / 内联样式串里以分号或引号收尾的值；避免误伤 TS 对象里的动态计算（如 opacity: 0.1 + rand()）
    const STATIC_OPACITY = /(?<![\w-])opacity\s*:\s*(0?\.\d+)(?=[;'"`])/g
    for (const file of SOURCE) {
      if (file.endsWith('.test.ts') || file.endsWith('.d.ts')) continue
      let code = stripComments(readFileSync(file, 'utf8'))
      if (file.endsWith('.wxss')) {
        // 动画关键帧的中间透明度是动态插值，不是静态设计值
        code = code.replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, ' ')
      }
      for (const m of code.matchAll(STATIC_OPACITY)) {
        const pct = Math.round(Number(m[1]) * 100)
        const nearest = Math.max(0, Math.min(100, Math.round(pct / 10) * 10))
        bad.push(at(file, code, m.index ?? 0) + `  ${m[0]} → 归到最近整十档 var(--opacity-${nearest}) / opacity-${nearest}`)
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })

  it('⭐ 静态内联尺寸 / 字号 / 间距 / 圆角命中 token 时必须改用工具类或 CSS 变量', () => {
    const bad: string[] = []
    const INLINE = /(?<![\w-])(font-size|line-height|border-radius|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?|gap|row-gap|column-gap|width|height|min-width|max-width|min-height|max-height)\s*:\s*(-?\d+(?:\.\d+)?)(rpx|px)/g
    for (const file of CODE_SOURCE) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const m of code.matchAll(INLINE)) {
        const prop = m[1] ?? ''
        const rpx = Math.abs(toRpx(Number(m[2]), m[3] ?? 'rpx'))
        if (rpx === 0) continue
        if (scaleForDecl(prop).has(rpx)) {
          bad.push(at(file, code, m.index ?? 0) + `  ${prop}: ${m[2]}${m[3]} → 命中 token，改用工具类或对应 CSS 变量`)
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  })
})
