import { describe, expect, it } from 'vitest'

import {
  INFINITY_CROSS_SEGMENTS,
  INFINITY_PATH_SEGMENTS,
  buildInfinityGeometry,
  createInfinity3DModel,
  infinityCenter,
} from './infinity3d-model'

/**
 * ⭐ 无限能量 flash 的 3D 图标守卫：
 *   · 形状是「宽 > 高的 ∞」，包围盒来自外层的玻璃壳（不是给个假中心）；
 *   · 几何 seam（u=0/1、v=0/1）要**位置/法线相同、uv 连续** —— 第一版 uv 在 seam 回绕，
 *     实拍出现一条贯穿环带的亮线；
 *   · 红蓝渐变是 uniform：update 推进 uTime、exit 把 uFade 降到 0。
 */
describe('infinity3d-model —— 玻璃 ∞ + 流动渐变', () => {
  it('中心线是 ∞：x 宽 2、y 上下对称；中心零点过交叉处', () => {
    const p = infinityCenter(0)
    expect(p[0]).toBeCloseTo(1, 6)
    expect(p[1]).toBeCloseTo(0, 6)
    const q = infinityCenter(Math.PI / 2)
    expect(q[0]).toBeCloseTo(0, 6)
    expect(q[1]).toBeCloseTo(0, 6)
  })

  it('按参考图拟合的 ∞ 比例：外包围宽:高 ≈ 1.92；洞两侧对称、交叉在原点', () => {
    const m = createInfinity3DModel()
    // 参考图 489 × 254 px → 1.925；我们 fit 的 2.410 / 1.256 → 1.919
    expect(m.bounds.width / m.bounds.height).toBeGreaterThan(1.88)
    expect(m.bounds.width / m.bounds.height).toBeLessThan(1.96)
    // t=π/3 → x=0.5，y 按谐波 = 0.4139（参考图量出的中心线在 x'=−0.5 也 ≈0.41）
    const p = infinityCenter(Math.PI / 3)
    expect(p[0]).toBeCloseTo(0.5, 6)
    expect(p[1]).toBeCloseTo(0.4139, 3)
    // 交叉处 z 前后错开：t=π/2 那段在后面（负）、3π/2 那段在前面
    expect(infinityCenter(Math.PI / 2)[2]).toBeLessThan(0)
    expect(infinityCenter(3 * Math.PI / 2)[2]).toBeGreaterThan(0)
    // 上下对称：t→−t（x 同、y 反）；左右对称：t→π+t（x 反、y 同）
    const a = infinityCenter(0.4) as [number, number, number]
    const b = infinityCenter(-0.4) as [number, number, number]
    expect(a[0]).toBeCloseTo(b[0], 6)
    expect(a[1]).toBeCloseTo(-b[1], 6)
    const c = infinityCenter(Math.PI + 0.4) as [number, number, number]
    expect(c[0]).toBeCloseTo(-a[0], 6)
    expect(c[1]).toBeCloseTo(a[1], 6)
  })

  it('bounds：宽是长边、高为正；模型造出两层网格（内层渐变 + 外层玻璃）', () => {
    const m = createInfinity3DModel()
    expect(m.bounds.width).toBeGreaterThan(m.bounds.height)
    expect(m.bounds.height).toBeGreaterThan(0.5)
    const meshes: any[] = []
    m.root.traverse((o: any) => { if (o.isMesh) meshes.push(o) })
    expect(meshes).toHaveLength(2)
    expect(meshes.map((o) => o.renderOrder).sort()).toEqual([1, 2])
    for (const o of meshes) expect(o.material.uniforms.uTime).toBeTruthy()
  })

  it('update：uTime 跟着 t 走；退出进度把 uFade 降到 0、回来又能回到 1', () => {
    const m = createInfinity3DModel()
    const mats: any[] = []
    m.root.traverse((o: any) => { if (o.isMesh) mats.push(o.material) })
    m.update(1.25, 0)
    for (const mat of mats) expect(mat.uniforms.uTime.value).toBeCloseTo(1.25, 6)
    m.update(1.25, 1)
    for (const mat of mats) expect(mat.uniforms.uFade.value).toBe(0)
    m.update(1.25, 0)
    for (const mat of mats) expect(mat.uniforms.uFade.value).toBe(1)
  })

  it('seam 无缝：u 首尾两排位置/法线一致、uv.x 从 0 到 1；normal 朝外', () => {
    const geo: any = buildInfinityGeometry(1)
    const N = INFINITY_PATH_SEGMENTS
    const M = INFINITY_CROSS_SEGMENTS
    const W = M + 1
    const pos = geo.attributes.position
    const nor = geo.attributes.normal
    const uv = geo.attributes.uv
    const at = (i: number, j: number) => i * W + j
    for (let j = 0; j <= M; j++) {
      const a = at(0, j)
      const b = at(N, j)
      expect(pos.getX(a)).toBeCloseTo(pos.getX(b), 6)
      expect(pos.getY(a)).toBeCloseTo(pos.getY(b), 6)
      expect(pos.getZ(a)).toBeCloseTo(pos.getZ(b), 6)
      expect(nor.getX(a)).toBeCloseTo(nor.getX(b), 6)
      expect(nor.getY(a)).toBeCloseTo(nor.getY(b), 6)
      expect(nor.getZ(a)).toBeCloseTo(nor.getZ(b), 6)
      expect(uv.getX(a)).toBe(0)
      expect(uv.getX(b)).toBe(1)
    }
    for (let i = 0; i <= N; i++) {
      const a = at(i, 0)
      const b = at(i, M)
      expect(uv.getY(a)).toBe(0)
      expect(uv.getY(b)).toBe(1)
      expect(pos.getX(a)).toBeCloseTo(pos.getX(b), 6)
      expect(pos.getY(a)).toBeCloseTo(pos.getY(b), 6)
      expect(pos.getZ(a)).toBeCloseTo(pos.getZ(b), 6)
    }
    // t=0 的最右端，顶点应在中心线 +x 一侧且法线朝外 → +x
    expect(pos.getX(at(0, 0))).toBeGreaterThan(1)
    expect(nor.getX(at(0, 0))).toBeGreaterThan(0.5)
  })
})
