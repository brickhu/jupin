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
  it('⭐ 轮廓是五角星（不是花）：5 个朝上的角接近 R、5 个凹槽接近 inner·R，5 重对称', () => {
    const tip = pointsStarRadiusOf(Math.PI / 2)
    const valley = pointsStarRadiusOf(Math.PI / 2 + Math.PI / 5)
    /** 角只是切掉一点倒圆（26% 边长），仍然接近外接圆 R；凹槽接近 inner·R */
    expect(tip).toBeGreaterThan(0.85 * POINTS3D_RADIUS)
    expect(tip).toBeLessThanOrEqual(POINTS3D_RADIUS)
    expect(valley).toBeGreaterThan(POINTS3D_RADIUS * POINTS3D_INNER_RATIO)
    expect(valley).toBeLessThan(POINTS3D_RADIUS * (POINTS3D_INNER_RATIO + 0.08))
    /** 主凹槽明显比角浅（粗略的角/槽比 > 1.8），不像花瓣的宽凸起 */
    expect(tip / valley).toBeGreaterThan(1.8)
    for (let k = 1; k < 5; k++) {
      const d = (k * 2 * Math.PI) / 5
      expect(pointsStarRadiusOf(Math.PI / 2 + d)).toBeCloseTo(tip, 5)
      expect(pointsStarRadiusOf(Math.PI / 2 + Math.PI / 5 + d)).toBeCloseTo(valley, 5)
    }
  })

  it('⭐ 边是直的（不是花瓣的鼓弧）：角与凹槽中间的角度半径明显回落到 ~0.6R；角是圆的但收得尖', () => {
    /** 顶部角 90° → 凹槽 126°；中间 108° 处，直边五角星的极径 ≈ 0.58R（花瓣形会 >0.85R） */
    const mid = pointsStarRadiusOf(Math.PI / 2 + Math.PI / 10)
    expect(mid).toBeLessThan(0.68 * POINTS3D_RADIUS)
    expect(mid).toBeGreaterThan(0.52 * POINTS3D_RADIUS)
    /** 圆角：紧挨角尖(0°)的半径只略降（不是尖到扎手），但 18° 时已经明显下降（不是宽花瓣） */
    const tip = pointsStarRadiusOf(Math.PI / 2)
    const near = pointsStarRadiusOf(Math.PI / 2 + 0.06)
    expect(tip - near).toBeGreaterThan(0.005 * POINTS3D_RADIUS)
    expect(tip - near).toBeLessThan(0.06 * POINTS3D_RADIUS)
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
    expect(w).toBeGreaterThan(1.65 * POINTS3D_RADIUS)
    expect(w).toBeLessThanOrEqual(2 * POINTS3D_RADIUS * Math.cos(Math.PI / 10) + 1e-6)
    expect(h).toBeGreaterThan(1.55 * POINTS3D_RADIUS)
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
