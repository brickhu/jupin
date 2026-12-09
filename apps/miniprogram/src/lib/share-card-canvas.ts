/**
 * ⭐⭐ **把 `ShareCardModel` 画成一张图**（prd §7.11a）。
 *
 * 设计坐标固定 750×1000（调用方按 dpr 放大 backing store，再 `scale(dpr)`），
 * 这样预览与导出是同一份画法 —— 不会出现"预览好看、保存出来错位"。
 *
 * ⚠️ canvas **读不到 CSS 变量**：卡片底色 / 文字色从模型里拿**字面量**
 *    （来源是句子的 theme），高亮色用与结果页一致的语义色（绿 / 橙）。
 * ⚠️ 这个文件只画，不取数、不碰 wx：图片由调用方先加载好再传进来。
 */
import type { ShareCardModel, ShareCardToken } from './share-card'

export const SHARE_CARD_W = 750
export const SHARE_CARD_H = 1000

/** 与 uno.config.mjs 的 success / warning 语义色一致（画布拿不到 token） */
const COLOR_SUCCESS = '#21B99B'
const COLOR_WARNING = '#F59E0B'
const COLOR_WHITE = '#FFFFFF'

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
  beginPath(): void
  closePath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void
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

function roundRect(
  ctx: ShareCanvasContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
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

function drawSoundBars(ctx: ShareCanvasContext, model: ShareCardModel, right: number, cy: number): void {
  const heights = [10, 22, 15, 28]
  const gap = 9
  const width = heights.length * gap
  ctx.save()
  ctx.strokeStyle = model.fg
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  /** ⭐ 默认不公开语音 ⇒ 声波画成静音态（淡 + 一道斜杠），不是"假装有声音" */
  ctx.globalAlpha = model.voiceOpen ? 0.82 : 0.24
  let x = right - width
  for (const h of heights) {
    ctx.beginPath()
    ctx.moveTo(x, cy - h / 2)
    ctx.lineTo(x, cy + h / 2)
    ctx.stroke()
    x += gap
  }
  if (!model.voiceOpen) {
    ctx.globalAlpha = 0.45
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(right - width - 3, cy - 18)
    ctx.lineTo(right + 3, cy + 18)
    ctx.stroke()
  }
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
  /** 白色底：小程序码本身可能是透明底，透明会让卡片渐变透上来、扫不出来 */
  ctx.save()
  ctx.fillStyle = COLOR_WHITE
  roundRect(ctx, x - 8, y - 8, size + 16, size + 16, 14)
  ctx.fill()
  ctx.restore()

  if (qr) {
    ctx.drawImage(qr, x, y, size, size)
    return
  }
  ctx.save()
  ctx.strokeStyle = model.fg
  ctx.lineWidth = 2
  ctx.globalAlpha = 0.28
  roundRect(ctx, x, y, size, size, 10)
  ctx.stroke()
  ctx.globalAlpha = 0.55
  ctx.fillStyle = model.fg
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  setFont(ctx, 20, 'sans-serif')
  ctx.fillText('小程序码', x + size / 2, y + size / 2)
  ctx.restore()
}

/**
 * 画一张分享卡。
 * @param images 已加载好的头像 / 小程序码（null = 画占位）
 */
export function drawShareCard(
  ctx: ShareCanvasContext,
  model: ShareCardModel,
  images: { avatar: ShareCanvasImage | null; qr: ShareCanvasImage | null },
): void {
  const W = SHARE_CARD_W
  const H = SHARE_CARD_H
  const PAD = 52
  const bodyW = W - PAD * 2

  ctx.globalAlpha = 1
  ctx.clearRect(0, 0, W, H)
  /** 导出图带白底：圆角之外是白色，进朋友圈 / 聊天窗不会露出透明角 */
  ctx.fillStyle = COLOR_WHITE
  ctx.fillRect(0, 0, W, H)

  // ── 卡面：theme 背景色 → 白色（prd §7.11a）──
  ctx.save()
  roundRect(ctx, 0, 0, W, H, 30)
  ctx.clip()
  const grad = ctx.createLinearGradient(0, 0, 0, H)
  grad.addColorStop(0, model.bg)
  grad.addColorStop(0.58, COLOR_WHITE)
  grad.addColorStop(1, COLOR_WHITE)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)
  ctx.restore()

  ctx.save()
  ctx.strokeStyle = 'rgba(19,19,17,0.08)'
  ctx.lineWidth = 1
  roundRect(ctx, 0.5, 0.5, W - 1, H - 1, 30)
  ctx.stroke()
  ctx.restore()

  // ── 头部：头像 / 昵称 / 分数 / 声波 ──
  const avatarR = 30
  const avatarCx = PAD + avatarR
  const avatarCy = 58 + avatarR
  drawAvatar(ctx, model, images.avatar, avatarCx, avatarCy, avatarR)

  const nameX = avatarCx + avatarR + 18
  const nameMax = 330
  let name = model.nickname
  setFont(ctx, 27, 'sans-serif', '500')
  while (name.length > 1 && ctx.measureText(name).width > nameMax) name = name.slice(0, -1)
  if (name !== model.nickname) name = name.slice(0, -1) + '…'
  ctx.fillStyle = model.fg
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.globalAlpha = 0.82
  ctx.fillText(name, nameX, avatarCy + 1)
  ctx.globalAlpha = 1

  setFont(ctx, 44, 'sans-serif', '500')
  ctx.fillStyle = model.fg
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  ctx.fillText(model.scoreText, W - PAD - 48, avatarCy + 1)
  drawSoundBars(ctx, model, W - PAD, avatarCy)

  // ── 原文：逐词上色，字号自适应（长句不压到译文）──
  const sentenceTop = 172
  const sentenceMaxW = bodyW
  let sentenceSize = 46
  let lines: { token: ShareCardToken; width: number }[][] = []
  for (const size of [46, 44, 42, 40, 38, 36]) {
    setFont(ctx, size, 'serif')
    lines = wrapTokens(ctx, model.tokens, sentenceMaxW)
    const lh = Math.round(size * 1.34)
    if (sentenceTop + lines.length * lh <= 540) {
      sentenceSize = size
      break
    }
    sentenceSize = size
  }
  const sentenceLh = Math.round(sentenceSize * 1.34)
  setFont(ctx, sentenceSize, 'serif')
  const space = ctx.measureText(' ').width
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  let lineY = sentenceTop
  for (const line of lines) {
    let x = PAD
    for (const item of line) {
      ctx.fillStyle =
        item.token.level === 'good'
          ? COLOR_SUCCESS
          : item.token.level === 'warn'
            ? COLOR_WARNING
            : model.fg
      ctx.fillText(item.token.text, x, lineY)
      x += item.width + space
    }
    lineY += sentenceLh
  }

  // ── 译文 ──
  let transTop = lineY + 18
  if (model.translation) {
    setFont(ctx, 26, 'sans-serif')
    const maxLines = Math.max(1, Math.floor((790 - transTop) / 38))
    const transLines = clampLines(wrapChars(ctx, model.translation, bodyW), maxLines)
    ctx.fillStyle = model.fg
    ctx.globalAlpha = 0.58
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    for (const line of transLines) {
      ctx.fillText(line, PAD, transTop)
      transTop += 38
    }
    ctx.globalAlpha = 1
  }

  // ── 底部文案 + 小程序码 ──
  const qrSize = 180
  const qrX = W - PAD - qrSize
  const qrY = H - 32 - qrSize
  drawQr(ctx, model, images.qr, qrX, qrY, qrSize)

  setFont(ctx, 24, 'sans-serif')
  ctx.fillStyle = model.fg
  ctx.globalAlpha = 0.68
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const footer = Array.isArray(model.footer) ? model.footer : []
  ctx.fillText(footer[0] ?? '', PAD, H - 40 - 80)
  ctx.fillText(footer[1] ?? '', PAD, H - 40 - 44)
  ctx.globalAlpha = 1
}
