/**
 * ⭐⭐ **把 `ShareCardModel` 画成一张 640×1080 的图**（prd §7.11a）。
 *
 * 设计坐标就是**最终像素**（640×1080，dpr=1）：导出就是 640×1080，
 * 比 320×540 高一倍，系统分享面板里不会糊。
 *
 * ⚠️ 卡片**没有圆角**（用户 2026-12-09）：四角是方的，整张图填满。
 * ⚠️ 小程序码是**透明底 PNG**（服务端 is_hyaline=true）：这里不再画白色圆角底，
 *    QR 直接落在卡片 theme 背景色上。
 * ⚠️ 这个文件只画，不取数、不碰 wx：图片由调用方先加载好再传进来。
 */
import type { ShareCardModel, ShareCardToken } from './share-card'

export const SHARE_CARD_W = 640
export const SHARE_CARD_H = 1080

/** 与 uno.config.mjs 的 success / warning 语义色一致（画布拿不到 token） */
const COLOR_SUCCESS = '#21B99B'
const COLOR_WHITE = '#FFFFFF'

/** 从 750×1000 的旧稿缩到 640×1080：横向 / 纵向各自等比，字号跟横向 */
const SX = SHARE_CARD_W / 750
const SY = SHARE_CARD_H / 1000
const px = (v: number): number => Math.round(v * SX)
const py = (v: number): number => Math.round(v * SY)

export interface ShareCanvasImage {
  width: number
  height: number
  src: string
  onload: (() => void) | null
  onerror: (() => void) | null
}

export interface ShareCanvasGradient {
  addColorStop(offset: number, color: string): void
}

export interface ShareCanvasContext {
  font: string
  fillStyle: string | ShareCanvasGradient
  strokeStyle: string
  lineWidth: number
  lineCap: string
  textAlign: string
  textBaseline: string
  globalAlpha: number
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void
  clearRect(x: number, y: number, w: number, h: number): void
  fillRect(x: number, y: number, w: number, h: number): void
  strokeRect(x: number, y: number, w: number, h: number): void
  beginPath(): void
  closePath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  arc(x: number, y: number, r: number, start: number, end: number): void
  clip(): void
  fill(): void
  stroke(): void
  save(): void
  restore(): void
  fillText(text: string, x: number, y: number): void
  measureText(text: string): { width: number }
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): ShareCanvasGradient
  drawImage(image: ShareCanvasImage, dx: number, dy: number, dw?: number, dh?: number): void
}

export interface ShareCanvasNode {
  width: number
  height: number
  getContext(type: '2d'): ShareCanvasContext
  createImage(): ShareCanvasImage
}

/** canvas 图片加载（网络 / 本地文件都走它）；失败 / 超时 ⇒ null，卡片退占位 */
export function loadShareCanvasImage(
  canvas: ShareCanvasNode,
  src: string,
  timeoutMs = 8000,
): Promise<ShareCanvasImage | null> {
  const url = String(src ?? '').trim()
  if (!url) return Promise.resolve(null)
  return new Promise((resolve) => {
    let done = false
    const finish = (img: ShareCanvasImage | null): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(img)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    let img: ShareCanvasImage
    try {
      img = canvas.createImage()
    } catch {
      finish(null)
      return
    }
    img.onload = () => finish(img)
    img.onerror = () => finish(null)
    img.src = url
  })
}

function setFont(ctx: ShareCanvasContext, size: number, family: string, weight = ''): void {
  ctx.font = (weight ? weight + ' ' : '') + Math.round(size) + 'px ' + family
}

/** 逐词折行：返回每一行的 token（宽度已按当前 font 量过） */
function wrapTokens(
  ctx: ShareCanvasContext,
  tokens: ShareCardToken[],
  maxWidth: number,
): { token: ShareCardToken; width: number }[][] {
  const space = ctx.measureText(' ').width
  const lines: { token: ShareCardToken; width: number }[][] = []
  let line: { token: ShareCardToken; width: number }[] = []
  let width = 0
  for (const token of tokens) {
    const w = ctx.measureText(token.text).width
    const next = line.length === 0 ? w : width + space + w
    if (line.length > 0 && next > maxWidth) {
      lines.push(line)
      line = []
      width = 0
    }
    width = line.length === 0 ? w : width + space + w
    line.push({ token, width: w })
  }
  if (line.length > 0) lines.push(line)
  return lines
}

/** 中文 / 混合文本按字符折行（英文单词被拆开是可接受的：译文以中文为主） */
function wrapChars(ctx: ShareCanvasContext, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const ch of Array.from(text)) {
    if (ch === '\n') {
      lines.push(line)
      line = ''
      continue
    }
    const next = line + ch
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line)
      line = ch
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}

