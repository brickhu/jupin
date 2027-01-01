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
 *   · 外壳必须是 half-screen-dialog（词头 titlebar 槽 / 正文 content 槽 / 操作 footer 槽）；
 *   · 正文滚动与边界交手势走 half-screen 自带 scroll-view；
 *   · 底部按钮两态；
 *   · 加入 / 移除都走服务端接口。
 */
describe('词典查看组件', () => {
  it('用 half-screen-dialog 外壳（large + grabber 直接全屏），词头 / 正文 / 操作进对应槽位', () => {
    expect(JSON_SRC.usingComponents['half-screen-dialog']).toBe('/components/half-screen-dialog/half-screen-dialog')
    expect(JSON_SRC.usingComponents['bottom-sheet']).toBeUndefined()
    expect(WXML).toContain('<half-screen-dialog show="{{show}}" mode="large" grabber="{{true}}" bind:close="onClose">')
    for (const slot of ['titlebar', 'content', 'footer']) expect(WXML).toContain(`slot="${slot}"`)
    expect(WXML).not.toContain('<scroll-view')
    expect(WXML).not.toContain('drag-key=')
  })

  it('词头放 titlebar 槽（滚动区外），正文 content 自己保 px-4', () => {
    expect(WXML).toContain('<view slot="titlebar" class="flex items-center pb-2">')
    expect(WXML).toContain('<view slot="content" class="px-4 pt-1">')
    expect(WXML).not.toContain('sticky top-0')
    expect(WXML).not.toContain('height:calc(88vh - 20px)')
  })

  it('底部按钮两态：加入 / 从生词本移除，放 half-screen footer 槽', () => {
    expect(WXML).toContain('copy.addToVocab')
    expect(WXML).toContain('copy.removeFromVocab')
    expect(WXML).toContain('<view slot="footer">')
    expect(WXML).not.toContain('linear-gradient(to bottom, transparent, var(--colors-page-1) 40%)')
    expect(WXML).not.toContain('h-[260rpx]')
    expect(TS).toContain('addVocabWord')
    expect(TS).toContain('removeVocabWord')
  })

  it('发音按钮：ghost + <sound>，size=lg，与「美」间距 0；常态跟随字体色、播放中 accent 闪烁', () => {
    expect(WXML).toContain('size="lg"')
    expect(WXML).not.toContain('ml-2 {{speaking')
    expect(WXML).toContain('text-lg')
    expect(JSON_SRC.usingComponents['ui-button']).toBe('/components/ui-button/ui-button')
    expect(WXML).toContain('local:sound')
    expect(WXML).toContain('variant="ghost"')
    expect(WXML).toContain("speaking ? 'text-accent animate-pulse' : 'text-page-on'")
    expect(WXML).toContain('style="--btn-bg:currentColor"')
    expect(WXML).not.toContain("speaking ? 'accent' : 'primary'")
    expect(TS).toContain('speaking')
    expect(TS).toContain('stopVoiceAndWordAudio()')
  })

  it('词典加载期间在滚动区居中画 spinner', () => {
    expect(JSON_SRC.usingComponents.spinner).toBe('/components/spinner/spinner')
    expect(WXML).toContain('wx:if="{{loading}}"')
    expect(WXML).toContain('<spinner size="56rpx" />')
    expect(WXML).toContain('items-center justify-center')
    expect(TS).toContain('loading: true')
    expect(TS).toContain('loading: false')
  })

  it('加载期间底部按钮还在 footer 槽里，文案置灰 disabled', () => {
    expect(WXML).toContain('loading ? copy.loading')
    expect(WXML).toContain('loading || !addable')
    expect(WXML).not.toContain('bottom:calc(208rpx')
    expect(TS).toContain('this.data.loading')
  })

  it('左侧词性 / 变体标签列最小宽度 20vw', () => {
    expect(WXML).toContain('min-w-[20vw]')
    expect(WXML).not.toContain('w-2.25n')
  })

  it('字号只用三档：标题 36（text-lg）/ 正文 28（text-sm）/ 辅助 24（text-xs）', () => {
    expect(WXML).not.toContain('text-[22rpx]')
    expect(WXML).not.toContain('text-[26rpx]')
    expect(WXML).not.toContain('text-[28rpx]')
    expect(WXML).not.toContain('text-28rpx')
    expect(WXML).toContain('text-lg')
    expect(WXML).toContain('text-sm')
    expect(WXML).toContain('text-xs')
  })

  it('删掉手写 sheet-drag 桥：滚动与边界交手势都由 half-screen content scroll-view 统一处理', () => {
    expect(TS).not.toContain('sheetDragOf')
    expect(TS).not.toContain('onSheetScroll')
    expect(TS).not.toContain('sheetScrollTop')
    expect(WXML).not.toContain('onSheetTouchMove')
    expect(WXML).not.toContain('id="dict-sheet"')
    expect(WXML).not.toContain('drag-key="dict"')
  })

  it('词性 / 例句高亮 / AI 释义都用 lib/dict-view 的纯函数', () => {
    expect(TS).toContain('parseSenses')
    expect(TS).toContain('highlightWordSegments')
    expect(TS).toContain('parseAiDefinition')
    expect(TS).toContain('displayWordOf')
  })
})
