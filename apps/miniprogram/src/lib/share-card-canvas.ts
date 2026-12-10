/**
 * ⭐⭐ **把 `ShareCardModel` 画成一张 640×1080 的图**（prd §7.11a）。
 *
 * 设计坐标就是**最终像素**（640×1080，dpr=1）：稿子是 320×541，这里按 2 倍落像素。
 * 边距 / 头像 / 字号 / 二维码全部用最终像素，不再从 750×1000 等比缩。
 *
 * ⚠️ 卡片**没有圆角**（用户 2026-12-09）：四角是方的，整张图填满。
 * ⚠️ 小程序码是**透明底 PNG**（服务端 is_hyaline=true）：这里不再画白色圆角底，
 *    QR 直接落在卡片 theme 背景色上。
 * ⚠️ 这个文件只画，不取数、不碰 wx：图片由调用方先加载好再传进来。
 */
import type { ShareCardModel, ShareCardToken } from './share-card'

export const SHARE_CARD_W = 640
export const SHARE_CARD_H = 1160
/** 导出倍率：设计坐标仍是 640×1080，实际输出 1280×2160（高分屏不糊） */
export const SHARE_CARD_SCALE = 2

/** 与 uno.config.mjs 的 success / warning 语义色一致（画布拿不到 token） */
const COLOR_SUCCESS = '#21B99B'
const COLOR_WHITE = '#FFFFFF'

/**
 * ⭐ 640×1080 的**最终像素**布局（用户 2026-12-09 给的稿 320×541 的 2 倍）。
 * 不再从 750×1000 等比缩 —— 那会得到 44 边距 / 52 头像 / 154 码，全对不上稿。
 */
const PAD = 56
const HEADER_TOP = 56
const AVATAR_SIZE = 64
const AVATAR_R = AVATAR_SIZE / 2
const NAME_FONT = 24
const SCORE_INT_FONT = 48
const SCORE_DEC_FONT = 24
const SENTENCE_FONT = 48
const TRANS_FONT = 24
const TRANS_LH = 34
const FOOTER_FONT = 24
const FOOTER_LH = 32
const QR_SIZE = 128
const ARROW_W = 40
const ARROW_H = 22
/** 英文文案区顶部 = 头像底部 + 48px */
const SENTENCE_TOP = HEADER_TOP + AVATAR_SIZE + 48
const FONT_FAMILY = '"Noto Sans", "PingFang SC", "Helvetica Neue", Arial, sans-serif'
/** 英文原文用衬线：稿子是 Noto Serif；设备没有时退到系统 serif（不要退成 sans） */
const SERIF_FONT_FAMILY = '"JupinSerif", "Noto Serif", Georgia, "Times New Roman", serif'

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
  drawImage(
    image: ShareCanvasImage,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void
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
    setFont(ctx, Math.round(r * 0.9), FONT_FAMILY, '600')
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(model.nickname || '句').slice(0, 1), cx, cy + 1)
  }
  ctx.restore()

  /** 稿子里头像外面有一圈白描边 */
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r - 1, 0, Math.PI * 2)
  ctx.strokeStyle = COLOR_WHITE
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.restore()
}

/**
 * ⭐ 分数旁的语音图标（用户 2026-12-09 给的 SVG，24×24 五根竖条）。
 *
 * 带语音 = 不透明度 100%；不带语音 = 50%（不是加斜杠，而是整套图标变淡）。
 * 颜色用 theme 文字色，不写死黑色。
 */
