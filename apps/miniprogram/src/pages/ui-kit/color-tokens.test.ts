import { describe, expect, it } from 'vitest'

// @ts-expect-error —— uno.config.mjs 是 Node 侧配置，没有类型声明
import { rawTheme } from '../../../uno.config.mjs'

import { COLOR_TOKENS } from './color-tokens'

/**
 * ⭐ 守门：ui-kit 的日间/夜间清单必须和 `uno.config.mjs` 的 rawTheme.colors 完全一致。
 *
 * ⚠️ 页面侧读不到 Node 配置，只能镜像一份静态清单；这份测试防止「配置改了色 /
 *    dark 覆盖了，ui-kit 还是旧的」。比对名称 + light + dark（没有 dark 覆盖的 token
 *    夜间沿用 light，和 preflights 的行为一致）。
 */
type ColorNode = string | { DEFAULT?: string; dark?: string; [key: string]: ColorNode | undefined }

function expectedTokens(): Array<{ name: string; light: string; dark: string }> {
  const colors = (rawTheme as { colors: Record<string, ColorNode> }).colors
  const light = new Map<string, string>()
  const dark = new Map<string, string>()
  const walk = (node: ColorNode, path: string[]): void => {
    if (typeof node === 'string') {
      light.set(path.join('-'), node)
      return
    }
    if (typeof node.DEFAULT === 'string') light.set(path.join('-'), node.DEFAULT)
    if (typeof node.dark === 'string') dark.set(path.join('-'), node.dark)
    for (const [key, child] of Object.entries(node)) {
      if (key === 'DEFAULT' || key === 'dark' || child === undefined) continue
      walk(child, path.concat(key))
    }
  }
  for (const [group, node] of Object.entries(colors)) walk(node, [group])
  return [...light.entries()].map(([name, lightValue]) => ({
    name,
    light: lightValue,
    dark: dark.get(name) ?? lightValue,
  }))
}

describe('ui-kit 颜色 token 清单', () => {
  it('⭐ 覆盖 rawTheme.colors 的全部 token，且 light / dark 值与配置一致', () => {
    const actual = COLOR_TOKENS.map((t) => ({ name: t.name, light: t.light, dark: t.dark })).sort(
      (a, b) => a.name.localeCompare(b.name),
    )
    const expected = expectedTokens().sort((a, b) => a.name.localeCompare(b.name))
    expect(actual).toEqual(expected)
  })

  it('cssVar 都是 --colors-<name>，没有重复项', () => {
    const names = new Set<string>()
    for (const t of COLOR_TOKENS) {
      expect(t.cssVar).toBe('--colors-' + t.name)
      expect(names.has(t.name)).toBe(false)
      names.add(t.name)
    }
  })
})
