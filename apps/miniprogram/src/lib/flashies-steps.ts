/**
 * ⭐ flashies 的**步骤描述 / 纯逻辑**（页面与 flashies-three 共用；从旧组件目录迁到 lib/）。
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
 *     scene: 'flame',                    // ⭐ 必填：场景名 cookie / trophy / flame / infinity（flashies-three 的 scene）
 *   }
 *
 * ⭐⭐ **图区是场景舞台**：绘制 + 音效都以 `scene` 名字分发（`trophy` / `cookie` / `flame` 走
 *    flashies-three 的 WebGL 3D），步骤只写可序列化的 scene 名 → 不再有图片 / 图标 / 插槽 /
 *    sound / animation 字段。
 *
 * ⚠️ 页面现在用 flashies-three 的命令式 API，直接消费 `cookieFlowStep` / `rankFlowStep` /
 *    `FlowStep` / `DEFAULT_CONFIRM_TEXT`；其余的归一化 / 背景层 helper 保留原 API（不删功能）。
 */

export const TROPHY_BG = '#8A38F5'
export const TROPHY_FG = '#FFF3D8'
import { beatenPercentOf } from './check-tip'
import { energyPassExpireText } from '@jushuo/shared'
import { COPY } from '../copy/zh-CN'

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
  /** 必填：场景名 cookie / trophy / flame / infinity（flashies-three 的 scene） */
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

export const DEFAULT_CONFIRM_TEXT = COPY.messages.common.iGotIt
export const DEFAULT_THEME_BG = 'var(--colors-page-1)'
export const DEFAULT_THEME_FG = 'var(--colors-page-on, #111111)'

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
    durationMs: 0,
  }
}

/** 组件初始 data 用的空步（避免每处各写一份字面量） */
export function emptyFlowStepView(): FlowStepView {
  return normalizeFlowStep({}, 0)
}

