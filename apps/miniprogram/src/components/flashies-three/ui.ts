// @ts-nocheck
/**
 * flashies-three 的 HUD 层：在一张透明全屏 WebGL canvas 上用 CanvasTexture + plane 画标题 / 正文 / 步骤 / 按钮 / tip。
 *
 * ⭐ 布局与配色口径对齐 XR flashies 的 HUD（flashies.wxml 里 xr-text / flashies-button 的本地坐标）：
 *   - HUD 挂在相机→aim 视线前方 2.4（HUD_DIST）、fov 45°、节点 scale 0.1
 *     ⇒ 屏幕高度 = (2 × 2.4 × tan(22.5°)) / 0.1 ≈ 19.88 个 HUD 局部单位
 *     ⇒ 1 个 HUD 单位 = h / 19.88 个 CSS px（h = 窗口 CSS 高，所有纵向尺寸随屏高缩放）。
 *   - 步骤条：左锚点 (-4.05, 8.35)，size 0.42；
 *     标题：(0, -1.36)，size 1.0，最大宽 6.8；正文：(0, -2.64)，size 0.45，最大宽 6.8；
 *     按钮：中心 (0, -8.35 + 安全区)，宽 6.9 × 高 1.25 的胶囊；按钮字 size 0.42；按钮下 tip：(0, -1.12)，size 0.28。
 *   - 颜色：步骤 / 标题 = theme.fg；正文 = mix(fg, bg, 0.55)；按钮底 = fg、字 = bg；tip = mix(fg, bg, 0.5)。
 *   - 字号 / 字重 / 纵向位置按 XR 实拍标定：XR Text 的 size 换算成 CSS 字号略小于 1:1（约 0.95 倍），
 *     标题的 bold 标志在实拍里没有产生更粗字形（与正文同为常规字重），Canvas 行框里的字形中心与
 *     XR 锚点也有几 px 基线偏差；改布局时要以实拍像素为准（见下面各 *_SIZE / *_Y 常量）。
 *   - 点击命中（hit）读的就是按钮同一份场景坐标矩形，不另算一套。
 */
import { CanvasTexture, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace, WebGLRenderer } from './three-bundle'

const FONT = "-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif"

/** 屏幕高度对应的 HUD 局部单位数（相机前方 2.4 / fov 45 / 节点 scale 0.1），约 19.88 */
const HUD_VISIBLE_HEIGHT = (2 * 2.4 * Math.tan((45 * Math.PI) / 360)) / 0.1
/** XR HUD 标称字号 × 实拍换算系数（XR Text 的 size 与 CSS 字号不是精确 1:1） */
const TITLE_SIZE = 0.968
const CONTENT_SIZE = 0.435
const STEP_SIZE = 0.4
const BUTTON_TEXT_SIZE = 0.412
const TIP_SIZE = 0.28
/** 纵向标定（HUD 单位）：字形有基线偏移，按实拍把行框挪到与 XR 相同的像素位置 */
const STEP_Y = 8.3
const TITLE_Y = -1.4
const CONTENT_Y = -2.655
const TIP_OFFSET_Y = -1.12
/** 实拍基线补偿：步骤条 glyph 左留白比 XR 小 → 右移 0.6 CSS px；按钮字在胶囊里要再下移 2 CSS px */
const STEP_DX = 0.6
const BUTTON_TEXT_DY = 2.0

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
  g.textAlign = align === 'left' ? 'left' : 'center'
  g.textBaseline = 'middle'
  g.fillStyle = color
  lines.forEach((ln, i) => g.fillText(ln, align === 'left' ? 0 : w / 2, lh * (i + 0.5)))
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return { tex, w, h }
}

