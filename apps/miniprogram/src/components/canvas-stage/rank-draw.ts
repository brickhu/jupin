/**
 * ⭐ 排名提示（Canvas 场景 `rank`）——「夜场冲刺」。
 *
 * 全片只有一个机位：赛道一角的弯道透视（用户 2026-12-14 第三轮反馈）。
 *   0.00–0.57s  红黄蓝三车从左上沿弯道冲向右下，由小到大、从右侧出画
 *   0.57–0.70s  空镜留一拍（不切镜头）
 *   0.70–1.30s  三车从右侧沿同一条弯道冲向左上，停在画面中央（车头朝左上）
 *   1.30–2.60s  在中央沿同一条透视带往返交错并行；红（上）· 黄（中）· 蓝（下）
 *                大小随所在 s 的透视而变化，停格是同一视角的侧面竞速
 *
 * 坐标系是 100×100 的逻辑方格（真实画布按短边等比放大并居中）：
 *   · 弯道 = 三次贝塞尔中心线 + 倒数透视缩放（0.48 → 1.5）；路肩 / 护栏 / 车道线同一条透视带
 *   · 背景做减法：夜空渐变、一团淡雾光、一座灯塔、湿路面、路肩、护栏、两条连续细车道线
 *     —— 没有旧版的同心圆 / 棋盘格 / 满屏速度线 / 看台分排 / 甩镜
 *   · 车是程序化画的平涂跑车；水花是轮迹上的固定粒子 + 弧线 + 拖尾，随车一起旋转 / 透视缩放
 *   · 场景自己画整块夜景（含天空 / 路面）；RANK_BG / RANK_FG 与 flow-modal theme 同源
 *
 * 本文件不碰任何 `wx.*` / 组件 API，因此同一份绘制函数能在 vitest 和浏览器里逐帧验收。
 */
import { clamp01, smoothstep } from './math'

type Ctx = WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D

/** 排名步骤主题（夜赛深蓝 + 暖白）—— flow-modal 的 theme 与这套动画同源 */
export const RANK_BG = '#06111C'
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
  /** 并行摆动沿弯道参数 s 的幅度（约等于画面水平 ±3 个逻辑单位） */
  weaveAmp: 0.04,
} as const

/** 车头/车尾的最远点（逻辑单位，未乘场景缩放；车宽 42.5 左右） */
const CAR_EXTENT = 24.5
/** 轮子的局部纵坐标与半径（车在局部坐标里画，轮底 = WHEEL_Y + WHEEL_R） */
const WHEEL_Y = 3.2
const WHEEL_R = 4.15
/** 弯道半宽（×透视缩放）与车道的横向偏移 */
const CORNER_HALF_WIDTH = 20
const CORNER_LANE = 8.5

export interface RankCarSpec {
  id: 'red' | 'yellow' | 'blue'
  main: string
  shade: string
  light: string
  deep: string
  glass: string
  /** 弯道车道：+1 = 远离镜头的上侧车道，0 = 中道，-1 = 靠近镜头的下侧车道 */
  cornerLane: number
  /** 从右侧沿弯道返回到画面中央的基准位置（s ∈ 0–1；三车平均值 ≈ 0.58） */
  baseS: number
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
    cornerLane: 1,
    baseS: 0.54,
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
    cornerLane: 0,
    baseS: 0.58,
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
    cornerLane: -1,
    baseS: 0.62,
    phase: Math.PI / 2,
    dashDelay: 0,
    returnDelay: 0.08,
    seed: 12.9,
  },
]

/** 最后一辆车的冲刺结束时刻；之后到 returnStart 是空镜留白 */
const CORNER_DASH_END =
  RANK_TIMING.dashStart + RANK_TIMING.dashTravel + Math.max(...RANK_CARS.map((c) => c.dashDelay))

export type RankPhase = 'dash' | 'gap' | 'return' | 'weave'

