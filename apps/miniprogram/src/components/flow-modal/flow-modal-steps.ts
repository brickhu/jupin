/**
 * ⭐ flow-modal 的**纯逻辑**：把页面传进来的 `steps` 统一成组件内部视图，并算出背景图的过渡层。
 *
 * 一步的完整形状（只 `title` 必填）：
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
 *     picture: { type: 'canvas', scene: 'flame' }, // ⭐ 一段代码：绘制 + 音效 + 时长都在 scenes.ts
 *   }
 *
 *   ⇒ canvas 步骤**不用**再写 sounds / animation / animationMs：
 *     时长由场景的 durationMs 决定（flow-modal 从 scenes.ts 取），音效由 canvas 组件在
 *     自己的动画时钟上播。只有非 canvas 步骤才需要下面这些：
 *       sounds: [{ at: 0, src: '...' }]   // 可选；按 at 卡点播
 *       animation / animationMs            // 可选；图区 CSS 进场类与时长
 *       picture: { src: '...' } / { icon: '...' } / { type: 'slot' }
 *
 * ⭐⭐ **图区（picture）默认是插槽**：不传 `picture` 时，组件画 `<slot name="picture">`，
 *    页面可以往里放图片、GIF、SVG，或者一段自己写的动画（比如连战那团火焰点燃）。
 *    简单的固定图才用 `picture: '路径'` / `{ src }` / `{ icon }` 的简写。
 *
 * ⚠️ `picture` 是**每一步**的图，插槽却是**一份** WXML ⇒ 页面要靠 `bind:change`
 *    回传的 `key` 在槽里切换（`<image wx:if="{{flowKey === 'streak'}}">`），
 *    打开流程时自己先把 `flowKey` 设成第一步，免得第一帧是空的。
 *
 * ⚠️⚠️ `confirm.callback` **不能写成函数**：steps 是经 WXML 属性传进组件的，
 *    数据层会 JSON 序列化一次 —— 函数当场被丢掉，**不报错、不警告**，永远不执行。
 *    回调走 `bind:confirm="onFlowConfirm"`，按事件里的 `key` 分发（等价于 callback）。
 *    `flowStepWarnings()` 会当场点名，别让它静默失效。
 *
 * ⚠️ 每步的 theme 之间是**过渡**，不是硬切：底色 / 字色走 CSS transition，
 *    背景图走两层 `<image>` 交叉淡入淡出（CSS 的 background-image 不能 transition，
 *    而且 WXSS 也读不了本地图片，所以背景图统一用 `<image>`，不用 background-image）。
 */

import { canvasSceneOf } from '../flame-canvas/scenes'

export type FlowPictureType = 'image' | 'icon' | 'slot' | 'canvas'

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

/** 一声卡点音效：`at` 是从这一步出现算起的毫秒数（动画的某个瞬间） */
export interface FlowSoundCue {
  at?: number
  /** assets 路径（必须是 assets 里真实存在的文件） */
  src?: string
}

export interface FlowPicture {
  /**
   * 默认看字段猜：有 `scene` ⇒ canvas，有 `src` ⇒ image，有 `icon` ⇒ icon，都没有 ⇒ slot。
   * `canvas` ⇒ 页面里的 canvas 组件按 `scene` 取绘制/音效/时长（见 scenes.ts）；
   * `slot` ⇒ 组件画 `<slot name="picture">`，页面自己塞任意 WXML（图片 / 动画 / Lottie）。
   */
  type?: FlowPictureType
  /** image：图片 / GIF / WebP / SVG 资源路径（本地 assets / 网络 / data URI） */
  src?: string
  /** image 的裁剪方式，默认 aspectFit */
  mode?: string
  /** icon：`ui-icon` 的名字（见 lib/icon-names.ts） */
  icon?: string
  /** icon 的颜色，默认继承主题字色 */
  color?: string
  /**
   * ⭐ canvas 场景名（见 components/flame-canvas/scenes.ts）：
   *   绘制 + 音效 + 时长都在那段代码里，步骤上**不用**再写 sound(s) / animation / animationMs。
   */
  scene?: string
}

