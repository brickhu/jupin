import { describe, expect, it } from 'vitest'
import {
  BUTTON_BOTTOM_Y,
  BUTTON_HEIGHT,
  BUTTON_MAX_WIDTH,
  HUD_VISIBLE_HEIGHT,
  STEP_DX,
  hitButtonAt,
  hudUnit,
  layoutActionButtons,
  layoutCursor,
} from './ui-layout'
import type { FlashiesAction } from './view'

const W = 375
const H = 812
const SAFE = 34
const U = hudUnit(H)

function actions(n: number): FlashiesAction[] {
  return Array.from({ length: n }, (_, i) => ({ key: 'k' + (i + 1), label: '按钮' + (i + 1) }))
}

/** 由按钮中心反推手机上触摸用的 clientX/clientY */
function pointOf(b: { x: number; y: number }) {
  return { clientX: W / 2 + b.x, clientY: H / 2 - b.y }
}

describe('flashies-three HUD 几何与多 action 布局', () => {
  it('HUD 单位：812 高 → 19.88u；单按钮与旧版完全同位置同尺寸', () => {
    expect(HUD_VISIBLE_HEIGHT).toBeCloseTo(19.882, 3)
    expect(U).toBeCloseTo(812 / HUD_VISIBLE_HEIGHT, 6)
    const one = layoutActionButtons(actions(1), U, SAFE)
    expect(one).toHaveLength(1)
    const b = one[0]!
    expect(b.key).toBe('k1')
    expect(b.x).toBeCloseTo(0, 6)
    expect(b.y).toBeCloseTo(BUTTON_BOTTOM_Y * U + SAFE, 6)
    expect(b.w).toBeCloseTo(BUTTON_MAX_WIDTH * U, 6)
    expect(b.h).toBeCloseTo(BUTTON_HEIGHT * U, 6)
    // 旧版实拍点击点 (187.5, 713) 仍命中唯一按钮
    expect(hitButtonAt(one, 187.5, 713, W, H)).toBe('k1')
  })

  it('2 个 actions：一行两列等宽、水平居中、不重叠；都在 6.9u 宽内', () => {
    const list = layoutActionButtons(actions(2), U, SAFE)
    expect(list).toHaveLength(2)
    const [a, b] = list as [typeof list[0], typeof list[0]]
    expect(a.y).toBeCloseTo(b.y, 6)
    expect(a.x).toBeLessThan(0)
    expect(b.x).toBeGreaterThan(0)
    expect(a.x).toBeCloseTo(-b.x, 6)
    expect(a.w).toBeCloseTo(b.w, 6)
    expect(a.x + a.w / 2).toBeLessThanOrEqual(3.45 * U + 1e-6)
    expect(b.x - b.w / 2).toBeGreaterThanOrEqual(-3.45 * U - 1e-6)
    expect(a.x + a.w / 2).toBeLessThan(b.x - b.w / 2) // 中间有 gap
    expect(a.key).toBe('k1')
    expect(b.key).toBe('k2')
  })

  it('3 个 actions 一行三列；4 个两行两列；5 个三列两行（最后一行居中）', () => {
    const three = layoutActionButtons(actions(3), U, SAFE)
    expect(new Set(three.map((b) => b.y)).size).toBe(1)
    expect(three.every((b, i) => i === 0 || b.x > three[i - 1]!.x)).toBe(true)

    const four = layoutActionButtons(actions(4), U, SAFE)
    expect(four).toHaveLength(4)
    const ys = [...new Set(four.map((b) => b.y))].sort((a, b) => a - b)
    expect(ys).toHaveLength(2)
    expect(ys[0]).toBeCloseTo(BUTTON_BOTTOM_Y * U + SAFE, 6) // 底行仍是旧按钮位置
    expect(ys[1]).toBeGreaterThan(ys[0]!)
    // 每行两个，各自关于 x=0 对称
    for (const y of ys) {
      const row = four.filter((b) => Math.abs(b.y - y) < 1e-6)
      expect(row).toHaveLength(2)
      expect(row[0]!.x).toBeCloseTo(-row[1]!.x, 6)
    }

    const five = layoutActionButtons(actions(5), U, SAFE)
    expect(five).toHaveLength(5)
    const ys5 = [...new Set(five.map((b) => b.y))].sort((a, b) => a - b)
    expect(ys5).toHaveLength(2)
    const top = five.filter((b) => Math.abs(b.y - ys5[1]!) < 1e-6)
    expect(top).toHaveLength(3)
    const bottom = five.filter((b) => Math.abs(b.y - ys5[0]!) < 1e-6)
    expect(bottom).toHaveLength(2)
    expect(bottom[0]!.x).toBeCloseTo(-bottom[1]!.x, 6) // 2 个的那行也居中
  })

  it('命中：每个按钮中心返回自己的 key；按钮外 / 间隙返回 null；busy（disabled）全部不命中', () => {
    for (const n of [1, 2, 3, 4]) {
      const list = layoutActionButtons(actions(n), U, SAFE)
      for (const b of list) {
        const p = pointOf(b)
        expect(hitButtonAt(list, p.clientX, p.clientY, W, H)).toBe(b.key)
        // disabled / loading → 锁住命中
        expect(hitButtonAt(list, p.clientX, p.clientY, W, H, true)).toBeNull()
      }
    }
    const two = layoutActionButtons(actions(2), U, SAFE)
    expect(hitButtonAt(two, W / 2, H / 2 - two[0]!.y, W, H)).toBeNull() // 两按钮中间 gap
    expect(hitButtonAt(two, W / 2, H / 2, W, H)).toBeNull() // 屏幕中心不是按钮
    expect(hitButtonAt(two, 0, 0, W, H)).toBeNull()
    expect(hitButtonAt([], 10, 10, W, H)).toBeNull()
  })

  it('cursor 对齐：左（旧位置）/ 居中 / 右；默认左锚点与旧 STEP_DX 一致', () => {
    expect(layoutCursor('left', U)).toEqual({ x: STEP_DX, align: 'left' })
    expect(layoutCursor('center', U)).toEqual({ x: 0, align: 'center' })
    expect(layoutCursor('right', U)).toEqual({ x: -STEP_DX, align: 'right' })
  })

  it('空 actions 不生成按钮（tip 仍由 ui 画）；文字随按钮宽度自动缩字号由 ui.ts 负责', () => {
    expect(layoutActionButtons([], U, SAFE)).toEqual([])
  })
})
