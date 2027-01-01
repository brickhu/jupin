/**
 * ⭐⭐ **把 `ShareCardModel` 画成一张 640×1160 的图**（prd §7.11a）。
 *
 * 设计坐标就是**最终像素**（640×1160，dpr=1）。
 * 边距 / 头像 / 字号 / 二维码全部用最终像素，不再从 750×1000 等比缩。
 *
 * ⚠️ 卡片**没有圆角**（用户 2026-12-09）：四角是方的，整张图填满。
 * ⚠️ 小程序码是**透明底 PNG**（服务端 is_hyaline=true）：这里不再画白色圆角底，
 *    QR 直接落在卡片 theme 背景色上。
 * ⚠️ 这个文件只画，不取数、不碰 wx：图片由调用方先加载好再传进来。
 */
import { splitWordBlocks } from '@jushuo/shared'

import type { ShareCardModel, ShareCardToken } from './share-card'
import type { QuoteCardModel } from './share-quote'
import { COPY } from '../copy/zh-CN'

export const SHARE_CARD_W = 640
export const SHARE_CARD_H = 1160
/** 导出倍率：设计坐标仍是 640×1160，实际输出 1280×2320（高分屏不糊） */
export const SHARE_CARD_SCALE = 2

/** 与 uno.config.mjs 的 success / warning 语义色一致（画布拿不到 token） */
const COLOR_SUCCESS = '#21B99B'
const COLOR_WHITE = '#FFFFFF'

/**
 * ⭐ 640×1160 的**最终像素**布局。
 * 不再从 750×1000 等比缩 —— 那会得到 44 边距 / 52 头像 / 154 码，全对不上稿。
 */
const PAD = 56
const HEADER_TOP = 56
const AVATAR_SIZE = 64
const AVATAR_R = AVATAR_SIZE / 2
const NAME_FONT = 20
const SCORE_COLOR = '#000000'
const SCORE_WEIGHT = '500'
const SCORE_INT_FONT = 96
const SCORE_DEC_FONT = 32
const SENTENCE_FONT = 48
const TRANS_FONT = 24
const TRANS_LH = 34
/** 战绩卡译文 20px（用户 2026-12-17）；金句卡仍是 TRANS_FONT 24 */
const BEST_TRANS_FONT = 20
/** 战绩卡译文行高 = 字号 × 1.1（用户 2026-12-17）；金句卡仍用 TRANS_LH 34 */
const BEST_TRANS_LH = Math.round(BEST_TRANS_FONT * 1.1)
const FOOTER_FONT = 20
/** 金句卡底部两行：品牌行 26px / 定位行 20px，行间距固定 12px（用户 2026-12-30 定） */
const QUOTE_FOOTER_BRAND_FONT = 26
const QUOTE_FOOTER_BRAND_LH = Math.round(QUOTE_FOOTER_BRAND_FONT * 1.3)
const QUOTE_FOOTER_TAGLINE_FONT = 20
const QUOTE_FOOTER_TAGLINE_LH = Math.round(QUOTE_FOOTER_TAGLINE_FONT * 1.3)
const QUOTE_FOOTER_GAP = 12
/** 金句卡码位（历史尺寸，保持不动） */
const QR_SIZE = 128
/** 战绩卡：用户 2026-12-17 定 104 */
const BEST_QR_SIZE = 104
/** 逐词色块 48px 基准：四边 8px 内边距、词块间 2px 空隙（实际随字号等比缩放） */
const WORD_BOX_PAD = 8
const WORD_BOX_GAP = 2
/** 底部三个测评维度：直接显示「标签：数值」（不再画 80×12 的条），三行 20px / 行高 28 */
const DIM_FONT = 20
const DIM_ROW_H = 28
const DIM_LABEL_GAP = 16
const DIM_GAP = 24
/**
 * 三个测评维度的数值专用色（按参考稿画面：标准紫 / 精确橙 / 流利青绿）。
 * 画布拿不到 CSS 变量，只能镜像为 hex。
 */
const ASSESSMENT_COLOR: Record<string, string> = {
  /** 标准 — assessment.accent */
  standard: '#8A38F5',
  /** 精确 — 橙 */
  accuracy: '#EF7203',
  /** 流利 — 青绿 */
  fluency: '#21B99B',
}
/** 英文文案区顶部 = 头像底部 + 48px */
const SENTENCE_TOP = HEADER_TOP + AVATAR_SIZE + 48
/**
 * ⭐ 战绩卡内容区（原文 + 译文）：
 *   上 = 头部下 48（y=168）；下 = 页脚（小程序码顶 1000）上 72（y=928）。
 *   字号自适应 + 纵向余量分配都在这块里算，不侵入头 / 尾。
 */
