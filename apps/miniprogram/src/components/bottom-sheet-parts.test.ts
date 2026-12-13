import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const DISPATCH_TS = read('bottom-sheet/bottom-sheet.ts')
const DISPATCH_WXML = read('bottom-sheet/bottom-sheet.wxml')
const SKY_WXML = read('bottom-sheet-skyline/bottom-sheet-skyline.wxml')
const SKY_TS = read('bottom-sheet-skyline/bottom-sheet-skyline.ts')

describe('bottom-sheet', () => {
  it('⭐ 只走 Skyline 实现', () => {
    expect(DISPATCH_WXML).toContain('<bottom-sheet-skyline')
    expect(DISPATCH_WXML).not.toContain('webview')
  })

  it('⭐ Skyline 分支用 worklet + gesture handler', () => {
    expect(SKY_WXML).toContain('id="bs-root"')
    expect(SKY_WXML).toContain('pan-gesture-handler')
    expect(SKY_WXML).toContain('vertical-drag-gesture-handler')
    expect(SKY_WXML).toContain('worklet:ongesture="handlePan"')
    expect(SKY_WXML).toContain('simultaneousHandlers')
    expect(SKY_TS).toContain('shared(')
    expect(SKY_TS).toContain('applyAnimatedStyle')
    expect(SKY_TS).toContain('shouldScrollViewResponse')
    expect(SKY_TS).toContain('runOnJS')
  })

})
