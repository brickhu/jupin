/**
 * ⭐ flashies-three 的 view 契约（纯逻辑，无 wx / Three 依赖）。
 *
 * 页面通过命令式方法把「一屏」交给组件：
 *
 *   const f = this.selectComponent('#flashies')
 *   f.show(view)       // 入场 → UI 淡入 → hold
 *   f.translate(view)  // 相机转场到下一屏 → UI 淡入 → hold
 *   f.hide()           // 离场 → done
 *
 * view（FlashiesViewInput）：
 *   {
 *     cursor: '第 1 步',              // ⭐ 必填字符串：原样显示（如 '第 1 步'，不带总步数）；
 *                                     //    组件不推算「第几屏 / 共几屏」，缺 cursor 走 failed 事件
 *     title: '饼干+3',                // 可选
 *     desc: '饼干可以补充能量及连战天数', // 可选；旧字段名 content 当别名兼容
 *     scene: 'cookie',                // 可选（默认 cookie）：cookie / trophy / flame / infinity；scene 自带固定音效
 *     theme: { bg: '#59D4B5', fg: '#000' }, // 可选；缺省青绿底黑字
 *     actions: [{ key: 'next', label: '继续' }], // 可选；缺省一个 { key:'confirm', label:'我知道了' }
 *     cursorPlacement: 'left',        // 可选：left（默认）/ center / right —— 步骤条那一行文字的对齐
 *     tip: '确认信息后继续',           // 可选；不传走旧文案，传 '' 隐藏
 *   }
 *
 * 兼容别名（只为迁移期顺手）：content → desc；confirm:{text} → 单个 confirm 动作；
 * cursorAlign / cursorPosition → cursorPlacement；theme.image 不再使用（Three 舞台没有背景图）。
 *
 * view 不再持有 steps[] / index / next：切下一屏由父级在 clicked 里决定调用 translate(view) 还是 hide()。
 */
import { COPY } from '../../../../copy/zh-CN'
export type FlashiesScene = 'cookie' | 'trophy' | 'flame' | 'infinity' | 'points'
export type FlashiesCursorPlacement = 'left' | 'center' | 'right'

export interface FlashiesAction {
  key: string
  label: string
}

export interface FlashiesTheme {
  bg: string
  fg: string
}

/** 组件内部实际消费的归一化 view：字段全部有值，UI/舞台不用再判空。 */
export interface FlashiesView {
  cursor: string
  title: string
  desc: string
  scene: FlashiesScene
  theme: FlashiesTheme
  actions: FlashiesAction[]
  tip: string
  cursorPlacement: FlashiesCursorPlacement
}

export interface FlashiesViewInput {
  cursor?: string
  title?: string
  desc?: string
  /** 旧字段名，等价于 desc */
  content?: string
  scene?: string
  theme?: { bg?: string; fg?: string; image?: string; backgroundImage?: string }
  actions?: Array<{ key?: string; label?: string }>
  /** 旧 steps 的单按钮写法：等价于 actions: [{ key:'confirm', label: confirm.text }] */
  confirm?: { text?: string }
  tip?: string
  cursorPlacement?: string
  cursorAlign?: string
  cursorPosition?: string
}

export type ViewProblem = 'view' | 'cursor' | 'scene'
export type NormalizeViewResult =
  | { ok: true; view: FlashiesView }
  | { ok: false; problem: ViewProblem; error: string }

export const DEFAULT_THEME_BG = '#59D4B5'
export const DEFAULT_THEME_FG = '#000000'
export const DEFAULT_ACTION_LABEL = COPY.messages.common.iGotIt
export const DEFAULT_TIP = COPY.messages.subpackages.flashiesComponentsFlashiesThreeView.defaultTip
export const DEFAULT_SCENE: FlashiesScene = 'cookie'
export const FLASHIES_SCENES: readonly FlashiesScene[] = ['cookie', 'trophy', 'flame', 'infinity', 'points']

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/** 只认字符串 / 有限数字，其余（含纯空白）当没传 */
function text(v: unknown): string {
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return ''
}

function sceneOf(v: unknown): FlashiesScene | null {
  const s = text(v)
  return s === 'cookie' || s === 'trophy' || s === 'flame' || s === 'infinity' || s === 'points' ? s : null
}

function placementOf(raw: Record<string, unknown>): FlashiesCursorPlacement {
  const s = text(raw.cursorPlacement) || text(raw.cursorAlign) || text(raw.cursorPosition)
  const l = s.toLowerCase()
  if (l.indexOf('right') >= 0) return 'right'
  if (l.indexOf('center') >= 0 || l.indexOf('middle') >= 0) return 'center'
  return 'left'
}

function actionsOf(raw: Record<string, unknown>): FlashiesAction[] {
  const out: FlashiesAction[] = []
  const used = new Set<string>()
  const push = (key: string, label: string) => {
    let k = key
    let n = 2
    while (used.has(k)) k = key + '-' + n++
    used.add(k)
    out.push({ key: k, label })
  }
  if (Array.isArray(raw.actions)) {
    raw.actions.forEach((item, i) => {
      if (!item || typeof item !== 'object') return
      const a = item as Record<string, unknown>
      const key = text(a.key) || 'action-' + (i + 1)
      const label = text(a.label) || (out.length === 0 ? DEFAULT_ACTION_LABEL : key)
      push(key, label)
    })
  }
  if (out.length) return out
  const confirm = asRecord(raw.confirm)
  const label = text(confirm.text) || DEFAULT_ACTION_LABEL
  return [{ key: 'confirm', label }]
}

/**
 * 把页面传进来的 view 归一化成组件内部形态。
 * 缺 cursor / 不是对象 / 未知 scene 都返回可上报 failed 的错误（不抛异常）。
 */
export function normalizeView(raw: unknown): NormalizeViewResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, problem: 'view', error: COPY.messages.subpackages.flashiesComponentsFlashiesThreeView.normalizeViewError }
  }
  const r = raw as Record<string, unknown>
  const cursor = text(r.cursor)
  if (!cursor) {
    return {
      ok: false,
      problem: 'cursor',
      error: COPY.messages.subpackages.flashiesComponentsFlashiesThreeView.normalizeViewError2,
    }
  }
  const sceneRaw = text(r.scene)
  if (sceneRaw && !sceneOf(sceneRaw)) {
    return {
      ok: false,
      problem: 'scene',
      error: COPY.messages.subpackages.flashiesComponentsFlashiesThreeView.normalizeView + sceneRaw + COPY.messages.subpackages.flashiesComponentsFlashiesThreeView.normalizeView2,
    }
  }
  const theme = asRecord(r.theme)
  const descRaw = r.desc !== undefined ? r.desc : r.content
  return {
    ok: true,
    view: {
      cursor,
      title: text(r.title),
      desc: text(descRaw),
      scene: sceneOf(sceneRaw) || DEFAULT_SCENE,
      theme: {
        bg: text(theme.bg) || DEFAULT_THEME_BG,
        fg: text(theme.fg) || DEFAULT_THEME_FG,
      },
      actions: actionsOf(r),
      tip: r.tip === undefined || r.tip === null ? DEFAULT_TIP : text(r.tip),
      cursorPlacement: placementOf(r),
    },
  }
}
