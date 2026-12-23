import { describe, expect, it } from 'vitest'

import {
  POINTS3D_HALF_DEPTH,
  POINTS3D_INNER_RATIO,
  POINTS3D_RADIUS,
  POINTS3D_SPIN_PHASE,
  POINTS3D_SPIN_SPEED,
  buildPointsStarGeometry,
  createPoints3DModel,
  pointsStarRadiusOf,
} from './points3d-model'

/**
 * ⭐ 积分 Flash 的 3D 图标（用户 2026-12-24 的参考图：亮黄、饱满圆润、有光泽的五角星）：
 *   · 5 个圆润的角，朝上（θ=π/2）；内外半径比 0.5；
 *   · 鼓起的闭合星形（有厚度、不是纸片），亮黄高光材质；
 *   · 绕 Y 轴匀速自转；退出只做淡出。
 */
describe('points3d-model —— 亮黄圆润五角星 + 自转', () => {
  it('⭐ 轮廓是五角星：5 个角取 R、角之间取 inner·R；顶部第一角朝上', () => {
    expect(pointsStarRadiusOf(Math.PI / 2)).toBeCloseTo(POINTS3D_RADIUS, 6)
    for (let k = 0; k < 5; k++) {
      const tip = Math.PI / 2 + (k * 2 * Math.PI) / 5
      expect(pointsStarRadiusOf(tip)).toBeCloseTo(POINTS3D_RADIUS, 5)
      const valley = tip + Math.PI / 5
      expect(pointsStarRadiusOf(valley)).toBeCloseTo(POINTS3D_RADIUS * POINTS3D_INNER_RATIO, 5)
    }
  })

  it('⭐ 轮廓是**圆润**的：角尖处曲率有限（不是尖点）—— 邻近角度的半径仍明显 > inner 且平滑下降', () => {
    const tip = pointsStarRadiusOf(Math.PI / 2)
    const near = pointsStarRadiusOf(Math.PI / 2 + 0.08)
    expect(tip - near).toBeGreaterThan(0)
    expect(tip - near).toBeLessThan(0.03 * POINTS3D_RADIUS)
  })

  it('⭐ 网格闭合、有厚度（饱满鼓面）：宽度 > 高度 > 深度；左右 / 上下（大致）对称且以包围盒中心为原点', () => {
    const geo = buildPointsStarGeometry()
    const pos = geo.getAttribute('position')
    expect(pos.count).toBeGreaterThan(1000)
    expect(geo.getIndex()?.count).toBeGreaterThan(3000)
    geo.computeBoundingBox()
    const bb = geo.boundingBox!
    const w = bb.max.x - bb.min.x
    const h = bb.max.y - bb.min.y
    const d = bb.max.z - bb.min.z
    expect(w).toBeCloseTo(2 * POINTS3D_RADIUS * Math.cos(Math.PI / 10), 1)
    expect(h).toBeGreaterThan(1.7 * POINTS3D_RADIUS)
    expect(w).toBeGreaterThan(h)
    expect(d).toBeCloseTo(2 * POINTS3D_HALF_DEPTH * POINTS3D_RADIUS, 5)
    /** 原点 = 包围盒中心（models.ts 契约） */
    expect(bb.max.x + bb.min.x).toBeCloseTo(0, 5)
    expect(bb.max.y + bb.min.y).toBeCloseTo(0, 5)
    expect(bb.max.z + bb.min.z).toBeCloseTo(0, 5)
    /** 顶点法线都算出来了（光滑着色，不是硬棱） */
    expect(geo.getAttribute('normal')?.count).toBe(pos.count)
    geo.dispose()
  })

  it('⭐ 材质：亮黄高光（clearcoat / 低粗糙度 / 非金属），单个网格；root 自带 art 组', () => {
    const m = createPoints3DModel()
    const meshes: any[] = []
    m.root.traverse((o: any) => { if (o.isMesh) meshes.push(o) })
    expect(meshes).toHaveLength(1)
    const mat = meshes[0].material
    expect(mat.color.getHex()).toBe(0xffcf1a)
    expect(mat.metalness).toBe(0)
    expect(mat.roughness).toBeLessThan(0.4)
    expect(mat.clearcoat).toBe(1)
    expect(m.bounds.width).toBeGreaterThan(m.bounds.height)
    expect(m.bounds.depth).toBeGreaterThan(0.70)
    expect(m.bounds.depth).toBeLessThan(0.90)
    m.dispose()
  })

  it('⭐ 自转：update(t) 只绕 Y 轴转（1.05 rad/s），不改 root 位置/缩放；退出只做淡出', () => {
    expect(POINTS3D_SPIN_SPEED).toBe(1.05)
    expect(POINTS3D_SPIN_PHASE).toBe(0)
    const m = createPoints3DModel()
    const art = m.root.children[0] as any
    const mesh = art.children[0] as any
    m.update(0)
    expect(art.rotation.y).toBe(0)
    m.update(1.5)
    expect(art.rotation.y).toBeCloseTo(1.5 * POINTS3D_SPIN_SPEED, 6)
    expect(art.rotation.x).toBe(0)
    expect(art.rotation.z).toBe(0)
    expect(m.root.rotation.y).toBe(0)
    expect(m.root.position.toArray()).toEqual([0, 0, 0])
    expect(m.root.scale.toArray()).toEqual([1, 1, 1])
    /** 退场淡出：opacity 1 → 0；回到 0 恢复不透明 */
    m.update(1.5, 0)
    expect(mesh.material.opacity).toBe(1)
    expect(mesh.material.transparent).toBe(false)
    m.update(1.5, 1)
    expect(mesh.material.opacity).toBe(0)
    expect(mesh.material.transparent).toBe(true)
    m.dispose()
  })
})
