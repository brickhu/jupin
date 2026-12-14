/**
 * ⭐ 排名提示（Canvas 场景 `rank`）——「夜场冲刺」。
 *
 * 画面叙事（用户 2026-12-14 定）：
 *   0.00–0.57s  红黄蓝三辆跑车从左边冲进来，从右边消失；湿赛道甩起水花
 *   0.57–0.70s  全部出画，留一拍呼吸
 *   0.70–1.30s  三车从右边回来，在屏幕中心缓停
 *   1.30–2.60s  三车一前一后错位、在各自车道里来回并驾（按钮出现后仍继续轻微摆动）
 *
 * 坐标系是 100×100 的逻辑方格（在真实画布里按短边等比放大并居中）：
 *   · 三车分三线：红（上）/ 黄（中）/ 蓝（下），每条线都向右（返程后向左）开
 *   · 车是程序化画出来的：平色、无渐变，车漆颜色就是画面里唯一的高饱和色
 *   · 水花是两条轮迹上的固定粒子 + 弧线 + 拖尾；q 用 `t` 求值，不随机抖动
 *   · 背景只画「赛道」元素（淡淡的场地、车道虚线、棋盘格地边、速度线），
 *     **不铺满整块底色** —— 底色与字色由 flow-modal 的 theme 给，切步时主题才能过渡
 *
 * 本文件不碰任何 `wx.*` / 组件 API，因此同一份绘制函数能在 vitest 和浏览器里逐帧验收。
 */
import { clamp01, smoothstep } from './math'

type Ctx = WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D

/** 排名步骤主题（夜赛深蓝 + 暖白）—— flow-modal 的 theme 与这套动画同源 */
export const RANK_BG = '#0D1B2A'
export const RANK_FG = '#F7F4EA'
/** 场景总时长（ms）；也是 flow-modal 里确认按钮等的时间 */
export const RANK_DURATION_MS = 2600
/** 静态预览取的落定帧（ms）：此时三车已回到中心并完成第一轮并行交错 */
export const RANK_SETTLED_MS = 2300

/** 时间轴（秒）—— 测试按它核对「冲出去 → 消失 → 返中 → 并行」四段 */
export const RANK_TIMING = {
  dashStart: 0,
  dashTravel: 0.45,
  returnStart: 0.7,
  returnTravel: 0.52,
  weaveStart: 1.3,
  weaveRamp: 0.35,
  weavePeriod: 1.0,
  weaveAmp: 7.0,
} as const

/** 车头/车尾的最远点（逻辑单位） */
const CAR_EXTENT = 24.5
/** 三辆车从左/右画外进出的中心点 */
const EDGE_OUT = -25
const EDGE_IN = 125
/** 车身的纵向中心（车道）；轮子最底下 = laneY + 7.35 */
const WHEEL_Y = 3.2
const WHEEL_R = 4.15

export interface RankCarSpec {
  id: 'red' | 'yellow' | 'blue'
  main: string
  shade: string
  light: string
  deep: string
  glass: string
  laneY: number
  /** 返回中心后的基准 x（三车平均 = 50） */
  baseX: number
  /** 并行摆动相位：周期 1s，2.3s 的落定帧正好红 / 黄 / 蓝错成一斜线 */
  phase: number
  dashDelay: number
  returnDelay: number
  seed: number
}

/** 红 / 黄 / 蓝三辆车（平色；颜色是画面主体，不靠渐变） */
export const RANK_CARS: readonly RankCarSpec[] = [
  {
    id: 'red',
    main: '#FF5548',
    shade: '#BA2528',
    light: '#FFB6A2',
    deep: '#70171B',
    glass: '#0A1724',
    laneY: 33,
    baseX: 45,
    phase: -Math.PI / 2,
    dashDelay: 0.12,
    returnDelay: 0,
    seed: 2.7,
  },
  {
    id: 'yellow',
    main: '#FFD23F',
    shade: '#CC8E12',
    light: '#FFF1A6',
    deep: '#76510A',
    glass: '#101A20',
    laneY: 50,
    baseX: 50,
    phase: 0,
    dashDelay: 0.06,
    returnDelay: 0.04,
    seed: 7.4,
  },
  {
    id: 'blue',
    main: '#469BFF',
    shade: '#1D55C0',
    light: '#B6DBFF',
    deep: '#0B2B69',
    glass: '#071421',
    laneY: 67,
    baseX: 55,
    phase: Math.PI / 2,
    dashDelay: 0,
    returnDelay: 0.08,
    seed: 12.9,
  },
]