export interface FlowStep {
  /** 事件里回传的稳定标识；不传按位置生成 `step-1` */
  key?: string
  /** 必填 */
  title: string
  content?: string
  theme?: FlowStepTheme
  confirm?: FlowStepConfirm
  /** 单个音效 = 第 0ms 的一声（老写法；要卡点用 sounds） */
  sound?: string
  /**
   * 一声或多声**卡点**音效：`at` 从这一步出现算起。
   * 例：火焰先烧起小火焰（0ms 一声），大火焰爆开（240ms 一声）。
   */
  sounds?: FlowSoundCue[]
  /**
   * 图区进场动画类（UnoCSS `animate-*`，默认 `animate-flow-pop` 的 scale 放大）。
   * 传 `none` = 不播动画、立即显示（确认按钮也立即出现）。
   * ⚠️ 自定义动画类必须**字面量**出现在被扫描的源码里（页面 TS 写了就行），
   *    运行时拼出来的类名不会被构建生成。
   */
  animation?: string
  /** 图区动画时长（ms），确认按钮等它播完才淡入。默认 420（flow-pop 的时长），最大 10000 */
  animationMs?: number
  /**
   * 图区内容。**不传 = 用页面填的 picture 插槽**；
   * 传字符串 = 图片路径简写；传对象 = canvas / image / icon / slot 四种。
   */
  picture?: string | FlowPicture
}

/** 组件内部的一步（字段全部有值，WXML 不用再判空） */
export interface FlowStepView {
  key: string
  title: string
  content: string
  theme: { bg: string; fg: string; image: string }
  confirmText: string
  /** 已按时间排好序的音效（sound 会被当成 at: 0 的一声并进来） */
  cues: Array<{ at: number; src: string }>
  /** 图区的进场动画类；空串 = 不播动画 */
  animation: string
  /** 图区动画时长（ms）—— 确认按钮等这么久才淡入 */
  animationMs: number
  picture: {
    type: FlowPictureType
    src: string
    mode: string
    icon: string
    color: string
    /** canvas 场景名（非 canvas 时为空串） */
    scene: string
  }
}

/** 一层背景图：`on` 为 true 才不透明；旧层先淡出，再被摘掉 */
export interface FlowBgLayer {
  key: string
  src: string
  on: boolean
}

/** 主题过渡时长（ms）—— ⚠️ WXML 里的 `duration-[420ms]` 必须与它一致（测试钉着） */
export const THEME_MS = 420

/** 没配 animationMs 时按钮等的时长 = flow-pop 的时长 */
export const DEFAULT_ANIM_MS = 420

export const DEFAULT_CONFIRM_TEXT = '我知道了'
export const DEFAULT_ANIMATION = 'animate-flow-pop'
export const DEFAULT_THEME_BG = 'var(--colors-page)'
export const DEFAULT_THEME_FG = 'var(--colors-page-on, #131311)'

const DEFAULT_PICTURE_COLOR = 'var(--colors-page-on, #131311)'
const DEFAULT_PICTURE_MODE = 'aspectFit'
const MAX_ANIM_MS = 10_000

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}

/** 只认字符串 / 有限数字，其余（含纯空白）当没传 */
function text(v: unknown): string {
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return ''
}

function clampMs(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback
  return Math.min(MAX_ANIM_MS, Math.max(0, Math.round(v)))
}

function pictureTypeOf(raw: Record<string, unknown>): FlowPictureType {
  const declared = text(raw.type)
  if (declared === 'image' || declared === 'icon' || declared === 'slot' || declared === 'canvas') {
    return declared
  }
  if (text(raw.scene)) return 'canvas'
  if (text(raw.src)) return 'image'
  if (text(raw.icon)) return 'icon'
  /** 没给内容 ⇒ 插槽（组件的图区默认就是插槽） */
  return 'slot'
}

/** 一步里可序列化的 picture（字符串 = image 的简写）→ 组件视图 */
export function normalizePicture(raw: unknown): FlowStepView['picture'] {
  const p = typeof raw === 'string' ? { src: raw } : asRecord(raw)
  return {
    type: pictureTypeOf(p),
    src: text(p.src),
    mode: text(p.mode) || DEFAULT_PICTURE_MODE,
    icon: text(p.icon),
    color: text(p.color) || DEFAULT_PICTURE_COLOR,
    scene: text(p.scene),
  }
}

