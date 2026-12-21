import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const CSS = readFileSync(fileURLToPath(new URL('./ui-button.wxss', import.meta.url)), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')

/** 取精确 selector 的声明体（只在行首命中，避免 `.ub-disabled.ub-outline` 混进来） */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const hit = new RegExp('(?:^|\\n)\\s*' + escaped + '\\s*\\{([^}]*)\\}').exec(CSS)
  if (!hit) throw new Error('找不到按钮样式规则：' + selector)
  return hit[1] ?? ''
}

describe('ui-button outline 配色', () => {
  it('边框与文字共用 --ub-outline（default 在 buttonStyle 里把它指向 --ub-fg）', () => {
    const block = rule('.ub-outline')
    expect(block).toContain('border-color: var(--ub-outline);')
    expect(block).toContain('color: var(--ub-outline);')
  })

  it('禁用态 outline 的淡化色也跟随 --ub-outline', () => {
    const block = rule('.ub-disabled.ub-outline')
    expect(block).toContain('color: var(--ub-outline);')
    expect(block).toContain('color: color-mix(in srgb, var(--ub-outline) 50%, transparent);')
  })
})