export type RankPhase = 'dash' | 'gap' | 'return' | 'weave'

export interface RankFrame {
  spec: RankCarSpec
  phase: RankPhase
  /** 逻辑 x（100 宽坐标系里的中心点） */
  x: number
  y: number
  /** 1 = 车头朝右（冲刺），-1 = 车头朝左（返程 / 并行） */
  dir: 1 | -1
  /** 画面里至少露出一点；false 时不画（也不画车身的水花） */
  visible: boolean
  /** 0–1：水花 / 拖尾的强度 */
  speed: number
  /** 车轮转角（弧度） */
  spin: number
  /** 车身俯仰（弧度；小角度，避免像在飞） */
  tilt: number
  /** 交错并行的摆动进度 0–1（冲刺 / 返程为 0） */
  weave: number
}

const hash = (v: number): number => {
  const x = Math.sin(v * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

const mod = (v: number, m: number): number => ((v % m) + m) % m

const easeOutCubic = (p: number): number => {
  const q = 1 - clamp01(p)
  return 1 - q * q * q
}

/**
 * 某一时刻三辆车的姿态（纯函数）。永远返回三辆车；
 * `visible` 明确区分「画外 / 留白」与「已经在画面里」。
 */
export function rankFramesAt(t: number): RankFrame[] {
  const time = Math.max(0, Number.isFinite(t) ? t : 0)
  return RANK_CARS.map((spec) => {
    const base = { spec, y: spec.laneY, tilt: 0, speed: 0, spin: 0, weave: 0 }

    if (time < RANK_TIMING.returnStart) {
      const local = time - RANK_TIMING.dashStart - spec.dashDelay
      if (local <= 0 || local >= RANK_TIMING.dashTravel) {
        return {
          ...base,
          phase: local <= 0 ? 'dash' : 'gap',
          x: local <= 0 ? EDGE_OUT : EDGE_IN,
          dir: 1,
          visible: false,
        }
      }
      const p = local / RANK_TIMING.dashTravel
      const x = EDGE_OUT + (EDGE_IN - EDGE_OUT) * p
      return {
        ...base,
        phase: 'dash',
        x,
        dir: 1,
        visible: x + CAR_EXTENT > 0 && x - CAR_EXTENT < 100,
        speed: 1,
        spin: (x - EDGE_OUT) / WHEEL_R,
        tilt: -0.014,
      }
    }

    if (time < RANK_TIMING.weaveStart) {
      const local = time - RANK_TIMING.returnStart - spec.returnDelay
      if (local <= 0) {
        return { ...base, phase: 'return', x: EDGE_IN, dir: -1, visible: false }
      }
      const p = clamp01(local / RANK_TIMING.returnTravel)
      const x = EDGE_IN + (spec.baseX - EDGE_IN) * easeOutCubic(p)
      return {
        ...base,
        phase: 'return',
        x,
        dir: -1,
        visible: x + CAR_EXTENT > 0 && x - CAR_EXTENT < 100,
        speed: clamp01((1 - p) * 1.35),
        spin: ((EDGE_IN - x) / WHEEL_R) * 1,
        tilt: 0.012 * (1 - p),
      }
    }

    const e = time - RANK_TIMING.weaveStart
    const weave = smoothstep(0, RANK_TIMING.weaveRamp, e)
    const angle = (Math.PI * 2 * e) / RANK_TIMING.weavePeriod
    const x = spec.baseX + RANK_TIMING.weaveAmp * weave * Math.sin(angle + spec.phase)
    const y = spec.laneY + 0.18 * weave * Math.sin(angle * 2 + spec.phase)
    return {
      spec,
      phase: 'weave',
      x,
      y,
      dir: -1,
      visible: true,
      speed: 0.34 * weave,
      spin: e * 5.5 + spec.seed,
      tilt: 0.006 * weave * Math.sin(angle * 2 + spec.phase + 0.6),
      weave,
    }
  })
}

/** 画一个实心椭圆（不依赖 ctx.ellipse，避免不同 Canvas 2D 实现的差异） */
function fillEllipse(ctx: Ctx, cx: number, cy: number, rx: number, ry: number): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(rx, ry)
  ctx.beginPath()
  ctx.arc(0, 0, 1, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** 背景里的「赛道」：场地轮廓 / 车道虚线 / 棋盘格地边 —— 不铺底色（交给 theme） */
function drawCircuit(ctx: Ctx, t: number, fade: number): void {
  /** 场地的大圆环 + 中线，给深色底一点纵深 */
  ctx.save()
  ctx.strokeStyle = '#D7E7F6'
  ctx.lineWidth = 0.45
  ctx.globalAlpha = fade * 0.08
  ctx.beginPath()
  ctx.arc(50, 48, 42, 0, Math.PI * 2)
  ctx.stroke()
  ctx.globalAlpha = fade * 0.045
  ctx.beginPath()
  ctx.arc(50, 48, 34, 0, Math.PI * 2)
  ctx.stroke()

  /** 赛道（比 theme 底色更深一点） */
  ctx.globalAlpha = fade * 1
  ctx.fillStyle = 'rgba(5, 14, 26, 0.52)'
  ctx.fillRect(0, 22.5, 100, 58)
  ctx.globalAlpha = fade * 0.28
  ctx.fillStyle = '#BBD8EE'
  ctx.fillRect(0, 22.2, 100, 0.35)
  ctx.fillRect(0, 80.1, 100, 0.35)

  /** 三条车道之间的虚线（很淡，只在车不在时也能读出是三条线） */
  ctx.globalAlpha = fade * 0.18
  ctx.fillStyle = '#BDD8EC'
  for (let i = 0; i < 12; i++) {
    const x = ((i * 9.5 - t * 9) % 114 + 114) % 114 - 7
    ctx.fillRect(x, 40.9, 5.3, 0.32)
    ctx.fillRect(x, 57.9, 5.3, 0.32)
  }

  /** 底边棋盘格：赛车场的收边，不进入标题区（文字在画布外） */
  const sq = 3.1
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 34; col++) {
      if ((row + col) % 2 !== 0) continue
      ctx.globalAlpha = fade * (row === 0 ? 0.19 : 0.1)
      ctx.fillStyle = '#F7F4EA'
      ctx.fillRect(col * sq, 88 + row * sq, sq, sq)
    }
  }
  ctx.restore()
}

/** 背景速度线：冲刺时向左流，返程 / 并行时向右流 */
function drawSpeedField(ctx: Ctx, t: number, fade: number): void {
  let flow = 0
  let strength = 0
  if (t < RANK_TIMING.returnStart) {
    flow = -1
    strength = 1
  } else if (t < RANK_TIMING.weaveStart) {
    flow = 1
    strength = 0.8
  } else {
    flow = 1
    strength = 0.3 + 0.25 * smoothstep(0, 0.35, t - RANK_TIMING.weaveStart)
  }
  ctx.save()
  ctx.lineCap = 'round'
  for (let i = 0; i < 15; i++) {
    const y = 25 + hash(i * 4.91 + 1.3) * 53.5
    const len = 2 + hash(i * 3.17 + 4.8) * 9.5
    const speed = 55 + hash(i * 7.1 + 2.2) * 60
    const x = mod(hash(i * 8.83 + 5.1) * 140 + flow * t * speed, 140) - 20
    ctx.globalAlpha = fade * strength * (0.07 + 0.1 * hash(i * 6.13 + 9.2))
    ctx.strokeStyle = '#B8DDFA'
    ctx.lineWidth = 0.38 + 0.28 * hash(i * 2.31 + 0.4)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + len, y)
    ctx.stroke()
  }
  ctx.restore()
}

