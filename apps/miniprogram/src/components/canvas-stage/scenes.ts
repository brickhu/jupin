/**
 * ⭐ **Canvas 场景注册表** —— 一段代码 = 一个场景：绘制函数 + 音效 + 时长（+ 可选的静态落定时刻），全在这里。
 *
 * 步骤只写 `scene: 'flame'`：
 *   · 绘制：`draw(ctx, w, h, t, bodyBox)`（纯函数，见 flame-draw.ts / cookie-draw.ts / rank-draw.ts / trophy-draw.ts）
 *   · 音效：`sounds: [{ at, src }]`（at 从入场算起；由 canvas 组件在自己的 rAF 时钟上触发）
 *   · 时长：`durationMs`（flow-modal 用它决定确认按钮等多久）
 *   · 落定帧：`settledMs`（可选；静态预览取哪一刻，不传用 math.ts 的 SETTLED_T）
 *
 * ⚠️ 为什么是「场景名 + 注册表」而不是直接传函数：
 *    steps / 组件 props 都走 WXML 数据层（JSON 序列化），函数会被**静默丢掉**；
 *    所以「一段代码」必须放在模块里，外面只传一个可序列化的 scene 名字。
 *    想加新场景：在这里注册一项（draw + sounds + duration），页面写 scene 名即可。
 */
import { drawCookie } from './cookie-draw'
import { drawFlame } from './flame-draw'
import { RANK_DURATION_MS, RANK_SETTLED_MS, drawRank } from './rank-draw'
import { TROPHY_DURATION_MS, TROPHY_SETTLED_MS, drawTrophy } from './trophy-draw'

type Ctx = WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D

/** 切步时的退场时长（ms）：旧场景淡出 / 缩小，然后才播新场景（同一个 canvas 两段动画） */
export const SCENE_EXIT_MS = 240

export interface CanvasScene {
  /** 入场动画时长（ms）：确认按钮等这么久才淡入 */
  durationMs: number
  /**
   * 静态帧（`run=false` / 弹层关闭时）取动画的哪个时刻（ms）。
   * 不传 = `SETTLED_T`（1.4s）。排名场景的成形在 2.3s，要单独指定，否则静态预览停在返程中间。
   */
  settledMs?: number
  /** 卡点音效（at 从入场算起，组件在自己的动画时钟上触发） */
  sounds: Array<{ at: number; src: string }>
  /**
   * 画一帧。`bodyBox` 是主体（火焰/饼干）的设计尺寸，画布可能比它大（100vw 光场）；
   * `fade` 是整体不透明度（退场时由舞台逐帧降下来；场景自己不再 clear，舞台负责清屏）。
   */
  draw: (ctx: Ctx, w: number, h: number, t: number, bodyBox: number, fade?: number) => void
}

/** 火焰：0ms 内芯、300ms 外层爆开（100vw 光场）；音效是一条 1.05s 的火柴声 */
const FLAME: CanvasScene = {
  durationMs: 1060,
  sounds: [{ at: 0, src: '/assets/match.wav' }],
  draw: drawFlame,
}

/** 饼干：弹出 + 碎屑 + 金光；220ms 是饼干落到桌上的闷响（不是提示音） */
const COOKIE: CanvasScene = {
  durationMs: 780,
  sounds: [{ at: 220, src: '/assets/cookie-land.wav' }],
  draw: drawCookie,
}

/**
 * 排名提示 · 夜场冲刺：三车冲刺出画 → 返回中心 → 一前一后并行摆动；没有音效。
 * 首轮 2.6s 后按钮出现，摆动继续；静态帧取 2.3s（第一轮交错成形的时刻）。
 */
const RANK: CanvasScene = {
  durationMs: RANK_DURATION_MS,
  settledMs: RANK_SETTLED_MS,
  sounds: [],
  draw: drawRank,
}

/** 奖杯候选：从中心放大 → 落定后上下飘 → 两侧星星闪烁；平涂但保留参考图的斜侧角度 */
const TROPHY: CanvasScene = {
  durationMs: TROPHY_DURATION_MS,
  settledMs: TROPHY_SETTLED_MS,
  sounds: [],
  draw: drawTrophy,
}

export const CANVAS_SCENES: Record<string, CanvasScene> = {
  flame: FLAME,
  cookie: COOKIE,
  rank: RANK,
  trophy: TROPHY,
}

/** 场景名 → 场景；空名 / 拼错返回 undefined（调用方负责降级 / 告警） */
export function canvasSceneOf(name: unknown): CanvasScene | undefined {
  const key = String(name ?? '').trim()
  return key ? CANVAS_SCENES[key] : undefined
}
