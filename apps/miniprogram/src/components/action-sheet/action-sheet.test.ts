import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { normalizeMenus } from './action-sheet-model'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf-8')
const TS = read('action-sheet.ts')
const WXML = read('action-sheet.wxml')
const JSON_SRC = JSON.parse(read('action-sheet.json')) as {
  component?: boolean
  styleIsolation?: string
}

describe('action-sheet 菜单归一化', () => {
  it('label / desc / key / warn / disabled / openType 归一化，缺省 key 用原始下标兜底', () => {
    expect(
      normalizeMenus([
        { key: 'forward', label: '转发给好友', openType: 'share' },
        { label: '删除', desc: '删除后不可恢复', warn: true },
        { key: 7, label: '数字 key', disabled: true },
        { key: 'bad-type', label: '字段类型兜底', desc: 123, warn: 'yes', openType: 'getUserProfile' },
      ]),
    ).toEqual([
      { key: 'forward', label: '转发给好友', desc: '', warn: false, disabled: false, openType: 'share' },
      { key: '1', label: '删除', desc: '删除后不可恢复', warn: true, disabled: false, openType: '' },
      { key: '7', label: '数字 key', desc: '', warn: false, disabled: true, openType: '' },
      { key: 'bad-type', label: '字段类型兜底', desc: '', warn: false, disabled: false, openType: '' },
    ])
  })

  it('非数组 / 非对象 / 空 label 直接忽略，不产生空菜单行', () => {
    expect(normalizeMenus(undefined)).toEqual([])
    expect(normalizeMenus(null)).toEqual([])
    expect(normalizeMenus('menus')).toEqual([])
    expect(normalizeMenus([null, 1, 'x', {}, { label: '' }, { key: 'ok', label: '可用' }])).toEqual([
      { key: 'ok', label: '可用', desc: '', warn: false, disabled: false, openType: '' },
    ])
  })
})

