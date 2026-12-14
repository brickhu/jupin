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
import type { QuoteCardModel } from './share-quote'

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
const NAME_FONT = 20
const SCORE_COLOR = '#000000'
const SCORE_WEIGHT = '500'
const DIVIDER_COLOR = '#D9D9D9'
const DIVIDER_W = 2
const SCORE_INT_FONT = 100
const SCORE_DEC_FONT = 40
const SENTENCE_FONT = 48
const TRANS_FONT = 24
const TRANS_LH = 34
const FOOTER_FONT = 20
const FOOTER_LH = 28
const QR_SIZE = 128
const UNDERLINE_DOT_R = 1.5
const UNDERLINE_DOT_GAP = 6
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

function drawQr(
  ctx: ShareCanvasContext,
  fg: string,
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
  ctx.strokeStyle = fg
  ctx.lineWidth = 1
  ctx.globalAlpha = 0.28
  ctx.strokeRect(x, y, size, size)
  ctx.globalAlpha = 0.55
  ctx.fillStyle = fg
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
   * ⭐ 封面按 cover-crop 铺满整张卡：
   *    先让图片高度 = 1160，宽度按比例放大，再水平居中裁出 640。
   *    ⚠️ 不是 contain：浏览页看到的是横图，但战绩卡要的是同一张图的**中间构图**，
   *       四周不留底色。
   *
   * 透明渐变仍只作用在图片自身：顶 0% → 中间 15% → 底 0%。
   */
  const scale = Math.max(W / cover.width, H / cover.height)
  const sw = W / scale
  const sh = H / scale
  const sx = (cover.width - sw) / 2
  const sy = (cover.height - sh) / 2

  const STRIPS = 120
  ctx.save()
  for (let i = 0; i < STRIPS; i++) {
    const t = (i + 0.5) / STRIPS
    const alpha = 0.15 * (1 - Math.abs(t * 2 - 1))
    if (alpha <= 0) continue
    const srcY = sy + (i * sh) / STRIPS
    const srcH = sh / STRIPS
    const outY = (i * H) / STRIPS
    const outH = H / STRIPS
    ctx.globalAlpha = alpha
    // 多画 0.5px 防止切片之间出现细缝
    ctx.drawImage(cover, sx, srcY, sw, srcH, 0, outY, W, outH + 0.5)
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

  // ── 头部：头像 / 名字 / 声波（全部按 640×1080 的最终像素）──
  const avatarCx = PAD + AVATAR_R
  const avatarCy = HEADER_TOP + AVATAR_R
  drawAvatar(ctx, model, images.avatar, avatarCx, avatarCy, AVATAR_R)

  const voiceRight = W - PAD
  drawVoiceIcon(ctx, model, voiceRight, avatarCy)

  const nameX = PAD + AVATAR_SIZE + 16
  const nameMax = voiceRight - 40 - nameX - 16
  /** 头像旁：用户名 + 的听读挑战（用户 2026-12-14 重新加回用户名，20px） */
  const nameBase = String(model.nickname || '句拼用户').trim() + '的听读挑战'
  let name = nameBase
  setFont(ctx, NAME_FONT, FONT_FAMILY, '500')
  while (name.length > 1 && ctx.measureText(name).width > nameMax) name = name.slice(0, -1)
  if (name !== nameBase) name = name.slice(0, -1) + '…'
  ctx.fillStyle = model.fg
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.globalAlpha = 0.5
  ctx.fillText(name, nameX, avatarCy + 8)
  ctx.globalAlpha = 1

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
      /** 正文统一用卡片 fg；分值色只画在下划线上（用户 2026-12-13 定的「带颜色的下划线」） */
      ctx.fillStyle = model.fg
      ctx.fillText(item.token.text, x, lineY)
      if (item.token.underline) {
        /** 点状下划线：每个词下面一排小圆点（用户 2026-12-13：下划线用 dot） */
        ctx.fillStyle = item.token.color
        const dotY = lineY + sentenceSize - 4
        for (let dx = UNDERLINE_DOT_R; dx < item.width - UNDERLINE_DOT_R; dx += UNDERLINE_DOT_GAP) {
          ctx.beginPath()
          ctx.arc(x + dx, dotY, UNDERLINE_DOT_R, 0, Math.PI * 2)
          ctx.fill()
        }
      }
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
  drawQr(ctx, model.fg, images.qr, qrX, qrY, QR_SIZE)

  /**
   * ⭐ 底部一行：大分数 + 灰色竖线 + 三行文案，与右侧二维码**横向中线对齐**。
   *    用户 2026-12-14：分数从头部移到底部，JupinSerif 加粗纯黑（整数 100 / 小数 40）。
   */
  const qrCenterY = qrY + QR_SIZE / 2
  const footerLines = 3
  const footerH = FOOTER_LH * footerLines
  const footerTop = qrCenterY - footerH / 2

  /** 分数：整数 100 / 小数 40，顶边对齐；纯黑、JupinSerif 加粗 */
  const scoreText = String(model.scoreText ?? '').trim()
  const dot = scoreText.indexOf('.')
  const scoreInt = dot >= 0 ? scoreText.slice(0, dot) : scoreText
  const scoreDec = dot >= 0 ? scoreText.slice(dot) : ''
  const scoreTop = qrCenterY - SCORE_INT_FONT / 2
  let scoreW = 0
  let intW = 0
  ctx.fillStyle = SCORE_COLOR
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  if (scoreInt) {
    setFont(ctx, SCORE_INT_FONT, SERIF_FONT_FAMILY, SCORE_WEIGHT)
    intW = ctx.measureText(scoreInt).width
    scoreW += intW
    ctx.fillText(scoreInt, PAD, scoreTop)
  }
  if (scoreDec) {
    setFont(ctx, SCORE_DEC_FONT, SERIF_FONT_FAMILY, SCORE_WEIGHT)
    scoreW += ctx.measureText(scoreDec).width
    ctx.fillText(scoreDec, PAD + intW, scoreTop)
  }

  /** 分数与文案之间的灰色竖线 */
  const dividerX = PAD + scoreW + 32
  ctx.fillStyle = DIVIDER_COLOR
  ctx.fillRect(dividerX, footerTop, DIVIDER_W, footerH)

  setFont(ctx, FOOTER_FONT, FONT_FAMILY)
  ctx.fillStyle = model.fg
  /** 底部文案 50% 透明度 */
  ctx.globalAlpha = 0.5
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const footer = Array.isArray(model.footer) ? model.footer : []
  const footerX = dividerX + DIVIDER_W + 24
  for (let i = 0; i < footerLines; i++) {
    const line = footer[i]
    if (!line) continue
    ctx.fillText(line, footerX, footerTop + i * FOOTER_LH)
  }
  ctx.globalAlpha = 1

}

/**
 * ⭐⭐ **金句卡**（prd §7.11b）—— 与战绩卡**同一套几何**（640×1160、边距 / 字号 / 码位），
 * 去掉用户信息（头像 / 昵称 / 声波）与分数，也**不画逐词点状下划线**：
 * 那是"评分"的视觉语言，金句卡没有分。
 *
 * 版面：顶部**分享时间**（左）+ 麦克风图标（右）→ 原文 → 译文 →
 *       底部三行文案 + 右下小程序码。
 */
export function drawQuoteCard(
  ctx: ShareCanvasContext,
  model: QuoteCardModel,
  images: { qr: ShareCanvasImage | null; cover: ShareCanvasImage | null; mic: ShareCanvasImage | null },
): void {
  const W = SHARE_CARD_W
  const H = SHARE_CARD_H

  ctx.globalAlpha = 1
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = model.bg
  ctx.fillRect(0, 0, W, H)
  drawCover(ctx, images.cover)

  /**
   * 顶部：左 = 分享时间（`N年N月N日 NN:NN`），右 = 麦克风图标。
   * 都是 50% 的弱信息，不抢正文。
   */
  setFont(ctx, FOOTER_FONT, FONT_FAMILY)
  ctx.fillStyle = model.fg
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.globalAlpha = 0.5
  ctx.fillText(model.timeText, PAD, PAD)
  if (images.mic) {
    /** 图标与时间那行**视觉居中**：36 的图标盒子中心 = 文字行中心（PAD + 10） */
    const MIC_SIZE = 36
    ctx.drawImage(images.mic, W - PAD - MIC_SIZE, PAD + 10 - MIC_SIZE / 2, MIC_SIZE, MIC_SIZE)
  }
  ctx.globalAlpha = 1

  /**
   * 原文：JupinSerif，折行；超长句逐级降字号（与战绩卡同一条规则）。
   * 正文最低不越过 H-360（给译文 / 底部留空间）。
   */
  const sentenceTop = PAD + 112
  const maxW = W - PAD * 2
  const tokens: ShareCardToken[] = model.text
    .split(/\s+/)
    .filter(Boolean)
    .map((text) => ({ text, color: model.fg }))
  let size = SENTENCE_FONT
  let lh = Math.round(size * 1.3)
  let lines: { token: ShareCardToken; width: number }[][] = []
  const limit = H - 360
  for (const s of [48, 46, 44, 42, 40, 38, 36, 34, 32, 30, 28]) {
    setFont(ctx, s, SERIF_FONT_FAMILY)
    const next = wrapTokens(ctx, tokens, maxW)
    size = s
    lh = Math.round(s * 1.3)
    lines = next
    if (sentenceTop + next.length * lh <= limit) break
  }

  setFont(ctx, size, SERIF_FONT_FAMILY)
  const space = ctx.measureText(' ').width
  ctx.fillStyle = model.fg
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  let lineY = sentenceTop
  for (const line of lines) {
    let x = PAD
    for (const item of line) {
      ctx.fillText(item.token.text, x, lineY)
      x += item.width + space
    }
    lineY += lh
  }

  /** 译文：24px、50%，最多到小程序码上方 16 */
  const qrX = W - PAD - QR_SIZE
  const qrY = H - PAD - QR_SIZE
  let transTop = lineY + 24
  if (model.translation && transTop < qrY - 16) {
    setFont(ctx, TRANS_FONT, FONT_FAMILY)
    const maxLines = Math.max(1, Math.floor((qrY - 16 - transTop) / TRANS_LH))
    const transLines = clampLines(wrapChars(ctx, model.translation, maxW), maxLines)
    ctx.fillStyle = model.fg
    ctx.globalAlpha = 0.5
    for (const line of transLines) {
      ctx.fillText(line, PAD, transTop)
      transTop += TRANS_LH
    }
    ctx.globalAlpha = 1
  }

  /** 底部：透明底小程序码在右，三行文案在左，与码**横向中线对齐** */
  drawQr(ctx, model.fg, images.qr, qrX, qrY, QR_SIZE)
  const qrCenterY = qrY + QR_SIZE / 2
  const footerH = FOOTER_LH * 3
  const footerTop = qrCenterY - footerH / 2
  setFont(ctx, FOOTER_FONT, FONT_FAMILY)
  ctx.fillStyle = model.fg
  ctx.globalAlpha = 0.5
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const footer = Array.isArray(model.footer) ? model.footer : []
  for (let i = 0; i < 3; i++) {
    const line = footer[i]
    if (!line) continue
    ctx.fillText(line, PAD, footerTop + i * FOOTER_LH)
  }
  ctx.globalAlpha = 1
}