/** 必填项 / 场景名 —— 这些都不会报错，只会静默画不出来 */
export function flowStepWarnings(steps: unknown): string[] {
  if (!Array.isArray(steps) || steps.length === 0) return [COPY.messages.lib.flashiesSteps.flowStepWarnings]
  const out: string[] = []
  steps.forEach((raw, i) => {
    const n = i + 1
    const step = asRecord(raw)
    if (!text(step.title)) out.push(`${COPY.messages.common.ordinalPrefixSpace}${n}${COPY.messages.lib.flashiesSteps.flowStepWarnings2}`)
    const scene = text(step.scene)
    if (!scene) out.push(`${COPY.messages.common.ordinalPrefixSpace}${n}${COPY.messages.lib.flashiesSteps.flowStepWarnings3}`)
    if (typeof asRecord(step.confirm).callback === 'function') {
      out.push(`${COPY.messages.common.ordinalPrefixSpace}${n}${COPY.messages.lib.flashiesSteps.flowStepWarnings4}`)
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

/** 饼干到账的整屏配色（2026-12-15 用户定：青绿底 #59D4B5 + 黑字） */
export const COOKIE_BG = '#59D4B5'
export const COOKIE_FG = '#000000'

/**
 * ⭐ **饼干到账那一步**（语音提测后的确认流程 / 生词复习结算共用）。
 *
 * 为什么要有这个函数：同样的「青绿底 + 饼干场景 + 这句话」出现在两个流程里，
 * 各写一份就会漂移（配色、场景、文案改一处漏一处）。用户 2026-12-14 定：
 * 饼干下发统一用 flashies，所以步骤也必须是同一份。
 * 底色 2026-12-15 从浅黄改为青绿 `#59D4B5`（fg 仍黑字）。
 *
 * ⚠️ `earned <= 0` 不该调用它 —— 调用方先判，**没拿到就不弹**（prd §7.6）。
 */
export function cookieFlowStep(earned: number): FlowStep {
  return {
    key: 'cookie',
    title: COPY.messages.lib.flashiesSteps.cookieFlowStep + Math.max(0, Math.floor(Number(earned) || 0)),
    content: COPY.messages.lib.flashiesSteps.cookieFlowStepContent,
    /** ⭐ 饼干整屏青绿底黑字；场景：flashies-three 的 cookie（220ms 到账音） */
    theme: { bg: COOKIE_BG, fg: COOKIE_FG },
    scene: 'cookie',
  }
}

/** 积分到账的整屏配色（2026-12-24 定：深蓝底 #2B3A8F + 暖黄字，衬出亮黄星的高光） */
export const POINTS_BG = '#2B3A8F'
export const POINTS_FG = '#FFF4C2'

/**
 * ⭐ **积分到账那一步**（口语测评确认成绩 / 生词复习完成结算共用，prd §7.6a）。
 *
 * 用户 2026-12-24 定：**每次增加积分都要弹这个**——两处入口共用这一份文案 / 配色 / 场景，
 * 不在页面里各写一份。scene = 'points'（自转的 3D 亮黄五角星，无专属入场音）。
 * 描述文案「您的总积分已更新为{总额}」：总额取服务端当前积分总数（向下取整），端侧不自己累加；
 * 旧服务端没带总额（undefined / 非法）时才回退旧文案。
 *
 * ⚠️ `points <= 0` 不该调用它 —— 调用方先判（0 分 0 积分，不弹）。
 */
export function pointsFlowStep(points: number, total?: number): FlowStep {
  const earned = Math.max(0, Math.floor(Number(points) || 0))
  const totalNum = Number(total)
  const content = total !== undefined && Number.isFinite(totalNum)
    ? COPY.messages.lib.flashiesSteps.pointsFlowStep + Math.max(0, Math.floor(totalNum))
    : COPY.messages.lib.flashiesSteps.pointsFlowStep2
  return {
    key: 'points',
    title: COPY.messages.lib.flashiesSteps.pointsFlowStep3 + earned,
    content,
    theme: { bg: POINTS_BG, fg: POINTS_FG },
    scene: 'points',
  }
}

/** 无限能量 flash 的整屏配色（#502C8E 紫底 + 暖白字；用户 2026-12-18 定） */
export const INFINITE_ENERGY_BG = '#502C8E'
export const INFINITE_ENERGY_FG = '#FFF5E8'

/**
 * ⭐ **无限能量到账那一步**（能量页购买成功 / ui-kit 测试入口共用一份）。
 *
 * ⚠️ 文案在 `copy/zh-CN.ts`：title 固定「无限能量激活」（用户 2026-12-18 简化），content 是服务端给的
 *    `energyInfiniteUntil` 经 `energyPassExpireText` 的「N年N月N日NN:NN失效」。
 *    不要传 undefined —— 传空串时 flash 只显示标题，不编一个假日期。
 * ⚠️ scene = 'infinity'（玻璃 ∞ + 红蓝流动渐变；入场 110ms 液体流过管道音效）。
 */
export function infiniteEnergyFlashStep(until: string | null | undefined): FlowStep {
  return {
    key: 'infinity',
    title: COPY.messages.lib.flashiesSteps.infiniteEnergyFlashStepTitle,
    content: energyPassExpireText(until),
    theme: { bg: INFINITE_ENERGY_BG, fg: INFINITE_ENERGY_FG },
    confirm: { text: COPY.messages.common.iGotIt },
    scene: 'infinity',
  }
}

/**
 * ⭐ **排名提示**的文案口径（只写一份，奖杯场景与语音确认流程共用）：
 *   · 1 人参与 ⇒「你是第一个挑战者」
 *   · 多人最后一名 ⇒「这次你垫底啦，建议重读！」
 *   · 多人、上半区（rank ≤ participantCount / 2）⇒「厉害，你打败了 N% 的读友」
 *   · 多人、下半区 ⇒「不错啊，你打败了 N 个读友」（N = 参与人数 - 名次）
 * ⚠️ 名次 / 人数拿不到、不是整数、名次 > 人数 ⇒ null：不造这一步、不写 0%。
 */
function rankMessageOf(rank: unknown, participantCount: unknown): { title: string; content: string } | null {
  const r = Number(rank)
  const n = Number(participantCount)
  if (!Number.isInteger(r) || !Number.isInteger(n) || r < 1 || n < 1 || r > n) return null
  const pct = beatenPercentOf(r, n)
  if (pct === null) return null
  let content: string
  if (n === 1) content = COPY.messages.lib.flashiesSteps.rankMessageOf
  else if (r === n) content = COPY.messages.lib.flashiesSteps.rankMessageOf2
  else if (r <= n / 2) content = COPY.messages.lib.flashiesSteps.rankMessageOf3 + pct + COPY.messages.lib.flashiesSteps.rankMessageOf4
  else content = COPY.messages.lib.flashiesSteps.rankMessageOf5 + (n - r) + COPY.messages.lib.flashiesSteps.rankMessageOf6
  return { title: COPY.messages.common.rankedPrefix + r, content }
}

/** 排名提示 · 奖杯场景（深紫底 + 暖白；语音确认流程的唯一排名步骤） */
export function rankFlowStep(rank: unknown, participantCount: unknown): FlowStep | null {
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
