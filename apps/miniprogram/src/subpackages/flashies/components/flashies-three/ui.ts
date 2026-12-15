// @ts-nocheck
/**
 * flashies-three 的 HUD 层：一张透明全屏 **Canvas 2D**（<canvas type="2d">）直画步骤条 / 标题 / 正文 / 按钮 / tip。
 *
 * ⚠️ 真机坑：同屏两张 WebGL canvas 时，第二张 canvas 的 getContext('webgl') 可能拿不到上下文 /
 *    抢不到 GPU 资源 ⇒ HUD 永远不出现，overlay 留在屏上像「黑屏」。HUD 全是 2D 文字与胶囊 ⇒
 *    改用 Canvas 2D 直画：全屏只剩 3D 舞台一个 WebGL 上下文，也不再需要离屏 canvas 贴图
 *    （真机少一层依赖）。canvas 节点由 index.ts 的 selectorQuery 取到。
 *
 * 布局（与 ui-layout.ts 共用同一份几何，按实拍标定）：
 *   · 屏幕 CSS 像素坐标：原点屏幕中心；1 HUD 单位 u = 窗口 CSS 高 / HUD_VISIBLE_HEIGHT；
 *     屏幕 px = (w/2 + x_hud, h/2 - y_hud)。
 *   · 步骤条：cursor 原样显示；plane 宽 8.1u，按 cursorPlacement 左 / 中 / 右对齐（+0.6px 基线补偿）；
 *   · 标题 (0, TITLE_Y*u) / 正文 (0, CONTENT_Y*u) 宽 6.8u 居中；tip 在按钮底行下方 TIP_OFFSET_Y*u；
 *   · 按钮：layoutActionButtons 的 (x,y,w,h)（单按钮 6.9u×1.25u，底边 -8.35u + safeInset）；busy 时
 *     整颗 0.55 透明度且不可命中；loading 时被点按钮左侧画旋转圆弧（tick(now) 驱动，900ms/圈）。
 *   · 颜色：步骤 / 标题 = theme.fg；正文 = mix(fg,bg,.55)；tip = mix(fg,bg,.5)；按钮底 fg、字 bg。
 *   · 字重统一 400（实拍：标题的 bold 没有更粗字形）；字号 / 纵向位置见 ui-layout.ts 的 *_SIZE / *_Y。
 */
import {
  BUTTON_BOTTOM_Y,
  BUTTON_TEXT_DY,
  BUTTON_TEXT_PAD,
  CONTENT_SIZE,
  CONTENT_Y,
  HUD_VISIBLE_HEIGHT,
  STEP_SIZE,
  STEP_Y,
  TIP_OFFSET_Y,
  TIP_SIZE,
  TITLE_SIZE,
  TITLE_Y,
  hitButtonAt,
  layoutActionButtons,
  layoutCursor,
} from './ui-layout'

const FONT = "-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif"

function parseHex(hex) {
  const s = String(hex || '').trim().replace('#', '')
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s
  const n = parseInt(full, 16)
  if (!Number.isFinite(n) || full.length !== 6) return null
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** 前景色与底色按 t 混合；无法解析（如 CSS var()）时按黑色兜底 */
function mixColor(fgHex, bgHex, t) {
  const a = parseHex(fgHex) || [0, 0, 0]
  const b = parseHex(bgHex) || [0, 0, 0]
  return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',') + ')'
}

/** 文字排版：按字符折行（按画布 2D 的 measureText），像素口径与原 PlaneGeometry 贴图一致 */
function wrapLines(ctx, text, fontSize, maxWidth) {
  ctx.font = `400 ${fontSize}px ${FONT}`
  const lines = []
  const raw = String(text || ' ')
  for (const para of raw.split('\n')) {
    let line = ''
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxWidth && line) { lines.push(line); line = ch } else line += ch
    }
    lines.push(line || ' ')
  }
  return lines
}

/**
 * @param canvas <canvas type="2d"> 节点
 * @param w 窗口 CSS 宽（逻辑像素）
 * @param h 窗口 CSS 高
 * @param dpr 设备像素比（index.ts 已封顶，避免真机大画布爆显存）
 */
