import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const DIR = new URL('./', import.meta.url)
const read = (p: string) => readFileSync(new URL(p, DIR), 'utf-8')
/** ⚠️ 组件改成纯原子类后可能没有 wxss（如 recorder）；按空文件处理，避免读文件直接 ENOENT */
const readIfExists = (p: string) => (existsSync(new URL(p, DIR)) ? read(p) : '')

/**
 * ⭐⭐ 守的是**浮层不各写一份外框**（plan B92）。
 *
 * ⚠️ 外框只能来自共享容器（ui-dialog / bottom-sheet）；谁都不许自己写
 *    .xx-layer / .xx-mask / .xx-card，也不许自己画遮罩与出入场。
 * ⚠️ 出分面板已随 participate-flow 一起删除（2026-12-12）；录音面板用的是 bottom-sheet。
 */
const PANELS = [{ name: '录音面板', dir: 'recorder', prefix: 'rc' }] as const

describe('录音流程的浮层统一走 ui-dialog', () => {
  for (const p of PANELS) {
    it(`⭐⭐ ${p.name}：外框交给 ui-dialog，自己不再写 layer/mask/card`, () => {
      const wxml = read(p.dir + '/' + p.dir + '.wxml')
      const wxss = readIfExists(p.dir + '/' + p.dir + '.wxss')
      /**
       * ⚠️ 录音面板 2026-11-30 起和用户面板共用 `bottom-sheet`；其余浮层仍是 ui-dialog。
       *    共同点不变：**外框只能来自共享组件**，不许自己写 layer/mask/card。
       */
      expect(
        wxml.includes('<ui-dialog') || wxml.includes('<bottom-sheet'),
        '没有用共享的弹窗容器（ui-dialog / bottom-sheet）包外框',
      ).toBe(true)
      for (const cls of ['layer', 'mask', 'card']) {
        expect(wxss.includes('.' + p.prefix + '-' + cls), `又自己写了一份 .${p.prefix}-${cls}`).toBe(false)
      }
      /** ⚠️ 也不许自己写遮罩与出入场（那是 ui-dialog 的活） */
      expect(wxss.includes('rgba(0, 0, 0, 0.45)'), '自己又画了一遍遮罩').toBe(false)
      expect(wxss.includes('transition: opacity'), '自己又写了一遍出入场过渡').toBe(false)
    })
  }


})
