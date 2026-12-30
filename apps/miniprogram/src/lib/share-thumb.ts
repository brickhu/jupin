/**
 * ⭐ 首页分享的**本地缩略图**：把整句英文画成 640×512，所有单词都装进去。
 *
 * 为什么不用句子的封面：分享缩略图要能一眼看出"分享的是哪一句"，封面是氛围图，
 * 而且可能加载失败。这里只画文字，纯本地 Canvas，不依赖网络。
 *
 * ⚠️ 微信分享图推荐 5:4；宽 640 / 高 512。文字从 44px 开始，按行数逐级缩到 20px，
 *    再长也不会裁掉英文（至少保证所有 token 都在画布里）。
 */
import { ensureCanvasFont } from './share-card-export'
import { COPY } from '../copy/zh-CN'

export const SHARE_THUMB_W = 640
export const SHARE_THUMB_H = 512

/** 文本区边距：左右上 64，底部 128 */
const TEXT_PAD_X = 64
const TEXT_PAD_TOP = 64
const TEXT_PAD_BOTTOM = 128
/** 麦克风 / 背景图布局用 */
const PAD = 44
const BG = '#EFEFEF'
const FG = '#000000'
/** 与 UI 的 font-jupin / 战绩卡同一个字体栈 */
const FONT = '"JupinSerif", Georgia, "Times New Roman", "Songti SC", serif'
const MIC = '/assets/share-thumb-mic.png'

interface CanvasImageLike {
  width: number
  height: number
  src: string
  onload: (() => void) | null
  onerror: (() => void) | null
}

interface OffscreenLike {
  width: number
  height: number
  getContext(type: '2d'): CanvasRenderingContext2DLike
  createImage(): CanvasImageLike
  toDataURL(type?: string, quality?: number): string
}

interface CanvasRenderingContext2DLike {
  fillStyle: string
  strokeStyle: string
  font: string
  lineWidth: number
  textAlign: string
  textBaseline: string
  globalAlpha: number
  save(): void
  restore(): void
  beginPath(): void
  arc(x: number, y: number, r: number, start: number, end: number): void
  closePath(): void
  clip(): void
  stroke(): void
  fillRect(x: number, y: number, w: number, h: number): void
  fillText(text: string, x: number, y: number): void
  measureText(text: string): { width: number }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void
  drawImage(img: CanvasImageLike, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void
  drawImage(img: CanvasImageLike, dx: number, dy: number, dw: number, dh: number): void
}

function wrap(ctx: CanvasRenderingContext2DLike, text: string, maxWidth: number): string[] {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? line + ' ' + word : word
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}

/** 加载本地/网络图片；失败或超时返回 null，不阻塞分享图 */
function loadImage(canvas: OffscreenLike, src: string, timeoutMs = 2000): Promise<CanvasImageLike | null> {
  const url = String(src ?? '').trim()
  if (!url) return Promise.resolve(null)
  return new Promise((resolve) => {
    let done = false
    const finish = (img: CanvasImageLike | null): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(img)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    try {
      const img = canvas.createImage()
      img.onload = () => finish(img)
      img.onerror = () => finish(null)
      img.src = url
    } catch {
      finish(null)
    }
  })
}

/**
 * 生成分享缩略图 → 本地临时文件路径。
 * 失败直接抛，由页面吞掉（没有 imageUrl 时微信会退回默认截图）。
 */
export async function buildShareThumb(text: string, key = '', coverUrl = ''): Promise<string> {
  const canvas = wx.createOffscreenCanvas({
    type: '2d',
    width: SHARE_THUMB_W,
    height: SHARE_THUMB_H,
  }) as unknown as OffscreenLike
  const ctx = canvas.getContext('2d')
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, SHARE_THUMB_W, SHARE_THUMB_H)

  /** ⭐ 同一份 JupinSerif：先注册给 Canvas，再画字 */
  await ensureCanvasFont()
  const [cover, mic] = await Promise.all([
    loadImage(canvas, coverUrl, 2000),
    loadImage(canvas, MIC, 1000),
  ])
  /** 背景图：高度铺满 512，居中裁 640，20% 透明 */
  if (cover && cover.width > 0 && cover.height > 0) {
    const scale = Math.max(SHARE_THUMB_W / cover.width, SHARE_THUMB_H / cover.height)
    const sw = SHARE_THUMB_W / scale
    const sh = SHARE_THUMB_H / scale
    const sx = (cover.width - sw) / 2
    const sy = (cover.height - sh) / 2
    ctx.globalAlpha = 0.2
    ctx.drawImage(cover, sx, sy, sw, sh, 0, 0, SHARE_THUMB_W, SHARE_THUMB_H)
    ctx.globalAlpha = 1
  }

  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillStyle = FG
  const maxW = SHARE_THUMB_W - TEXT_PAD_X * 2
  const maxH = SHARE_THUMB_H - TEXT_PAD_TOP - TEXT_PAD_BOTTOM
  let size = 48
  let lineH = 0
  let lines: string[] = []
  /**
   * ⭐ 文本区固定为左右上 64 / 下 128。
   *    字号从 48 逐像素缩到 6，直到所有行都装得下 —— 不截断、不省略。
   */
  for (; size >= 6; size -= 1) {
    ctx.font = size + 'px ' + FONT
    lineH = Math.round(size * 1.28)
    lines = wrap(ctx, text, maxW)
    if (lines.length * lineH <= maxH) break
  }

  let y = TEXT_PAD_TOP
  for (const line of lines) {
    ctx.fillText(line, TEXT_PAD_X, y)
    y += lineH
  }

  /**
   * ⭐ 底部：左边「英文金句，跟读上榜 →」（唯一来源 `BRAND.shareTagline`），
   *    右边麦克风，水平中线对齐。
   *    不再画头像堆栈 / N人跟读。
   */
  const bottom = 64
  const micSize = 48
  const centerY = SHARE_THUMB_H - bottom - micSize / 2
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(0,0,0,0.6)'
  ctx.font = '28px ' + FONT
  ctx.fillText(COPY.messages.lib.shareThumb.buildShareThumb, TEXT_PAD_X, centerY)
  ctx.fillStyle = FG
  ctx.textBaseline = 'top'
  if (mic) {
    ctx.drawImage(mic, SHARE_THUMB_W - TEXT_PAD_X - micSize, centerY - micSize / 2, micSize, micSize)
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const safe = String(key || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '')
  const filePath = wx.env.USER_DATA_PATH + '/share-thumb-' + safe + '.jpg'
  await new Promise<void>((resolve, reject) => {
    wx.getFileSystemManager().writeFile({
      filePath,
      data: base64,
      encoding: 'base64',
      success: () => resolve(),
      fail: (e) => reject(new Error(e?.errMsg || COPY.messages.lib.shareThumb.fail)),
    })
  })
  return filePath
}