function makeRounded(text, w, h, bg, fg, dpr, fontSize) {
  const off = wx.createOffscreenCanvas({ type: '2d', width: Math.max(1, Math.round(w * dpr)), height: Math.max(1, Math.round(h * dpr)) })
  const g = off.getContext('2d'); g.scale(dpr, dpr)
  const r = h / 2
  g.beginPath(); g.moveTo(r, 0); g.lineTo(w - r, 0); g.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2); g.lineTo(r, h); g.arc(r, r, r, Math.PI / 2, Math.PI * 1.5); g.closePath(); g.fillStyle = bg; g.fill()
  g.fillStyle = fg; g.font = `400 ${fontSize}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + BUTTON_TEXT_DY)
  const tex = new CanvasTexture(off); tex.colorSpace = SRGBColorSpace
  return tex
}

export function createThreeUI(canvas, gl, w, h, dpr) {
  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
  renderer.setPixelRatio(dpr); renderer.setSize(w, h, false)
  const scene = new Scene()
  const cam = new OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, -1000, 1000)
  const items = []
  let opacity = 1
  let button = { x: 0, y: 0, w: 0, h: 0 }
  // 按钮底边 = 画布底部 5% 再叠 safe-area：XR 用 inset 把按钮整体上抬，这里用同一份 CSS px 安全区
  const win = wx.getWindowInfo ? wx.getWindowInfo() : {}
  const winH = Number(win.windowHeight) || h
  const safeBottom = Number(win.safeArea && win.safeArea.bottom)
  const safeInset = Number.isFinite(safeBottom) && safeBottom > 0 ? Math.max(0, winH - safeBottom) : 0

  function clear() { for (const m of items) { scene.remove(m); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose() } items.length = 0 }
  function add(tex, tw, th, x, y) {
    const m = new Mesh(new PlaneGeometry(tw, th), new MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }))
    m.position.set(x, y, 0); scene.add(m); items.push(m); return m
  }
  function setStep(view, index, total, cw, ch) {
    clear()
    const u = h / HUD_VISIBLE_HEIGHT // 1 个 HUD 局部单位 = 多少 CSS px
    const theme = view.theme || {}
    const fg = theme.fg || '#000000'
    const bg = theme.bg || '#59D4B5'

    // 步骤条：左锚点 -4.05u（plane 宽 8.1u、左对齐 ⇒ 左右各留 4.05u；STEP_DX 是字形左留白补偿）
    const step = makeTextCanvas('✓ ' + (index + 1) + ' / ' + total, STEP_SIZE * u, fg, '400', 8.1 * u, dpr, 'left')
    add(step.tex, step.w, step.h, STEP_DX, STEP_Y * u)

    // 标题：居中；字重 400（与 XR 实拍一致，XR 标题的 bold 标志没有生成更粗字形）
    const title = makeTextCanvas(view.title, TITLE_SIZE * u, fg, '400', 6.8 * u, dpr)
    add(title.tex, title.w, title.h, 0, TITLE_Y * u)

    // 正文：55% 前景色与底色混合
    const content = makeTextCanvas(view.content || ' ', CONTENT_SIZE * u, mixColor(fg, bg, 0.55), '400', 6.8 * u, dpr)
    add(content.tex, content.w, content.h, 0, CONTENT_Y * u)

    // 胶囊按钮：宽 6.9u × 高 1.25u；底边距底 5% + 安全区（由 safeInset 上抬）
    const bw = 6.9 * u, bh = 1.25 * u
    const by = -8.35 * u + safeInset
    button = { x: 0, y: by, w: bw, h: bh }
    const tex = makeRounded(view.confirmText || '我知道了', bw, bh, fg, bg, dpr, BUTTON_TEXT_SIZE * u)
    add(tex, bw, bh, button.x, button.y)

    // tip：按钮中心下方 1.12u，50% 混合色
    const tip = makeTextCanvas('确认信息后继续', TIP_SIZE * u, mixColor(fg, bg, 0.5), '400', 6.8 * u, dpr)
    add(tip.tex, tip.w, tip.h, 0, by + TIP_OFFSET_Y * u)

    scene.children.forEach((m) => { m.material.opacity = opacity }); render()
  }
  function setOpacity(v) { opacity = v; scene.children.forEach((m) => { m.material.opacity = v }); render() }
  function hit(px, py) { const wx = px - w / 2, wy = h / 2 - py; return Math.abs(wx - button.x) <= button.w / 2 && Math.abs(wy - button.y) <= button.h / 2 }
  function render() { renderer.render(scene, cam) }
  function dispose() { clear(); renderer.dispose() }
  return { setStep, setOpacity, hit, render, dispose }
}