function clampLines(lines: string[], max: number): string[] {
  if (lines.length <= max) return lines
  const out = lines.slice(0, max)
  const last = out[max - 1] ?? ''
  out[max - 1] = last.length > 0 ? last.slice(0, -1) + '…' : '…'
  return out
}

function drawAvatar(
  ctx: ShareCanvasContext,
  model: ShareCardModel,
  avatar: ShareCanvasImage | null,
  cx: number,
  cy: number,
  r: number,
): void {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.closePath()
  ctx.clip()
  if (avatar) {
    ctx.drawImage(avatar, cx - r, cy - r, r * 2, r * 2)
  } else {
    ctx.fillStyle = COLOR_SUCCESS
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
    ctx.fillStyle = COLOR_WHITE
    setFont(ctx, Math.round(r * 0.9), 'sans-serif', '600')
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(model.nickname || '句').slice(0, 1), cx, cy + 1)
  }
  ctx.restore()
}

/**
 * ⭐ 分数旁的语音图标（用户 2026-12-09 给的 SVG，24×24 五根竖条）。
 *
 * 带语音 = 不透明度 100%；不带语音 = 50%（不是加斜杠，而是整套图标变淡）。
 * 颜色用 theme 文字色，不写死黑色。
 */
function drawVoiceIcon(ctx: ShareCanvasContext, model: ShareCardModel, right: number, cy: number): void {
  const size = px(40)
  const u = size / 24
  const x = right - size
  const y = cy - size / 2
  ctx.save()
  ctx.fillStyle = model.fg
  ctx.globalAlpha = model.voiceOpen ? 1 : 0.5
  /** 5 根竖条：中间最高，向两侧递减（与给定 SVG 的 path 一一对应） */
  ctx.fillRect(x + 11 * u, y + 2 * u, 2 * u, 20 * u)
  ctx.fillRect(x + 7 * u, y + 5 * u, 2 * u, 14 * u)
  ctx.fillRect(x + 15 * u, y + 6 * u, 2 * u, 12 * u)
  ctx.fillRect(x + 3 * u, y + 9 * u, 2 * u, 6 * u)
  ctx.fillRect(x + 19 * u, y + 9 * u, 2 * u, 6 * u)
  ctx.restore()
}

/**
 * 底部文案下方的那条箭头（用户 2026-12-09 给的 SVG，22×12）。
 * 画成描边路径，颜色跟 theme 文字色，不引入图片资源。
 */
function drawArrow(ctx: ShareCanvasContext, model: ShareCardModel, x: number, y: number, width: number): void {
  const s = width / 22
  ctx.save()
  ctx.strokeStyle = model.fg
  ctx.lineWidth = Math.max(1.5, 2 * s)
  ctx.globalAlpha = 0.8
  ctx.beginPath()
  ctx.moveTo(x + 0.5 * s, y)
  ctx.lineTo(x + 0.5 * s, y + 8 * s)
  ctx.lineTo(x + 21 * s, y + 8 * s)
  ctx.moveTo(x + 18 * s, y + 11 * s)
  ctx.lineTo(x + 21 * s, y + 8 * s)
  ctx.lineTo(x + 18 * s, y + 5 * s)
  ctx.stroke()
  ctx.restore()
}

function drawQr(
  ctx: ShareCanvasContext,
  model: ShareCardModel,
  qr: ShareCanvasImage | null,
  x: number,
  y: number,
  size: number,
): void {
  /**
   * ⚠️ 小程序码是**透明底 PNG**（服务端 is_hyaline=true）：
   *    这里**不再画白色圆角底**，QR 直接落在卡片 theme 背景色上。
   *    画布本身没有圆角，整张图四角是方的。
   */
  if (qr) {
    ctx.drawImage(qr, x, y, size, size)
    return
  }
  ctx.save()
  ctx.strokeStyle = model.fg
  ctx.lineWidth = 1
  ctx.globalAlpha = 0.28
  ctx.strokeRect(x, y, size, size)
  ctx.globalAlpha = 0.55
  ctx.fillStyle = model.fg
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  setFont(ctx, px(20), 'sans-serif')
  ctx.fillText('小程序码', x + size / 2, y + size / 2)
  ctx.restore()
}

/**
 * 画一张分享卡（640×1080，无圆角）。
 * @param images 已加载好的头像 / 小程序码（null = 画占位）
 */