export function createHudUI(canvas, w, h, dpr) {
  const cssW = Number(w) > 0 ? Number(w) : 375
  const cssH = Number(h) > 0 ? Number(h) : 667
  const ratio = Math.max(1, Number(dpr) || 2)
  /** 先定画布像素尺寸（会重置 2D 状态），再拿 context 并做 dpr 缩放 */
  canvas.width = Math.max(1, Math.round(cssW * ratio))
  canvas.height = Math.max(1, Math.round(cssH * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('HUD canvas 无法获取 2D 上下文')
  ctx.scale(ratio, ratio)

  let opacity = 1
  let currentView = null
  let busy = false
  let loadingKey = null
  /** @type {Array<{key:string,label:string,x:number,y:number,w:number,h:number,fontSize:number,textW:number}>} */
  let buttonEntries = []
  /** @type {{x:number,y:number,size:number,angle:number}|null} */
  let spinnerEntry = null
  /** @type {Array<Record<string, any>>} */
  let textBlocks = []

  // 按钮底边 = 画布底部 5% 再叠 safe-area：用同一份 CSS px 安全区把按钮整体上抬
  const win = typeof wx !== 'undefined' && wx.getWindowInfo ? wx.getWindowInfo() : {}
  const winH = Number(win.windowHeight) || cssH
  const safeBottom = Number(win.safeArea && win.safeArea.bottom)
  const safeInset = Number.isFinite(safeBottom) && safeBottom > 0 ? Math.max(0, winH - safeBottom) : 0

  /** 一段文字的排版：centerY 是文字块中心（CSS px，原点左上）；左 / 右对齐时 x 是对齐起点 */
  function layoutText(text, sizePx, color, maxWidthPx, centerX, centerY, align) {
    const lines = wrapLines(ctx, text, sizePx, maxWidthPx)
    const lh = Math.ceil(sizePx * 1.35)
    const height = Math.max(lh, lines.length * lh)
    const width = Math.max(1, Math.ceil(maxWidthPx))
    let x = centerX
    let textAlign = 'center'
    if (align === 'left') { x = centerX - width / 2; textAlign = 'left' }
    else if (align === 'right') { x = centerX + width / 2; textAlign = 'right' }
    return { lines, fontSize: sizePx, color, x, centerY, height, lineHeight: lh, textAlign }
  }

  function textsFor(view) {
    const u = cssH / HUD_VISIBLE_HEIGHT
    const theme = view.theme || {}
    const fg = theme.fg || '#000000'
    const bg = theme.bg || '#59D4B5'
    const out = []
    /** 步骤条：原样显示父级给的 cursor 文本；plane 宽 8.1u，按 cursorPlacement 左 / 中 / 右对齐 */
    const cur = layoutCursor(view.cursorPlacement || 'left', u)
    out.push(layoutText(view.cursor || ' ', STEP_SIZE * u, fg, 8.1 * u, cssW / 2 + cur.x, cssH / 2 - STEP_Y * u, cur.align))
    /** 标题：居中；字重 400（与实拍一致：标题的 bold 标志没有生成更粗字形） */
    out.push(layoutText(view.title || ' ', TITLE_SIZE * u, fg, 6.8 * u, cssW / 2, cssH / 2 - TITLE_Y * u, 'center'))
    /** 正文：55% 前景色与底色混合 */
    out.push(layoutText(view.desc || ' ', CONTENT_SIZE * u, mixColor(fg, bg, 0.55), 6.8 * u, cssW / 2, cssH / 2 - CONTENT_Y * u, 'center'))
    /** tip：底行按钮中心下方 1.12u，50% 混合色；tip 传 '' 时可隐藏 */
    if (view.tip) {
      const by = BUTTON_BOTTOM_Y * u + safeInset
      out.push(layoutText(view.tip, TIP_SIZE * u, mixColor(fg, bg, 0.5), 6.8 * u, cssW / 2, cssH / 2 - (by + TIP_OFFSET_Y * u), 'center'))
    }
    return out
  }

  /** 按当前 view + busy 状态重排按钮 / spinner（不画；下一次 render 统一画） */
  function buildButtons() {
    buttonEntries = []
    spinnerEntry = null
    if (!currentView) return
    const u = cssH / HUD_VISIBLE_HEIGHT
    const layouts = layoutActionButtons(currentView.actions || [], u, safeInset)
    for (const b of layouts) {
      const maxTextW = Math.max(0.2 * u, b.w - BUTTON_TEXT_PAD * u)
      let fontSize = b.fontSize
      ctx.font = `400 ${fontSize}px ${FONT}`
      const natural = ctx.measureText(b.label).width
      if (natural > maxTextW) fontSize = Math.max(fontSize * 0.5, fontSize * (maxTextW / natural))
      ctx.font = `400 ${fontSize}px ${FONT}`
      const textW = ctx.measureText(b.label).width
      buttonEntries.push({ key: b.key, label: b.label, x: b.x, y: b.y, w: b.w, h: b.h, fontSize, textW })
    }
    /** loading：被点的那颗按钮左侧加旋转圆弧（所有按钮此时都 disabled，命中已在 hitAction 里锁住） */
    if (busy && loadingKey) {
      const target = buttonEntries.find((b) => b.key === loadingKey) || buttonEntries[0]
      if (target) {
        const size = 0.46 * u
        const gap = 0.12 * u
        const offset = Math.min(target.textW / 2 + gap + size / 2, target.w / 2 - 0.14 * u - size / 2)
        spinnerEntry = { x: target.x - Math.max(0, offset), y: target.y, size, angle: 0 }
      }
    }
  }

  function traceCapsule(x, y, cw, ch) {
    const r = ch / 2
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + cw - r, y)
    ctx.arc(x + cw - r, y + r, r, -Math.PI / 2, Math.PI / 2)
    ctx.lineTo(x + r, y + ch)
    ctx.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5)
    ctx.closePath()
  }

  function render() {
    try {
      ctx.globalAlpha = 1
      ctx.clearRect(0, 0, cssW, cssH)
      if (!currentView) return
      if (opacity <= 0) return

      // 文本：步骤条 / 标题 / 正文 / tip
      ctx.globalAlpha = opacity
      for (const b of textBlocks) {
        ctx.font = `400 ${b.fontSize}px ${FONT}`
        ctx.fillStyle = b.color
        ctx.textAlign = b.textAlign
        ctx.textBaseline = 'middle'
        const top = b.centerY - b.height / 2
        for (let i = 0; i < b.lines.length; i++) ctx.fillText(b.lines[i], b.x, top + b.lineHeight * (i + 0.5))
      }

      // 按钮胶囊 + 字：busy 时整颗（含字）0.55 透明度
      const theme = currentView.theme || {}
      const fg = theme.fg || '#000000'
      const bg = theme.bg || '#59D4B5'
      for (const b of buttonEntries) {
        const cx = cssW / 2 + b.x
        const cy = cssH / 2 - b.y
        ctx.globalAlpha = opacity * (busy ? 0.55 : 1)
        traceCapsule(cx - b.w / 2, cy - b.h / 2, b.w, b.h)
        ctx.fillStyle = fg
        ctx.fill()
        ctx.fillStyle = bg
        ctx.font = `400 ${b.fontSize}px ${FONT}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(b.label, cx, cy + BUTTON_TEXT_DY)
      }

      // loading spinner：旋转圆弧（不乘 disabled 的 0.55，与旧贴图材质同口径）
      if (spinnerEntry) {
        const cx = cssW / 2 + spinnerEntry.x
        const cy = cssH / 2 - spinnerEntry.y
        const size = spinnerEntry.size
        ctx.globalAlpha = opacity
        ctx.strokeStyle = bg
        ctx.lineWidth = Math.max(1.4, size * 0.16)
        ctx.lineCap = 'round'
        if (typeof ctx.save === 'function') ctx.save()
        ctx.translate(cx, cy)
        if (typeof ctx.rotate === 'function') ctx.rotate(spinnerEntry.angle || 0)
        ctx.beginPath()
        ctx.arc(0, 0, size * 0.32, -Math.PI * 0.5, Math.PI * 0.9)
        ctx.stroke()
        if (typeof ctx.restore === 'function') ctx.restore()
      }
    } catch (e) {
      /* 单帧绘制异常不打断流程；index.ts 的时钟仍会推进 */
    } finally {
      ctx.globalAlpha = 1
    }
  }

  /**
   * 换一屏：view 是 normalizeView 之后的 FlashiesView。
   * cursor 原样显示；actions 支持多个；标题 / 正文 / tip 沿用旧版位置与字号。
   */
  function setView(view) {
    currentView = view || null
    if (currentView && currentView.theme == null) currentView.theme = { fg: '#000000', bg: '#59D4B5' }
    textBlocks = currentView ? textsFor(currentView) : []
    buildButtons()
    render()
  }

  /** 点击后立刻 disabled + loading；传 false 解锁（父级 translate / hide 后由 index.ts 调用） */
  function setBusy(nextBusy, nextKey) {
    const b = !!nextBusy
    const k = nextKey == null ? null : String(nextKey)
    if (b === busy && k === loadingKey) return
    busy = b
    loadingKey = k
    buildButtons()
    render()
  }

  function setOpacity(v) {
    opacity = Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : 0
    render()
  }

  function hitAction(px, py) { return hitButtonAt(buttonEntries, px, py, cssW, cssH, busy) }
  function hit(px, py) { return !!hitAction(px, py) }

  /** 每帧：busy 时转 spinner（只在 loading 等待期有开销；非 busy 不重绘） */
  function tick(now) {
    if (!busy || !spinnerEntry) return
    const t = Number.isFinite(Number(now)) ? Number(now) : 0
    spinnerEntry.angle = ((t % 900) / 900) * Math.PI * 2
    render()
  }

  function hudState() {
    return {
      busy,
      loadingKey,
      opacity,
      view: currentView
        ? {
            cursor: currentView.cursor,
            title: currentView.title,
            desc: currentView.desc,
            scene: currentView.scene,
            actions: (currentView.actions || []).map((a) => a.key),
          }
        : null,
      buttons: buttonEntries.map((b) => ({
        key: b.key,
        label: b.label,
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        fontSize: b.fontSize,
        disabled: busy,
        loading: busy && loadingKey === b.key,
      })),
      spinner: !!spinnerEntry,
    }
  }

  function dispose() {
    currentView = null
    buttonEntries = []
    spinnerEntry = null
    textBlocks = []
    try { ctx.globalAlpha = 1; ctx.clearRect(0, 0, cssW, cssH) } catch (e) { /* best-effort */ }
  }

  return { setView, setBusy, setOpacity, hitAction, hit, tick, render, hudState, dispose }
}