/** 车在湿赛道上的倒影 + 地面阴影 */
function drawGround(ctx: Ctx, f: RankFrame, fade: number): void {
  const { spec } = f
  const y = f.y + 7.35
  ctx.save()
  /** 车漆在湿地上的色带（比影子更宽、更淡） */
  ctx.globalAlpha = fade * (0.11 + 0.08 * (1 - f.speed))
  ctx.fillStyle = spec.main
  fillEllipse(ctx, f.x, y + 0.55, 21, 1.45)
  /** 暖白灯带 */
  ctx.globalAlpha = fade * 0.08
  ctx.fillStyle = '#DDF3FF'
  fillEllipse(ctx, f.x, y + 0.55, 25, 0.5)
  /** 轮胎下的贴地阴影 */
  ctx.globalAlpha = fade * 0.55
  ctx.fillStyle = '#020811'
  fillEllipse(ctx, f.x, y + 0.35, 16.5, 1.15)
  ctx.restore()
}

/** 车尾的速度拖影：车身后面几根彩色 / 冷白短线（越高速越长） */
function drawCarTrail(ctx: Ctx, f: RankFrame, fade: number): void {
  if (!f.visible || f.speed <= 0.04) return
  const back = -f.dir
  ctx.save()
  ctx.lineCap = 'round'
  const lines: Array<[number, number, string, number]> = [
    [-2.4, 0.48, f.spec.light, 0.15],
    [0.4, 0.7, '#C8E9FF', 0.16],
    [2.8, 0.42, f.spec.light, 0.11],
    [4.3, 0.5, '#B8DEF8', 0.1],
  ]
  for (let i = 0; i < lines.length; i++) {
    const [dy, lw, color, baseAlpha] = lines[i]!
    const len = (5 + i * 3.6) * (0.35 + 0.9 * f.speed)
    ctx.globalAlpha = fade * baseAlpha * (0.4 + f.speed)
    ctx.strokeStyle = color
    ctx.lineWidth = lw
    ctx.beginPath()
    ctx.moveTo(f.x + back * 17.5, f.y + dy)
    ctx.lineTo(f.x + back * (17.5 + len), f.y + dy - 0.15)
    ctx.stroke()
  }
  ctx.restore()
}

