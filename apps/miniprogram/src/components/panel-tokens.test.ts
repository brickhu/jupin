import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * ⚠️ 读源码先**剥注释**：解释"颜色走 page / page.on"的注释里会提到旧色名，
 *    不剥的话守门会被自己的说明触发。
 */
const strip = (src: string) =>
  src
    .split('\n')
    .filter((l) => {
      const t = l.trim()
      return !t.startsWith('*') && !t.startsWith('/*') && !t.startsWith('//')
    })
    .join('\n')

const read = (p: string) => strip(readFileSync(new URL(p, import.meta.url), 'utf-8'))

/**
 * ⭐⭐ 守的是**用户面板（以及挂着它的顶栏）的颜色全部走 design token**
 *    （用户 2026-10-16：「用户面板你能将颜色统一配置为 design token 中的 page，
 *     文字用 page.on 可以吗？」→ 接着：「nav-bar.wxss 也要统一该」）。
 *
 * ⚠️ 这三个组件现在都改成**原子类**了（nav-bar / user-sheet / bottom-sheet）——
 *    颜色由 `bg-page` / `text-page-on` 这类 token 类生成，不再有手写 WXSS 色值。
 *    所以守门从「读 WXSS 的 var(--colors-*)」改成「读 WXML 的 token 类」。
 * ⚠️ 写死的色值不会跟着深色反向：底色写死 #ffffff，深色下就是一张白纸贴在暗背景上。
 */
const FILES = [
  'nav-bar/nav-bar.wxml',
  'user-sheet/user-sheet.wxml',
  'bottom-sheet-skyline/bottom-sheet-skyline.wxml',
] as const
const SRC = FILES.map((f) => ({ f, code: read(f) }))

describe('用户面板 / 导航栏：颜色全部走 token 原子类', () => {
  it('⭐⭐ WXML 里不许写死颜色（var 的兜底除外）', () => {
    for (const { f, code } of SRC) {
      const bare = code.replace(/var\([^)]*\)/g, 'VAR')
      expect(bare, f + '：又出现了写死的 hex（深色下不会翻）').not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    }
  })

  it('⭐ bottom-sheet 用 root-portal 脱离页面层叠（Skyline）', () => {
    const sheet = SRC.find((x) => x.f === 'bottom-sheet-skyline/bottom-sheet-skyline.wxml')?.code ?? ''
    expect(sheet).toContain('id="bs-root"')
  })

  it('⭐⭐ 必须真的用上 page / page.on（用户点名要的两个）', () => {
    /* 底色在 nav-bar / bottom-sheet、文字在 nav-bar / user-sheet —— 按**整体**校验 */
    const combined = SRC.map((x) => x.code).join('\n')
    expect(combined, '底色没走 bg-page').toContain('bg-page')
    expect(combined, '文字没走 text-page-on').toContain('text-page-on')
  })

  it('⭐⭐ 不许再用废弃的 brand 靛蓝（#4f46e5 / #f3f2ff / #eeecfd）', () => {
    for (const { f, code } of SRC) {
      for (const legacy of ['#4f46e5', '#f3f2ff', '#eeecfd']) {
        expect(code.includes(legacy), f + '：又用回了废弃的 brand 色 ' + legacy + '（应用 accent）').toBe(false)
      }
    }
  })

  it('⚠️ 用工具类的组件必须开 apply-shared（否则静默不生效）', () => {
    for (const p of [
      'nav-bar/nav-bar.json',
      'bottom-sheet-skyline/bottom-sheet-skyline.json',
      'user-sheet/user-sheet.json',
    ]) {
      const raw = readFileSync(new URL(p, import.meta.url), 'utf-8')
      /* user-sheet 的 styleIsolation 写在 TS 的 options 里，见下一条 */
      if (p.startsWith('user-sheet/')) continue
      expect(raw.includes('"styleIsolation": "apply-shared"'), p + ' 没开 apply-shared').toBe(true)
    }
    const userSheetTs = readFileSync(new URL('user-sheet/user-sheet.ts', import.meta.url), 'utf-8')
    expect(userSheetTs).toContain("styleIsolation: 'apply-shared'")
  })
})
