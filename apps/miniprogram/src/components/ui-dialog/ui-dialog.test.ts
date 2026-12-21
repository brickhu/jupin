import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  ANIM_MS,
  POSITIONS,
  closesOnMaskTap,
  dialogClasses,
  headMode,
  normalizePosition,
} from './ui-dialog-variants'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf-8')

/** 注释里的"反例"不算代码 —— 断言前先剥掉（同 wxss-lint 的做法） */
const stripHtml = (s: string) => s.replace(/<!--[\s\S]*?-->/g, ' ')
const stripTs = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')

const WXML = stripHtml(read('ui-dialog.wxml'))
const TS = stripTs(read('ui-dialog.ts'))
const JSON_SRC = JSON.parse(read('ui-dialog.json')) as Record<string, unknown>

/**
 * ⭐⭐ ui-dialog 的守门。
 *
 * ⚠️ 为什么值得单独写一组：这个组件里**绝大多数错都不报错**——只是画错或拦不住：
 *    · 少声明 `multipleSlots` ⇒ 后两个槽位的内容静默不见
 *    · 少了 `styleIsolation: apply-shared` ⇒ 面板透明无圆角（token 类不生效）
 *    · 位置解析松掉 ⇒ 贴底的浮层被居中到屏幕中间
 *    · headMode 松掉 ⇒ 配了 title 却还画 head 槽（或反之）
 *    · `closable` 判反 ⇒ 等待期（能量已扣、云端在算）被一次误触关掉
 *    · ANIM_MS 与 WXML 的 transition 不一致 ⇒ 收起动画"啪"地消失
 *    ⇒ 这里既测纯函数，也把 **WXML / JSON / TS** 互相钉住。
 *
 * ⚠️ 面板已改成原子类（没有 ui-dialog.wxss）：尺寸/间距/动画的断言直接读 WXML 的条件类。
 */

describe('ui-dialog 位置解析', () => {
  it.each([...POSITIONS])('合法位置 %s 原样通过', (p) => {
    expect(normalizePosition(p)).toBe(p)
  })

  it('没传 / 空串 / 拼错 / 大小写不合 ⇒ 落默认 center', () => {
    for (const bad of [undefined, null, '', '   ', 'Bottom', 'top', 'zzz', 0]) {
      expect(normalizePosition(bad), String(bad)).toBe('center')
    }
  })

  it('center 那一层自己当居中容器；bottom 不居中', () => {
    expect(dialogClasses('center').layout).toBe('center')
    expect(dialogClasses('center').layer).toContain('flex')
    expect(dialogClasses('center').layer).toContain('items-center')
    expect(dialogClasses('center').layer).toContain('justify-center')
    // ⚠️ 贴底那版若还留着居中，面板会被 flex 摆到屏幕中间 —— 看着就成了居中弹窗
    expect(dialogClasses('bottom').layout).toBe('bottom')
    expect(dialogClasses('bottom').layer).toBe('')
  })

  it('full 一票否决 position（整屏录音态）', () => {
    expect(dialogClasses('bottom', true).layout).toBe('full')
    expect(dialogClasses('center', true).layout).toBe('full')
  })

  it('⭐ 入场/退场的简单类：center 缩放、bottom 位移、full 只淡入', () => {
    expect(dialogClasses('center').panelOn).toContain('opacity-100')
    expect(dialogClasses('center').panelOn).toContain('scale-100')
    expect(dialogClasses('center').panelOff).toContain('scale-95')
    expect(dialogClasses('bottom').panelOn).toContain('translate-y-0')
    expect(dialogClasses('bottom').panelOff).toContain('translate-y-full')
    const full = dialogClasses('center', true)
    expect(full.panelOn).toBe('opacity-100')
    expect(full.panelOff).toBe('opacity-0')
  })

  it('⚠️ 运行时拼的类不许带 [] / $ / calc（WXML 才走转义）', () => {
    for (const p of POSITIONS) {
      const d = dialogClasses(p)
      for (const cls of [d.layer, d.panelOn, d.panelOff]) {
        expect(cls, cls).not.toMatch(/[[\]$]/)
      }
    }
  })
})

