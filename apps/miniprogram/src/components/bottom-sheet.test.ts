import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const TS = readFileSync(DIR + 'bottom-sheet/bottom-sheet.ts', 'utf-8')
const WXML = readFileSync(DIR + 'bottom-sheet/bottom-sheet.wxml', 'utf-8')

/**
 * ⭐ 守门：拖动时写进 style 的 `panelStyle` 必须**以分号结尾**。
 *    WXML 是 `style="{{panelStyle}}{{topStyle}}...max-height:..."`；
 *    如果 panelStyle 结尾没有分号，下一个声明会粘到 `transition` 的值里
 *    （`transition: nonemax-height:92vh`）⇒ 整条 max-height 被吞掉，
 *    抽屉在拖动时突然缩回 78vh（用户 2026-12-14 报的「往上拖往下缩」）。
 */
describe('bottom-sheet 拖动样式', () => {
  it('拖动 / 回弹的 panelStyle 都以分号收尾', () => {
    expect(TS).toContain("transition: none;'")
    expect(TS).toContain("ease-out;'")
    expect(WXML).toContain('{{panelStyle}}')
    expect(WXML).toContain('max-height:')
  })

  it('拖动后的 tap 不会直接关掉抽屉（往上拖时位移被 clamp 成 0）', () => {
    expect(TS).toContain('dragMoved')
    expect(TS).toContain('if (dragMoved)')
  })
})