function drawVoiceIcon(ctx: ShareCanvasContext, model: ShareCardModel, right: number, cy: number): void {
  const size = 40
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
function drawArrow(
  ctx: ShareCanvasContext,
  model: ShareCardModel,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const sx = width / 22
  const sy = height / 12
  ctx.save()
  ctx.strokeStyle = model.fg
  ctx.lineWidth = 2
  /** 箭头比正文淡：50% 不透明度 */
  ctx.globalAlpha = 0.5
  ctx.beginPath()
  ctx.moveTo(x + 0.5 * sx, y)
  ctx.lineTo(x + 0.5 * sx, y + 8 * sy)
  ctx.lineTo(x + 21 * sx, y + 8 * sy)
  ctx.moveTo(x + 18 * sx, y + 11 * sy)
  ctx.lineTo(x + 21 * sx, y + 8 * sy)
  ctx.lineTo(x + 18 * sx, y + 5 * sy)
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
  setFont(ctx, 20, FONT_FAMILY)
  ctx.fillText('小程序码', x + size / 2, y + size / 2)
  ctx.restore()
}

/**
 * 句子封面铺满整张卡（cover-crop），透明度 15%。
 * 没有封面 / 尺寸未知时直接跳过。
 */
function drawCover(
  ctx: ShareCanvasContext,
  cover: ShareCanvasImage | null,
): void {
  if (!cover || cover.width <= 0 || cover.height <= 0) return
  const W = SHARE_CARD_W
  const H = SHARE_CARD_H

  /**
   * ⭐ 完整显示句子封面（contain），不再 cover-crop。
   *    ⚠️ 浏览页是 360rpx 横图，卡片是 640×1160 竖图；同一张 1280×853 的横图
   *       若做 cover-crop，只剩中间一条，会和浏览页看起来像两张图。
   *    这里按 contain 缩放，整张图居中，四周留底色。
   *    渐变仍作用在图片自身：顶 0% → 中间 15% → 底 0%。
   */
  const fit = Math.min(W / cover.width, H / cover.height)
  const dw = cover.width * fit
  const dh = cover.height * fit
  const dx = (W - dw) / 2
  const dy = (H - dh) / 2

  const STRIPS = 120
  ctx.save()
  for (let i = 0; i < STRIPS; i++) {
    const t = (i + 0.5) / STRIPS
    const alpha = 0.15 * (1 - Math.abs(t * 2 - 1))
    if (alpha <= 0) continue
    const srcY = (i * cover.height) / STRIPS
    const srcH = cover.height / STRIPS
    const outY = dy + (i * dh) / STRIPS
    const outH = dh / STRIPS
    ctx.globalAlpha = alpha
    // 多画 0.5px 防止切片之间出现细缝
    ctx.drawImage(cover, 0, srcY, cover.width, srcH, dx, outY, dw, outH + 0.5)
  }
  ctx.restore()
}




/**
 * 画一张分享卡（640×1160，无圆角）。
 * @param images 已加载好的头像 / 小程序码 / 句子封面（null = 画占位 / 不叠加）
 */
export function drawShareCard(
  ctx: ShareCanvasContext,
  model: ShareCardModel,
  images: { avatar: ShareCanvasImage | null; qr: ShareCanvasImage | null; cover: ShareCanvasImage | null },
): void {
  const W = SHARE_CARD_W
  const H = SHARE_CARD_H

  ctx.globalAlpha = 1
  ctx.clearRect(0, 0, W, H)

  // ── 卡面：固定 #F1F1F1；句子封面以 15% 透明度铺底 ──
  ctx.fillStyle = model.bg
  ctx.fillRect(0, 0, W, H)
  drawCover(ctx, images.cover)

  // ── 头部：头像 / 昵称 / 分数 / 声波（全部按 640×1080 的最终像素）──
  const avatarCx = PAD + AVATAR_R
  const avatarCy = HEADER_TOP + AVATAR_R
  drawAvatar(ctx, model, images.avatar, avatarCx, avatarCy, AVATAR_R)

  /** 右侧：声波图标 → 分数；分数右边界留 24 给图标间隙 */
  const voiceRight = W - PAD
  const scoreRight = voiceRight - 40 - 24
  drawVoiceIcon(ctx, model, voiceRight, avatarCy)

  const nameX = PAD + AVATAR_SIZE + 16
  const nameMax = scoreRight - nameX - 80
  let name = model.nickname
  setFont(ctx, NAME_FONT, FONT_FAMILY, '500')
  while (name.length > 1 && ctx.measureText(name).width > nameMax) name = name.slice(0, -1)
  if (name !== model.nickname) name = name.slice(0, -1) + '…'
  ctx.fillStyle = model.fg
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.globalAlpha = 0.5
  ctx.fillText(name, nameX, avatarCy + 8)
  ctx.globalAlpha = 1

  /** 分数：整数 40 / 小数 34，共用基线，整体右对齐 */
  const scoreText = String(model.scoreText ?? '').trim()
  const dot = scoreText.indexOf('.')
  const scoreInt = dot >= 0 ? scoreText.slice(0, dot) : scoreText
  const scoreDec = dot >= 0 ? scoreText.slice(dot) : ''
  if (scoreInt) {
    ctx.fillStyle = model.scoreColor || model.fg
    setFont(ctx, SCORE_INT_FONT, FONT_FAMILY, '600')
    const intW = ctx.measureText(scoreInt).width
    setFont(ctx, SCORE_DEC_FONT, FONT_FAMILY, '600')
    const decW = ctx.measureText(scoreDec).width
    const startX = scoreRight - intW - decW
    /**
     * ⭐ 小数像上标：整数 48 / 小数 24，两者**顶边对齐**。
     *    ⚠️ 不用共享 baseline —— 小字号共享 baseline 会变成下标感，不是上标。
     */
    const scoreTop = avatarCy - SCORE_INT_FONT / 2
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    setFont(ctx, SCORE_INT_FONT, FONT_FAMILY, '600')
    ctx.fillText(scoreInt, startX, scoreTop)
    if (scoreDec) {
      setFont(ctx, SCORE_DEC_FONT, FONT_FAMILY, '600')
      ctx.fillText(scoreDec, startX + intW, scoreTop)
    }
  }

  // ── 原文：48px JupinSerif，折行；超长句才逐级降字号，逐词按分值色上色 ──
  const sentenceTop = SENTENCE_TOP
  const sentenceMaxW = W - PAD * 2
  let sentenceSize = SENTENCE_FONT
  let sentenceLh = Math.round(sentenceSize * 1.3)
  let lines: { token: ShareCardToken; width: number }[][] = []
  /** 给译文 / 底部留空间：原文最低不越过 760 */
  const sentenceLimit = H - 320
  for (const size of [48, 46, 44, 42, 40, 38, 36, 34, 32, 30, 28]) {
    setFont(ctx, size, SERIF_FONT_FAMILY)
    const next = wrapTokens(ctx, model.tokens, sentenceMaxW)
    const lh = Math.round(size * 1.3)
    sentenceSize = size
    sentenceLh = lh
    lines = next
    if (sentenceTop + next.length * lh <= sentenceLimit) break
  }
  setFont(ctx, sentenceSize, SERIF_FONT_FAMILY)
  const space = ctx.measureText(' ').width
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillStyle = model.fg
  let lineY = sentenceTop
  for (const line of lines) {
    let x = PAD
    for (const item of line) {
      ctx.fillStyle = item.token.color || model.fg
      ctx.fillText(item.token.text, x, lineY)
      x += item.width + space
    }
    lineY += sentenceLh
  }

  // ── 译文：24px，透明度 50%，最多到二维码上方 16 ──
  const qrX = W - PAD - QR_SIZE
  const qrY = H - PAD - QR_SIZE
  let transTop = lineY + 20
  if (model.translation && transTop < qrY - 16) {
    setFont(ctx, TRANS_FONT, FONT_FAMILY)
    const maxLines = Math.max(1, Math.floor((qrY - 16 - transTop) / TRANS_LH))
    const transLines = clampLines(wrapChars(ctx, model.translation, sentenceMaxW), maxLines)
    ctx.fillStyle = model.fg
    ctx.globalAlpha = 0.5
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    for (const line of transLines) {
      ctx.fillText(line, PAD, transTop)
      transTop += TRANS_LH
    }
    ctx.globalAlpha = 1
  }

  // ── 底部文案 + 透明底小程序码 + 箭头 ──
  drawQr(ctx, model, images.qr, qrX, qrY, QR_SIZE)

  /**
   * ⭐ 底部左侧（两行文案 + 箭头）整体与右侧二维码**横向中线对齐**。
   *    以二维码中心为轴：左侧整组高度 = 2 行文案 + 12 间隙 + 箭头 22，
   *    上下各留一半，不再各自卡底边 56 —— 中线对齐优先。
   */
  const qrCenterY = qrY + QR_SIZE / 2
  const leftGroupH = FOOTER_LH * 2 + 16 + ARROW_H
  const leftGroupTop = qrCenterY - leftGroupH / 2
  const footer1Y = leftGroupTop
  const footer2Y = footer1Y + FOOTER_LH
  const arrowY = footer2Y + FOOTER_LH + 16
  setFont(ctx, FOOTER_FONT, FONT_FAMILY)
  ctx.fillStyle = model.fg
  /** 底部文案 50% 透明度 */
  ctx.globalAlpha = 0.5
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const footer = Array.isArray(model.footer) ? model.footer : []
  ctx.fillText(footer[0] ?? '', PAD, footer1Y)
  ctx.fillText(footer[1] ?? '', PAD, footer2Y)
  ctx.globalAlpha = 1

  drawArrow(ctx, model, PAD, arrowY, ARROW_W, ARROW_H)

}