export function drawShareCard(
  ctx: ShareCanvasContext,
  model: ShareCardModel,
  images: { avatar: ShareCanvasImage | null; qr: ShareCanvasImage | null },
): void {
  const W = SHARE_CARD_W
  const H = SHARE_CARD_H
  const PAD = px(52)

  ctx.globalAlpha = 1
  ctx.clearRect(0, 0, W, H)

  // ── 卡面：**theme 背景纯色**（用户 2026-12-09：去掉白色渐变）；整张方图，没有圆角 ──
  ctx.fillStyle = model.bg
  ctx.fillRect(0, 0, W, H)

  // ── 头部：头像 / 昵称 / 分数 / 声波 ──
  const avatarR = px(30)
  const avatarCx = PAD + avatarR
  const avatarCy = py(58) + avatarR
  drawAvatar(ctx, model, images.avatar, avatarCx, avatarCy, avatarR)

  const nameX = avatarCx + avatarR + px(18)
  const nameMax = px(330)
  let name = model.nickname
  setFont(ctx, px(27), 'sans-serif', '500')
  while (name.length > 1 && ctx.measureText(name).width > nameMax) name = name.slice(0, -1)
  if (name !== model.nickname) name = name.slice(0, -1) + '…'
  ctx.fillStyle = model.fg
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.globalAlpha = 0.82
  ctx.fillText(name, nameX, avatarCy + 1)
  ctx.globalAlpha = 1

  setFont(ctx, px(44), 'sans-serif', '500')
  ctx.fillStyle = model.fg
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  ctx.fillText(model.scoreText, W - PAD - px(66), avatarCy + 1)
  drawVoiceIcon(ctx, model, W - PAD, avatarCy)

  // ── 原文：逐词上色，字号自适应（长句不压到译文）──
  const sentenceTop = py(172)
  const sentenceMaxW = W - PAD * 2
  let sentenceSize = px(46)
  let lines: { token: ShareCardToken; width: number }[][] = []
  const fitBottom = py(540)
  for (const size of [px(46), px(46) - 1, px(46) - 2, px(46) - 3, px(46) - 4]) {
    const s = Math.max(14, size)
    setFont(ctx, s, 'serif')
    lines = wrapTokens(ctx, model.tokens, sentenceMaxW)
    const lh = Math.round(s * 1.34)
    if (sentenceTop + lines.length * lh <= fitBottom) {
      sentenceSize = s
      break
    }
    sentenceSize = s
  }
  const sentenceLh = Math.round(sentenceSize * 1.34)
  setFont(ctx, sentenceSize, 'serif')
  const space = ctx.measureText(' ').width
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  let lineY = sentenceTop
  /** ⭐ 用户 2026-12-09：分享图里**不做逐词高亮**，全部用 theme 文字色 */
  ctx.fillStyle = model.fg
  for (const line of lines) {
    let x = PAD
    for (const item of line) {
      ctx.fillText(item.token.text, x, lineY)
      x += item.width + space
    }
    lineY += sentenceLh
  }

  // ── 译文 ──
  let transTop = lineY + py(18)
  if (model.translation) {
    setFont(ctx, px(26), 'sans-serif')
    const transLh = Math.max(12, Math.round(px(26) * 1.5))
    const maxLines = Math.max(1, Math.floor((py(790) - transTop) / transLh))
    const transLines = clampLines(wrapChars(ctx, model.translation, sentenceMaxW), maxLines)
    ctx.fillStyle = model.fg
    ctx.globalAlpha = 0.58
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    for (const line of transLines) {
      ctx.fillText(line, PAD, transTop)
      transTop += transLh
    }
    ctx.globalAlpha = 1
  }

  // ── 底部文案 + 透明底小程序码 ──
  const qrSize = px(180)
  const qrX = W - PAD - qrSize
  const qrY = H - py(32) - qrSize
  drawQr(ctx, model, images.qr, qrX, qrY, qrSize)

  setFont(ctx, px(24), 'sans-serif')
  ctx.fillStyle = model.fg
  ctx.globalAlpha = 0.68
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const footer = Array.isArray(model.footer) ? model.footer : []
  ctx.fillText(footer[0] ?? '', PAD, H - py(40) - py(80))
  ctx.fillText(footer[1] ?? '', PAD, H - py(40) - py(44))
  ctx.globalAlpha = 1

  /** ⭐ 底部文案下方另起一行：箭头（22×12 的 SVG 路径） */
  const arrowW = px(44)
  const arrowH = Math.round((arrowW * 12) / 22)
  drawArrow(ctx, model, PAD, H - arrowH - py(32), arrowW)
}