/**
 * 冲刺 / 返程 / 并行时的水花：
 *   · 两条轮迹各有一片低伏的水雾 + 3 道弧形水线（用二次曲线）
 *   · 每只轮子 16 颗固定粒子（seed 固定，只有时间在变）按抛物线起落
 *   · speed 控制高度 / 密度 / 透明度，停车后自然消失
 */
function drawSpray(ctx: Ctx, f: RankFrame, t: number, fade: number): void {
  if (!f.visible || f.speed <= 0.035) return
  const back = -f.dir
  const by = f.y + 7.35
  const wheels = [f.x - 13, f.x + 13]
  const s = f.speed

  ctx.save()
  for (let wi = 0; wi < wheels.length; wi++) {
    const wx = wheels[wi]!
    /** 轮后低伏的水雾片 */
    ctx.globalAlpha = fade * 0.23 * s
    ctx.fillStyle = '#A9E1FF'
    ctx.beginPath()
    ctx.moveTo(wx, by - 0.4)
    ctx.quadraticCurveTo(wx + back * (2.5 + 5 * s), by - 1.2 - 3.2 * s, wx + back * (10 + 12 * s), by - 0.2 - 6.2 * s)
    ctx.quadraticCurveTo(wx + back * (7 + 5 * s), by + 0.3, wx + back * (4 + 2 * s), by + 0.2)
    ctx.closePath()
    ctx.fill()

    /** 弧形水线（像甩起来的白色的水舌） */
    for (let j = 0; j < 3; j++) {
      const reach = (5 + j * 4.6) * (0.55 + 0.6 * s)
      ctx.globalAlpha = fade * (0.42 - j * 0.075) * s
      ctx.strokeStyle = j === 0 ? '#E8F8FF' : '#B2E3FF'
      ctx.lineWidth = 0.78 - j * 0.14
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(wx + back * 0.5, by - 0.25)
      ctx.quadraticCurveTo(
        wx + back * reach * 0.5,
        by - (4.8 + j * 1.5) * (0.5 + 0.5 * s),
        wx + back * reach,
        by - 0.2 + j * 0.35,
      )
      ctx.stroke()
    }

    /** 粒子：q 随时间前进，抛物线起落；每颗自己的 seed 固定 */
    for (let k = 0; k < 16; k++) {
      const r1 = hash(f.spec.seed + k * 3.17 + wi * 11.3)
      const r2 = hash(f.spec.seed + k * 7.91 + 19.4 + wi * 5.7)
      const q = mod(t * (0.85 + r1 * 0.9) + r2 * 1.7 + k * 0.31, 1)
      const reach = (4.0 + r1 * 14.5) * (0.5 + 0.5 * s)
      const px = wx + back * (0.8 + q * reach)
      const py = by - 0.15 - Math.sin(Math.PI * q) * (3.0 + r2 * 8.2) * (0.5 + 0.5 * s) + (r1 - 0.5) * q * 1.1
      const alpha = fade * s * (1 - q) * (0.62 + 0.34 * r2)
      if (alpha <= 0.015) continue
      ctx.globalAlpha = alpha
      ctx.fillStyle = r2 > 0.68 ? '#F4FCFF' : '#BCEAFF'
      ctx.beginPath()
      ctx.arc(px, py, 0.24 + r2 * 0.72 * (1 - q * 0.35), 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

/** 一辆跑车（局部坐标：车头朝 +x；由外面 translate / rotate / scale(dir, 1)） */
function drawCarBody(ctx: Ctx, f: RankFrame, fade: number): void {
  const { spec, spin } = f
  const alpha = (a: number): void => {
    ctx.globalAlpha = fade * a
  }

  ctx.save()
  /** 尾翼（在车身上方先画） */
  alpha(1)
  ctx.fillStyle = spec.shade
  ctx.fillRect(-17.7, -7.1, 1.15, 5.0)
  ctx.fillRect(-11.8, -7.3, 1.05, 4.4)
  ctx.beginPath()
  ctx.moveTo(-22, -8.85)
  ctx.lineTo(-9.5, -9.55)
  ctx.lineTo(-8.7, -8.45)
  ctx.lineTo(-21.3, -7.05)
  ctx.closePath()
  ctx.fillStyle = spec.shade
  ctx.fill()
  /** 尾翼上沿的受光面 */
  alpha(0.92)
  ctx.strokeStyle = spec.light
  ctx.lineWidth = 0.5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-21.6, -8.75)
  ctx.lineTo(-9.6, -9.42)
  ctx.stroke()
  alpha(1)
  ctx.fillStyle = spec.deep
  ctx.fillRect(-22.4, -9.35, 1.1, 3.4)
  ctx.fillRect(-10.1, -10.0, 1.05, 3.05)

  /** 车身主轮廓 */
  ctx.beginPath()
  ctx.moveTo(-21.6, 1.2)
  ctx.bezierCurveTo(-19.5, -0.8, -15.0, -1.7, -10.2, -2.1)
  ctx.bezierCurveTo(-7.0, -2.5, -5.6, -5.5, -2.4, -6.2)
  ctx.bezierCurveTo(0.8, -6.8, 4.6, -5.9, 6.4, -3.0)
  ctx.bezierCurveTo(8.4, -2.2, 12.0, -2.0, 15.0, -1.4)
  ctx.bezierCurveTo(19.0, -0.8, 21.8, 0.4, 23.2, 1.7)
  ctx.lineTo(22.1, 3.2)
  ctx.bezierCurveTo(18.4, 4.0, 14.0, 4.4, 9.8, 4.6)
  ctx.lineTo(-12.4, 4.6)
  ctx.bezierCurveTo(-16.6, 4.5, -19.8, 3.4, -21.6, 1.2)
  ctx.closePath()
  ctx.fillStyle = spec.main
  ctx.fill()

  /** 车身底部的暗面（让车有体积但不靠渐变） */
  alpha(0.82)
  ctx.fillStyle = spec.shade
  ctx.beginPath()
  ctx.moveTo(-20.6, 2.6)
  ctx.bezierCurveTo(-16.0, 3.4, -4.0, 3.7, 8.4, 3.5)
  ctx.bezierCurveTo(14.0, 3.4, 18.8, 2.8, 21.8, 2.0)
  ctx.lineTo(21.2, 3.1)
  ctx.bezierCurveTo(17.6, 3.9, 13.2, 4.25, 9.4, 4.35)
  ctx.lineTo(-12.4, 4.35)
  ctx.bezierCurveTo(-16.3, 4.25, -19.3, 3.4, -20.6, 2.6)
  ctx.closePath()
  ctx.fill()

  /** 前唇 + 后扩散器 */
  alpha(1)
  ctx.fillStyle = spec.shade
  ctx.beginPath()
  ctx.moveTo(14.6, 4.15)
  ctx.lineTo(23.4, 4.65)
  ctx.quadraticCurveTo(25.1, 5.0, 24.3, 5.7)
  ctx.lineTo(13.2, 5.35)
  ctx.lineTo(10.8, 4.5)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(-21.5, 3.9)
  ctx.lineTo(-16.0, 4.45)
  ctx.lineTo(-17.0, 5.45)
  ctx.lineTo(-22.6, 4.9)
  ctx.closePath()
  ctx.fill()

  /** 侧面的高光腰线（平色的一条亮色漆带） */
  alpha(0.93)
  ctx.fillStyle = spec.light
  ctx.beginPath()
  ctx.moveTo(-18.6, 0.65)
  ctx.bezierCurveTo(-11.2, -0.65, -2.8, -0.9, 4.0, -0.35)
  ctx.bezierCurveTo(9.0, 0.05, 14.7, 0.9, 19.7, 1.75)
  ctx.lineTo(19.1, 2.25)
  ctx.bezierCurveTo(12.0, 1.15, 5.4, 0.6, -0.7, 0.62)
  ctx.bezierCurveTo(-7.2, 0.63, -12.9, 1.45, -18.3, 2.4)
  ctx.closePath()
  ctx.fill()

  /** 侧进气口 */
  alpha(1)
  ctx.fillStyle = spec.deep
  ctx.beginPath()
  ctx.moveTo(-11.0, 0.55)
  ctx.lineTo(-4.2, 0.2)
  ctx.lineTo(-3.3, 2.0)
  ctx.lineTo(-10.2, 2.45)
  ctx.closePath()
  ctx.fill()

  /** 座舱玻璃 + 一道反光 */
  ctx.beginPath()
  ctx.moveTo(-4.9, -4.85)
  ctx.bezierCurveTo(-4.2, -6.1, -1.0, -6.45, 1.35, -6.05)
  ctx.bezierCurveTo(3.2, -5.75, 4.5, -4.25, 5.25, -2.95)
  ctx.lineTo(0.2, -2.85)
  ctx.bezierCurveTo(-2.0, -2.95, -3.8, -3.75, -4.9, -4.85)
  ctx.closePath()
  ctx.fillStyle = spec.glass
  ctx.fill()
  ctx.globalAlpha = fade * 0.62
  ctx.strokeStyle = '#B7DFFF'
  ctx.lineWidth = 0.38
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-3.25, -5.35)
  ctx.lineTo(2.55, -3.48)
  ctx.stroke()

  /** 头灯 / 尾灯 */
  ctx.globalAlpha = fade * 0.95
  ctx.fillStyle = '#FFF2C4'
  ctx.beginPath()
  ctx.moveTo(17.5, 0.15)
  ctx.lineTo(20.7, 0.9)
  ctx.lineTo(19.7, 1.55)
  ctx.lineTo(17.0, 1.05)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#FFC17B'
  ctx.fillRect(-21.4, 0.85, 1.4, 0.75)

  /** 轮拱（只画车身底边以上的半圆，避免轮子下面留一圈黑边） */
  for (const wx of [-13, 13]) {
    ctx.globalAlpha = fade * 1
    ctx.fillStyle = '#07121F'
    ctx.beginPath()
    ctx.arc(wx, WHEEL_Y, 5.0, Math.PI, Math.PI * 2)
    ctx.lineTo(wx + 5.0, 4.55)
    ctx.lineTo(wx - 5.0, 4.55)
    ctx.closePath()
    ctx.fill()
  }

  /** 轮胎 + 轮毂 + 五根随 spin 转的轮辐 */
  for (const wx of [-13, 13]) {
    ctx.globalAlpha = fade * 1
    ctx.fillStyle = '#0A0E15'
    ctx.beginPath()
    ctx.arc(wx, WHEEL_Y, WHEEL_R, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = fade * 0.85
    ctx.strokeStyle = '#3A4756'
    ctx.lineWidth = 0.55
    ctx.beginPath()
    ctx.arc(wx, WHEEL_Y, 3.25, 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalAlpha = fade * 1
    ctx.fillStyle = '#CDD5DE'
    ctx.beginPath()
    ctx.arc(wx, WHEEL_Y, 2.38, 0, Math.PI * 2)
    ctx.fill()
    ctx.save()
    ctx.translate(wx, WHEEL_Y)
    ctx.rotate(spin)
    ctx.strokeStyle = '#5D6A79'
    ctx.lineWidth = 0.52
    ctx.lineCap = 'round'
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * 0.55, Math.sin(a) * 0.55)
      ctx.lineTo(Math.cos(a) * 2.0, Math.sin(a) * 2.0)
      ctx.stroke()
    }
    ctx.restore()
    ctx.fillStyle = '#263340'
    ctx.beginPath()
    ctx.arc(wx, WHEEL_Y, 0.78, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

/** 把一辆车画在屏幕坐标系里（translate → rotate → 水平翻转） */
function drawCar(ctx: Ctx, f: RankFrame, fade: number): void {
  ctx.save()
  ctx.translate(f.x, f.y)
  ctx.rotate(f.tilt)
  ctx.scale(f.dir, 1)
  drawCarBody(ctx, f, fade)
  ctx.restore()
}

/**
 * 画一帧。
 *
 * ⚠️ 本场景**不铺整块底色**：底色 / 字色由 flow-modal 的 theme 给。
 *    这样从饼干的浅黄切到排名时，主题色才能用 420ms 平滑过渡。
 */
export function drawRank(
  ctx: Ctx,
  w: number,
  h: number,
  t: number,
  /** 兼容场景签名；本场景按画布短边缩放（三车铺满 100×100 逻辑格） */
  _bodyBox = Math.min(w, h),
  /** 1 = 正常；退场时由舞台逐帧降下来 */
  fade = 1,
): void {
  const u = Math.min(w, h) / 100
  if (!Number.isFinite(u) || u <= 0) return
  ctx.save()
  ctx.translate((w - 100 * u) / 2, (h - 100 * u) / 2)
  ctx.scale(u, u)

  drawCircuit(ctx, t, fade)
  drawSpeedField(ctx, t, fade)

  const frames = rankFramesAt(t)
  for (const f of frames) {
    if (!f.visible) continue
    drawGround(ctx, f, fade)
  }
  for (const f of frames) {
    if (!f.visible) continue
    drawSpray(ctx, f, t, fade)
  }
  for (const f of frames) {
    if (!f.visible) continue
    drawCarTrail(ctx, f, fade)
  }
  for (const f of frames) {
    if (!f.visible) continue
    drawCar(ctx, f, fade)
  }
  ctx.restore()
}
