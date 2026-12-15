/**
 * flashies-three HUD 的**纯几何**：字号 / 纵向锚点 / 多 action 按钮布局 / 像素命中。
 * 不依赖 wx / Three，供 ui.ts 绘制与单测（以及自动化按按钮中心点击）共用同一份坐标。
 *
 * 坐标口径（与 XR flashies 实拍标定一致，见 ui.ts 文件头）：
 *   · HUD 局部单位：屏幕高 = HUD_VISIBLE_HEIGHT ≈ 19.88u；u = 窗口 CSS 高 / 19.88；
 *   · 步骤条（cursor）：左锚点 (-4.05u, 8.3u)，文字原样显示 view.cursor；
 *   · 标题 y=-1.4u、正文 y=-2.655u；按钮底边 y=-8.35u + safe-area，胶囊高 1.25u；
 *   · 单按钮占满 6.9u 宽（旧版同款）；多按钮按行排：2 个一行两列、3 个一行三列、4 个两行两列、>4 个每行三个。
 */
import type { FlashiesAction, FlashiesCursorPlacement } from './view'

/** 屏幕高度对应的 HUD 局部单位数（相机前方 2.4 / fov 45 / 节点 scale 0.1），约 19.88 */
export const HUD_VISIBLE_HEIGHT = (2 * 2.4 * Math.tan((45 * Math.PI) / 360)) / 0.1

/** XR HUD 标称字号 × 实拍换算系数（XR Text 的 size 与 CSS 字号不是精确 1:1） */
export const TITLE_SIZE = 0.968
export const CONTENT_SIZE = 0.435
export const STEP_SIZE = 0.4
export const BUTTON_TEXT_SIZE = 0.412
export const TIP_SIZE = 0.28

/** 纵向标定（HUD 单位）：字形有基线偏移，按实拍把行框挪到与 XR 相同的像素位置 */
export const STEP_Y = 8.3
export const TITLE_Y = -1.4
export const CONTENT_Y = -2.655
export const TIP_OFFSET_Y = -1.12
/** 实拍基线补偿：步骤条 glyph 左留白比 XR 小 → 右移 0.6 CSS px；按钮字在胶囊里要再下移 2 CSS px */
export const STEP_DX = 0.6
export const BUTTON_TEXT_DY = 2.0

/** 按钮几何（HUD 单位）：旧版单按钮 = 6.9 × 1.25，底边 -8.35 + 安全区 */
export const BUTTON_MAX_WIDTH = 6.9
export const BUTTON_HEIGHT = 1.25
export const BUTTON_GAP = 0.24
export const BUTTON_ROW_GAP = 0.3
export const BUTTON_BOTTOM_Y = -8.35
/** 按钮文字左右至少留白（HUD 单位）；窄按钮自动缩字号 */
export const BUTTON_TEXT_PAD = 0.5

export interface ActionButtonLayout {
  key: string
  label: string
  /** 按钮中心（HUD 坐标：x 向右、y 向上；原点 = 屏幕中心） */
  x: number
  y: number
  w: number
  h: number
  /** 画按钮字用的 CSS 字号（已按按钮宽度收缩） */
  fontSize: number
}

export function hudUnit(canvasHeight: number): number {
  const h = Number(canvasHeight) > 0 ? Number(canvasHeight) : 667
  return h / HUD_VISIBLE_HEIGHT
}

/** cursor（步骤条）行：返回 plane 中心 x 与文字对齐方式；plane 宽固定 8.1u */
export function layoutCursor(placement: FlashiesCursorPlacement, u: number): { x: number; align: 'left' | 'center' | 'right' } {
  if (placement === 'center') return { x: 0, align: 'center' }
  if (placement === 'right') return { x: -STEP_DX, align: 'right' }
  return { x: STEP_DX, align: 'left' }
}

function columnsOf(n: number): number {
  if (n <= 3) return Math.max(1, n)
  if (n === 4) return 2
  return 3
}

/**
 * 多 action 的按钮布局：
 *   · n=1 旧版同款：占满 6.9u，居中，底边 -8.35u + safeInset；
 *   · n=2 / n=3：一行等宽并排；n=4：两行两列；n>=5：每行 3 个，最后一行居中；
 *   · 多行时底行仍是旧按钮位置，上面的行依次向上排（行距 0.3u）；
 *   · 每行按自身按钮数水平居中。
 */
export function layoutActionButtons(actions: FlashiesAction[], u: number, safeInset = 0): ActionButtonLayout[] {
  const list = Array.isArray(actions) ? actions : []
  const n = list.length
  if (!n) return []
  const cols = columnsOf(n)
  const gap = BUTTON_GAP * u
  const fullW = BUTTON_MAX_WIDTH * u
  const bw = (fullW - gap * (cols - 1)) / cols
  const bh = BUTTON_HEIGHT * u
  const rowGap = BUTTON_ROW_GAP * u
  const bottomY = BUTTON_BOTTOM_Y * u + (Number.isFinite(safeInset) ? safeInset : 0)
  const rowCount = Math.ceil(n / cols)
  const out: ActionButtonLayout[] = []
  for (let r = 0; r < rowCount; r++) {
    const row = list.slice(r * cols, r * cols + cols)
    const fromBottom = rowCount - 1 - r
    const y = bottomY + fromBottom * (bh + rowGap)
    const rowW = row.length * bw + (row.length - 1) * gap
    const startX = -rowW / 2 + bw / 2
    row.forEach((action, i) => {
      out.push({
        key: action.key,
        label: action.label,
        x: startX + i * (bw + gap),
        y,
        w: bw,
        h: bh,
        fontSize: BUTTON_TEXT_SIZE * u,
      })
    })
  }
  return out
}

/**
 * 像素命中：入参是窗口 CSS 像素点（touch clientX/clientY）与画布 CSS 尺寸。
 * busy / 加载中（disabled=true）时任何按钮都不命中 —— 与 index.ts 的 await-command 锁配套。
 */
export function hitButtonAt(
  buttons: ActionButtonLayout[],
  px: number,
  py: number,
  canvasW: number,
  canvasH: number,
  disabled = false,
): string | null {
  if (disabled || !Array.isArray(buttons) || !buttons.length) return null
  const x = px - canvasW / 2
  const y = canvasH / 2 - py
  for (let i = buttons.length - 1; i >= 0; i--) {
    const b = buttons[i]
    if (!b) continue
    if (Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2) return b.key
  }
  return null
}
