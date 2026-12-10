/**
 * ⭐⭐ **离屏画布生成分享卡 → 存成本地图片 → 交给微信系统分享面板**。
 *
 * 用户 2026-12-09 明确要求：
 *   · 不要往页面上盖 canvas；
 *   · 用 **offcanvas** 生成；
 *   · 生成后**保存到本地**，再调 `wx.showShareImageMenu`，让系统弹窗展示这张本地图。
 *
 * ⚠️ 为什么不用 `wx.canvasToTempFilePath`：
 *    iOS / Mac / Windows 上离屏画布的 `canvasToTempFilePath` 历史上有
 *    「invalid viewId / 导出坏图」的问题（基础库 3.7.1 才修）。
 *    离屏画布自带的 `toDataURL()` 是稳的 ⇒ 拿 base64 直接 `writeFile` 到
 *    `USER_DATA_PATH`，系统分享面板读的就是这个**真实落盘的文件**。
 *
 * ⚠️ 页面里**没有任何 canvas 节点**：不盖页面、不影响点击、不需要节点查询。
 */
import {
  SHARE_CARD_H,
  SHARE_CARD_SCALE,
  SHARE_CARD_W,
  drawShareCard,
  loadShareCanvasImage,
  type ShareCanvasContext,
  type ShareCanvasImage,
  type ShareCanvasNode,
} from './share-card-canvas'
import type { ShareCardModel } from './share-card'

/** 离屏画布只需用到这几个方法（typings 里不一定有 toDataURL / createImage） */
interface OffscreenCanvasLike {
  width: number
  height: number
  getContext(type: '2d'): ShareCanvasContext
  createImage(): ShareCanvasImage
  toDataURL(type?: string, quality?: number): string
}

/** 固定文件名：每次覆盖上一张，避免 USER_DATA_PATH 越攒越多 */
const CARD_FILE = () => wx.env.USER_DATA_PATH + '/share-card-latest.jpg'

/** 封面加载失败时的默认图（放在包内 assets，构建时自动拷贝） */
const DEFAULT_COVER = '/assets/share-card-default.jpg'

/**
 * 画布字体：`fonts.wxss` 的 JupinSerif 只作用于 WXSS；
 * Canvas 2D 必须再用 `loadFontFace({ scopes:['native'] })` 注册一次。
 * 失败 / 超时都继续画（退回系统 serif），不阻塞分享。
 */
declare const __JUPIN_FONT_SOURCE__: string
let fontReady: Promise<void> | null = null
export function ensureCanvasFont(): Promise<void> {
  if (fontReady) return fontReady
  fontReady = new Promise<void>((resolve) => {
    const source = typeof __JUPIN_FONT_SOURCE__ === 'string' ? __JUPIN_FONT_SOURCE__ : ''
    const load = (wx as unknown as { loadFontFace?: (opts: Record<string, unknown>) => void }).loadFontFace
    if (!source || typeof load !== 'function') {
      resolve()
      return
    }
    let done = false
    const finish = (): void => {
      if (done) return
      done = true
      resolve()
    }
    setTimeout(finish, 1500)
    try {
      load({
        family: 'JupinSerif',
        source,
        scopes: ['native'],
        success: finish,
        fail: finish,
      })
    } catch {
      finish()
    }
  })
  return fontReady
}

function unlink(filePath: string): Promise<void> {
  return new Promise((resolve) => {
    wx.getFileSystemManager().unlink({ filePath, success: () => resolve(), fail: () => resolve() })
  })
}

function writeBase64(filePath: string, base64: string): Promise<void> {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().writeFile({
      filePath,
      data: base64,
      encoding: 'base64',
      success: () => resolve(),
      fail: (e) => reject(new Error(e?.errMsg || '分享卡写入失败')),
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
      fail: (e) => reject(new Error(e?.errMsg || '读不到分享卡文件')),
    })
  })
}

/** 让图片解码器真的解一次（坏图会失败 / 宽高为 0） */
function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    wx.getImageInfo({
      src,
      success: (r) => resolve({ width: Number(r.width) || 0, height: Number(r.height) || 0 }),
      fail: (e) => reject(new Error(e?.errMsg || '分享卡图片解不开')),
    })
  })
}

/**
 * ⭐ 离屏画布 → **临时文件路径**（系统分享面板最认这个）。
 * ⚠️ 文档明确：`canvasToTempFilePath` 的 `canvas` 参数接收 Canvas 实例（含离屏）。
 *    个别老系统上离屏导出会失败 ⇒ 返回 null，由调用方走 toDataURL 落盘兜底。
 */