describe('ui-dialog 的 head 行 —— title 与 head 槽互斥', () => {
  it('title 非空才取 title；空格 / 回车等于没配', () => {
    expect(headMode('确认删除', false)).toBe('title')
    for (const empty of ['', '   ', '\n', undefined, null]) {
      expect(headMode(empty, false), JSON.stringify(empty)).toBe('slot')
    }
  })

  /**
   * ⭐ `bare` 一票否决：既不画 head、也不画 foot（B92 给录音流程那四个面板加的）。
   * ⚠️ 为什么要这个开关：空的 head/foot 仍然是一个 flex 子项 ⇒ 面板的 gap（32rpx）照加，
   *    屏幕上就是**白多出一段**（四个面板都是"只有一个 body"，全部命中）。
   */
  it('⭐ bare 一票否决（连 title 都不画）', () => {
    expect(headMode('确认删除', true)).toBe('none')
    expect(headMode('', true)).toBe('none')
  })

  /**
   * ⭐ head 那一行是**三支**：title / head 槽 / **不画**（`bare`）。
   * ⚠️ 第三支是 B92 加的：录音流程里那四个面板既没标题也不用 head 槽，
   *    而**空的 head 会白占一行、还多出一段 gap**（面板的 gap 是 32rpx，看得见）。
   */
  it('⭐ head 那一行：title 支不画槽、槽支画一次、第三支（bare）整个不画', () => {
    /** ① title 支里有 {{title}}、且**没有** head 槽 */
    const iTitle = WXML.indexOf("wx:if=\"{{headMode === 'title'}}\"")
    const iSlot = WXML.indexOf("wx:elif=\"{{headMode === 'slot'}}\"")
    const iMain = WXML.indexOf('class="flex-1"')
    expect(iTitle, 'title 支不见了').toBeGreaterThan(-1)
    expect(iSlot, 'head 槽支不见了（应该只由 headMode==="slot" 触发）').toBeGreaterThan(-1)
    expect(iTitle).toBeLessThan(iSlot)
    expect(WXML.slice(iTitle, iSlot)).toContain('{{title}}')
    expect(WXML.slice(iTitle, iSlot), 'title 支里也在画 head 槽 ⇒ 两条会同时出现').not.toMatch(/slot\s+name="head"/)
    expect(WXML.slice(iSlot, iMain), '槽支里没有 head 槽').toMatch(/slot\s+name="head"/)
    /**
     * ② `none`（bare）不是第三支渲染、而是**两支都不匹配 ⇒ 什么都不画** ——
     *    判据是 head 槽在整份模板里**只出现一次**（没有别处也在画它）。
     */
    expect((WXML.match(/slot\s+name="head"/g) ?? []).length, 'head 槽被画了不止一处').toBe(1)
  })

  it('⚠️ bare 时 foot 也不画（空的一行同样会白占一段 gap）', () => {
    expect(WXML.includes('wx:if="{{!bare}}"'), 'foot 那一行没跟着 bare 走').toBe(true)
  })

  it('三个槽位名齐（head / main / foot）', () => {
    for (const name of ['head', 'main', 'foot']) {
      expect(WXML, name).toMatch(new RegExp('slot\\s+name="' + name + '"'))
    }
  })
})

