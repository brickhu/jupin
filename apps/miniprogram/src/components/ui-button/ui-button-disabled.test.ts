import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { VARIANTS } from './ui-button-variants'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const CSS = readFileSync(DIR + 'ui-button.wxss', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ')

/** 取一条**精确 selector** 的声明体，避免 `.ub-disabled` 误命中 `.ub-disabled.ub-fill` */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const hit = new RegExp(escaped + '\\s*\\{([^}]*)\\}').exec(CSS)
  if (!hit) throw new Error('找不到按钮样式规则：' + selector)
  return hit[1] ?? ''
}

/**
 * ⭐ 禁用态的统一规则：
 *   · 所有 variant 都不带高光渐变；
 *   · 有底的 fill / glass 用同一个 alpha 变量同时算背景与边框（必须是同一条 color-mix），
 *     无底的 outline / ghost 则背景与边框同为 transparent。
 */
describe('ui-button 禁用态', () => {
  it('通用 disabled 规则去掉 background-image，所有 variant 的禁用块都没有渐变', () => {
    expect(rule('.ub-disabled')).toContain('background-image: none')
    for (const variant of VARIANTS) {
      const block = rule('.ub-disabled.ub-' + variant)
      expect(block, variant).not.toContain('linear-gradient')
      expect(block, variant).not.toContain('radial-gradient')
    }
  })

  it.each([
    ['fill', '50%'],
    ['glass', '2.5%'],
  ] as const)('%s：背景与边框共用 --ub-disabled-alpha = %s', (variant, alpha) => {
    const block = rule('.ub-disabled.ub-' + variant)
    const mix = 'color-mix(in srgb, var(--ub-bg) var(--ub-disabled-alpha), transparent)'
    expect(block).toContain('--ub-disabled-alpha: ' + alpha + ';')
    expect(block).toContain('background-color: ' + mix + ';')
    expect(block).toContain('border-color: ' + mix + ';')
  })

  it.each(['outline', 'ghost'] as const)('%s：无底禁用态的边框与背景同为 transparent', (variant) => {
    const block = rule('.ub-disabled.ub-' + variant)
    expect(block).toContain('background-color: transparent;')
    expect(block).toContain('border-color: transparent;')
  })
})
