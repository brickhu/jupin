import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../', import.meta.url))
const COMPONENTS = join(SRC, 'components')

/**
 * ⭐ 2026-12 起：新界面一律 WXML + UnoCSS，不新建 WXSS。
 *    这里只允许「平台默认皮肤 / safe-area / :host / 复杂动画」这几类既有的例外。
 *    新组件要加 WXSS 时，必须先把例外写进 styling-decision.md，再更新这份白名单。
 */
const ALLOWED = new Set([
  'player',
  'ui-button',
  'share',
  'profile-form',
  'sentence-list',
  'ui-icon',
  'bottom-sheet',
])

describe('组件 WXSS —— 新界面不许再加', () => {
  it('只有白名单组件允许有 WXSS', () => {
    const bad: string[] = []
    for (const name of readdirSync(COMPONENTS)) {
      const dir = join(COMPONENTS, name)
      if (!statSync(dir).isDirectory()) continue
      const files = readdirSync(dir).filter((f) => f.endsWith('.wxss'))
      if (files.length && !ALLOWED.has(name)) bad.push(relative(SRC, join(dir, files[0] ?? '')))
    }
    expect(
      bad,
      '新界面请只用 UnoCSS；确属平台例外，先更新 styling-decision.md 再改白名单：\n' + bad.join('\n'),
    ).toEqual([])
  })
})