describe('ui-dialog 的 closable —— 只管"点遮罩能不能关"', () => {
  it('只有显式 true 才关；false / 没传 / 字符串一律不关', () => {
    expect(closesOnMaskTap(true)).toBe(true)
    for (const bad of [false, undefined, null, 'true', 1, 0]) {
      expect(closesOnMaskTap(bad), String(bad)).toBe(false)
    }
  })

  it('属性默认值是 true（不传 = 能关，这是默认行为）', () => {
    expect(TS).toMatch(/closable:\s*\{\s*type:\s*Boolean,\s*value:\s*true\s*\}/)
  })

  it('遮罩点击走 onMaskTap，且它先判 closable', () => {
    // ⚠️ 是 catchtap 不是 bindtap：模态那一层不该把点击再冒泡给页面（页面根节点常有自己的 tap）
    expect(WXML).toMatch(/catchtap="onMaskTap"/)
    expect(WXML).not.toMatch(/bindtap="onMaskTap"/)
    expect(TS).toMatch(/onMaskTap\(\)\s*\{[\s\S]*?closesOnMaskTap/)
  })

  it('⭐ hide 只从遮罩那一处抛（父组件自己关窗不回调，否则一次点击会触发两遍）', () => {
    const calls = TS.match(/triggerEvent\('hide'/g) ?? []
    expect(calls.length).toBe(1)
    expect(TS).toMatch(/onMaskTap\(\)\s*\{[\s\S]*?triggerEvent\('hide'/)
  })
})

describe('ui-dialog 平台必带的两个开关', () => {
  it('⭐⭐ multipleSlots —— 少了它，main / foot 的内容静默不见', () => {
    expect(TS).toMatch(/multipleSlots:\s*true/)
  })

  it('⭐⭐ styleIsolation: apply-shared —— 少了它，面板透明无圆角', () => {
    expect(JSON_SRC.component).toBe(true)
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
  })

  it('⭐ 不再保留无人使用的外部类占位（panel-class）', () => {
    expect(TS).not.toContain('externalClasses')
    expect(WXML).not.toContain('panel-class')
  })
})

describe('ui-dialog 的尺寸 / 间距 / 动画 —— 与需求逐条对齐', () => {
  it('基础样式写在 WXML 上：bg-page-1 · text-page-on · rounded-lg · 1px page-2 边框 · Float 阴影', () => {
    for (const cls of ['bg-page-1', 'text-page-on', 'rounded-lg', 'border-2', 'border-solid', 'border-page-2', 'shadow-float']) {
      expect(WXML, cls).toContain(cls)
    }
  })

  it('高度下限 240（稿 1px = 2rpx ⇒ 480rpx），且注释里留了出处', () => {
    expect(WXML).toContain('min-h-[480rpx]')
    expect(read('ui-dialog.wxml')).toMatch(/240px/)
  })

  it('⭐ 槽位间距只有一个来源：--spacing-4（需求里的 gap = space.md）', () => {
    expect(WXML).toContain('gap-4')
  })

  it('⭐⭐ center 宽度自适应外容器：两边各 12px（合计 24px）+ 上限 390px，且都用**字面 px**', () => {
    expect(WXML).toContain('w-[calc(100%_-_24px)]')
    expect(WXML).toContain('max-w-[390px]')
    /**
     * ⚠️⚠️ 这两条必须是字面 px、不许折成 rpx（728rpx / 780rpx）：
     *    rpx 随屏宽整体放大，而「不超过 390px」是个**上限** ——
     *    折了之后手机上看不出问题，换一台更宽的机器就跟着变宽（"居中弹窗太宽"的根因）。
     */
    expect(WXML).not.toMatch(/w-\[[^\]]*rpx[^\]]*\]/)
    expect(WXML).not.toMatch(/max-w-\[[^\]]*rpx[^\]]*\]/)
  })

  it('⭐⭐ 面板不许有 min-width —— 自适应与"最小 364px"互斥', () => {
    expect(WXML).not.toMatch(/\bmin-w-/)
  })

  it('center 从中心向外放大', () => {
    expect(dialogClasses('center').panelOn).toContain('scale-100')
    expect(dialogClasses('center').panelOff).toContain('scale-95')
  })

  it('bottom = 100vw 贴底 + 从下往上滑出（顶角圆、底角方）', () => {
    for (const cls of ['absolute', 'left-0', 'right-0', 'bottom-0', 'rounded-t-lg']) {
      expect(WXML, cls).toContain(cls)
    }
    // ⚠️ 只留上面两个圆角：贴底时下面两个圆角会把页面底色从角上漏出来
    expect(WXML).not.toMatch(/layout === 'bottom'[\s\S]{0,200}rounded-lg/)
    expect(dialogClasses('bottom').panelOff).toContain('translate-y-full')
    expect(dialogClasses('bottom').panelOn).toContain('translate-y-0')
  })

  it('⭐ 动画时长与 ui-dialog-variants.ts 的 ANIM_MS 一致（收起是先播动画、再摘节点）', () => {
    expect(ANIM_MS).toBe(200)
    const durations = [...WXML.matchAll(/duration-(\d+)/g)].map((m) => Number(m[1]))
    expect(durations.length, 'WXML 里一条 duration 都没有？').toBeGreaterThan(0)
    for (const ms of durations) expect(ms).toBe(ANIM_MS)
    expect(TS).toMatch(/ANIM_MS/)
  })

  it('⚠️ 遮罩那一层逐条写 top/right/bottom/left —— 不用 inset 简写（老 WebView 会丢整条声明）', () => {
    expect(WXML).not.toMatch(/\binset-0\b/)
    const mask = /class="([^"]*bg-\[rgba\(0,0,0,0\.45\)\][^"]*)"/.exec(WXML)?.[1] ?? ''
    for (const decl of ['top-0', 'right-0', 'bottom-0', 'left-0']) {
      expect(mask, decl).toContain(decl)
    }
  })

  it('full = 整屏：宽高 100vw/100vh、去圆角去内边距', () => {
    for (const cls of ['w-screen', 'h-screen', 'min-h-screen', 'max-w-0', 'p-0', 'rounded-none']) {
      expect(WXML, cls).toContain(cls)
    }
  })
})
