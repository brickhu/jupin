import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from './three-bundle'
import {
  F3_ANCHOR_STEP_X,
  F3_ANCHOR_STEP_Z,
  F3_FIT_WIDTH_RATIO,
  F3_GROUND_Y,
  F3_INFINITY_Y_HEIGHT_RATIO,
  F3_FRONT_HOME_DIST,
  F3_SIDE_HOME_DIST,
  f3EaseInOut,
  f3EnterPose,
  f3ExitPose,
  f3HomePose,
  f3RenderLayers,
  f3SlotAnchor,
  f3StageMetrics,
  f3TransitPose,
} from './shared-stage'
import { createInfinity3DModel } from './infinity3d-model'
import {
  F3_BASE_FOV,
  F3_ENTER_MS,
  F3_HOME_CAMERA_LIFT,
  F3_HOME_FRONT_Z,
  F3_HOME_SIDE_X,
  F3_ICON_CENTERS,
  F3_ICON_Y,
  F3_LEAVE_MS,
  F3_TRANSIT_MS,
} from './timeline'

/**
 * 共享 3D 舞台的纯数学守卫：不依赖 wx / WebGL，只核对 timeline 口径、三屏同地面与定格画框比例。
 * 实际画面（三屏实拍）另见 task-4 的 .tmp 截图；这里守住以后调 timeline 时不会被悄悄改坏。
 */

type V3 = [number, number, number]
interface Pose {
  cam: V3
  target: V3
}

/** 与 models.ts 里三个模型实测包围盒（bounds）一致；三屏的 max 边都是 height */
const MODEL_HEIGHTS: V3 = [434.6560327148438, 433.124, 300.9720514370348]

/** 把 shared-stage（@ts-nocheck）返回的数组姿态收窄成三元组，方便类型检查 */
const asPose = (p: any): Pose => ({ cam: p.cam as V3, target: p.target as V3 })

/** 用与 shared-stage 同样的 fit 公式算出三屏 root 中心：底边落在 F3_GROUND_Y，最大边 = 65% 画框宽 */
function slotCenters(width = 375, height = 812): V3[] {
  const { targetSize } = f3StageMetrics(width, height)
  return MODEL_HEIGHTS.map((h, i) => {
    const scale = targetSize / h
    const anchor = F3_ICON_CENTERS[i]!
    return [anchor[0], F3_GROUND_Y + (h / 2) * scale, anchor[2]] as V3
  })
}

function project(cam: V3, target: V3, aspect: number, point: V3) {
  const c = new PerspectiveCamera(F3_BASE_FOV, aspect, 0.05, 80)
  c.position.set(cam[0], cam[1], cam[2])
  c.lookAt(new Vector3(target[0], target[1], target[2]))
  c.updateMatrixWorld(true)
  c.updateProjectionMatrix()
  const v = new Vector3(point[0], point[1], point[2]).project(c)
  return { x: v.x, y: v.y }
}

