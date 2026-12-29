/**
 * ⭐ **离屏画布 → 本地图片的通用导出**（战绩卡 / 金句卡共用，prd §7.11a / §7.11b）。
 *
 * 只做"画布生命周期 + 导出 + 校验 + 兜底"，**不掺业务**：
 *   · 画什么由调用方在 `draw(canvas)` 里决定（图也由它在画布上 createImage 加载）；
 *   · 兜底写盘的文件名 / 轮转由调用方的 `fallbackFile(base64)` 决定。
 *
 * ⚠️ 为什么首选 `canvasToTempFilePath`：系统分享面板对 `USER_DATA_PATH` 的图片
 *    偶发读不出来（预览破图），而它给的临时路径是面板认的。临时文件由微信托管，不用自己清。
 * ⚠️ 为什么不直接写盘：iOS / Mac / Windows 上离屏画布的 `canvasToTempFilePath`
 *    历史上会失败（基础库 3.7.1 才修）⇒ 那时才退到 `toDataURL` + 自己写文件。
 */
import type { ShareCanvasContext, ShareCanvasImage, ShareCanvasNode } from './share-card-canvas'
import { COPY } from '../copy/zh-CN'

export interface OffscreenCanvasLike {
  width: number
  height: number
  getContext(type: '2d'): ShareCanvasContext
  createImage(): ShareCanvasImage
  toDataURL(type?: string, quality?: number): string
}

/** 导出的一个卡片任务 */
export interface CardExportJob {
  /** 画布物理尺寸（已乘过导出倍率） */
  width: number
  height: number
  /** 日志前缀：`[share] <label> …` */
  label: string
  /** 在画布上把卡片画完（内部自己加载图片） */
  draw: (canvas: OffscreenCanvasLike) => Promise<void>
  /** `canvasToTempFilePath` 失败时的兜底：拿到 base64 自己落盘，返回文件路径 */
  fallbackFile: (base64: string) => Promise<string>
}

function unlink(filePath: string): Promise<void> {
  return new Promise((resolve) => {
    wx.getFileSystemManager().unlink({ filePath, success: () => resolve(), fail: () => resolve() })
  })
}

export function writeBase64(filePath: string, base64: string): Promise<void> {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().writeFile({
      filePath,
      data: base64,
      encoding: 'base64',
      success: () => resolve(),
      fail: (e) => reject(new Error(e?.errMsg || COPY.messages.lib.canvasCardExport.fail)),
    })
  })
}

/** 本地文件大小（不是图片解码，只查字节数） */
function statSize(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().stat({
      path: filePath,
      success: (r) => {
        const stats = r.stats as { size?: number } | { size?: number }[]
        const first = Array.isArray(stats) ? stats[0] : stats
        resolve(Number(first?.size) || 0)
      },
      fail: (e) => reject(new Error(e?.errMsg || COPY.messages.lib.canvasCardExport.fail2)),
    })
  })
}

/** 让图片解码器真的解一次（坏图会失败 / 宽高为 0） */
function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    wx.getImageInfo({
      src,
      success: (r) => resolve({ width: Number(r.width) || 0, height: Number(r.height) || 0 }),
      fail: (e) => reject(new Error(e?.errMsg || COPY.messages.lib.canvasCardExport.fail3)),
    })
  })
}

function canvasToTemp(job: CardExportJob, canvas: OffscreenCanvasLike): Promise<string | null> {
  return new Promise((resolve) => {
    wx.canvasToTempFilePath({
      canvas: canvas as unknown as WechatMiniprogram.Canvas,
      fileType: 'jpg',
      quality: 1,
      destWidth: job.width,
      destHeight: job.height,
      success: (r) => resolve(r.tempFilePath || null),
      fail: () => resolve(null),
    })
  })
}

/** 导出的最小可信判据：有字节、能解码、宽高非 0 */
async function verify(filePath: string): Promise<boolean> {
  const size = await statSize(filePath).catch(() => 0)
  const dims = await imageSize(filePath).catch(() => ({ width: 0, height: 0 }))
  return size >= 1000 && dims.width > 0 && dims.height > 0
}

/**
 * 生成一张卡片，返回**本地图片路径**（临时路径优先，兜底落磁盘）。
 * @throws 两步都失败时抛人话，页面弹「暂时不能生成」
 */
export async function exportOffscreenCard(job: CardExportJob, presetCanvas?: OffscreenCanvasLike): Promise<string> {
  /**
   * ⚠️ 离屏 Canvas 2D 的自定义字体在部分机型 / 基础库（3.8.7 之前）不生效：
   *    loadFontFace 成功但画出来是系统字体。战绩卡现在从页面传真实 <canvas type="2d"> 节点进来；
   *    金句卡仍不传，继续走 wx.createOffscreenCanvas。
   */
  const canvas =
    presetCanvas ??
    (wx.createOffscreenCanvas({
      type: '2d',
      width: job.width,
      height: job.height,
    }) as unknown as OffscreenCanvasLike)
  if (!canvas?.getContext) throw new Error(presetCanvas ? COPY.messages.lib.canvasCardExport.exportOffscreenCard : COPY.messages.lib.canvasCardExport.exportOffscreenCard2)
  canvas.width = job.width
  canvas.height = job.height

  await job.draw(canvas)
  /**
   * ⚠️ 给离屏画布一帧把绘制落盘：真机上有过"刚画完立刻导 base64 得到空白"的时序坑。
   *    调用方那时在 loading 里，这 60ms 用户无感。
   */
  await new Promise<void>((r) => setTimeout(r, 60))

  const tempFilePath = await canvasToTemp(job, canvas)
  if (tempFilePath && (await verify(tempFilePath))) {
    console.info('[share] ' + job.label + ' 导出（temp）：' + tempFilePath)
    return tempFilePath
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 1)
  const at = String(dataUrl ?? '').indexOf(',')
  const base64 = at >= 0 ? dataUrl.slice(at + 1) : ''
  if (!base64) throw new Error(COPY.messages.lib.canvasCardExport.exportOffscreenCard3)

  const filePath = await job.fallbackFile(base64)
  if (!(await verify(filePath))) throw new Error(COPY.messages.lib.canvasCardExport.exportOffscreenCard4)
  console.info('[share] ' + job.label + ' 导出（兜底）：' + filePath)
  return filePath
}

export { unlink }
