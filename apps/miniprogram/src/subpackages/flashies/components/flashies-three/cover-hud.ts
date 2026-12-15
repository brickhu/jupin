/**
 * cover-view HUD 的纯数据：把 normalizeView 后的 view + 画框 CSS 尺寸算成 WXML 可直接绑定的内联 style 字符串。
 * 几何/字号/颜色口径与 ui-layout.ts（以及之前的 CanvasTexture HUD）一致：
 *   cursor 第 N 步 → 标题 → 正文 → tip → 多 action 按钮；busy 时 spinner 用在被点按钮左侧。
 * 字重 400；正文 fg + 0.55 alpha、tip fg + 0.5 alpha（用 opacity 透出当前背景，不预混颜色）。
 */
import {
  BUTTON_BOTTOM_Y,
  BUTTON_TEXT_DY,
  BUTTON_TEXT_SIZE,
  CONTENT_SIZE,
  CONTENT_Y,
  HUD_VISIBLE_HEIGHT,
  STEP_SIZE,
  STEP_Y,
  TIP_OFFSET_Y,
  TIP_SIZE,
  TITLE_SIZE,
  TITLE_Y,
  layoutActionButtons,
  layoutCursor,
} from './ui-layout'
import type { FlashiesView } from './view'

export interface CoverHudBlock {
  text: string
  style: string
}

export interface CoverHudButton {
  key: string
  label: string
  style: string
  labelStyle: string
  ringStyle: string
}

export interface CoverHudData {
  cursor: CoverHudBlock
  title: CoverHudBlock
  desc: CoverHudBlock
  tip: CoverHudBlock | null
  buttons: CoverHudButton[]
}

function safeInsetOf(cssH: number): number {
  const win: any = (typeof wx !== 'undefined' && wx.getWindowInfo ? wx.getWindowInfo() : {}) as any
  const winH = Number(win.windowHeight) || cssH
  const safeBottom = Number(win.safeArea && win.safeArea.bottom)
  return Number.isFinite(safeBottom) && safeBottom > 0 ? Math.max(0, winH - safeBottom) : 0
}

export function buildCoverHud(view: FlashiesView, cssW: number, cssH: number): CoverHudData {
  const u = cssH / HUD_VISIBLE_HEIGHT
  const fg = (view.theme && view.theme.fg) || '#000000'
  const bg = (view.theme && view.theme.bg) || '#59D4B5'

  const block = (text: string, fontSize: number, widthPx: number, centerX: number, centerY: number, align: 'left' | 'center' | 'right', alpha = 1): CoverHudBlock => {
    const lh = Math.ceil(fontSize * 1.35)
    const left = align === 'center' ? centerX - widthPx / 2 : centerX - widthPx / 2
    return {
      text,
      style: 'position:absolute;box-sizing:border-box;left:' + left.toFixed(2) + 'px;top:' + (centerY - lh / 2).toFixed(2) +
        'px;width:' + widthPx.toFixed(2) + 'px;font-size:' + fontSize.toFixed(2) + 'px;line-height:' + lh +
        'px;font-weight:400;color:' + fg + ';opacity:' + alpha + ';text-align:' + align + ';white-space:normal;word-break:break-all;',
    }
  }

  const cur = layoutCursor(view.cursorPlacement || 'left', u)
  const cursor = block(view.cursor || ' ', STEP_SIZE * u, 8.1 * u, cssW / 2 + cur.x, cssH / 2 - STEP_Y * u, cur.align)
  const title = block(view.title || ' ', TITLE_SIZE * u, 6.8 * u, cssW / 2, cssH / 2 - TITLE_Y * u, 'center')
  const desc = block(view.desc || ' ', CONTENT_SIZE * u, 6.8 * u, cssW / 2, cssH / 2 - CONTENT_Y * u, 'center', 0.55)
  const safeInset = safeInsetOf(cssH)
  const tipY = cssH / 2 - (BUTTON_BOTTOM_Y * u + safeInset + TIP_OFFSET_Y * u)
  const tip = view.tip ? block(view.tip, TIP_SIZE * u, 6.8 * u, cssW / 2, tipY, 'center', 0.5) : null

  const actionLayouts = layoutActionButtons(view.actions || [], u, safeInset)
  const buttons: CoverHudButton[] = actionLayouts.map((b) => {
    const left = cssW / 2 + b.x - b.w / 2
    const top = cssH / 2 - b.y - b.h / 2
    const fontSize = b.fontSize
    const textW = Math.max(1, b.label.length * fontSize)
    const ring = 0.46 * u
    const gap = 0.12 * u
    const offset = Math.min(textW / 2 + gap + ring / 2, b.w / 2 - 0.14 * u - ring / 2)
    const ringCx = cssW / 2 + b.x - Math.max(0, offset)
    const ringCy = cssH / 2 - b.y
    return {
      key: b.key,
      label: b.label,
      style:
        'position:absolute;box-sizing:border-box;left:' + left.toFixed(2) + 'px;top:' + top.toFixed(2) + 'px;width:' + b.w.toFixed(2) +
        'px;height:' + b.h.toFixed(2) + 'px;border-radius:' + (b.h / 2).toFixed(2) + 'px;background-color:' + fg +
        ';overflow:hidden;display:flex;align-items:center;justify-content:center;',
      labelStyle: 'display:block;color:' + bg + ';font-size:' + fontSize.toFixed(2) + 'px;font-weight:400;line-height:1;white-space:nowrap;',
      ringStyle:
        'position:absolute;box-sizing:border-box;left:' + (ringCx - ring / 2).toFixed(2) + 'px;top:' + (ringCy - ring / 2 + BUTTON_TEXT_DY).toFixed(2) +
        'px;width:' + ring.toFixed(2) + 'px;height:' + ring.toFixed(2) + 'px;border-radius:50%;border:' +
        Math.max(1.4, ring * 0.16).toFixed(2) + 'px solid transparent;border-top-color:' + bg +
        ';border-right-color:' + bg + ';animation:f3CoverSpin 0.9s linear infinite;',
    }
  })

  void BUTTON_TEXT_SIZE
  return { cursor, title, desc, tip, buttons }
}