function canvasToTemp(canvas: OffscreenCanvasLike): Promise<string | null> {
  return new Promise((resolve) => {
    wx.canvasToTempFilePath({
      canvas: canvas as unknown as WechatMiniprogram.Canvas,
      fileType: 'jpg',
      quality: 1,
      destWidth: SHARE_CARD_W * SHARE_CARD_SCALE,
      destHeight: SHARE_CARD_H * SHARE_CARD_SCALE,
      success: (r) => resolve(r.tempFilePath || null),
      fail: () => resolve(null),
    })
  })
}

/**
 * 生成分享卡并返回**本地图片路径**。
 * @param model 卡片模型
 * @param qrFile 小程序码本地路径（已由页面取好）
 * @throws 任何一步失败都抛人话，页面弹「暂时不能分享」
 */
export async function exportShareCard(model: ShareCardModel, qrFile: string): Promise<string> {
  await ensureCanvasFont()
  /**
   * ⚠️ 设计坐标仍是 640×1080，但导出 **2 倍**（1280×2160）——
 *    640×1080 在高分屏上会被放大，文字和封面都会糊。
 *    画布放 2 倍、用 `scale` 保持布局坐标不变。
   */
  const canvas = wx.createOffscreenCanvas({
    type: '2d',
    width: SHARE_CARD_W * SHARE_CARD_SCALE,
    height: SHARE_CARD_H * SHARE_CARD_SCALE,
  }) as unknown as OffscreenCanvasLike
  if (!canvas?.getContext) throw new Error('离屏画布创建失败')
  canvas.width = SHARE_CARD_W * SHARE_CARD_SCALE
  canvas.height = SHARE_CARD_H * SHARE_CARD_SCALE
  const ctx = canvas.getContext('2d')

  const [avatar, qr, cover] = await Promise.all([
    /** 头像网络图最多等 2.5s：等不到就画占位字，别让整张卡一直等 */
    loadShareCanvasImage(canvas as unknown as ShareCanvasNode, model.avatarUrl, 2500),
    loadShareCanvasImage(canvas as unknown as ShareCanvasNode, qrFile, 4000),
    /** 句子封面：最多等 4s；失败时下面用包内默认图兜底 */
    loadShareCanvasImage(canvas as unknown as ShareCanvasNode, model.coverUrl, 4000),
  ])
  /** ⚠️ 码没加载出来就不要导出：那会发出一张写着「小程序码」的空框 */
  if (!qr) throw new Error('小程序码图片没加载出来，请重试')

  ctx.setTransform(SHARE_CARD_SCALE, 0, 0, SHARE_CARD_SCALE, 0, 0)
  const coverForCard = cover ?? (await loadShareCanvasImage(canvas as unknown as ShareCanvasNode, DEFAULT_COVER, 2000))
  drawShareCard(ctx, model, { avatar, qr, cover: coverForCard })
  /**
   * ⚠️ 给离屏画布一帧把绘制落盘：真机上有过"刚画完立刻导 base64 得到空白"的时序坑。
   *    页面在 loading 里，这 60ms 用户无感。
   */
  await new Promise<void>((r) => setTimeout(r, 60))

  /**
   * ⭐⭐ **首选临时文件路径**：系统分享面板在模拟器/真机上对 `USER_DATA_PATH`
   *    的图片偶发读不出来（预览破图），但 `canvasToTempFilePath` 的临时路径是它认的。
   *    ⚠️ 离屏导出失败（老系统）⇒ 回退 toDataURL + 固定 USER_DATA_PATH 文件。
   */
  const tempFilePath = await canvasToTemp(canvas)
  if (tempFilePath) {
    const size = await statSize(tempFilePath).catch(() => 0)
    const dims = await imageSize(tempFilePath).catch(() => ({ width: 0, height: 0 }))
    if (size >= 1000 && dims.width > 0 && dims.height > 0) {
      console.info('[share] 分享卡导出（temp）：' + tempFilePath + ' · ' + size + 'B · ' + dims.width + 'x' + dims.height)
      return tempFilePath
    }
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 1)
  const at = String(dataUrl ?? '').indexOf(',')
  const base64 = at >= 0 ? dataUrl.slice(at + 1) : ''
  if (!base64) throw new Error('离屏画布导出为空')

  const filePath = CARD_FILE()
  /** 先删旧图再写（固定文件名），避免系统分享面板读到上一张 / 半张 */
  await unlink(filePath)
  await writeBase64(filePath, base64)

  const size = await statSize(filePath)
  if (size < 1000) throw new Error('分享卡导出为空（图片只有 ' + size + ' 字节）')
  const dims = await imageSize(filePath)
  if (!dims.width || !dims.height) throw new Error('分享卡图片解不开')
  console.info('[share] 分享卡导出（模拟器兜底）：' + filePath + ' · ' + size + 'B · ' + dims.width + 'x' + dims.height)
  return filePath
}
