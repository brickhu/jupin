import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  DRAG_CLOSE_PX,
  clampDragOffset,
  dragGrowStyle,
  effectiveWindowMode,
  grabBarStyle,
  hasStepHeight,
  largeWindowHeight,
  normalizeHeight,
  normalizeMode,
  normalizeWindowMetrics,
  shouldCloseOnDrag,
  shouldCollapseOnDrag,
  shouldExpandOnDrag,
  windowStyleOf,
} from './half-screen-dialog-model'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (file: string) => readFileSync(DIR + file, 'utf-8')
const TS = read('half-screen-dialog.ts')
const WXML = read('half-screen-dialog.wxml')
const JSON_SRC = JSON.parse(read('half-screen-dialog.json')) as Record<string, unknown>
const APP_WXSS = readFileSync(new URL('../../app.wxss', import.meta.url), 'utf-8')
const UI_KIT = readFileSync(new URL('../../pages/ui-kit/ui-kit.wxml', import.meta.url), 'utf-8')
const UI_KIT_TS = readFileSync(new URL('../../pages/ui-kit/ui-kit.ts', import.meta.url), 'utf-8')
const METRICS = { statusBarHeight: 44, screenHeight: 812 }

describe('half-screen-dialog 窗口模式', () => {
  it('mode 只认 fixed / large / fit-content，其余回退 fit-content', () => {
    for (const mode of ['fixed', 'large', 'fit-content'] as const) expect(normalizeMode(mode)).toBe(mode)
    for (const bad of [undefined, null, '', 'FIXED', 'bottomFixed', 'buttonWrap']) {
      expect(normalizeMode(bad)).toBe('fit-content')
    }
    expect(TS).toContain("mode: { type: String, value: 'fit-content' }")
  })

  it('grabber 窗口可选 fit-content / large；无 grabber 的 large 回退 fit-content', () => {
    expect(effectiveWindowMode('large', true)).toBe('large')
    expect(effectiveWindowMode('large', false)).toBe('fit-content')
    expect(effectiveWindowMode('large', undefined)).toBe('fit-content')
    expect(effectiveWindowMode('fixed', false)).toBe('fixed')
    expect(effectiveWindowMode('fixed', true)).toBe('large')
    expect(effectiveWindowMode('fit-content', true)).toBe('fit-content')
    expect(effectiveWindowMode('fit-content', false)).toBe('fit-content')
    expect(TS).toContain('effectiveWindowMode(this.data.mode, this.data.grabber)')
  })

  it('fit-content：内容撑高、height:auto、max-height:85vh', () => {
    expect(windowStyleOf({ mode: 'fit-content', metrics: METRICS })).toBe(
      'top:auto;height:auto;max-height:85vh;',
    )
    expect(WXML).toContain('{{windowStyle}}')
  })

  it('large：高度 = screenHeight - statusBarHeight，拿不到时退用 top:statusBar+bottom:0', () => {
    expect(largeWindowHeight(METRICS)).toBe(768)
    expect(windowStyleOf({ mode: 'large', metrics: METRICS })).toBe(
      'top:auto;height:768px;max-height:none;',
    )
    const style = windowStyleOf({ mode: 'large', metrics: { statusBarHeight: 24, screenHeight: 0 } })
    expect(style).toContain('top:24px;')
    expect(style).toContain('max-height:none;')
  })

  it('fixed：外部 height 决定高度；max-height 用状态条高度兜顶', () => {
    expect(TS).toContain('height: { type: String, value: \'\' }')
    expect(normalizeHeight(480)).toBe('480px')
    expect(normalizeHeight('50vh')).toBe('50vh')
    expect(normalizeHeight('')).toBe('60vh')
    expect(windowStyleOf({ mode: 'fixed', height: '48vh', metrics: METRICS })).toBe(
      'top:auto;height:48vh;max-height:calc(100vh - 44px);',
    )
  })

  it('large + height 是两段式：初始 height，expanded 到全屏；fit-content 永远 85vh 上限', () => {
    expect(hasStepHeight('44vh')).toBe(true)
    expect(hasStepHeight('')).toBe(false)
    expect(hasStepHeight(0)).toBe(false)
    expect(windowStyleOf({ mode: 'large', height: '44vh', metrics: METRICS })).toBe(
      'top:auto;height:44vh;max-height:calc(100vh - 44px);',
    )
    expect(
      windowStyleOf({ mode: 'large', height: '44vh', expanded: true, metrics: METRICS }),
    ).toBe('top:auto;height:768px;max-height:none;')
    expect(windowStyleOf({ mode: 'fit-content', height: '44vh', metrics: METRICS })).toBe(
      'top:auto;height:auto;max-height:85vh;',
    )
  })

  it('窗口信息归一化：缺 screenHeight 用 windowHeight + statusBar，异常值有兜底', () => {
    expect(normalizeWindowMetrics({ statusBarHeight: 44, screenHeight: 812 })).toEqual(METRICS)
    expect(normalizeWindowMetrics({ statusBarHeight: 24, windowHeight: 700 })).toEqual({
      statusBarHeight: 24,
      screenHeight: 724,
    })
    expect(normalizeWindowMetrics(null)).toEqual({ statusBarHeight: 20, screenHeight: 0 })
  })
})