describe('action-sheet 组件契约', () => {
  const props = TS.slice(TS.indexOf('properties: {'), TS.indexOf('data: {'))

  it('对外只保留 show / title / menus / showCancel / cancelText / maskClosable', () => {
    for (const name of ['show:', 'title:', 'menus:', 'showCancel:', 'cancelText:', 'maskClosable:']) {
      expect(props).toContain(name)
    }
    expect(props).not.toContain('actions:')
    expect(props).not.toContain('expandable:')
    expect(props).toContain('this.toggle(value === true)')
    expect(props).toContain('this.syncOverlay(value === true)')
    expect(props).toContain('this.syncMenus(value)')
    expect(props).toContain('this.syncTitle(value)')
  })

  it('挂载时归一化菜单；show 初值 true 也直接打开并登记浮层', () => {
    const attached = TS.slice(TS.indexOf('attached() {'), TS.indexOf('detached() {', TS.indexOf('attached() {')))
    expect(attached).toContain('this.syncTitle(this.data.title)')
    expect(attached).toContain('this.syncMenus(this.data.menus)')
    expect(attached).toContain('if (this.data.show === true)')
    expect(attached).toContain('this.toggle(true)')
    expect(attached).toContain('this.syncOverlay(true)')
    expect(TS).toContain('this.setData({ rows: normalizeMenus(raw) })')
    expect(JSON_SRC.component).toBe(true)
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
  })

  it('浮层计数成对：show 翻转同步 overlay-pause，卸载时补扣且清掉定时器', () => {
    const overlay = TS.slice(TS.indexOf('syncOverlay(open: boolean) {'), TS.indexOf('toggle(open: boolean) {'))
    expect(overlay).toContain('overlayPause.overlayShown()')
    expect(overlay).toContain('overlayPause.overlayHidden()')
    expect(overlay).toContain('!this.data.overlayCounted')
    expect(overlay).toContain('this.data.overlayCounted')
    const detached = TS.slice(TS.indexOf('detached() {'), TS.indexOf('methods: {'))
    expect(detached).toContain('clearTimeout(p.openTimer)')
    expect(detached).toContain('clearTimeout(p.closeTimer)')
    expect(detached).toContain('if (this.data.overlayCounted) overlayPause.overlayHidden()')

    const setter = TS.slice(TS.indexOf('syncOverlay(open: boolean) {'), TS.indexOf('toggle(open: boolean) {'))
    expect(setter.indexOf("this.setData({ overlayCounted: true })")).toBeLessThan(
      setter.indexOf('overlayPause.overlayShown()'),
    )
    expect(setter.indexOf("this.setData({ overlayCounted: false })")).toBeLessThan(
      setter.indexOf('overlayPause.overlayHidden()'),
    )
  })

  it('220ms 上滑 / 收起动画：mounted 与 entered 分开，连续切换先取消旧定时器', () => {
    const toggle = TS.slice(TS.indexOf('toggle(open: boolean) {'), TS.indexOf('dismiss(): boolean {'))
    expect(TS).toContain('const ANIM_MS = 220')
    expect(TS).toContain('const NEXT_FRAME_MS = 20')
    expect(toggle).toContain('clearTimeout(p.openTimer)')
    expect(toggle).toContain('clearTimeout(p.closeTimer)')
    expect(toggle).toContain('this.setData({ mounted: true, entered: false })')
    expect(toggle).toContain('this.setData({ entered: true })')
    expect(toggle).toContain('this.setData({ entered: false })')
    expect(toggle).toContain('this.setData({ mounted: false })')
    expect(WXML).toContain('{{mounted}}')
    expect(WXML).toContain("{{entered ? 'translate-y-0' : 'translate-y-full'}}")
    expect(WXML).toContain('transition-transform duration-[220ms] ease-out')
    expect(WXML).toContain('transition-opacity duration-[220ms] ease-out')
  })

  it('统一自关闭：dismiss 先置 show=false；菜单先抛 select 再抛 close（带完整项）', () => {
    const dismiss = TS.slice(TS.indexOf('dismiss(): boolean {'), TS.indexOf('onMaskTap() {'))
    const setAt = dismiss.indexOf('this.setData({ show: false })')
    const returnAt = dismiss.indexOf('return true')
    expect(dismiss).toContain('if (this.data.show !== true) return false')
    expect(setAt).toBeGreaterThan(-1)
    expect(setAt).toBeLessThan(returnAt)

    const item = TS.slice(TS.indexOf('onItemTap(e:'), TS.indexOf('noop() {'))
    const dismissAt = item.indexOf('if (!this.dismiss()) return')
    const selectAt = item.indexOf("this.triggerEvent('select'")
    const closeAt = item.indexOf("this.triggerEvent('close'")
    expect(dismissAt).toBeGreaterThan(-1)
    expect(dismissAt).toBeLessThan(selectAt)
    expect(selectAt).toBeLessThan(closeAt)
    expect(item).toContain('if (!item || item.disabled) return')
    expect(item).toContain('const detail = { key: item.key, index, item }')
    expect(item).toContain("{ source: 'select', ...detail }")

    const mask = TS.slice(TS.indexOf('onMaskTap() {'), TS.indexOf('onCancelTap() {'))
    expect(mask).toContain('if (this.data.maskClosable !== true) return')
    expect(mask).toContain("if (this.dismiss()) this.triggerEvent('close', { source: 'mask' })")
    const cancel = TS.slice(TS.indexOf('onCancelTap() {'), TS.indexOf('onItemTap(e:'))
    expect(cancel).toContain("if (this.dismiss()) this.triggerEvent('close', { source: 'cancel' })")
  })
})

