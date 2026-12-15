// @ts-nocheck
/**
 * flashies-three 的 HUD 层：在一张透明全屏 WebGL canvas 上用 CanvasTexture + plane 画步骤条 / 标题 / 正文 / 按钮 / tip。
 *
 * ⭐ 布局与配色口径对齐 XR flashies 的 HUD（flashies.wxml 里 xr-text / flashies-button 的本地坐标）：
 *   - HUD 挂在相机→aim 视线前方 2.4（HUD_DIST）、fov 45°、节点 scale 0.1
 *     ⇒ 屏幕高度 = (2 × 2.4 × tan(22.5°)) / 0.1 ≈ 19.88 个 HUD 局部单位
 *     ⇒ 1 个 HUD 单位 = h / 19.88 个 CSS px（h = 窗口 CSS 高，所有纵向尺寸随屏高缩放）。
 *   - 步骤条：**原样显示 view.cursor 文本**（父级传什么就显示什么，如「第 1 步」/「✓ 1 / 3」），
 *     左锚点 (-4.05, 8.35)，size 0.42；view.cursorPlacement 可选 left（默认）/ center / right；
 *     标题：(0, -1.36)，size 1.0，最大宽 6.8；正文：(0, -2.64)，size 0.45，最大宽 6.8；
 *     按钮：中心 (0, -8.35 + 安全区)，宽 6.9 × 高 1.25 的胶囊；按钮字 size 0.42；按钮下 tip：(0, -1.12)，size 0.28。
 *     ⚠️ 多 action 的排布（多行 / 等宽 / 命中）统一在 ui-layout.ts，绘制与单测共用同一份坐标。
 *   - 颜色：步骤 / 标题 = theme.fg；正文 = mix(fg, bg, 0.55)；按钮底 = fg、字 = bg；tip = mix(fg, bg, 0.5)。
 *   - 点击 loading：setBusy(true, key) 后所有按钮变 disabled（胶囊降透明度、不再命中），
 *     被点的那颗按钮左侧加一个旋转 spinner（tick(now) 驱动旋转）；直到父级 translate/hide 后 setBusy(false)。
 *   - 命中（hitAction）读的就是按钮同一份场景坐标矩形，不另算一套；busy 时直接返回 null。
 *
 * 字号 / 字重 / 纵向位置按 XR 实拍标定：XR Text 的 size 换算成 CSS 字号略小于 1:1（约 0.95 倍），
 * 标题的 bold 标志在实拍里没有产生更粗字形（与正文同为常规字重），Canvas 行框里的字形中心与
 * XR 锚点也有几 px 基线偏差；改布局时要以实拍像素为准（见 ui-layout.ts 的 *_SIZE / *_Y 常量）。
 */
import { CanvasTexture, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace, WebGLRenderer } from './three-bundle'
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

/** 与 XR 的 mixColor(fg, bg, t) 同口径；无法解析（如 CSS var()）时按 XR 的 rgba() 兜底成黑色 */
function mixColor(fgHex, bgHex, t) {
  const a = parseHex(fgHex) || [0, 0, 0]
  const b = parseHex(bgHex) || [0, 0, 0]
  return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',') + ')'
}

/** 量一段文字在给定字号下的宽度（CSS px，不乘 dpr） */
function measureTextWidth(text, fontSize) {
  try {
    const off = wx.createOffscreenCanvas({ type: '2d', width: 8, height: 8 })
    const ctx = off.getContext('2d')
    ctx.font = `400 ${fontSize}px ${FONT}`
    return ctx.measureText(String(text || ' ')).width
  } catch (e) {
    return 0
  }
}

function makeTextCanvas(text, size, color, weight, maxWidth, dpr, align) {
  const off = wx.createOffscreenCanvas({ type: '2d', width: 8, height: 8 })
  const ctx = off.getContext('2d')
  ctx.font = `${weight} ${size}px ${FONT}`
  const lines = []
  const raw = String(text || ' ')
  for (const para of raw.split('\n')) {
    let line = ''
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxWidth && line) { lines.push(line); line = ch } else line += ch
    }
    lines.push(line || ' ')
  }
  const w = Math.ceil(maxWidth)
  const lh = Math.ceil(size * 1.35)
  const h = Math.max(lh, lines.length * lh)
  const c = wx.createOffscreenCanvas({ type: '2d', width: Math.max(1, Math.round(w * dpr)), height: Math.max(1, Math.round(h * dpr)) })
  const g = c.getContext('2d')
  g.scale(dpr, dpr)
  g.font = ctx.font
  const textAlign = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center'
  g.textAlign = textAlign
  g.textBaseline = 'middle'
  g.fillStyle = color
  lines.forEach((ln, i) => g.fillText(ln, textAlign === 'left' ? 0 : textAlign === 'right' ? w : w / 2, lh * (i + 0.5)))
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return { tex, w, h }
}