const CONTENT_BOTTOM_GAP = 72
const CONTENT_TOP = SENTENCE_TOP
const CONTENT_BOTTOM = SHARE_CARD_H - PAD - BEST_QR_SIZE - CONTENT_BOTTOM_GAP
const CONTENT_H = CONTENT_BOTTOM - CONTENT_TOP
/** 原文自适应字号区间（上限与总分 96 同号，避免抢分） */
const SENTENCE_FONT_MAX = 96
const SENTENCE_FONT_MIN = 16
/** 原文与译文之间的最小间距 */
const TRANS_MIN_GAP = 20
const FONT_FAMILY = '"Noto Sans", "PingFang SC", "Helvetica Neue", Arial, sans-serif'
/** Canvas 衬线回退栈：与 UI 的 font-jupin 一致（JupinSerif → Georgia → Times → Songti SC → serif） */
const SERIF_FALLBACK_FAMILY = '"JupinSerif", Georgia, "Times New Roman", "Songti SC", serif'
/**
 * Canvas 2D 真机上 `ctx.font` 带 fallback 字体列表时可能直接忽略自定义字体；
 * `wx.loadFontFace` 用**独立于 WXSS @font-face 的 family 名**（避免同名冲突），成功后只写单个 family。
 */
const CANVAS_SERIF_FAMILY = 'JupinSerifCanvas'
let canvasSerifFontFamily = SERIF_FALLBACK_FAMILY
/** 字体加载成功后由 share-card-export 调；真机 Canvas 只认单一 family */
export function setCanvasSerifFontLoaded(loaded: boolean): void {
  canvasSerifFontFamily = loaded ? '"' + CANVAS_SERIF_FAMILY + '"' : SERIF_FALLBACK_FAMILY
}
export function canvasSerifFontFamilyOf(): string {
  return canvasSerifFontFamily
}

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

interface WordBlockItem {
  token: ShareCardToken
  /** 前标点 / 词 / 后标点：只有 word 进评分背景块，标点不进、50% 透明度画 */
  lead: string
  word: string
  trail: string
  leadW: number
  wordW: number
  trailW: number
  /** 纯标点 token（没有字母数字）⇒ 无背景、50% 透明度 */
  punctOnly: boolean
  /** 整个 token 的排版占位宽（含词块内边距与标点；纯标点不加内边距） */
  boxW: number
}

/**
 * ⭐ 逐词色块折行：评分背景块只包「词 + 左右 padX 内边距」；
 *    标点（lead / trail）与纯标点 token 仍占同样的排版宽度，但不进背景块（50% 透明度画）。
 *    词块之间（横向 / 纵向）gap。
 * 返回的行按原文顺序，`token.scored` 决定要不要画 20% 分值色背景。
 */
function wrapWordBlocks(
  ctx: ShareCanvasContext,
  tokens: ShareCardToken[],
  maxWidth: number,
  padX: number,
  gap: number,
): WordBlockItem[][] {
  const lines: WordBlockItem[][] = []
  let line: WordBlockItem[] = []
  let used = 0
  for (const token of tokens) {
    for (const { lead, word, trail } of splitWordBlocks(token.text)) {
      const leadW = lead ? ctx.measureText(lead).width : 0
      const wordW = word ? ctx.measureText(word).width : 0
      const trailW = trail ? ctx.measureText(trail).width : 0
      const punctOnly = !/[A-Za-z0-9]/.test(word)
      const boxW = leadW + wordW + trailW + (punctOnly ? 0 : padX * 2)
      if (line.length > 0 && used + gap + boxW > maxWidth) {
        lines.push(line)
        line = []
        used = 0
      }
      used += (line.length > 0 ? gap : 0) + boxW
      line.push({ token, lead, word, trail, leadW, wordW, trailW, punctOnly, boxW })
    }
  }
  if (line.length > 0) lines.push(line)
  return lines
}

/** 词块四边内边距随字号等比缩放（48px 基准 = 8px）；词块之间的横纵 gap 固定 2px */
function wordBoxPadOf(size: number): number {
  return Math.max(4, Math.round((size * WORD_BOX_PAD) / SENTENCE_FONT))
}

