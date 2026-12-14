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

  it('⭐ 内容区可调 beginDrag / dragMove / dragEnd（scrollTop<=0 时接管下拉）', () => {
    expect(TS).toContain('beginDrag(clientY: number)')
    expect(TS).toContain('dragMove(clientY: number)')
    expect(TS).toContain('dragEnd()')
    expect(TS).toContain('registerSheetDrag')
    expect(TS).toContain('dragKey')
  })

  it('展开的 dragFromGrab 面板自己 catchtouchmove，避免手势漏给底层 player', () => {
    expect(WXML.match(/catchtouchmove="noop"/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
  })

  it('⭐ dragFromGrab：只有抓手挂 touch 事件，内容区可以滚动', () => {
    expect(TS).toContain('dragFromGrab')
    expect(WXML).toContain('wx:if="{{!dragFromGrab}}"')
    expect(WXML).toContain('wx:else')
    /** 抓手那条自己挂拖动；默认那条把整块包起来 */
    expect(WXML).toContain('bindtouchstart="onGrabStart"')
  })
})