describe('action-sheet 模板与视觉', () => {
  it('遮罩与面板是兄弟；根层收起后不吃事件，两个触摸区都拦底页滚动', () => {
    expect(WXML).toContain('style="pointer-events:{{entered ? \'auto\' : \'none\'}}"')
    expect(WXML).toContain('catchtap="onMaskTap" catchtouchmove="noop"')
    expect(WXML).toContain('catchtap="noop" catchtouchmove="noop"')
    expect(WXML).toContain('bg-[rgba(0,0,0,0.45)]')
    expect(WXML).toContain('absolute left-0 right-0 bottom-0 z-[1]')
    expect(WXML).toContain('aria-role="dialog"')
  })

  it('面板走主题 token：底、字、顶圆角、1px page-2 高亮边、Float 阴影、顶部两条分隔线和底部安全区', () => {
    for (const token of ['rounded-t-lg', 'bg-page-1', 'text-page-on', 'border-2', 'border-solid', 'border-page-2', 'shadow-float']) {
      expect(WXML).toContain(token)
    }
    expect(WXML).not.toMatch(/rounded-t-lg[^\"]*rounded-b-/)
    expect(WXML).toContain('padding-bottom:constant(safe-area-inset-bottom)')
    expect(WXML).toContain('padding-bottom:env(safe-area-inset-bottom)')
    expect(WXML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(existsSync(DIR + 'action-sheet.wxss')).toBe(false)
  })

  it('面板高度随内容自适应：h-auto、不设固定高度；不能写 h-2 当间距（它是 220rpx）', () => {
    expect(WXML).toMatch(/absolute left-0 right-0 bottom-0 z-\[1\][^"]*h-auto/)
    expect(WXML).not.toMatch(/class="[^"]*\b(?:h-screen|min-h-screen)\b/)
    expect(WXML).toContain('h-auto')
    expect(WXML).toContain('h-2 实际是 220rpx')
  })

  it('标题可选：未配 / 纯空白整块不渲染；有标题时 24rpx 居中、最高两行', () => {
    expect(WXML).toContain('wx:if="{{titleText}}"')
    expect(WXML).toContain('{{titleText}}')
    expect(WXML).not.toContain('{{title}}')
    expect(WXML).toContain('min-h-[112rpx]')
    expect(WXML).toContain('text-xs leading-[1.4] text-page-on/50')
    expect(WXML).toContain('-webkit-line-clamp:2')
    expect(WXML).toContain('border-b-2 border-b-solid border-page-on/10')
    expect(TS).toContain("const next = typeof raw === 'string' ? raw.trim() : ''")
    expect(TS).toContain('if (this.data.titleText !== next) this.setData({ titleText: next })')
    expect(TS).toContain('this.syncTitle(this.data.title)')
  })

  it('菜单数据驱动：34rpx 居中、首行无上边线、desc 副标题、warn 用 error 色、disabled 不响应', () => {
    expect(WXML).toContain('wx:for="{{rows}}" wx:key="key"')
    expect(WXML).toContain('data-index="{{index}}" bindtap="onItemTap"')
    expect(WXML).toContain('py-4')
    expect(WXML).toContain('text-[34rpx] leading-[1.4]')
    expect(WXML).toContain("{{item.warn ? 'text-error' : 'text-page-on'}}")
    expect(WXML).toContain('wx:if="{{item.desc}}"')
    expect(WXML).toContain('mt-[4rpx] text-xs leading-[1.4] text-page-on/50')
    expect(WXML).toContain('border-t-2 border-t-solid border-page-on/10 first__border-t-0')
    expect(WXML).toContain("{{item.disabled ? 'opacity-40' : ''}}")
    expect(WXML).toContain("hover-class=\"{{item.disabled ? 'none' : 'bg-page-on/5'}}\"")
    expect(WXML).toContain('aria-role="button" aria-disabled="{{item.disabled}}" aria-label="{{item.label}}"')
  })

  it('openType=share 的可用项渲染原生 share button；禁用分享项仍走普通行', () => {
    expect(WXML).toContain("wx:if=\"{{item.openType === 'share' && !item.disabled}}\"")
    expect(WXML).toContain('open-type="share" data-index="{{index}}" bindtap="onItemTap"')
    expect(WXML).toContain('hover-class="bg-page-on/5" aria-label="{{item.label}}"')
    expect(WXML).toContain('w-full box-border flex flex-col items-center justify-center px-6 py-4 m-0 rounded-none bg-page-1 border-0 text-center leading-[1.4] after__border-none')
    expect(WXML).toContain('<view wx:else')
    expect(WXML).toContain('first__border-t-0')
    const model = readFileSync(DIR + 'action-sheet-model.ts', 'utf-8')
    expect(model).toContain("openType?: 'share'")
    expect(model).toContain("openType: item.openType === 'share' ? 'share' : ''")
    expect(TS).toContain('{ key?, label, desc?, warn?, disabled?, openType? }')
  })

  it('取消与菜单之间有 16rpx 的半透明 bg-page-2 分隔带；取消组可隐藏 / 改字', () => {
    expect(WXML).toContain('wx:if="{{showCancel && cancelText && (titleText || rows.length)}}"')
    expect(WXML).toContain('class="flex-none h-0.5n bg-page-2 opacity-50')
    expect(WXML).not.toMatch(/class="[^"]*\bh-sm\b/)
    expect(WXML).toContain('wx:if="{{showCancel && cancelText}}"')
    expect(WXML).toContain('bindtap="onCancelTap" hover-class="bg-page-on/5"')
    expect(WXML).toContain('{{cancelText}}')
    const props = TS.slice(TS.indexOf('showCancel:'), TS.indexOf('maskClosable:'))
    expect(props).toContain('value: true')
    expect(props).toContain('value: COPY.messages.common.cancel')
  })
})
