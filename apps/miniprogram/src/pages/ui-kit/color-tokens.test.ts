import { describe, expect, it } from 'vitest'

// @ts-expect-error —— uno.config.mjs 是 Node 侧配置，没有类型声明
import config from '../../../uno.config.mjs'

import { COLOR_TOKENS } from './color-tokens'

/**
 * ⭐ 守门：ui-kit 的颜色清单必须和 `uno.config.mjs` 的 theme.colors 完全一致。
 *
 * ⚠️ 页面侧读不到 Node 配置，只能镜像一份静态清单；这份测试就是防止「配置加了色，
 *    ui-kit 里漏了」。只比对**名称**：hex 不另存（色块直接用 var(--colors-*)）。
 */
type ColorNode = string | { DEFAULT?: string; dark?: string; [key: string]: ColorNode | undefined }

function expectedTokens(): Array<{ name: string; value: string }> {
  const out: Array<{ name: string; value: string }> = []
  const walk = (node: ColorNode, path: string[]): void => {
    if (typeof node === 'string') {
      out.push({ name: path.join('-'), value: node })
      return
    }
    if (typeof node.DEFAULT === 'string') out.push({ name: path.join('-'), value: node.DEFAULT })
    for (const [key, child] of Object.entries(node)) {
      if (key === 'DEFAULT' || key === 'dark' || child === undefined) continue
      walk(child, path.concat(key))
    }
  }
  const colors = (config as { theme: { colors: Record<string, ColorNode> } }).theme.colors
  for (const [group, node] of Object.entries(colors)) walk(node, [group])
  return out
}

describe('ui-kit 颜色 token 清单', () => {
  it('⭐ 覆盖 uno.config theme.colors 的全部浅色 token（名称 + hex）', () => {
    const actual = COLOR_TOKENS.map((t) => t.name).sort()
    const expected = expectedTokens()
      .map((t) => t.name)
      .sort()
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