describe('flashies-three 共享舞台机位与画框', () => {
  it('timeline 时长保持既定口径', () => {
    expect([F3_ENTER_MS, F3_TRANSIT_MS, F3_LEAVE_MS]).toEqual([380, 360, 420])
    expect(F3_ICON_Y).toBe(0.745)
    expect(F3_HOME_SIDE_X).toBe(2.3)
    expect(F3_HOME_FRONT_Z).toBe(3.4)
    expect(F3_HOME_CAMERA_LIFT).toBe(0.55)
    expect(F3_BASE_FOV).toBe(45)
    // 旧 GLB 的底边落点：三屏统一到同一水平面 0.238
    expect(F3_GROUND_Y).toBeCloseTo(0.2381, 4)
  })

  it('fit：最大边占画框宽 60–70%，三屏底边都落在 F3_GROUND_Y', () => {
    const { targetSize, visibleWidth } = f3StageMetrics(375, 812)
    expect(targetSize / visibleWidth).toBeCloseTo(F3_FIT_WIDTH_RATIO, 6)
    expect(F3_FIT_WIDTH_RATIO).toBeGreaterThanOrEqual(0.6)
    expect(F3_FIT_WIDTH_RATIO).toBeLessThanOrEqual(0.7)

    slotCenters().forEach((c, i) => {
      const h = MODEL_HEIGHTS[i]!
      const scale = targetSize / h
      // root 中心 − 半高 × scale ＝ 统一地面
      expect(c[1] - (h / 2) * scale).toBeCloseTo(F3_GROUND_Y, 6)
      // 三屏中心几乎一致（模型包围盒高度略不同，误差 < 1mm 世界单位）
      expect(c[1]).toBeCloseTo(0.753, 2)
    })
  })

  it('三屏 home 机位：side ±2.3 / lift .55 / front 3.4 交替，定格构图一致且中心在画框上方约 20%', () => {
    const centers = slotCenters()
    const aspect = 375 / 812
    centers.forEach((c, i) => {
      const home = asPose(f3HomePose(i, centers))
      const side = i % 2 === 0 ? F3_HOME_SIDE_X : -F3_HOME_SIDE_X
      expect(home.target[0]).toBeCloseTo(c[0], 6)
      expect(home.target[1]).toBeCloseTo(c[1] - F3_ICON_Y, 6)
      expect(home.target[2]).toBeCloseTo(c[2], 6)
      expect(home.cam[0]).toBeCloseTo(c[0] + side, 6)
      expect(home.cam[1]).toBeCloseTo(c[1] - F3_ICON_Y + F3_HOME_CAMERA_LIFT, 6)
      expect(home.cam[2]).toBeCloseTo(c[2] + F3_HOME_FRONT_Z, 6)

      // 投影 root 包围盒：中心在画框中心上方约 20–24%，最大边（高）占画框宽 60–70%
      const half = f3StageMetrics(375, 812).targetSize / 2
      const center = project(home.cam, home.target, aspect, c)
      const top = project(home.cam, home.target, aspect, [c[0], c[1] + half, c[2]])
      const bottom = project(home.cam, home.target, aspect, [c[0], c[1] - half, c[2]])
      const abovePct = (center.y / 2) * 100
      expect(abovePct).toBeGreaterThan(20)
      expect(abovePct).toBeLessThan(24)
      const heightPctOfWidth = Math.abs((top.y - bottom.y) / 2) * (812 / 375) * 100
      expect(heightPctOfWidth).toBeGreaterThan(60)
      expect(heightPctOfWidth).toBeLessThan(70)
    })
  })

  it('⭐ infinity 的 home 是正面机位（side=0）；enter / exit 弧线与通用 flash 一字不改', () => {
    const centers = slotCenters()
    const c = centers[0]!
    const kinds = ['infinity']
    const home = asPose(f3HomePose(0, centers, kinds))
    // 正面：没有左右偏移；上下 / 前后与通用 home 相同
    expect(home.cam[0]).toBeCloseTo(c[0], 6)
    expect(home.cam[1]).toBeCloseTo(c[1] - F3_ICON_Y + F3_HOME_CAMERA_LIFT, 6)
    expect(home.cam[2]).toBeCloseTo(c[2] + F3_HOME_FRONT_Z, 6)
    expect(home.target[0]).toBeCloseTo(c[0], 6)
    expect(home.target[1]).toBeCloseTo(c[1] - F3_ICON_Y, 6)

    // 轨迹还是通用 flash 的那条：air 偏移 / 离场终点不变
    const start = asPose(f3EnterPose(0, 0, centers, kinds))
    expect(start.cam[0]).toBeCloseTo(home.cam[0] - 6.2, 6)
    expect(start.cam[1]).toBeCloseTo(home.cam[1] + 2.4, 6)
    expect(start.cam[2]).toBeCloseTo(home.cam[2] + 2.8, 6)
    const exit = asPose(f3ExitPose(0, 1, centers, kinds))
    expect(exit.cam[0]).toBeCloseTo(home.target[0] + 7.2, 6)
    expect(exit.cam[1]).toBeCloseTo(home.target[1] + 9.5, 6)
    expect(exit.cam[2]).toBeCloseTo(home.target[2] + 8.2, 6)

    // 非 infinity 的 scene 仍是原来的 ±2.3 交替（kinds 不影响它们）
    expect(asPose(f3HomePose(0, centers, ['trophy'])).cam[0]).toBeCloseTo(c[0] + F3_HOME_SIDE_X, 6)
    expect(asPose(f3HomePose(1, centers, ['trophy'])).cam[0]).toBeCloseTo(centers[1]![0] - F3_HOME_SIDE_X, 6)
  })

  it('enter：从空中高位二次贝塞尔推到 home；ease 端点/中点正确', () => {
    const centers = slotCenters()
    const home = asPose(f3HomePose(0, centers))
    const start = asPose(f3EnterPose(0, 0, centers))
    expect(start.cam[0]).toBeCloseTo(home.cam[0] - 6.2, 6)
    expect(start.cam[1]).toBeCloseTo(home.cam[1] + 2.4, 6)
    expect(start.cam[2]).toBeCloseTo(home.cam[2] + 2.8, 6)
    expect(start.target).toEqual(home.target)

    const end = asPose(f3EnterPose(0, 1, centers))
    expect(end.cam[0]).toBeCloseTo(home.cam[0], 6)
    expect(end.cam[1]).toBeCloseTo(home.cam[1], 6)
    expect(end.cam[2]).toBeCloseTo(home.cam[2], 6)

    // 中点：quadratic(air, ctrl, home, .5)，ctrl = 中点 + [1.5, .8, 0]
    const air = start.cam
    const mid: V3 = [
      (air[0] + home.cam[0]) / 2,
      (air[1] + home.cam[1]) / 2,
      (air[2] + home.cam[2]) / 2,
    ]
    const ctrl: V3 = [mid[0] + 1.5, mid[1] + 0.8, mid[2] + 0]
    const half = asPose(f3EnterPose(0, 0.5, centers))
    expect(half.cam[0]).toBeCloseTo(0.25 * air[0] + 0.5 * ctrl[0] + 0.25 * home.cam[0], 6)
    expect(half.cam[1]).toBeCloseTo(0.25 * air[1] + 0.5 * ctrl[1] + 0.25 * home.cam[1], 6)

    expect(f3EaseInOut(0)).toBe(0)
    expect(f3EaseInOut(1)).toBe(1)
    expect(f3EaseInOut(0.5)).toBeCloseTo(0.5, 6)
  })

  it('transit：home(i) → home(i+1) 连续，控制点左右交替 ±1.6X / +0.5Y', () => {
    const centers = slotCenters()
    for (let i = 0; i < 2; i++) {
      const from = asPose(f3HomePose(i, centers))
      const to = asPose(f3HomePose(i + 1, centers))
      const start = asPose(f3TransitPose(i, 0, centers))
      const end = asPose(f3TransitPose(i, 1, centers))
      expect(start.cam[0]).toBeCloseTo(from.cam[0], 6)
      expect(start.cam[1]).toBeCloseTo(from.cam[1], 6)
      expect(start.cam[2]).toBeCloseTo(from.cam[2], 6)
      expect(end.cam[0]).toBeCloseTo(to.cam[0], 6)
      expect(end.cam[1]).toBeCloseTo(to.cam[1], 6)
      expect(end.cam[2]).toBeCloseTo(to.cam[2], 6)
      expect(end.target[0]).toBeCloseTo(to.target[0], 6)
      expect(end.target[2]).toBeCloseTo(to.target[2], 6)

      const mid: V3 = [
        (from.cam[0] + to.cam[0]) / 2,
        (from.cam[1] + to.cam[1]) / 2,
        (from.cam[2] + to.cam[2]) / 2,
      ]
      const sign = i % 2 === 0 ? -1 : 1
      const ctrl: V3 = [mid[0] + sign * 1.6, mid[1] + 0.5, mid[2]]
      const half = asPose(f3TransitPose(i, 0.5, centers))
      expect(half.cam[0]).toBeCloseTo(0.25 * from.cam[0] + 0.5 * ctrl[0] + 0.25 * to.cam[0], 6)
      expect(half.cam[1]).toBeCloseTo(0.25 * from.cam[1] + 0.5 * ctrl[1] + 0.25 * to.cam[1], 6)
      expect(half.target[0]).toBeCloseTo((from.target[0] + to.target[0]) / 2, 6)
      expect(half.target[2]).toBeCloseTo((from.target[2] + to.target[2]) / 2, 6)
    }
  })

  it('leave：从当前 home 经右上高位远离并转为俯拍，e=1 时 = target + [7.2, 9.5, 8.2]，target 固定', () => {
    const centers = slotCenters()
    for (let i = 0; i < 3; i++) {
      const home = asPose(f3HomePose(i, centers))
      const start = asPose(f3ExitPose(i, 0, centers))
      expect(start.cam[0]).toBeCloseTo(home.cam[0], 6)
      expect(start.cam[1]).toBeCloseTo(home.cam[1], 6)
      expect(start.cam[2]).toBeCloseTo(home.cam[2], 6)
      expect(start.target).toEqual(home.target)

      const end = asPose(f3ExitPose(i, 1, centers))
      expect(end.cam[0]).toBeCloseTo(home.target[0] + 7.2, 6)
      expect(end.cam[1]).toBeCloseTo(home.target[1] + 9.5, 6)
      expect(end.cam[2]).toBeCloseTo(home.target[2] + 8.2, 6)
      expect(end.target).toEqual(home.target)

      const mid: V3 = [
        (home.cam[0] + end.cam[0]) / 2,
        (home.cam[1] + end.cam[1]) / 2,
        (home.cam[2] + end.cam[2]) / 2,
      ]
      const ctrl: V3 = [mid[0] + 1.1, mid[1] + 2.8, mid[2]]
      const half = asPose(f3ExitPose(i, 0.5, centers))
      expect(half.cam[0]).toBeCloseTo(0.25 * home.cam[0] + 0.5 * ctrl[0] + 0.25 * end.cam[0], 6)
      expect(half.cam[1]).toBeCloseTo(0.25 * home.cam[1] + 0.5 * ctrl[1] + 0.25 * end.cam[1], 6)
    }
  })
})