/** 胶囊按钮贴图；disabled（busy）时整颗降透明度（视觉 disabled），字仍居中 */
function makeRounded(text, w, h, bg, fg, dpr, fontSize, disabled) {
  const off = wx.createOffscreenCanvas({ type: '2d', width: Math.max(1, Math.round(w * dpr)), height: Math.max(1, Math.round(h * dpr)) })
  const g = off.getContext('2d'); g.scale(dpr, dpr)
  const r = h / 2
  g.beginPath(); g.moveTo(r, 0); g.lineTo(w - r, 0); g.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2); g.lineTo(r, h); g.arc(r, r, r, Math.PI / 2, Math.PI * 1.5); g.closePath()
  g.globalAlpha = disabled ? 0.55 : 1
  g.fillStyle = bg; g.fill()
  g.fillStyle = fg; g.font = `400 ${fontSize}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + BUTTON_TEXT_DY)
  const tex = new CanvasTexture(off); tex.colorSpace = SRGBColorSpace
  return tex
}

/** loading 的小圆弧（贴在一个旋转的 plane 上，tick(now) 改 rotation.z） */
function makeSpinner(color, size, dpr) {
  const off = wx.createOffscreenCanvas({ type: '2d', width: Math.max(1, Math.round(size * dpr)), height: Math.max(1, Math.round(size * dpr)) })
  const g = off.getContext('2d'); g.scale(dpr, dpr)
  g.strokeStyle = color
  g.lineWidth = Math.max(1.4, size * 0.16)
  g.lineCap = 'round'
  g.beginPath(); g.arc(size / 2, size / 2, size * 0.32, -Math.PI * 0.5, Math.PI * 0.9); g.stroke()
  const tex = new CanvasTexture(off); tex.colorSpace = SRGBColorSpace
  return tex
}

export function createThreeUI(canvas, gl, w, h, dpr) {
  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
  renderer.setPixelRatio(dpr); renderer.setSize(w, h, false)
  const scene = new Scene()
  const cam = new OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, -1000, 1000)
  let opacity = 1
  let currentView = null
  let busy = false
  let loadingKey = null
  let textMeshes = []
  let buttonEntries = []
  let spinnerEntry = null
  // 按钮底边 = 画布底部 5% 再叠 safe-area：XR 用 inset 把按钮整体上抬，这里用同一份 CSS px 安全区
  const win = wx.getWindowInfo ? wx.getWindowInfo() : {}
  const winH = Number(win.windowHeight) || h
  const safeBottom = Number(win.safeArea && win.safeArea.bottom)
  const safeInset = Number.isFinite(safeBottom) && safeBottom > 0 ? Math.max(0, winH - safeBottom) : 0

  function removeMesh(m) {
    scene.remove(m)
    try { m.geometry.dispose() } catch (e) {}
    try { m.material.map?.dispose?.() } catch (e) {}
    try { m.material.dispose() } catch (e) {}
  }
  function add(tex, tw, th, x, y) {
    const m = new Mesh(new PlaneGeometry(tw, th), new MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }))
    m.position.set(x, y, 0); scene.add(m); return m
  }
  function clearButtons() {
    for (const b of buttonEntries) removeMesh(b.mesh)
    buttonEntries = []
    if (spinnerEntry) { removeMesh(spinnerEntry.mesh); spinnerEntry = null }
  }
  function clearAll() {
    clearButtons()
    for (const m of textMeshes) removeMesh(m)
    textMeshes = []
  }
  function applyOpacity() { scene.children.forEach((m) => { if (m.material) m.material.opacity = opacity }) }

  /** 按当前 view + busy 状态重画按钮区（不清文本） */
  function buildButtons() {
    clearButtons()
    if (!currentView) return
    const u = h / HUD_VISIBLE_HEIGHT
    const theme = currentView.theme || {}
    const fg = theme.fg || '#000000'
    const bg = theme.bg || '#59D4B5'
    const layouts = layoutActionButtons(currentView.actions || [], u, safeInset)
    for (const b of layouts) {
      const maxTextW = Math.max(0.2 * u, b.w - BUTTON_TEXT_PAD * u)
      let fontSize = b.fontSize
      const natural = measureTextWidth(b.label, fontSize)
      if (natural > maxTextW) fontSize = Math.max(fontSize * 0.5, fontSize * (maxTextW / natural))
      const textW = measureTextWidth(b.label, fontSize)
      const disabled = busy
      const tex = makeRounded(b.label, b.w, b.h, fg, bg, dpr, fontSize, disabled)
      const mesh = add(tex, b.w, b.h, b.x, b.y)
      buttonEntries.push({ key: b.key, label: b.label, x: b.x, y: b.y, w: b.w, h: b.h, fontSize, textW, mesh })
    }
    // loading：被点的那颗按钮左侧加旋转圆弧（所有按钮此时都 disabled，命中已在 hitAction 里锁住）
    if (busy && loadingKey) {
      const target = buttonEntries.find((b) => b.key === loadingKey) || buttonEntries[0]
      if (target) {
        const size = 0.46 * u
        const gap = 0.12 * u
        const offset = Math.min(target.textW / 2 + gap + size / 2, target.w / 2 - 0.14 * u - size / 2)
        const sx = target.x - Math.max(0, offset)
        const tex = makeSpinner(bg, size, dpr)
        const mesh = add(tex, size, size, sx, target.y)
        spinnerEntry = { mesh, tex }
      }
    }
    applyOpacity()
  }

  /**
   * 换一屏：view 是 normalizeView 之后的 FlashiesView。
   * cursor 原样显示；actions 支持多个；标题/正文/tip 沿用旧版位置与字号。
   */
  function setView(view, cw, ch) {
    currentView = view || null
    if (currentView && currentView.theme == null) currentView.theme = { fg: '#000000', bg: '#59D4B5' }
    clearAll()
    if (!currentView) { render(); return }
    const u = h / HUD_VISIBLE_HEIGHT
    const theme = currentView.theme || {}
    const fg = theme.fg || '#000000'
    const bg = theme.bg || '#59D4B5'

    // 步骤条：原样显示父级给的 cursor 文本；左锚点 -4.05u（plane 宽 8.1u、随 cursorPlacement 左/中/右对齐）
    const cur = layoutCursor(currentView.cursorPlacement || 'left', u)
    const step = makeTextCanvas(currentView.cursor || ' ', STEP_SIZE * u, fg, '400', 8.1 * u, dpr, cur.align)
    textMeshes.push(add(step.tex, step.w, step.h, cur.x, STEP_Y * u))

    // 标题：居中；字重 400（与 XR 实拍一致，XR 标题的 bold 标志没有生成更粗字形）
    const title = makeTextCanvas(currentView.title || ' ', TITLE_SIZE * u, fg, '400', 6.8 * u, dpr)
    textMeshes.push(add(title.tex, title.w, title.h, 0, TITLE_Y * u))

    // 正文：55% 前景色与底色混合
    const content = makeTextCanvas(currentView.desc || ' ', CONTENT_SIZE * u, mixColor(fg, bg, 0.55), '400', 6.8 * u, dpr)
    textMeshes.push(add(content.tex, content.w, content.h, 0, CONTENT_Y * u))

    // tip：底行按钮中心下方 1.12u，50% 混合色；tip 传 '' 时可隐藏
    if (currentView.tip) {
      const by = BUTTON_BOTTOM_Y * u + safeInset
      const tip = makeTextCanvas(currentView.tip, TIP_SIZE * u, mixColor(fg, bg, 0.5), '400', 6.8 * u, dpr)
      textMeshes.push(add(tip.tex, tip.w, tip.h, 0, by + TIP_OFFSET_Y * u))
    }

    buildButtons()
    applyOpacity()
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

  function setOpacity(v) { opacity = Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : 0; applyOpacity(); render() }
  function hitAction(px, py) { return hitButtonAt(buttonEntries, px, py, w, h, busy) }
  function hit(px, py) { return !!hitAction(px, py) }
  /** 每帧：busy 时转 spinner（只在 loading 等待期有开销） */
  function tick(now) {
    if (!busy || !spinnerEntry) return
    const t = Number.isFinite(Number(now)) ? Number(now) : 0
    spinnerEntry.mesh.rotation.z = -((t % 900) / 900) * Math.PI * 2
    render()
  }
  function render() { renderer.render(scene, cam) }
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
    clearAll()
    try { renderer.dispose() } catch (e) { /* best-effort */ }
  }
  return { setView, setBusy, setOpacity, hitAction, hit, tick, render, hudState, dispose }
}
