/**
 * ⭐ flow-modal 的**纯逻辑**：把页面传进来的 `steps` 统一成组件视图，并算出背景图的过渡层。
 *
 * 一步的完整形状（`title` / `scene` 必填）：
 *
 *   {
 *     key: 'streak',                     // 事件里回传的稳定标识；不传按位置生成
 *     title: '连战 3 天',                // 必填
 *     content: '连续战斗，继续保持',      // 可选
 *     theme: {                           // 可选；不传 = 页面默认配色
 *       bg: 'var(--colors-primary)',     // 底色
 *       fg: 'var(--colors-primary-on)',  // 字色（标题 / 内容 / 步骤条；按钮反色用它做底）
 *       image: '/assets/xxx.png',        // 可选；背景图（本地 / 网络 / data URI 都行）
 *     },
 *     confirm: { text: '我知道了' },     // 可选；不传 = 「我知道了」
 *     scene: 'flame',                    // ⭐ 必填：canvas 场景名（见 canvas-stage/scenes.ts）
 *   }
 *
 * ⭐⭐ **图区只有 canvas**：场景代码（绘制 + 音效 + 时长）都在 `canvas-stage/scenes.ts`，
 *    步骤只写一个可序列化的 `scene` 名字 → 不再有图片 / 图标 / 插槽 / sound / animation 字段。
 *    ⚠️ 函数不能过 WXML 数据层（JSON 序列化会丢），所以“一段代码”= 场景模块 + 外面的 scene 名。
 */

import { canvasSceneOf } from '../canvas-stage/scenes'
import { RANK_BG, RANK_FG } from '../canvas-stage/rank-draw'
import { TROPHY_BG, TROPHY_FG } from '../canvas-stage/trophy-draw'
import { beatenPercentOf } from '../../lib/check-tip'

export interface FlowStepTheme {
  /** 页面底色（CSS 颜色，可含 var()） */
  bg?: string
  /** 前景色；文字继承它，确认按钮反色使用 */
  fg?: string
  /** 背景图：`<image mode="aspectFill">` 铺满 */
  image?: string
  /** `image` 的别名（兼容 backgroundImage 写法） */
  backgroundImage?: string
  /** `image` 的别名（用户口述就是 `background-image`） */
  'background-image'?: string
}

export interface FlowStepConfirm {
  /** 按钮文字；不传 = 「我知道了」 */
  text?: string
}

export interface FlowStep {
  /** 事件里回传的稳定标识；不传按位置生成 `step-1` */
  key?: string
  /** 必填 */
  title: string
  content?: string
  theme?: FlowStepTheme
  confirm?: FlowStepConfirm
  /** 必填：canvas 场景名（见 canvas-stage/scenes.ts） */
  scene: string
}

/** 组件内部的一步（字段全部有值，WXML 不用再判空） */
export interface FlowStepView {
  key: string
  title: string
  content: string
  theme: { bg: string; fg: string; image: string }
  confirmText: string
  /** canvas 场景名（空 = 场景缺失，画布会显示错误文字） */
  scene: string
  /** 场景时长（ms）：确认按钮等它播完才淡入 */
  durationMs: number
}

/** 一层背景图：`on` 为 true 才不透明；旧层先淡出，再被摘掉 */
export interface FlowBgLayer {
  key: string
  src: string
  on: boolean
}

/** 主题过渡时长（ms）—— ⚠️ WXML 里的 `duration-[420ms]` 必须与它一致（测试钉着） */
export const THEME_MS = 420

/**
 * ⭐ 确认按钮**最早**出现的延迟（ms）。
 *
 * 规则（用户 2026-12-14 定）：按钮统一等 canvas 动画播完再出现；
 * 场景没有动画 / 动画很短时，也至少等这一拍 —— 否则按钮会"啪"地跟着文字一起出现。
 * 放在这里是为了让两个流程（语音提测 / 生词复习）共用同一个下限。
 */
export const MIN_CONFIRM_DELAY_MS = 200

export const DEFAULT_CONFIRM_TEXT = '我知道了'
export const DEFAULT_THEME_BG = 'var(--colors-page)'
export const DEFAULT_THEME_FG = 'var(--colors-page-on, #131311)'

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}

/** 只认字符串 / 有限数字，其余（含纯空白）当没传 */
function text(v: unknown): string {
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return ''
}

/** 一步（页面传什么就接什么）→ 组件视图 */
export function normalizeFlowStep(raw: unknown, index = 0): FlowStepView {
  const step = asRecord(raw)
  const theme = asRecord(step.theme)
  const confirm = asRecord(step.confirm)
  const sceneName = text(step.scene)
  const scene = canvasSceneOf(sceneName)
  return {
    key: text(step.key) || 'step-' + (index + 1),
    title: text(step.title),
    content: text(step.content),
    theme: {
      bg: text(theme.bg) || DEFAULT_THEME_BG,
      fg: text(theme.fg) || DEFAULT_THEME_FG,
      image:
        text(theme.image) ||
        text(theme.backgroundImage) ||
        text(theme['background-image']),
    },
    confirmText: text(confirm.text) || DEFAULT_CONFIRM_TEXT,
    scene: sceneName,
    durationMs: scene?.durationMs ?? 0,
  }
}

/** 组件初始 data 用的空步（避免每处各写一份字面量） */
export function emptyFlowStepView(): FlowStepView {
  return normalizeFlowStep({}, 0)
}