/**
 * 命令式 API 不再限制「一共 3 步」：槽位按 view 序号继续向纵深延伸（x=0.9i / z=−5.5i），
 * 前三个槽位与旧三屏 F3_ICON_CENTERS 的 x/z 完全一致；第 4 个槽位起仍沿用同一套 home / transit / exit 公式。
 */
describe('flashies-three 槽位纵深延伸（任意步数）', () => {
  /** 按 anchor 序号与模型高度算 root 中心；前 3 个模型高度用实测值，之后循环取一个同量级高度 */
  function extendedCenters(count: number): V3[] {
    const { targetSize } = f3StageMetrics(375, 812)
    const out: V3[] = []
    for (let i = 0; i < count; i++) {
      const h = MODEL_HEIGHTS[i % MODEL_HEIGHTS.length]!
      const scale = targetSize / h
      const a = f3SlotAnchor(i)
      out.push([a.x, F3_GROUND_Y + (h / 2) * scale, a.z])
    }
    return out
  }

  it('前三个槽位锚点与 F3_ICON_CENTERS 的 x/z 一致；步距 x=+0.9 / z=-5.5', () => {
    expect([F3_ANCHOR_STEP_X, F3_ANCHOR_STEP_Z]).toEqual([0.9, -5.5])
    for (let i = 0; i < 3; i++) {
      const a = f3SlotAnchor(i)
      expect(a.x).toBeCloseTo(F3_ICON_CENTERS[i]![0], 6)
      expect(a.z).toBeCloseTo(F3_ICON_CENTERS[i]![2], 6)
    }
    expect(f3SlotAnchor(3)).toEqual({ x: 2.7, z: -16.5 })
    expect(f3SlotAnchor(4).x).toBeCloseTo(3.6, 10)
    expect(f3SlotAnchor(4).z).toBe(-22)
    expect(f3SlotAnchor(-2)).toEqual({ x: 0, z: 0 })
  })

  it('第 4 个槽位（i=3）：home 仍按 side 交替（奇数 → 左前 -2.3）；第 3→4 段 transit 终点 = home(3)', () => {
    const centers = extendedCenters(4)
    const c3 = centers[3]!
    const home3 = asPose(f3HomePose(3, centers))
    expect(home3.target[0]).toBeCloseTo(c3[0], 6)
    expect(home3.target[1]).toBeCloseTo(c3[1] - F3_ICON_Y, 6)
    expect(home3.target[2]).toBeCloseTo(c3[2], 6)
    const side3 = 3 % 2 === 0 ? F3_HOME_SIDE_X : -F3_HOME_SIDE_X
    expect(home3.cam[0]).toBeCloseTo(c3[0] + side3, 6)
    expect(home3.cam[1]).toBeCloseTo(c3[1] - F3_ICON_Y + F3_HOME_CAMERA_LIFT, 6)
    expect(home3.cam[2]).toBeCloseTo(c3[2] + F3_HOME_FRONT_Z, 6)

    // transit(2 → 3) 起点 = home(2)，终点 = home(3)
    const from2 = asPose(f3HomePose(2, centers))
    const t0 = asPose(f3TransitPose(2, 0, centers))
    const t1 = asPose(f3TransitPose(2, 1, centers))
    expect(t0.cam[0]).toBeCloseTo(from2.cam[0], 6)
    expect(t1.cam[0]).toBeCloseTo(home3.cam[0], 6)
    expect(t1.cam[1]).toBeCloseTo(home3.cam[1], 6)
    expect(t1.cam[2]).toBeCloseTo(home3.cam[2], 6)
    expect(t1.target[0]).toBeCloseTo(home3.target[0], 6)
    expect(t1.target[2]).toBeCloseTo(home3.target[2], 6)

    // leave 从 home(3) 出发，终点 = target + [7.2, 9.5, 8.2]
    const end = asPose(f3ExitPose(3, 1, centers))
    expect(end.cam[0]).toBeCloseTo(home3.target[0] + 7.2, 6)
    expect(end.cam[1]).toBeCloseTo(home3.target[1] + 9.5, 6)
    expect(end.cam[2]).toBeCloseTo(home3.target[2] + 8.2, 6)
  })
})


