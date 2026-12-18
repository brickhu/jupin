import { describe, expect, it } from 'vitest'

import {
  INFINITY_CROSS_POWER,
  INFINITY_CROSS_SEGMENTS,
  INFINITY_PATH_SEGMENTS,
  INFINITY_SPIN_SPEED,
  buildInfinityGeometry,
  createInfinity3DModel,
  infinityCenter,
} from './infinity3d-model'

/**
 * ⭐ 无限能量 flash 的 3D 图标守卫（用户 2026-12-18 实拍反馈后的口径）：
 *   · 形状是参考图拟合的 ∞（宽:高 1.93、交叉在原点）；
 *   · **一层圆润玻璃体** —— 不是「外壳+内芯」割裂的两层，不是硬棱菱形（边角割手）；
 *   · 自转：update 转 art 组；柔影用独立的径向渐变平面，不参与真实阴影映射。
 */
describe('infinity3d-model —— 圆润玻璃 ∞ + 流动渐变 + 自转 + 阴影', () => {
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

  it('⭐ 一层玻璃体（不是外壳+内芯）+ 有厚度 + 自转 + 独立柔影', () => {
    const m = createInfinity3DModel()
    expect(m.bounds.width).toBeGreaterThan(m.bounds.height)
    expect(m.bounds.height).toBeGreaterThan(0.5)
    // 厚度：半厚 .15 → z 总厚（含交叉错开 .12）= .42（有一定厚度才看得出体积）
    expect(m.bounds.depth).toBeGreaterThan(0.35)
    const art = m.root.children[0] as any
    const artMeshes: any[] = []
    art.traverse((o: any) => { if (o.isMesh) artMeshes.push(o) })
    // 用户：「玻璃和内部的彩色材质完全割裂了…圆环本身就是玻璃」→ 只有一层材质/网格
    expect(artMeshes).toHaveLength(1)
    const mesh = artMeshes[0]
    expect(mesh.material.uniforms.uTime).toBeTruthy()
    expect(mesh.material.transparent).toBe(true)
    expect(mesh.castShadow).toBe(false)

    // 柔影：普通半透明平面固定在 root，不参与真实阴影映射，也不跟 art 自转；淡出一起淡
    const shadow: any = (m.root.children as any[]).find((c: any) => c.material && c.material.isMeshBasicMaterial)
    expect(shadow).toBeTruthy()
    expect(shadow.receiveShadow).not.toBe(true)
    expect(shadow.material.depthTest).toBe(false)
    expect(shadow.material.depthWrite).toBe(false)
    expect(art.children.includes(shadow)).toBe(false)
    expect(shadow.position.z).toBeLessThan(-0.2)
    m.update(1.25, 1)
    expect(shadow.material.opacity).toBe(0)
    m.update(1.25, 0)
    expect(shadow.material.opacity).toBeGreaterThan(0.1)

    // 自转：update(t) 只转 art 组；root 自身不被改（位置/缩放归舞台）
    m.update(0, 0)
    expect(art.rotation.y).toBeCloseTo(0, 6)
    m.update(1.25, 0)
    expect(art.rotation.y).toBeCloseTo(1.25 * INFINITY_SPIN_SPEED, 6)
    m.update(2.5, 0)
    expect(art.rotation.y).toBeCloseTo(2.5 * INFINITY_SPIN_SPEED, 6)
    expect(m.root.rotation.y).toBe(0)
  })

  it('update：uTime 跟着 t 走；退出进度把 uFade 降到 0、回来又能回到 1', () => {
    const m = createInfinity3DModel()
    const mats: any[] = []
    // 只有玻璃体带 uTime（柔影是静态墙面层）
    m.root.traverse((o: any) => { if (o.isMesh && o.material.uniforms && o.material.uniforms.uTime) mats.push(o.material) })
    expect(mats).toHaveLength(1)
    m.update(1.25, 0)
    for (const mat of mats) expect(mat.uniforms.uTime.value).toBeCloseTo(1.25, 6)
    m.update(1.25, 1)
    for (const mat of mats) expect(mat.uniforms.uFade.value).toBe(0)
    m.update(1.25, 0)
    for (const mat of mats) expect(mat.uniforms.uFade.value).toBe(1)
  })

  it('圆润截面（不是硬棱）：法线平滑过渡、超椭圆功率在 (0,1)；seam 位置闭合、uv.x 0→1', () => {
    const geo: any = buildInfinityGeometry()
    const N = INFINITY_PATH_SEGMENTS
    const M = INFINITY_CROSS_SEGMENTS
    const W = M + 1
    const pos = geo.attributes.position
    const nor = geo.attributes.normal
    const uv = geo.attributes.uv
    expect(pos.count).toBe((N + 1) * W)
    expect(geo.index.count).toBe(N * M * 6)
    // 超椭圆功率必须在 (0,1)：1=椭圆、越小越方 → 0.62 是圆润玻璃带（不是菱形尖棱）
    expect(INFINITY_CROSS_POWER).toBeGreaterThan(0.35)
    expect(INFINITY_CROSS_POWER).toBeLessThan(0.9)

    // seam：i=0 与 i=N 位置闭合、法线抄成同一份、uv.x 0→1
    for (let j = 0; j <= M; j++) {
      const a = j
      const b = N * W + j
      for (const k of ['X', 'Y', 'Z'] as const) {
        expect(pos['get' + k](a)).toBeCloseTo(pos['get' + k](b), 6)
        expect(nor['get' + k](a)).toBeCloseTo(nor['get' + k](b), 6)
      }
      expect(uv.getX(a)).toBe(0)
      expect(uv.getX(b)).toBe(1)
    }

    // 圆润：截面相邻采样点的法线过渡平滑（硬棱会 dot < 0.9）
    let minDot = 1
    for (let i = 0; i <= N; i += 10) {
      for (let j = 0; j < M; j++) {
        const a = i * W + j
        const b = i * W + j + 1
        const dot = nor.getX(a) * nor.getX(b) + nor.getY(a) * nor.getY(b) + nor.getZ(a) * nor.getZ(b)
        if (dot < minDot) minDot = dot
      }
    }
    expect(minDot).toBeGreaterThan(0.85)

    // t=0 的最右端（a=0 → side=+W）在中心线 +x 一侧，法线朝外 +x
    expect(pos.getX(0)).toBeGreaterThan(1)
    expect(nor.getX(0)).toBeGreaterThan(0.3)
  })
})