/** 必填项 / 场景名 —— 这些都不会报错，只会静默画不出来 */
export function flowStepWarnings(steps: unknown): string[] {
  if (!Array.isArray(steps) || steps.length === 0) return ['steps 为空：至少需要一步']
  const out: string[] = []
  steps.forEach((raw, i) => {
    const n = i + 1
    const step = asRecord(raw)
    if (!text(step.title)) out.push(`第 ${n} 步缺 title（必填）`)
    const scene = text(step.scene)
    if (!scene) {
      out.push(`第 ${n} 步缺 scene（必填：见 components/canvas-stage/scenes.ts）`)
    } else if (!canvasSceneOf(scene)) {
      out.push(`第 ${n} 步的 scene 不存在：${scene}（见 components/canvas-stage/scenes.ts）`)
    }
    if (typeof asRecord(step.confirm).callback === 'function') {
      out.push(`第 ${n} 步的 confirm.callback 会被丢掉（steps 过 WXML 数据层会序列化）—— 回调请用 bind:confirm`)
    }
  })
  return out
}

/**
 * 决定这一步要有几层背景图：
 *   · 新步骤没图 ⇒ 现有层全部转成淡出（不立刻删，删了就没有过渡）
 *   · 图没变 ⇒ 原样返回（不重放淡入）
 *   · 图变了 ⇒ 追加一层 `on:false`，等组件下一帧再点亮它
 */
export function planBgLayers(
  current: FlowBgLayer[],
  image: string,
  key: string,
): { layers: FlowBgLayer[]; added: string } {
  const layers = (Array.isArray(current) ? current : []).filter(
    (l) => l && typeof l.src === 'string' && l.src !== '',
  )
  const next = String(image ?? '').trim()
  const top = layers.filter((l) => l.on).slice(-1)[0]
  if (!next) {
    return { layers: layers.map((l) => (l.on ? { ...l, on: false } : l)), added: '' }
  }
  if (top && top.src === next) return { layers, added: '' }
  return { layers: layers.concat({ key, src: next, on: false }), added: key }
}

/** 过渡结束后只留还在显示的层（淡出的旧层要真的摘掉，否则越叠越多） */
export function pruneBgLayers(layers: FlowBgLayer[]): FlowBgLayer[] {
  return (Array.isArray(layers) ? layers : []).filter((l) => l && l.on)
}

/**
 * ⭐ **饼干到账那一步**（语音提测后的确认流程 / 生词复习结算共用）。
 *
 * 为什么要有这个函数：同样的「浅黄底 + 饼干场景 + 这句话」出现在两个流程里，
 * 各写一份就会漂移（配色、场景、文案改一处漏一处）。用户 2026-12-14 定：
 * 饼干下发统一用 flow-modal，所以步骤也必须是同一份。
 *
 * ⚠️ `earned <= 0` 不该调用它 —— 调用方先判，**没拿到就不弹**（prd §7.6）。
 */
export function cookieFlowStep(earned: number): FlowStep {
  return {
    key: 'cookie',
    title: '饼干+' + Math.max(0, Math.floor(Number(earned) || 0)),
    content: '饼干可以补充能量及连战天数',
    /** ⭐ 饼干整屏浅黄底黑字；场景：弹出 + 碎屑 + 220ms 的落桌声，时长 780ms */
    theme: { bg: '#FFF189', fg: '#000000' },
    scene: 'cookie',
  }
}

/**
 * ⭐ **排名提示**的文案口径（`rank` 赛车版与 `trophy` 奖杯候选版共用，只写一份）：
 *   · 只有自己（1 / 1）⇒「你是第一个参与者，位列最后，继续加油！」
 *   · 多人的最后一名 ⇒「位列最后，继续加油！」
 *   · 其余 ⇒「你已经超越了 N% 的读友」（沿用 `beatenPercentOf` 的下取整）
 * ⚠️ 名次 / 人数拿不到、不是整数、名次 > 人数 ⇒ null：不造这一步、不写 0%。
 */
function rankMessageOf(rank: unknown, participantCount: unknown): { title: string; content: string } | null {
  const r = Number(rank)
  const n = Number(participantCount)
  if (!Number.isInteger(r) || !Number.isInteger(n) || r < 1 || n < 1 || r > n) return null
  const pct = beatenPercentOf(r, n)
  if (pct === null) return null
  let content = '你已经超越了' + pct + '%的读友'
  if (n === 1) content = '你是第一个参与者，位列最后，继续加油！'
  else if (r === n) content = '位列最后，继续加油！'
  return { title: '位列第' + r, content }
}

/** 排名提示 · 当前 `rank` 赛车场景（夜赛深蓝 + 暖白） */
export function rankFlowStep(rank: unknown, participantCount: unknown): FlowStep | null {
  const msg = rankMessageOf(rank, participantCount)
  if (!msg) return null
  return {
    key: 'rank',
    title: msg.title,
    content: msg.content,
    /** 夜赛深蓝 + 暖白：与 rank 动画同一套主题 */
    theme: { bg: RANK_BG, fg: RANK_FG },
    scene: 'rank',
  }
}

/**
 * 排名提示 · **奖杯候选版**（2026-12-14）：文案与 `rankFlowStep` 完全同源，
 * 只换成 `trophy` 场景与深红 / 暖白主题。当前只在 ui-kit 展示，业务流程仍用 rank。
 */
export function trophyFlowStep(rank: unknown, participantCount: unknown): FlowStep | null {
  const msg = rankMessageOf(rank, participantCount)
  if (!msg) return null
  return {
    key: 'rank',
    title: msg.title,
    content: msg.content,
    theme: { bg: TROPHY_BG, fg: TROPHY_FG },
    scene: 'trophy',
  }
}
