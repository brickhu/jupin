// @ts-nocheck
import { CanvasTexture, Color, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace, WebGLRenderer } from './three-bundle'

const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'

function makeTextCanvas(text, size, color, weight, maxWidth, dpr) {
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
  const c = wx.createOffscreenCanvas({ type: '2d', width: Math.round(w * dpr), height: Math.round(h * dpr) })
  const g = c.getContext('2d')
  g.scale(dpr, dpr)
  g.font = ctx.font
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = color
  lines.forEach((ln, i) => g.fillText(ln, w / 2, lh * (i + 0.5)))
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return { tex, w, h }
}

function makeRounded(text, w, h, bg, fg, dpr) {
  const off = wx.createOffscreenCanvas({ type: '2d', width: Math.round(w * dpr), height: Math.round(h * dpr) })
  const g = off.getContext('2d'); g.scale(dpr, dpr)
  const r = h / 2
  g.beginPath(); g.moveTo(r, 0); g.lineTo(w - r, 0); g.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2); g.lineTo(r, h); g.arc(r, r, r, Math.PI / 2, Math.PI * 1.5); g.closePath(); g.fillStyle = bg; g.fill()
  g.fillStyle = fg; g.font = `500 ${Math.round(h * 0.36)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2)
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
  function clear() { for (const m of items) { scene.remove(m); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose() } items.length = 0 }
  function add(tex, tw, th, x, y) {
    const m = new Mesh(new PlaneGeometry(tw, th), new MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }))
    m.position.set(x, y, 0); scene.add(m); items.push(m); return m
  }
  function setStep(view, index, total, cw, ch) {
    clear()
    const step = makeTextCanvas('✓ ' + (index + 1) + ' / ' + total, 18, (view.theme && (view.theme.fg || view.theme.fgColor)) || '#000', '400', 120, dpr)
    add(step.tex, step.w, step.h, -w / 2 + 24 + step.w / 2, h / 2 - (view.top || 54) - step.h / 2)
    const title = makeTextCanvas(view.title, 38, (view.theme && (view.theme.fg || view.theme.fgColor)) || '#000', '700', w * 0.86, dpr)
    add(title.tex, title.w, title.h, 0, -(h * 0.06))
    const content = makeTextCanvas(view.content || ' ', 20, (view.theme && (view.theme.fg || view.theme.fgColor)) || '#000', '400', w * 0.82, dpr)
    add(content.tex, content.w, content.h, 0, -(h * 0.13))
    const bw = w * 0.78, bh = 68; button = { x: 0, y: -h * 0.5 + 132, w: bw, h: bh }
    const tex = makeRounded(view.confirmText || '我知道了', bw, bh, (view.theme && (view.theme.fg || view.theme.fgColor)) || '#000', (view.theme && view.theme.bg) || '#fff', dpr)
    add(tex, bw, bh, button.x, button.y)
    const tip = makeTextCanvas('确认信息后继续', 14, (view.theme && (view.theme.fg || view.theme.fgColor)) || '#000', '400', 200, dpr)
    add(tip.tex, tip.w, tip.h, 0, button.y - bh / 2 - 22)
    scene.children.forEach((m) => { m.material.opacity = opacity }); render()
  }
  function setOpacity(v) { opacity = v; scene.children.forEach((m) => { m.material.opacity = v }); render() }
  function hit(px, py) { const wx = px - w / 2, wy = h / 2 - py; return Math.abs(wx - button.x) <= button.w / 2 && Math.abs(wy - button.y) <= button.h / 2 }
  function render() { renderer.render(scene, cam) }
  function dispose() { clear(); renderer.dispose() }
  return { setStep, setOpacity, hit, render, dispose }
}
