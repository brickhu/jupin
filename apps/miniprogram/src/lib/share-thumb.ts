/**
 * ⭐ 首页分享的**本地缩略图**：把整句英文画成 640×512，所有单词都装进去。
 *
 * 为什么不用句子的封面：分享缩略图要能一眼看出"分享的是哪一句"，封面是氛围图，
 * 而且可能加载失败。这里只画文字，纯本地 Canvas，不依赖网络。
 *
 * ⚠️ 微信分享图推荐 5:4；宽 640 / 高 512。文字从 44px 开始，按行数逐级缩到 20px，
 *    再长也不会裁掉英文（至少保证所有 token 都在画布里）。
 */
export const SHARE_THUMB_W = 640
export const SHARE_THUMB_H = 512

const PAD = 44
const BG = '#F1F1F1'
const FG = '#290E2A'
const FONT = '"JupinSerif", Georgia, "Times New Roman", serif'

interface OffscreenLike {
  width: number
  height: number
  getContext(type: '2d'): CanvasRenderingContext2DLike
  toDataURL(type?: string, quality?: number): string
}

interface CanvasRenderingContext2DLike {
  fillStyle: string
  font: string
  textAlign: string
  textBaseline: string
  globalAlpha: number
  fillRect(x: number, y: number, w: number, h: number): void
  fillText(text: string, x: number, y: number): void
  measureText(text: string): { width: number }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void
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

/**
 * 生成分享缩略图 → 本地临时文件路径。
 * 失败直接抛，由页面吞掉（没有 imageUrl 时微信会退回默认截图）。
 */
export async function buildShareThumb(text: string, key = ''): Promise<string> {
  const canvas = wx.createOffscreenCanvas({
    type: '2d',
    width: SHARE_THUMB_W,
    height: SHARE_THUMB_H,
  }) as unknown as OffscreenLike
  const ctx = canvas.getContext('2d')
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, SHARE_THUMB_W, SHARE_THUMB_H)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillStyle = FG

  const maxW = SHARE_THUMB_W - PAD * 2
  const maxH = SHARE_THUMB_H - PAD * 2
  let size = 44
  let lineH = 0
  let lines: string[] = []
  for (; size >= 12; size -= 2) {
    ctx.font = '600 ' + size + 'px ' + FONT
    lineH = Math.round(size * 1.28)
    lines = wrap(ctx, text, maxW)
    if (lines.length * lineH <= maxH) break
  }
  /** 极小概率：12px 仍放不下 ⇒ 只截到能放下的行，保持不溢出 */
  const maxLines = Math.max(1, Math.floor(maxH / Math.max(1, lineH)))
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines)
    lines[maxLines - 1] = lines[maxLines - 1]!.replace(/.$/, '…')
  }

  const totalH = lines.length * lineH
  let y = Math.max(PAD, Math.round((SHARE_THUMB_H - totalH) / 2))
  for (const line of lines) {
    ctx.fillText(line, PAD, y)
    y += lineH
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
      fail: (e) => reject(new Error(e?.errMsg || '分享缩略图写入失败')),
    })
  })
  return filePath
}