export interface RankFrame {
  spec: RankCarSpec
  phase: RankPhase
  /** 逻辑 x（100 宽坐标系里的中心点） */
  x: number
  y: number
  /** 透视缩放：弯道镜头由小变大（0.48 → 1.5）；侧面镜头按远 / 中 / 近车道固定 */
  scale: number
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

export interface RankCornerPose {
  x: number
  y: number
  /** 透视缩放（由弯道远端的 0.48 到近端的 1.5） */
  scale: number
  /** 车头方向（沿弯道切线，弧度） */
  angle: number
}

/**
 * ⭐ **赛道一角的弯道**：三次贝塞尔中心线从左远方（x<0）扫到右下近景（x>100），
 * 车沿切线走、按透视放大。`lane` 是横向车道：+1 在上侧远道，-1 在下侧近道。
 * 纯函数，供绘制与测试共用。
 */
export function rankCornerPoseAt(s: number, lane = 0): RankCornerPose {
  const u = clamp01(Number.isFinite(s) ? s : 0)
  const v = 1 - u
  /** 弯道的四个控制点（100×100 逻辑坐标） */
  const p0x = -18
  const p0y = 39
  const p1x = 18
  const p1y = 35
  const p2x = 44
  const p2y = 48
  const p3x = 150
  const p3y = 82
  const x =
    v * v * v * p0x + 3 * v * v * u * p1x + 3 * v * u * u * p2x + u * u * u * p3x
  const y =
    v * v * v * p0y + 3 * v * v * u * p1y + 3 * v * u * u * p2y + u * u * u * p3y
  const dx =
    3 * v * v * (p1x - p0x) + 6 * v * u * (p2x - p1x) + 3 * u * u * (p3x - p2x)
  const dy =
    3 * v * v * (p1y - p0y) + 6 * v * u * (p2y - p1y) + 3 * u * u * (p3y - p2y)
  const len = Math.hypot(dx, dy) || 1
  /** 法线朝上（+y 屏幕上 = 远侧） */
  const nx = dy / len
  const ny = -dx / len
  /** 真正按透视取倒数：越近越大，增长越来越快（不是线性放大） */
  const scale = 0.48 / (1 - 0.68 * u)
  return {
    x: x + nx * lane * CORNER_LANE * scale,
    y: y + ny * lane * CORNER_LANE * scale,
    scale,
    angle: Math.atan2(dy, dx),
  }
}

/**
 * 某一时刻三辆车的姿态（纯函数）。全片只有一条弯道、一个透视机位：
 *   · 0–0.57s  沿 s 0→1 冲出去（车头朝右；越近越大）
 *   · 0.70–1.30s 从 s=1 沿同一条弯道倒序回到各自的 baseS（车头朝左上）
 *   · 1.30s 起  在 baseS 附近沿 s 往返摆动并互相错开（车头仍朝左上）
 * `visible` 明确区分画外与已在画面里，绘制与测试共用这一份姿态。
 */
export function rankFramesAt(t: number): RankFrame[] {
  const time = Math.max(0, Number.isFinite(t) ? t : 0)
  return RANK_CARS.map((spec) => {
    const base = {
      spec,
      y: 0,
      scale: 1,
      tilt: 0,
      speed: 0,
      spin: 0,
      weave: 0,
    }

    if (time < RANK_TIMING.returnStart) {
      const local = time - RANK_TIMING.dashStart - spec.dashDelay
      if (local <= 0) {
        return { ...base, phase: 'dash', x: -20, dir: 1, visible: false }
      }
      if (local >= RANK_TIMING.dashTravel) {
        return { ...base, phase: 'gap', x: 150, dir: 1, visible: false }
      }
      const s = local / RANK_TIMING.dashTravel
      const pose = rankCornerPoseAt(s, spec.cornerLane)
      const reach = (CAR_EXTENT + 2) * pose.scale
      return {
        ...base,
        phase: 'dash',
        x: pose.x,
        y: pose.y,
        scale: pose.scale,
        dir: 1,
        visible: pose.x + reach > 0 && pose.x - reach < 100,
        speed: 1,
        /** 沿弯道的车轮转速按走过的弧长近似换算 */
        spin: (s * 220) / WHEEL_R,
        tilt: pose.angle - 0.01,
      }
    }

    if (time < RANK_TIMING.weaveStart) {
      const local = time - RANK_TIMING.returnStart - spec.returnDelay
      const from = rankCornerPoseAt(1, spec.cornerLane)
      if (local <= 0) {
        return {
          ...base,
          phase: 'return',
          x: from.x,
          y: from.y,
          scale: from.scale,
          dir: -1,
          visible: false,
        }
      }
      const p = clamp01(local / RANK_TIMING.returnTravel)
      const s = 1 + (spec.baseS - 1) * easeOutCubic(p)
      const pose = rankCornerPoseAt(s, spec.cornerLane)
      const reach = (CAR_EXTENT + 2) * pose.scale
      return {
        ...base,
        phase: 'return',
        x: pose.x,
        y: pose.y,
        scale: pose.scale,
        dir: -1,
        visible: pose.x + reach > 0 && pose.x - reach < 100,
        speed: clamp01((1 - p) * 1.35),
        spin: ((1 - s) * 170) / WHEEL_R,
        tilt: pose.angle,
      }
    }

    const e = time - RANK_TIMING.weaveStart
    const weave = smoothstep(0, RANK_TIMING.weaveRamp, e)
    const angle = (Math.PI * 2 * e) / RANK_TIMING.weavePeriod
    const s = spec.baseS + RANK_TIMING.weaveAmp * weave * Math.sin(angle + spec.phase)
    const pose = rankCornerPoseAt(s, spec.cornerLane)
    return {
      spec,
      phase: 'weave',
      x: pose.x,
      y: pose.y,
      scale: pose.scale,
      dir: -1,
      visible: true,
      speed: 0.34 * weave,
      spin: e * 5.5 + spec.seed,
      tilt: pose.angle,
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

/** 夜赛的天空 / 底色：竖向渐变从墨蓝到地平线的水汽蓝（干净的大色块，不撒噪点） */
function paintNight(ctx: Ctx, fade: number, horizon: number): void {
  ctx.save()
  ctx.globalAlpha = fade
  ctx.fillStyle = RANK_BG
  ctx.fillRect(0, 0, 100, 100)
  const sky = ctx.createLinearGradient(0, 0, 0, horizon)
  sky.addColorStop(0, '#06111C')
  sky.addColorStop(0.58, '#0A1D2C')
  sky.addColorStop(1, '#153847')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 100, horizon)
  ctx.restore()
}

/** 地平线上的雾光：给夜色一点空气感，但保持干净 */
function paintHorizonGlow(ctx: Ctx, x: number, y: number, radius: number, fade: number): void {
  ctx.save()
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
  g.addColorStop(0, 'rgba(143,199,225,0.19)')
  g.addColorStop(0.45, 'rgba(76,138,169,0.08)')
  g.addColorStop(1, 'rgba(76,138,169,0)')
  ctx.globalAlpha = fade
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** 唯一的远景物：一座细杆灯塔（干净夜空里只留一个坐标，不再堆建筑） */
function drawFloodlight(ctx: Ctx, x: number, topY: number, baseY: number, size: number, fade: number): void {
  ctx.save()
  ctx.globalAlpha = fade
  const glow = ctx.createRadialGradient(x, topY, 0, x, topY, size * 5.2)
  glow.addColorStop(0, 'rgba(206,238,255,0.52)')
  glow.addColorStop(0.24, 'rgba(123,194,230,0.15)')
  glow.addColorStop(1, 'rgba(80,140,180,0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(x, topY, size * 5.2, 0, Math.PI * 2)
  ctx.fill()

  ctx.globalAlpha = fade * 0.86
  ctx.fillStyle = '#05111B'
  ctx.fillRect(x - size * 0.16, topY, size * 0.32, baseY - topY)
  ctx.fillRect(x - size * 1.45, topY - size * 0.15, size * 2.9, size * 0.22)
  for (let i = 0; i < 3; i++) {
    ctx.globalAlpha = fade * 0.9
    ctx.fillStyle = '#EFFAFF'
    ctx.fillRect(x - size * 1.35 + i * size * 0.95, topY - size * 0.4, size * 0.68, size * 0.4)
  }
  ctx.restore()
}

/** 弯道镜头的远景：只有天空渐变、一团很淡的雾光、一座灯塔 —— 剩下交给透视的路面 */
function drawCornerBackdrop(ctx: Ctx, fade: number): void {
  paintNight(ctx, fade, 42)
  paintHorizonGlow(ctx, 52, 36, 52, fade)
  /** 在真实 flow-modal 里右上角是系统胶囊，灯塔放中间偏右才不会被它挡住 */
  drawFloodlight(ctx, 64, 9.5, 32, 0.82, fade)
  drawCornerTrack(ctx, fade)
}

/** 把弯道逻辑坐标（s 沿弯道, lateral 横向 × 透视缩放）投影到 100×100 画面 */
function cornerEdgePoint(s: number, lateral: number): [number, number] {
  const p = rankCornerPoseAt(s, 0)
  return [p.x + Math.sin(p.angle) * lateral * p.scale, p.y - Math.cos(p.angle) * lateral * p.scale]
}

/**
 * 弯道赛道路面 + 路肩 + 护栏 + 两条连续的细车道线。
 * 路面是真正的透视带（远窄近宽），不是一块背景布。
 */
function drawCornerTrack(ctx: Ctx, fade: number): void {
  const N = 32
  ctx.save()
  ctx.globalAlpha = fade

  /** 路面：从左远方扫到右下近处；远窄近宽的带状多边形 */
  ctx.beginPath()
  for (let i = 0; i <= N; i++) {
    const [x, y] = cornerEdgePoint(i / N, CORNER_HALF_WIDTH)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  for (let i = N; i >= 0; i--) {
    const [x, y] = cornerEdgePoint(i / N, -CORNER_HALF_WIDTH)
    ctx.lineTo(x, y)
  }
  ctx.closePath()
  const road = ctx.createLinearGradient(0, 34, 83, 98)
  road.addColorStop(0, '#112936')
  road.addColorStop(0.52, '#0A1B27')
  road.addColorStop(1, '#06111B')
  ctx.fillStyle = road
  ctx.fill()

  /** 两条连续的车道分隔线：比旧版的一地短虚线更安静，近处自然变宽 */
  for (const lateral of [-4.25, 4.25]) {
    ctx.globalAlpha = fade * 0.16
    ctx.strokeStyle = '#D6E6F0'
    ctx.lineWidth = 0.3
    ctx.beginPath()
    for (let i = 0; i <= N; i++) {
      const [x, y] = cornerEdgePoint(i / N, lateral)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }

  /** 上侧路肩：压暗的红白路缘石，沿透视带逐段变长变大 */
  for (let i = 0; i < 28; i++) {
    const a = i / 28
    const b = (i + 1) / 28
    ctx.globalAlpha = fade * (i % 2 === 0 ? 0.55 : 0.34)
    ctx.fillStyle = i % 2 === 0 ? '#8E3432' : '#92ABB9'
    ctx.beginPath()
    const [ax, ay] = cornerEdgePoint(a, 20.15)
    const [bx, by] = cornerEdgePoint(b, 20.15)
    const [cx, cy] = cornerEdgePoint(b, 22.1)
    const [dx, dy] = cornerEdgePoint(a, 22.1)
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.lineTo(cx, cy)
    ctx.lineTo(dx, dy)
    ctx.closePath()
    ctx.fill()
  }

  /** 上沿的赛道白线 */
  ctx.globalAlpha = fade * 0.38
  ctx.strokeStyle = '#BAD5E4'
  ctx.lineWidth = 0.36
  ctx.beginPath()
  for (let i = 0; i <= N; i++) {
    const [x, y] = cornerEdgePoint(i / N, 20)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.stroke()

  /** 外侧护栏：只有一条顺弯道收束的暗带和一条上沿细线，不再画满地立柱 */
  const BASE = 22.6
  const railTop: Array<[number, number]> = []
  const railBase: Array<[number, number]> = []
  for (let i = 0; i <= N; i++) {
    const s = i / N
    const [bx, by] = cornerEdgePoint(s, BASE)
    const scale = rankCornerPoseAt(s, 0).scale
    railBase.push([bx, by])
    railTop.push([bx, by - 2.4 * scale])
  }
  ctx.globalAlpha = fade * 0.82
  ctx.fillStyle = '#071622'
  ctx.beginPath()
  for (let i = 0; i < railBase.length; i++) {
    const p = railBase[i]!
    if (i === 0) ctx.moveTo(p[0], p[1])
    else ctx.lineTo(p[0], p[1])
  }
  for (let i = railTop.length - 1; i >= 0; i--) {
    const p = railTop[i]!
    ctx.lineTo(p[0], p[1])
  }
  ctx.closePath()
  ctx.fill()
  ctx.globalAlpha = fade * 0.24
  ctx.strokeStyle = '#91B2C5'
  ctx.lineWidth = 0.32
  ctx.beginPath()
  for (let i = 0; i < railTop.length; i++) {
    const p = railTop[i]!
    if (i === 0) ctx.moveTo(p[0], p[1])
    else ctx.lineTo(p[0], p[1])
  }
  ctx.stroke()
  ctx.restore()
}

/**
 * 把一辆车连同地面倒影 / 水花 / 速度拖尾一起画出来。
 * 统一用车辆局部坐标（车头 +x）：translate → rotate（弯道切线 / 车身俯仰）
 * → scale(dir × 透视大小)；水花和拖尾就自动跟着透视、朝向和大小走。
 */
function drawRacer(ctx: Ctx, f: RankFrame, t: number, fade: number): void {
  ctx.save()
  ctx.translate(f.x, f.y)
  ctx.rotate(f.tilt)
  ctx.scale(f.dir * f.scale, f.scale)

  /** 车在湿地上的倒影 + 轮胎下的贴地阴影 */
  ctx.save()
  ctx.globalAlpha = fade * (0.11 + 0.08 * (1 - f.speed))
  ctx.fillStyle = f.spec.main
  fillEllipse(ctx, 0, 7.95, 21, 1.45)
  ctx.globalAlpha = fade * 0.08
  ctx.fillStyle = '#DDF3FF'
  fillEllipse(ctx, 0, 7.95, 25, 0.5)
  ctx.globalAlpha = fade * 0.55
  ctx.fillStyle = '#020811'
  fillEllipse(ctx, 0, 7.65, 16.5, 1.15)
  ctx.restore()

  drawSpray(ctx, f, t, fade)
  drawCarTrail(ctx, f, fade)
  drawCarBody(ctx, f, fade)
  ctx.restore()
}

/** 车尾的速度拖影：车身后面几根彩色 / 冷白短线（越高速越长；局部坐标，已乘透视） */
function drawCarTrail(ctx: Ctx, f: RankFrame, fade: number): void {
  if (!f.visible || f.speed <= 0.04) return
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
    ctx.moveTo(-17.5, dy)
    ctx.lineTo(-(17.5 + len), dy - 0.15)
    ctx.stroke()
  }
  ctx.restore()
}

/**
 * 冲刺 / 返程 / 并行时的水花（局部坐标，随车一起透视缩放）：
 *   · 两条轮迹各有一片低伏的水雾 + 3 道弧形水线（用二次曲线）
 *   · 每只轮子 16 颗固定粒子（seed 固定，只有时间在变）按抛物线起落
 *   · speed 控制高度 / 密度 / 透明度，停车后自然消失
 */
function drawSpray(ctx: Ctx, f: RankFrame, t: number, fade: number): void {
  if (!f.visible || f.speed <= 0.035) return
  const by = WHEEL_Y + WHEEL_R
  const wheels = [-13, 13]
  const s = f.speed
  const back = -1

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

/**
 * 画一帧。
 *
 * 全片一镜到底、同一机位：赛道一角的弯道透视。
 * 0–0.57s 红黄蓝从左上沿弯道冲向右下、由小到大；
 * 0.70–1.30s 从右侧沿同一条弯道倒序冲向左上/画面中央（车头朝左上）；
 * 1.30–2.60s 在中央沿 s 往返交错并行（同一透视带）。
 * 背景只有夜空渐变、淡雾光、一座灯塔、弯道路面、路肩、护栏和两条细车道线。
 *
 * 场景自己画完整夜景（底色 / 天空 / 路面），theme 只是这幕夜的取色来源；
 * flow-modal 的 420ms 主题过渡仍负责画布之外的底色与字色。
 */
export function drawRank(
  ctx: Ctx,
  w: number,
  h: number,
  t: number,
  /** 兼容场景签名；本场景按画布短边缩放（100×100 逻辑方格铺满） */
  _bodyBox = Math.min(w, h),
  /** 1 = 正常；退场时由舞台逐帧降下来 */
  fade = 1,
): void {
  const u = Math.min(w, h) / 100
  if (!Number.isFinite(u) || u <= 0) return
  const time = Math.max(0, Number.isFinite(t) ? t : 0)
  ctx.save()
  ctx.translate((w - 100 * u) / 2, (h - 100 * u) / 2)
  ctx.scale(u, u)

  drawCornerBackdrop(ctx, fade)
  for (const f of rankFramesAt(time)) {
    if (f.visible) drawRacer(ctx, f, time, fade)
  }
  ctx.restore()
}