/** 一行词块（含内边距与间隙）能否放进内容宽：单个长词也不许横向溢出 */
function wordLinesFit(lines: WordBlockItem[][], maxWidth: number, gap: number): boolean {
  for (const line of lines) {
    let w = 0
    for (const item of line) w += item.boxW
    w += gap * Math.max(0, line.length - 1)
    if (w > maxWidth + 0.01) return false
  }
  return true
}

interface SentenceLayout {
  size: number
  pad: number
  gap: number
  lineBoxH: number
  lineH: number
  lines: WordBlockItem[][]
  blockH: number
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
    ctx.fillText(String(model.nickname || COPY.messages.lib.shareCardCanvas.drawAvatar).slice(0, 1), cx, cy + 1)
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
  ctx.fillText(COPY.messages.lib.shareCardCanvas.drawQr, x + size / 2, y + size / 2)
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
 * @param images 已加载好的头像 / 小程序码（null = 画占位 / 不画）
 */
export function drawShareCard(
  ctx: ShareCanvasContext,
  model: ShareCardModel,
  images: { avatar: ShareCanvasImage | null; qr: ShareCanvasImage | null },
): void {
  const W = SHARE_CARD_W
  const H = SHARE_CARD_H

  ctx.globalAlpha = 1
  ctx.clearRect(0, 0, W, H)

  // ── 卡面：固定 #F5F5F5 纯色（用户 2027-01-01：底色改 #F5F5F5；去掉封面图 / 渐变背景）──
  ctx.fillStyle = model.bg
  ctx.fillRect(0, 0, W, H)

  // ── 头部：头像 / 名字 / 声波（全部按 640×1160 的最终像素）──
  const avatarCx = PAD + AVATAR_R
  const avatarCy = HEADER_TOP + AVATAR_R
  drawAvatar(ctx, model, images.avatar, avatarCx, avatarCy, AVATAR_R)

  const voiceRight = W - PAD
  drawVoiceIcon(ctx, model, voiceRight, avatarCy)

  const nameX = PAD + AVATAR_SIZE + 16
  const nameMax = voiceRight - 40 - nameX - 16
  /** 头像旁：`<username>的句拼:`（2027-01-01 改文案，20px） */
  const nameBase = String(model.nickname || COPY.messages.common.appUser).trim() + COPY.messages.lib.shareCardCanvas.drawShareCard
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

  // ── 原文 + 译文：铺满内容区（头部下 48 → 页脚上 72）──
  const sentenceTop = CONTENT_TOP
  const sentenceMaxW = W - PAD * 2
  setFont(ctx, BEST_TRANS_FONT, FONT_FAMILY)
  const allTransLines = model.translation ? wrapChars(ctx, model.translation, sentenceMaxW) : []
  const hasTrans = allTransLines.length > 0

  /**
   * ⭐ 原文自适应字号：从 96 往下找**放得下的最大字号**。
   *    词块内边距随字号等比、词块之间的横纵 gap 固定 2px；
   *    判据是「词块行 + 译文（完整行数）≤ 内容区高」，
   *    任一长词横向溢出当前字号也跳过（换来一个更小字号重新折行）。
   */
  let sentence: SentenceLayout | null = null
  let transLines: string[] = []
  let fallback: SentenceLayout | null = null
  for (let size = SENTENCE_FONT_MAX; size >= SENTENCE_FONT_MIN; size--) {
    const pad = wordBoxPadOf(size)
    const gap = WORD_BOX_GAP
    setFont(ctx, size, canvasSerifFontFamily)
    const lines = wrapWordBlocks(ctx, model.tokens, sentenceMaxW, pad, gap)
    if (!wordLinesFit(lines, sentenceMaxW, gap)) continue
    const lineBoxH = size + pad * 2
    const lineH = lineBoxH + gap
    const blockH = lines.length === 0 ? 0 : lines.length * lineH - gap
    if (blockH > CONTENT_H) continue
    const next: SentenceLayout = { size, pad, gap, lineBoxH, lineH, lines, blockH }
    if (!fallback) fallback = next
    const total = blockH + (hasTrans ? TRANS_MIN_GAP + allTransLines.length * BEST_TRANS_LH : 0)
    if (total <= CONTENT_H) {
      sentence = next
      transLines = allTransLines
      break
    }
  }
  if (!sentence) {
    /**
     * 极端长句：最小字号也放不下完整译文 ⇒ 用还放得下的最大原文版式，译文按剩余高度截断（尾行 …）。
     * 最小字号连原文都放不下时仍用最小字号照画（不静默丢字）。
     */
    sentence = fallback
    if (!sentence) {
      const pad = wordBoxPadOf(SENTENCE_FONT_MIN)
      const gap = WORD_BOX_GAP
      setFont(ctx, SENTENCE_FONT_MIN, canvasSerifFontFamily)
      const lines = wrapWordBlocks(ctx, model.tokens, sentenceMaxW, pad, gap)
      const lineBoxH = SENTENCE_FONT_MIN + pad * 2
      const lineH = lineBoxH + gap
      sentence = {
        size: SENTENCE_FONT_MIN,
        pad,
        gap,
        lineBoxH,
        lineH,
        lines,
        blockH: lines.length === 0 ? 0 : lines.length * lineH - gap,
      }
    }
    if (hasTrans) {
      const room = CONTENT_H - sentence.blockH - TRANS_MIN_GAP
      const maxLines = Math.floor(room / BEST_TRANS_LH)
      transLines = maxLines > 0 ? clampLines(allTransLines, maxLines) : []
    }
  }

  /**
   * ⭐ 所有间距都固定：词块行距 2px、词块→译文 20px，不拿剩余高度去撑开任何一处。
   *    第一行贴内容区顶（168），译文紧跟最后一行词块之后；内容不必强撑到内容区底（928）。
   */
  const lineStep = sentence.lineH
  const wordBoxH = sentence.lineBoxH

  setFont(ctx, sentence.size, canvasSerifFontFamily)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  let lineY = sentenceTop
  for (const line of sentence.lines) {
    let x = PAD
    for (const item of line) {
      if (item.punctOnly) {
        /** 纯标点 token：不铺背景、文字 50% 透明度（与 <sentence> 的 punct 分支同规则） */
        ctx.globalAlpha = 0.5
        ctx.fillStyle = model.fg
        ctx.fillText(item.token.text, x, lineY + sentence.pad)
        ctx.globalAlpha = 1
        x += item.boxW + sentence.gap
        continue
      }
      const wordX = x + item.leadW
      if (item.lead) {
        ctx.globalAlpha = 0.5
        ctx.fillStyle = model.fg
        ctx.fillText(item.lead, x, lineY + sentence.pad)
        ctx.globalAlpha = 1
      }
      /**
       * ⭐ 逐词标色 = 20% 分值色背景块 + 卡片文字色（用户 2026-12-17）：
       *    不再画下划线点；没有分（scored=false）不铺底色；标点不进背景块。
       */
      if (item.token.scored) {
        ctx.globalAlpha = 0.2
        ctx.fillStyle = item.token.color
        ctx.fillRect(wordX, lineY, item.wordW + sentence.pad * 2, wordBoxH)
        ctx.globalAlpha = 1
      }
      ctx.fillStyle = model.fg
      ctx.fillText(item.word, wordX + sentence.pad, lineY + sentence.pad)
      if (item.trail) {
        ctx.globalAlpha = 0.5
        ctx.fillStyle = model.fg
        ctx.fillText(item.trail, wordX + item.wordW + sentence.pad * 2, lineY + sentence.pad)
        ctx.globalAlpha = 1
      }
      x += item.boxW + sentence.gap
    }
    lineY += lineStep
  }

  // ── 译文：20px / 行高 22 / 50%，紧跟词块后固定 20px（不吸剩余高度）──
  if (transLines.length > 0) {
    const sentenceBottom = sentence.lines.length === 0
      ? sentenceTop
      : sentenceTop + (sentence.lines.length - 1) * lineStep + wordBoxH
    let transTop = sentenceBottom + TRANS_MIN_GAP
    setFont(ctx, BEST_TRANS_FONT, FONT_FAMILY)
    ctx.fillStyle = model.fg
    ctx.globalAlpha = 0.5
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    for (const line of transLines) {
      ctx.fillText(line, PAD, transTop)
      transTop += BEST_TRANS_LH
    }
    ctx.globalAlpha = 1
  }

  // ── 底部：大分数 + 三个测评维度条 + 透明底 104 小程序码 ──
  const qrX = W - PAD - BEST_QR_SIZE
  const qrY = H - PAD - BEST_QR_SIZE
  drawQr(ctx, model.fg, images.qr, qrX, qrY, BEST_QR_SIZE)

  /**
   * ⭐ 底部一行：大分数 + 三个测评维度条，与右侧二维码**横向中线对齐**（用户 2026-12-17）。
   *    分数：JupinSerif 500 纯黑，整数 96 / 小数 32。
   *    维度条：80×12，颜色来自 colors.assessment（standard→accent / accuracy→accuracy / fluency→fluency）。
   */
  const qrCenterY = qrY + BEST_QR_SIZE / 2

  /** 分数：整数 96 / 小数 32，顶边对齐；纯黑、JupinSerif 加粗 */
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
    setFont(ctx, SCORE_INT_FONT, canvasSerifFontFamily, SCORE_WEIGHT)
    intW = ctx.measureText(scoreInt).width
    scoreW += intW
    ctx.fillText(scoreInt, PAD, scoreTop)
  }
  if (scoreDec) {
    setFont(ctx, SCORE_DEC_FONT, canvasSerifFontFamily, SCORE_WEIGHT)
    scoreW += ctx.measureText(scoreDec).width
    ctx.fillText(scoreDec, PAD + intW, scoreTop)
  }