/**
 * 分层渲染（同一台 WebGLRenderer / 同一张可见 canvas）：
 *   clear → backdrop(主题底色+bglight) → clearDepth → 3D → clearDepth → HUD overlay
 * 全程 autoClear=false（手动 clear），结束/异常都必须恢复 autoClear；缺层则跳过对应步。
 */
describe('flashies-three 单 canvas 分层渲染 f3RenderLayers', () => {
  function fakeRenderer(throwOnScene?: any) {
    const calls: any[] = []
    const renderer: any = {
      autoClear: true,
      render(scene: any, camera: any) {
        calls.push(['render', scene, camera, renderer.autoClear])
        if (throwOnScene && scene === throwOnScene) throw new Error('layer boom')
      },
      clear(...args: any[]) {
        calls.push(['clear', ...args, renderer.autoClear])
      },
      clearDepth() {
        calls.push(['clearDepth', renderer.autoClear])
      },
    }
    return { renderer, calls }
  }

  const backdrop = { scene: { layer: 'backdrop' }, camera: { cam: 'bg' } }
  const main = { scene: { layer: 'main3d' }, camera: { cam: 'main' } }
  const overlay = { scene: { layer: 'hud' }, camera: { cam: 'hud' } }

  it('顺序：clear(color+depth+stencil) → backdrop → clearDepth → 3D → clearDepth → HUD overlay；全程 autoClear=false，结束恢复 true', () => {
    const { renderer, calls } = fakeRenderer()
    f3RenderLayers(renderer, { backdrop, main, overlay })
    expect(calls).toEqual([
      ['clear', true, true, true, false],
      ['render', backdrop.scene, backdrop.camera, false],
      ['clearDepth', false],
      ['render', main.scene, main.camera, false],
      ['clearDepth', false],
      ['render', overlay.scene, overlay.camera, false],
    ])
    expect(renderer.autoClear).toBe(true)
  })

  it('没有 overlay / backdrop 时跳过对应层（3D 仍 clearDepth 后画；无 overlay 不再 clearDepth）', () => {
    const { renderer, calls } = fakeRenderer()
    f3RenderLayers(renderer, { main, overlay: null })
    expect(calls).toEqual([
      ['clear', true, true, true, false],
      ['clearDepth', false],
      ['render', main.scene, main.camera, false],
    ])
    const two = fakeRenderer()
    f3RenderLayers(two.renderer, { backdrop, main })
    expect(two.calls).toEqual([
      ['clear', true, true, true, false],
      ['render', backdrop.scene, backdrop.camera, false],
      ['clearDepth', false],
      ['render', main.scene, main.camera, false],
    ])
  })

  it('某层渲染抛错 → autoClear 仍恢复原值（不让下一帧 3D 不清屏）；原本 false 就恢复成 false', () => {
    const bad = fakeRenderer(main.scene)
    expect(() => f3RenderLayers(bad.renderer, { backdrop, main, overlay })).toThrow('layer boom')
    expect(bad.renderer.autoClear).toBe(true)

    const r2 = fakeRenderer()
    r2.renderer.autoClear = false
    f3RenderLayers(r2.renderer, { main })
    expect(r2.renderer.autoClear).toBe(false)
  })

  it('缺 main → no-op（不 clear、不动 autoClear）', () => {
    for (const layers of [null, undefined, {}, { main: {} }]) {
      const { renderer, calls } = fakeRenderer()
      f3RenderLayers(renderer, layers)
      expect(calls).toEqual([])
      expect(renderer.autoClear).toBe(true)
    }
  })
})

