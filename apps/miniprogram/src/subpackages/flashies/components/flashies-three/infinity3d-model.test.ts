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

  it('方形截面绕切线扭（TWIST_AMP≠0）：在 t=π/2 的宽度方向上带了 z 分量', () => {
    const geo: any = buildInfinityGeometry(1)
    const W = INFINITY_CROSS_SEGMENTS + 1
    const i = Math.floor(INFINITY_PATH_SEGMENTS / 4)
    const z = geo.attributes.position.getZ(i * W)
    // 中心线在 t=π/2 的 z=Z_TWIST(0.2)；不扭的话截面宽方向的 z 也是 0.2
    expect(z).toBeGreaterThan(0.3)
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
