/** ⭐ canvas 场景共用的小工具（纯函数，可在浏览器/vitest 里直接跑） */

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

export const smoothstep = (a: number, b: number, v: number): number => {
  const u = clamp01((v - a) / (b - a))
  return u * u * (3 - 2 * u)
}

/** 带回弹的 ease-out（0→1，途中过冲一点） */
export const backOut = (p: number): number => {
  const c = 1.70158
  const q = p - 1
  return 1 + (c + 1) * q * q * q + c * q * q
}

/** 已点亮/落定的静态帧时间（关闭弹层时画这一帧，不要黑掉） */
export const SETTLED_T = 1.4