describe('infinity 正面机位的 fit 补偿（与饼干同屏宽）', () => {
  it('side=0 离相机近 → fit 系数 = 正面距离 / 通用距离（≈0.83），屏幕宽度仍是 65% 画框', () => {
    expect(F3_FRONT_HOME_DIST).toBeLessThan(F3_SIDE_HOME_DIST)
    expect(F3_FRONT_HOME_DIST / F3_SIDE_HOME_DIST).toBeCloseTo(
      Math.hypot(0.55, 3.4) / Math.hypot(2.3, 0.55, 3.4),
      6,
    )
    const src = readFileSync(new URL('./shared-stage.ts', import.meta.url), 'utf-8')
    expect(src).toContain("const fit = kind === 'infinity' ? F3_FRONT_HOME_DIST / F3_SIDE_HOME_DIST : 1")
    expect(src).toContain('const scale = (metrics.targetSize * fit) / longest')
  })

  it('infinity 只把模型下移 20% 图形高度（取景中心不动，否则相机跟着走 → 位移无效）', () => {
    expect(F3_INFINITY_Y_HEIGHT_RATIO).toBe(-0.2)
    const src = readFileSync(new URL('./shared-stage.ts', import.meta.url), 'utf-8')
    // 偏移只加在模型 root 的 y 上；centers（相机 target / 灯光组用）必须用不含偏移的 baseY
    expect(src).toContain("const yOffset = kind === 'infinity' ? F3_INFINITY_Y_HEIGHT_RATIO * model.bounds.height * scale : 0")
    expect(src).toContain('const rootY = baseY + yOffset')
    expect(src).toContain('const center = [pos.x, baseY, pos.z]')
    expect(src).not.toContain('const center = [pos.x, rootY, pos.z]')
    // 数值：375×812 → 20% × 图形世界高度 ≈ 0.089 世界单位 ≈ 屏高 3.1%
    const m = createInfinity3DModel()
    const { targetSize } = f3StageMetrics(375, 812)
    const scale = (targetSize * (F3_FRONT_HOME_DIST / F3_SIDE_HOME_DIST)) / Math.max(m.bounds.width, m.bounds.height, 1)
    const heightWorld = m.bounds.height * scale
    const yOffset = F3_INFINITY_Y_HEIGHT_RATIO * heightWorld
    expect(yOffset).toBeCloseTo(-0.2 * heightWorld, 6)
    expect(yOffset).toBeLessThan(-0.08)
    expect(yOffset).toBeGreaterThan(-0.1)
    const ndc = Math.abs(yOffset) / (F3_FRONT_HOME_DIST * Math.tan((F3_BASE_FOV * Math.PI) / 360))
    const screenFrac = ndc / 2
    expect(screenFrac).toBeGreaterThan(0.025)
    expect(screenFrac).toBeLessThan(0.04)
  })
})