  /** ⭐ 三个测评维度：总分右侧直接显示「标签：数值」（不再画小条），整组与二维码横向中线对齐 */
  const dims = (Array.isArray(model.dims) ? model.dims : []).slice(0, 3)
  if (dims.length > 0) {
    setFont(ctx, DIM_FONT, FONT_FAMILY)
    const labels = dims.map((d) => String(d.label ?? '') + '：')
    let labelW = 0
    for (const label of labels) labelW = Math.max(labelW, ctx.measureText(label).width)
    const dimX = PAD + scoreW + DIM_GAP
    const valueX = dimX + labelW + DIM_LABEL_GAP
    const blockH = dims.length * DIM_ROW_H
    const dimTop = qrCenterY - blockH / 2
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    for (let i = 0; i < dims.length; i++) {
      const d = dims[i]!
      const rowMid = dimTop + i * DIM_ROW_H + DIM_ROW_H / 2
      const color = ASSESSMENT_COLOR[String(d.key ?? '')] ?? model.fg

      /** 标签：50% 弱化；数值：用对应测评维度的专用色 */
      ctx.fillStyle = model.fg
      ctx.globalAlpha = 0.5
      ctx.fillText(labels[i]!, dimX, rowMid)
      ctx.globalAlpha = 1
      ctx.fillStyle = color
      ctx.fillText(String(d.value ?? '—'), valueX, rowMid)
    }
  }

}