describe('half-screen-dialog 的 grabber 与上滑展开', () => {
  it('grabber=true 决定抓手显示与 title 失效，与 mode 选择无关', () => {
    expect(TS).toContain('return this.data.grabber === true')
    expect(WXML).toContain('wx:if="{{grabber}}"')
    expect(WXML).toContain('wx:if="{{title && !grabber}}"')
    expect(TS).toContain("'mode, height, grabber, expanded'")
    expect(TS).not.toContain('expandable')
    expect(TS).not.toContain('expandHeight')
    expect(TS.match(/if \(!this\.canGrab\(\)\) return/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
  })

  it('上滑展开只属 large + height 两段式（grabber=true 就行），fit-content 不上滑', () => {
    expect(TS).toContain("this.data.windowMode === 'large' &&")
    expect(TS).toContain('hasStepHeight(this.data.height)')
    expect(TS).toContain('shouldExpandOnDrag(p.dragDeltaY')
    expect(TS).toContain("this.requestClose('drag')")
  })

  it('上滑阀值与下拉阈值同用 56px；已展开时下拉先收回', () => {
    expect(DRAG_CLOSE_PX).toBe(56)
    expect(shouldExpandOnDrag(-56, true, false)).toBe(true)
    expect(shouldExpandOnDrag(-55.9, true, false)).toBe(false)
    expect(shouldExpandOnDrag(-56, false, false)).toBe(false)
    expect(shouldExpandOnDrag(-56, true, true)).toBe(false)
    expect(shouldCollapseOnDrag(56, true)).toBe(true)
    expect(shouldCollapseOnDrag(55, true)).toBe(false)
    expect(shouldCollapseOnDrag(56, false)).toBe(false)
    expect(TS).toContain('shouldExpandOnDrag(p.dragDeltaY, true, false)')
    expect(TS).toContain('hasStepHeight(this.data.height)')
    expect(TS).toContain('shouldCollapseOnDrag(p.dragOffset, true)')
  })

  it('已删除 expandable / expandHeight：两段式由 large + hasStepHeight(height) 判定', () => {
    expect(TS).not.toContain('expandable')
    expect(TS).not.toContain('expandHeight')
    expect(TS).toContain('windowMode === \'large\' && hasStepHeight(this.data.height) && this.data.expanded === true')
  })

  it('下拉关闭、未到阈值回弹；抓手条透明度以 20% 为基线（下滑到 40%，上滑到 0%）', () => {
    expect(clampDragOffset(-10)).toBe(0)
    expect(clampDragOffset(32)).toBe(32)
    expect(shouldCloseOnDrag(55.9)).toBe(false)
    expect(shouldCloseOnDrag(56)).toBe(true)
    expect(grabBarStyle(0)).toBe('opacity:var(--opacity-20);')
    expect(grabBarStyle(28)).toBe('opacity:var(--opacity-30);')
    expect(grabBarStyle(56)).toBe('opacity:var(--opacity-40);')
    expect(grabBarStyle(999)).toBe('opacity:var(--opacity-40);')
    expect(grabBarStyle(-28)).toBe('opacity:var(--opacity-10);')
    expect(grabBarStyle(-56)).toBe('opacity:0;')
    expect(grabBarStyle(-999)).toBe('opacity:0;')
    expect(grabBarStyle(14)).toBe('opacity:0.25;')
    expect(grabBarStyle(Number.NaN)).toBe('opacity:var(--opacity-20);')
    expect(TS).toContain('this.bounceBack()')
  })

  it('上滑跟手：large 两段式高度随手指增长（底边贴底、顶边走 Y 轴）', () => {
    expect(dragGrowStyle('44vh', 10)).toBe('transition:none;height:calc(44vh + 10px);')
    expect(dragGrowStyle('44vh', 0)).toBe('')
    expect(dragGrowStyle('44vh', -10)).toBe('')
    expect(TS).toContain('dragGrowStyle(this.data.height, -safeDelta)')
    expect(TS).toContain('!this.data.expanded &&')
    expect(WXML.indexOf('{{windowStyle}}{{panelStyle}}')).toBeGreaterThan(-1)
  })
})

describe('grabber 单击（快速下滑一步）', () => {
  it('不依赖 bindtap：touchend 无位移抬手直接走 onGrabberTap，touchcancel 走取消', () => {
    expect(WXML).toContain('catchtouchend="onDragEnd" catchtouchcancel="onDragCancel"')
    expect(WXML).not.toContain('bindtap="onGrabberTap"')
    const endBlock = TS.slice(TS.indexOf('onDragEnd() {'), TS.indexOf('onDragCancel() {'))
    expect(endBlock).toContain('this.onGrabberTap()')
    expect(TS).toContain('onDragCancel() {')
    expect(TS).toContain('const DRAG_TAP_SLOP_PX = 4')
    expect(TS).toContain('if (Math.abs(safeDelta) > DRAG_TAP_SLOP_PX) p.dragMoved = true')
    expect(TS).toContain('if (!p.dragMoved) {')
    expect(TS).toContain('if (p.dragMoved) {')
  })

  it('展开态只收回到 fixed 半屏第一步；一步打开的半屏 / large 直接隐藏', () => {
    const tapStart = TS.indexOf('onGrabberTap() {')
    const collapseDef = TS.indexOf('collapseFromExpanded() {', tapStart)
    expect(tapStart).toBeGreaterThan(-1)
    expect(collapseDef).toBeGreaterThan(tapStart)
    const tap = TS.slice(tapStart, collapseDef)
    expect(tap).toContain('if (this.data.expanded)')
    expect(tap.indexOf('if (this.data.expanded)')).toBeLessThan(tap.indexOf('this.requestClose'))
    expect(tap).toContain('this.collapseFromExpanded()')
    expect(tap).toContain("this.requestClose('grabber')")
  })
})

describe('half-screen-dialog 统一自关闭', () => {
  it('requestClose 里先 setData({ show:false })，再 triggerEvent close', () => {
    const block = TS.slice(TS.indexOf('requestClose(source: string)'), TS.indexOf('toggle(open: boolean)'))
    expect(block).toContain('this.setData({ show: false })')
    expect(block).toContain("this.triggerEvent('close', { source })")
    expect(block.indexOf('this.setData({ show: false })')).toBeLessThan(
      block.indexOf("this.triggerEvent('close', { source })"),
    )
  })

  it('遮罩 / 按钮 / 拖动都走同一个 requestClose，不由父组件决定是否关', () => {
    expect(TS).toContain("this.requestClose('mask')")
    expect(TS).toContain("this.requestClose('button')")
    expect(TS).toContain("this.requestClose('drag')")
    expect((TS.match(/this\.triggerEvent\('close'/g) ?? []).length).toBe(1)
    expect(TS).toContain('show: {')
    expect(TS).toContain('this.toggle(value === true)')
  })

  it('ui-kit 关闭回调仍同步页面开关，以便下一次重新打开', () => {
    expect(UI_KIT).toContain('bind:close="onHalfScreenClose"')
    expect(UI_KIT_TS).toContain('this.setData({ halfShow: false })')
  })
})

describe('half-screen-dialog 的精简标题条与安全区', () => {
  const props = TS.slice(TS.indexOf('properties:'), TS.indexOf('data:'))
  it('只保留 titlebar / content / footer 槽位；去掉 desc / tips / actions / footer-extra 等', () => {
    for (const removed of ['subtitle:', 'desc:', 'tips:', 'large:', 'bottomFixed:', 'buttonWrap:']) {
      expect(props).not.toContain(removed)
    }
    for (const removed of ['desc', 'tips', 'actions', 'footer-extra']) expect(WXML).not.toContain(removed)
    for (const kept of ['titlebar', 'content', 'footer']) expect(WXML).toContain(`name="${kept}"`)
    expect(WXML).not.toContain('name="title"')
  })

  it('默认标题条左标题、右关闭；title 为空时整条不显示', () => {
    expect(WXML).toContain(
      'wx:if="{{title && !grabber}}" class="hsd-titlebar-default flex items-center justify-between',
    )
    expect(WXML.indexOf('>{{title}}<')).toBeLessThan(WXML.indexOf('bindtap="onCloseTap"'))
    expect(WXML).toContain('aria-label="{{copy.close}}"')
    expect(WXML).toContain('aria-role="button"')
    expect(WXML).toContain('name="local:close"')
    expect(JSON_SRC.usingComponents).toEqual({ 'ui-icon': '/components/ui-icon/ui-icon' })
    expect(WXML).toContain('min-h-4n')
    expect(WXML).not.toContain('min-h-[56px]')
    expect(UI_KIT).toContain('slot="titlebar" class="flex items-center justify-between min-h-4n"')
  })

  it('默认关闭钮为 24×24px ghost 点击区，图标 16×16px，默认不带文字', () => {
    expect(WXML).toContain('flex-none w-[24px] h-[24px] flex items-center justify-center bg-transparent rounded-full')
    expect(WXML).toContain('aria-label="{{copy.close}}"')
    expect(WXML).toContain('<ui-icon name="local:close" class="text-md leading-none" />')
    expect(WXML).not.toContain('>关闭<')
    expect(WXML).toContain('aria-label="{{copy.close}}" hover-class="opacity-60" bindtap="onCloseTap">')
    expect(WXML).not.toMatch(/aria-label="\{\{copy\.close\}\}"[^>]*catchtouchstart/)
  })

  it('抓手行总高 36px；条固定 4px 高 / 2px 圆角 / page-on，拖动只改透明度不变形', () => {
    expect(WXML).toContain('flex-none flex h-2.25n items-center justify-center')
    expect(WXML).toContain('w-[40px] h-[4px] rounded-[2px] bg-page-on')
    expect(WXML).not.toContain('bg-page-2')
    expect(WXML).toContain('style="{{grabberFull && !grabberShowBar ? \'opacity:0;\' : grabBarStyle}}"')
    expect(WXML).toContain('flex-none px-6')
    expect(WXML).not.toContain('pt-3 pb-4')
  })

  it('全屏静止时灰条 opacity 0；抓手行左侧 24×24 全圆角 glass 灰底收起按钮显示，中间 12×12 图标', () => {
    expect(WXML).not.toContain('wx:if="{{grabberFull}}"')
    expect(WXML).toContain('opacity:{{grabberFull && !grabberShowBar ? 1 : 0}};')
    expect(WXML).toContain('absolute left-2 w-[24px] h-[24px]')
    expect(WXML).toContain('top:50%;transform:translateY(-50%);')
    expect(WXML).toContain('aria-label="{{copy.collapse}}"')
    expect(WXML).not.toContain('right:calc(50% + 24px)')
    expect(WXML).toContain('w-[24px] h-[24px] box-border rounded-full flex items-center justify-center bg-page-on/5')
    expect(WXML).not.toContain('border-[2rpx] border-solid border-page-on/50')
    expect(WXML).toContain('name="local:dropdown"')
    expect(WXML).toContain('text-xs leading-none text-page-on"')
    expect(WXML).toContain('backdrop-filter:blur(20rpx)')
    expect(WXML).toContain('transition-opacity duration-[220ms] ease-out')
    expect(TS).toContain('grabberFull')
    expect(TS).toContain('grabberShowBar: safeDelta > 0')
    expect(TS).toContain('windowMode === \'large\' && (!hasStepHeight(this.data.height) || expanded)')
  })

  it('grabber 生效时 title 失效：只能由 titlebar 插槽提供标题内容', () => {
    expect(WXML).toContain(
      'wx:if="{{title && !grabber}}"',
    )
    expect(UI_KIT).toContain('<view wx:if="{{halfCustomTitlebar}}" slot="titlebar"')
    expect(UI_KIT).toContain('grabber 生效时 title 失效，只认 titlebar 插槽')
    for (const key of ["case 'grabber-fit':", "case 'grabber-large':", "case 'grabber-step':"]) {
      const start = UI_KIT_TS.indexOf(key)
      const next = UI_KIT_TS.indexOf('\n    case ', start + key.length)
      const block = UI_KIT_TS.slice(start, next < 0 ? undefined : next)
      expect(block, key).toContain('customTitlebar: true')
    }
  })

  it('titlebar 插槽有内容时默认 title 条被 :empty 相邻规则隐藏', () => {
    expect(WXML).toContain('<slot name="titlebar" />')
    expect(WXML).toContain('class="hsd-titlebar-slot"')
    expect(APP_WXSS).toContain('.hsd-titlebar-slot:empty { display: none; }')
    expect(APP_WXSS).toContain('.hsd-titlebar-slot:not(:empty) + .hsd-titlebar-default { display: none; }')
    expect(APP_WXSS).toContain('.hsd-footer-slot:empty { display: none; }')
  })

  it('底部统一 safe-area inset；顶部通过 statusBarHeight 算出安全高度', () => {
    expect(WXML).toContain('padding-bottom:constant(safe-area-inset-bottom)')
    expect(WXML).toContain('padding-bottom:env(safe-area-inset-bottom)')
    expect(WXML).toContain('{{windowStyle}}')
    expect(TS).toContain('normalizeWindowMetrics')
    expect(TS).toContain('windowStyleOf')
    expect(windowStyleOf({ mode: 'large', metrics: METRICS })).toContain('height:768px')
  })

  it('footer 槽的安全区外底边距只有 12px（上 16 / 左右 24）', () => {
    expect(WXML).toContain('class="hsd-footer-slot flex-none px-6 pt-4 pb-2"')
    expect(WXML).not.toContain('hsd-footer-slot flex-none px-6 pt-4 pb-6')
  })

  it('面板根接拖动并拦底页滚动；content 仍可独立滚动，边界才把手势交给面板', () => {
    expect(WXML).toContain('<scroll-view')
    expect(WXML).toContain('scroll-y="true"')
    const panel = WXML.slice(WXML.indexOf('z-[1]'), WXML.indexOf('<view wx:if="{{windowMode', WXML.indexOf('z-[1]')))
    expect(panel).toContain('catchtouchmove="onDragMove"')
    expect(panel).toContain('bindtouchstart="onPanelDragStart"')
    expect(panel).toContain('bindtouchend="onDragEnd"')
    const scroll = WXML.slice(WXML.indexOf('<scroll-view'), WXML.indexOf('</scroll-view>'))
    expect(scroll).toContain('bindscroll="onContentScroll"')
    expect(scroll).toContain('bindtouchmove="onContentTouchMove"')
    expect(scroll).not.toContain('catchtouchmove')
    expect(scroll).not.toContain('px-6')
    expect(UI_KIT).toContain('<view slot="content" class="px-6">')
  })

  it('主题工具类、styleIsolation、多 slot 与 220ms 收起动画保持', () => {
    for (const token of ['bg-page-1', 'text-page-on', 'rounded-t-xl', 'border-page-2', 'border-2', 'border-solid', 'shadow-float']) {
      expect(WXML).toContain(token)
    }
    expect(WXML).not.toContain('rounded-lg')
    expect(WXML).not.toContain('rounded-b-')
    expect(WXML).not.toContain('rounded-t-lg')
    expect(WXML).not.toContain('rounded-xl')
    expect(JSON_SRC.component).toBe(true)
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
    expect(TS).toContain('multipleSlots: true')
    expect(WXML).toContain('duration-[220ms]')
    expect(TS).toContain('this.setData({ mounted: false })')
  })
})