/** 一步里的音效 → 按时间排好的 cue 列表（`sound` 视为 at: 0 的一声） */
export function normalizeCues(step: Record<string, unknown>): Array<{ at: number; src: string }> {
  const cues: Array<{ at: number; src: string }> = []
  const single = text(step.sound)
  if (single) cues.push({ at: 0, src: single })
  if (Array.isArray(step.sounds)) {
    for (const raw of step.sounds) {
      const cue = asRecord(raw)
      const src = text(cue.src)
      if (src) cues.push({ at: clampMs(cue.at, 0), src })
    }
  }
  return cues.sort((a, b) => a.at - b.at)
}

/** 一步（页面传什么就接什么）→ 组件视图：缺省值、别名、时间钳制都在这里收口 */
export function normalizeFlowStep(raw: unknown, index = 0): FlowStepView {
  const step = asRecord(raw)
  const theme = asRecord(step.theme)
  const confirm = asRecord(step.confirm)
  const picture = normalizePicture(step.picture)
  /** ⭐ canvas 场景自带绘制 / 音效 / 时长：步骤上不用再写 animation / animationMs / sounds */
  const canvasStep = picture.type === 'canvas'
  const scene = canvasStep ? canvasSceneOf(picture.scene) : undefined
  const animationRaw = text(step.animation)
  const animation = canvasStep ? '' : animationRaw === 'none' ? '' : animationRaw || DEFAULT_ANIMATION
  const durationFallback = canvasStep
    ? scene?.durationMs ?? DEFAULT_ANIM_MS
    : animationRaw === 'none'
      ? 0
      : DEFAULT_ANIM_MS
  const animationMs = clampMs(step.animationMs, durationFallback)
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
    /** canvas 场景的音效由组件播（见 scenes.ts），步骤上的 cue 不再重复播 */
    cues: canvasStep ? [] : normalizeCues(step),
    animation,
    animationMs,
    picture,
  }
}

/** 组件初始 data 用的空步（避免每处各写一份字面量） */
export function emptyFlowStepView(): FlowStepView {
  return normalizeFlowStep({}, 0)
}

/** 必填项 / 会被数据层丢掉的回调 —— 这些都不会报错，只会静默画不出来或永远不执行 */
export function flowStepWarnings(steps: unknown): string[] {
  if (!Array.isArray(steps) || steps.length === 0) return ['steps 为空：至少需要一步']
  const out: string[] = []
  steps.forEach((raw, i) => {
    const n = i + 1
    const step = asRecord(raw)
    const title = text(step.title)
    if (!title) out.push(`第 ${n} 步缺 title（必填）`)

    /** 没传 picture 是合法的（= 用页面里的 picture 插槽）；传了才检查内容对不对 */
    const hasPicture = step.picture !== undefined && step.picture !== null && step.picture !== ''
    const pic =
      typeof step.picture === 'string' ? { src: step.picture } : asRecord(step.picture)
    if (hasPicture) {
      const type = pictureTypeOf(pic)
      if (type === 'image' && !text(pic.src)) {
        out.push(
          `第 ${n} 步的 picture 是 image 但没有 src（要自定义内容就别传 picture，改用页面的 picture 插槽）`,
        )
      }
      if (type === 'icon' && !text(pic.icon)) {
        out.push(`第 ${n} 步的 picture 是 icon 但没有 icon 名`)
      }
      if (type === 'canvas') {
        const sceneName = text(pic.scene)
        if (!canvasSceneOf(sceneName)) {
          out.push(`第 ${n} 步的 canvas scene 不存在：${sceneName || '(空)'}（见 components/flame-canvas/scenes.ts）`)
        }
        if (text(step.sound) || (Array.isArray(step.sounds) && step.sounds.length > 0)) {
          out.push(`第 ${n} 步是 canvas 场景：步骤上的 sound(s) 会被忽略（音效写在场景里）`)
        }
      }
    }

    const animation = text(step.animation)
    if (
      animation &&
      animation !== 'none' &&
      animation !== DEFAULT_ANIMATION &&
      typeof step.animationMs !== 'number'
    ) {
      out.push(
        `第 ${n} 步配了自定义 animation 但没给 animationMs —— 确认按钮会按默认 ${DEFAULT_ANIM_MS}ms 淡入，动画可能还没播完`,
      )
    }

    if (Array.isArray(step.sounds)) {
      step.sounds.forEach((raw, j) => {
        if (!text(asRecord(raw).src)) out.push(`第 ${n} 步的第 ${j + 1} 个音效没写 src`)
      })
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