/**
 * ⭐⭐ **金句卡**（prd §7.11b）—— 与战绩卡**同一套几何**（640×1160、边距 / 字号 / 码位），
 * 去掉用户信息（头像 / 昵称 / 声波）与分数，也**不画逐词点状下划线**：
 * 那是"评分"的视觉语言，金句卡没有分。
 *
 * 版面：顶部**分享时间**（左）+ 麦克风图标（右）→ 原文 → 译文 →
 *       底部两行文案（`句拼 JUPIN` 26px / `英文金句，跟读上榜` 20px，行间距 12px）+ 右下小程序码。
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
    setFont(ctx, s, SERIF_FALLBACK_FAMILY)
    const next = wrapTokens(ctx, tokens, maxW)
    size = s
    lh = Math.round(s * 1.3)
    lines = next
    if (sentenceTop + next.length * lh <= limit) break
  }

  setFont(ctx, size, SERIF_FALLBACK_FAMILY)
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

  /** 底部：透明底小程序码在右，两行文案在左，与码**横向中线对齐** */
  drawQr(ctx, model.fg, images.qr, qrX, qrY, QR_SIZE)
  const qrCenterY = qrY + QR_SIZE / 2
  const footer = Array.isArray(model.footer) ? model.footer : []
  const footerRows = [
    { text: footer[0] ?? '', size: QUOTE_FOOTER_BRAND_FONT, lh: QUOTE_FOOTER_BRAND_LH },
    { text: footer[1] ?? '', size: QUOTE_FOOTER_TAGLINE_FONT, lh: QUOTE_FOOTER_TAGLINE_LH },
  ].filter((row) => row.text.length > 0)
  const footerH =
    footerRows.reduce((sum, row) => sum + row.lh, 0) +
    QUOTE_FOOTER_GAP * Math.max(0, footerRows.length - 1)
  let footerTop = qrCenterY - footerH / 2
  ctx.fillStyle = model.fg
  ctx.globalAlpha = 0.5
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  for (const row of footerRows) {
    setFont(ctx, row.size, FONT_FAMILY)
    ctx.fillText(row.text, PAD, footerTop)
    footerTop += row.lh + QUOTE_FOOTER_GAP
  }
  ctx.globalAlpha = 1
}
