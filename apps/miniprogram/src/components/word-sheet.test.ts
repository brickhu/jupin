import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./word-sheet/', import.meta.url))
const read = (f: string) => readFileSync(DIR + f, 'utf-8')
const TS = read('word-sheet.ts')
const WXML = read('word-sheet.wxml')
const JSON_SRC = JSON.parse(read('word-sheet.json')) as {
  usingComponents: Record<string, string>
}

/**
 * 词典查看组件的守门：
 *   · 外壳必须是 bottom-sheet（用户要求与下拉关闭同一套交互）；
 *   · 长内容必须 drag-from-grab（否则 scroll-view 滚不动）；
 *   · 底部按钮两态 + 底部渐变遮罩；
 *   · 加入 / 移除都走服务端接口。
 */
describe('词典查看组件', () => {
  it('用 bottom-sheet 外壳，且只从抓手下拉（内容可滚）', () => {
    expect(JSON_SRC.usingComponents['bottom-sheet']).toBe('/components/bottom-sheet/bottom-sheet')
    expect(WXML).toContain('<bottom-sheet id="dict-sheet" drag-key="dict" show="{{show}}"')
    expect(WXML).toContain('drag-from-grab="{{true}}"')
    expect(WXML).toContain('bind:close="onClose"')
  })

  it('顶部词头固定（sticky）并自带 padding；滚动区 px-md + 固定高度', () => {
    expect(WXML).toContain('sticky top-0')
    expect(WXML).toContain('px-md pb-sm')
    expect(WXML).toContain('height:calc(88vh - 20px)')
    expect(WXML).toContain('bottom-0 box-border">')
    expect(WXML).toContain('px-md pt-[8rpx]')
  })

  it('底部按钮两态：加入 / 从生词本移除，并带 bg-page 渐变遮罩', () => {
    expect(WXML).toContain('加入生词本')
    expect(WXML).toContain('从生词本移除')
    expect(WXML).toContain('linear-gradient(to bottom, transparent, var(--colors-page) 40%)')
    expect(WXML).toContain('h-[260rpx]')
    expect(WXML).toContain('px-[40rpx] pt-[80rpx]')
    expect(WXML).toContain('padding-bottom:calc(40rpx + env(safe-area-inset-bottom))')
    expect(TS).toContain('addVocabWord')
    expect(TS).toContain('removeVocabWord')
  })

  it('发音按钮：ghost + <sound>，size=lg，与「美」间距 0；常态跟随字体色、播放中 accent 闪烁', () => {
    expect(WXML).toContain('size="lg"')
    expect(WXML).not.toContain('ml-sm {{speaking')
    expect(WXML).toContain('text-lg')
    expect(JSON_SRC.usingComponents['ui-button']).toBe('/components/ui-button/ui-button')
    expect(WXML).toContain('local:sound')
    expect(WXML).toContain('variant="ghost"')
    expect(WXML).toContain("speaking ? 'text-accent animate-pulse' : 'text-page-on'")
    expect(WXML).toContain('style="--btn-bg:currentColor"')
    expect(WXML).not.toContain("speaking ? 'accent' : 'primary'")
    expect(TS).toContain('speaking')
  })

  it('词典加载期间在滚动区居中画 spinner', () => {
    expect(JSON_SRC.usingComponents.spinner).toBe('/components/spinner/spinner')
    expect(WXML).toContain('wx:if="{{loading}}"')
    expect(WXML).toContain('<spinner size="56rpx" />')
    expect(WXML).toContain('items-center justify-center')
    expect(TS).toContain('loading: true')
    expect(TS).toContain('loading: false')
  })

  it('加载期间底部按钮可见但置灰 disabled（不盖住按钮）', () => {
    expect(WXML).toContain("loading ? '加载中…'")
    expect(WXML).toContain('loading || !addable')
    expect(WXML).toContain('style="bottom:calc(208rpx + env(safe-area-inset-bottom))"')
    expect(TS).toContain('this.data.loading')
  })

  it('左侧词性 / 变体标签列最小宽度 20vw', () => {
    expect(WXML).toContain('min-w-[20vw]')
    expect(WXML).not.toContain('w-[72rpx]')
  })

  it('字号只用三档：标题 36（text-lg）/ 正文 28（text-sm）/ 辅助 24（text-xs）', () => {
    expect(WXML).not.toContain('text-[22rpx]')
    expect(WXML).not.toContain('text-[26rpx]')
    expect(WXML).not.toContain('text-[28rpx]')
    expect(WXML).toContain('text-lg')
    expect(WXML).toContain('text-sm')
    expect(WXML).toContain('text-xs')
  })

  it('滚动区在 scrollTop<=0 时把下拉手势交给 bottom-sheet 整面板拖动', () => {
    expect(WXML).toContain('show-scrollbar="{{false}}"')
    expect(WXML).toContain('bindscroll="onSheetScroll"')
    expect(WXML).toContain('bindtouchmove="onSheetTouchMove"')
    expect(WXML).toContain('id="dict-sheet"')
    expect(TS).toContain('beginDrag')
    expect(TS).toContain('dragMove')
    expect(TS).toContain('dragEnd')
    expect(TS).toContain('sheetScrollTop')
    expect(TS).toContain("sheetDragOf('dict')")
    expect(WXML).toContain('drag-key="dict"')
  })

  it('词性 / 例句高亮 / AI 释义都用 lib/dict-view 的纯函数', () => {
    expect(TS).toContain('parseSenses')
    expect(TS).toContain('highlightWordSegments')
    expect(TS).toContain('parseAiDefinition')
    expect(TS).toContain('displayWordOf')
  })
})
