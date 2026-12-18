import { describe, expect, it } from 'vitest'

import {
  INFINITY_CROSS_SEGMENTS,
  INFINITY_PATH_SEGMENTS,
  INFINITY_SPIN_SPEED,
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

  it('bounds：宽是长边；两层 —— 内层液体（先画）+ 外层透明玻璃（后画）；⭐ 形状自己绕 Y 轴转', () => {
    const m = createInfinity3DModel()
    expect(m.bounds.width).toBeGreaterThan(m.bounds.height)
    expect(m.bounds.height).toBeGreaterThan(0.5)
    const meshes: any[] = []
    m.root.traverse((o: any) => { if (o.isMesh) meshes.push(o) })
    // ⚠️ traverse 会把阴影平面也算 mesh：只看 art 组里的（液体 + 玻璃外壳）
    const art0 = m.root.children[0] as any
    const artMeshes = meshes.filter((o) => art0.children.includes(o))
    // 液体 + 玻璃外壳（用户 2026-12-18：玻璃质感 + 红蓝液体在容器里流动）
    expect(artMeshes).toHaveLength(2)
    const meshes2 = artMeshes
    expect(meshes2.map((o) => o.renderOrder).sort()).toEqual([1, 2])
    for (const o of meshes2) expect(o.material.uniforms.uTime).toBeTruthy()
    // 玻璃那层必须是透明的、不写深度、双面（要看到管壁两层）
    const glass = meshes2.find((o) => o.renderOrder === 2)
    expect(glass.material.transparent).toBe(true)
    expect(glass.material.depthWrite).toBe(false)
    expect(glass.material.side).toBe(2 /* THREE.DoubleSide */)
    // 内层液体截面比外壳小一圈（管壁有厚度）：看 z 方向的「厚」
    const sizes = meshes2.map((o) => {
      o.geometry.computeBoundingBox()
      const b = o.geometry.boundingBox
      return b.max.z - b.min.z
    })
    const ratio = Math.min(...sizes) / Math.max(...sizes)
    expect(ratio).toBeLessThan(0.9)
    expect(ratio).toBeGreaterThan(0.75)
    // ⭐ 空间里的阴影：有接收 ShadowMaterial 平面、不随 art 转；几何都 castShadow
    const shadow: any = (m.root.children as any[]).find((c: any) => c.material && c.material.isShadowMaterial)
    expect(shadow).toBeTruthy()
    expect(shadow.receiveShadow).toBe(true)
    expect(art0.children.includes(shadow)).toBe(false)
    // 阴影面是竖在 ∞ 后面的背景墙（水平地面在这个平视相机的机位下看不到）
    expect(shadow.position.z).toBeLessThan(0)
    for (const o of art0.children) expect(o.castShadow).toBe(true)
    // 淡出时阴影也一起淡
    m.update(1.25, 1)
    expect(shadow.material.opacity).toBe(0)
    m.update(1.25, 0)
    expect(shadow.material.opacity).toBeGreaterThan(0.2)

    // ⭐ 自转：update(t) 只转 art 组；root 自身不被改（位置/缩放归舞台）
    const art = m.root.children[0] as any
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
    // 只取液体 + 玻璃（都有 uniforms.uTime）；阴影平面的 ShadowMaterial 没有
    m.root.traverse((o: any) => { if (o.isMesh && o.material.uniforms && o.material.uniforms.uTime) mats.push(o.material) })
    expect(mats).toHaveLength(2)
    m.update(1.25, 0)
    for (const mat of mats) expect(mat.uniforms.uTime.value).toBeCloseTo(1.25, 6)
    m.update(1.25, 1)
    for (const mat of mats) expect(mat.uniforms.uFade.value).toBe(0)
    m.update(1.25, 0)
    for (const mat of mats) expect(mat.uniforms.uFade.value).toBe(1)
  })

  it('4 条菱形切面 strip：面内沿 t 平滑、棱线硬（相邻面法线不同）；seam 位置闭合、uv.x 0→1', () => {
    const geo: any = buildInfinityGeometry()
    const N = INFINITY_PATH_SEGMENTS
    const pos = geo.attributes.position
    const nor = geo.attributes.normal
    const uv = geo.attributes.uv
    // 4 个切面 × (N+1) 个 t 采样 × 2 条棱
    expect(pos.count).toBe(4 * (N + 1) * 2)
    expect(geo.index.count).toBe(4 * N * 6)
    /** 第 f 面、第 i 个 t、第 r 条棱（r=0 → 棱角 a=f·90°；r=1 → a=(f+1)·90°） */
    const at = (f: number, i: number, r: number) => f * (N + 1) * 2 + i * 2 + r

    for (let f = 0; f < 4; f++) {
      for (let r = 0; r < 2; r++) {
        const a = at(f, 0, r)
        const b = at(f, N, r)
        // 首尾（t=0 与 t=2π）位置闭合，但 uv.x 分别是 0 / 1（不横穿整段）
        for (const k of ['X', 'Y', 'Z'] as const) {
          expect(pos['get' + k](a)).toBeCloseTo(pos['get' + k](b), 6)
        }
        expect(uv.getX(a)).toBe(0)
        expect(uv.getX(b)).toBe(1)
        // 同一面的法线沿 t 连续 → 最后一格和第一格完全一致（seam 法线已抄成同一份）
        for (const k of ['X', 'Y', 'Z'] as const) {
          expect(nor['get' + k](a)).toBeCloseTo(nor['get' + k](b), 6)
        }
      }
    }

    // 棱线：相邻两面的同名跑线顶点位置相同、法线不同（硬棱，不是圆管）
    for (let f = 0; f < 4; f++) {
      for (let i = 0; i <= N; i += 30) {
        const a = at(f, i, 1)
        const b = at((f + 1) % 4, i, 0)
        for (const k of ['X', 'Y', 'Z'] as const) {
          expect(pos['get' + k](a)).toBeCloseTo(pos['get' + k](b), 6)
        }
        const dot =
          nor.getX(a) * nor.getX(b) + nor.getY(a) * nor.getY(b) + nor.getZ(a) * nor.getZ(b)
        expect(dot).toBeLessThan(0.95)
      }
    }

    // t=0 的最右棱（a=0 → side=+W）应在中心线 +x 一侧，法线朝外也有 +x 分量
    expect(pos.getX(at(0, 0, 0))).toBeGreaterThan(1)
    expect(nor.getX(at(0, 0, 0))).toBeGreaterThan(0.3)
  })
})
