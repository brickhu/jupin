/**
 * ⭐⭐ **战绩卡：离屏画布生成 → 本地图片 → 交给微信系统分享面板**（prd §7.11a）。
 *
 * 用户 2026-12-09 明确要求：
 *   · 不要往页面上盖 canvas；
 *   · 用 **offcanvas** 生成；
 *   · 生成后**保存到本地**，再调 `wx.showShareImageMenu`，让系统弹窗展示这张本地图。
 *
 * ⚠️ 页面里**没有任何 canvas 节点**：不盖页面、不影响点击、不需要节点查询。
 * ⚠️ 画布生命周期 / 导出 / 校验 / 兜底在 `canvas-card-export.ts`（金句卡共用），
 *    这里只负责"战绩卡画什么、兜底文件叫什么"。
 */
import {
  SHARE_CARD_H,
  SHARE_CARD_SCALE,
  SHARE_CARD_W,
  drawShareCard,
  canvasSerifFontFamilyOf,
  loadShareCanvasImage,
  setCanvasSerifFontLoaded,
  type ShareCanvasNode,
} from './share-card-canvas'
import { exportOffscreenCard, unlink, writeBase64, type OffscreenCanvasLike } from './canvas-card-export'
import type { ShareCardModel } from './share-card'
import { CLOUD_ENV_ID } from '../config'

/** 固定文件名：每次覆盖上一张，避免 USER_DATA_PATH 越攒越多 */
const CARD_FILE = () => wx.env.USER_DATA_PATH + '/share-card-latest.jpg'

/**
 * 画布字体：`fonts.wxss` 的 JupinSerif 只作用于 WXSS；
 * Canvas 2D 必须再用 `loadFontFace({ scopes:['native'] })` 注册一次。
 * 字体源是 TTF（不是 WOFF/WOFF2：官方建议 TTF/WOFF，WOFF2 低版本 iOS 不兼容；真机 Canvas 仍不命中时优先 TTF）。
 * ⭐ 成功一次后缓存，后续分享 / 每次绘制都不再 load；只有失败 / 超时才在下次分享重试。
 * 失败 / 超时继续画（退回系统 serif），不阻塞分享。
 *
 * ⚠️ 金句卡也用这一个（`lib/share-thumb.ts` 也 import 它）：字体只注册一份。
 */
declare const __JUPIN_FONT_SOURCE__: string
const CANVAS_FONT_CLOUD_FILE_ID_KEY = 'jushuo.shareCard.fontFileId.v1'
const CANVAS_FONT_OWNER_KEY = 'jushuo.shareCard.fontOwner.v1'
/**
 * ⭐ 共享字体：**一次上传到云存储，全体用户共用**，绝不能每个用户各传一份。
 *    2026-12-17 用 wxcloud storage:upload 上传到 `share-card/fonts/jupin-serif-v1.ttf`
 *    （dev 环境，32964 字节，与 fonts.wxss 内嵌的 TTF 一致）。
 *    fileID = cloud://<env>.<bucket>/<key>；bucket 从 storage:list 的 Name 取得。
 *    新增环境时先上传同一文件，再把它的 fileID 加进来。
 */
const SHARED_CANVAS_FONT_FILE_IDS: Record<string, string> = {
  'dev-d9gwooc6u41c18bd0':
    'cloud://dev-d9gwooc6u41c18bd0.6465-dev-d9gwooc6u41c18bd0-1258596499/share-card/fonts/jupin-serif-v1.ttf',
}

/**
 * `canvas.loadFont` 在 SDK 3.18.2 上不存在（真机日志证实）；`wx.loadFontFace` + Data URL 又 loaded 但 Canvas 不命中。
 * 剩下的官方路径是 **https URL**：把同一份 TTF base64 写到 USER_DATA → wx.cloud.uploadFile → getTempFileURL → loadFontFace。
 * 本地文件 / fileID / https URL 都是会话级缓存；只有失败才下次重试。
 */
let canvasFontFileReady: Promise<string | null> | null = null
function ensureCanvasFontFile(): Promise<string | null> {
  if (canvasFontFileReady) return canvasFontFileReady
  const source = typeof __JUPIN_FONT_SOURCE__ === 'string' ? __JUPIN_FONT_SOURCE__ : ''
  const base64 = source.match(/;base64,([A-Za-z0-9+/=]+)/)?.[1] ?? ''
  if (!base64) return Promise.resolve(null)
  const filePath = wx.env.USER_DATA_PATH + '/jupin-serif-canvas.ttf'
  const ready = writeBase64(filePath, base64)
    .then(() => filePath)
    .catch((err) => {
      console.warn('[share] JupinSerif 本地 TTF 写入失败', err)
      return null
    })
  canvasFontFileReady = ready
  void ready.then((p) => {
    if (!p && canvasFontFileReady === ready) canvasFontFileReady = null
  })
  return ready
}

function storageText(key: string): string {
  try { return String(wx.getStorageSync(key) || '') } catch { return '' }
}
function setStorageText(key: string, value: string): void {
  try { wx.setStorageSync(key, value) } catch { /* 存不了就下次再换一个 fileID */ }
}
function canvasFontCloudPath(): string {
  let owner = storageText(CANVAS_FONT_OWNER_KEY)
  if (!owner) {
    owner = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    setStorageText(CANVAS_FONT_OWNER_KEY, owner)
  }
  return 'share-card/fonts/' + owner + '/jupin-serif-v1.ttf'
}

interface CloudFontApi {
  uploadFile?: (opts: Record<string, unknown>) => unknown
  getTempFileURL?: (opts: { fileList: string[] }) => Promise<{ fileList?: { tempFileURL?: string }[] }>
}

let canvasFontHttpsReady: Promise<string | null> | null = null
/** 拿到可给 loadFontFace 的 https 字体地址（云端 TTF） */
export function ensureCanvasFontHttpsSource(): Promise<string | null> {
  if (canvasFontHttpsReady) return canvasFontHttpsReady
  const ready = (async (): Promise<string | null> => {
    const cloud = (wx as unknown as { cloud?: CloudFontApi }).cloud
    if (!cloud || typeof cloud.uploadFile !== 'function' || typeof cloud.getTempFileURL !== 'function') return null
    const filePath = await ensureCanvasFontFile()
    if (!filePath) return null
    /** 优先用全体用户共用的一份字体；只有还没共享上传的环境才走“本地首传”（临时兜底） */
    let fileID = SHARED_CANVAS_FONT_FILE_IDS[CLOUD_ENV_ID] ?? ''
    if (!fileID) fileID = storageText(CANVAS_FONT_CLOUD_FILE_ID_KEY)
    if (!fileID) {
      fileID = await new Promise<string>((resolve) => {
        try {
          cloud.uploadFile!({
            cloudPath: canvasFontCloudPath(),
            filePath,
            success: (res: { fileID?: string }) => resolve(String(res?.fileID ?? '')),
            fail: (err: unknown) => {
              console.warn('[share] JupinSerif 字体上传云存储失败', err)
              resolve('')
            },
          })
        } catch (err) {
          console.warn('[share] JupinSerif 字体上传云存储抛错', err)
          resolve('')
        }
      })
      if (fileID) setStorageText(CANVAS_FONT_CLOUD_FILE_ID_KEY, fileID)
    }
    if (!fileID) return null
    try {
      const res = await cloud.getTempFileURL!({ fileList: [fileID] })
      const url = String(res?.fileList?.[0]?.tempFileURL ?? '')
      if (!/^https:\/\//.test(url)) {
        console.warn('[share] JupinSerif 云端字体临时地址不是 https', url)
        return null
      }
      console.info('[share] JupinSerif HTTPS 字体源 =', url)
      return url
    } catch (err) {
      console.warn('[share] JupinSerif 云端字体临时地址失败', err)
      return null
    }
  })()
  canvasFontHttpsReady = ready
  void ready.then((url) => {
    if (!url && canvasFontHttpsReady === ready) canvasFontHttpsReady = null
  })
  return ready
}

/**
 * 画布字体：`fonts.wxss` 的 JupinSerif 只作用于 WXSS；Canvas 2D 必须再用 `wx.loadFontFace` 注册。
 * 字体源：优先云存储 https URL（Data URL + scopes native 真机 loaded 但 Canvas 不命中）；取不到才退回 Data URL。
 * 成功一次后缓存，后续分享 / 每次绘制都不再 load；只有失败 / 超时才在下次分享重试。
 * 失败 / 超时继续画（退回系统 serif），不阻塞分享。
 *
 * ⚠️ 金句卡也用这一个（`lib/share-thumb.ts` 也 import 它）：字体只注册一份。
 */
let fontReady: Promise<boolean> | null = null
export function ensureCanvasFont(): Promise<boolean> {
  if (fontReady) return fontReady
  const ready = (async (): Promise<boolean> => {
    let source = ''
    try { source = (await ensureCanvasFontHttpsSource()) ?? '' } catch { source = '' }
    if (!source) source = typeof __JUPIN_FONT_SOURCE__ === 'string' ? __JUPIN_FONT_SOURCE__ : ''
    const load = (wx as unknown as { loadFontFace?: (opts: Record<string, unknown>) => void }).loadFontFace
    if (!source || typeof load !== 'function') {
      console.warn('[share] JupinSerif 字体源缺失或 wx.loadFontFace 不可用，退回系统 serif')
      return false
    }
    console.info('[share] JupinSerif loadFontFace 源 = ' + (/^https:\/\//.test(source) ? 'HTTPS' : 'DataURL'))
    return await new Promise<boolean>((resolve) => {
      let done = false
      const finish = (ok: boolean): void => {
        if (done) return
        done = true
        resolve(ok)
      }
      const timer = setTimeout(() => {
        console.warn('[share] JupinSerif loadFontFace 超时，退回系统 serif')
        finish(false)
      }, 3000)
      try {
        load({
          /** ⚠️ 不能叫 JupinSerif —— WXSS @font-face 已占用同名家族；用独立 alias 才注册进 Canvas */
          family: 'JupinSerifCanvas',
          source,
          /** 官方示例是 webview + native；只给 native 时真机可能“loaded”但 Canvas 不命中 */
          scopes: ['webview', 'native'],
          desc: { style: 'normal', weight: '400' },
          success: (res: { status?: string } | undefined) => {
            clearTimeout(timer)
            /** ⚠️ success 回调的 res.status 才是「字体加载结果」（loaded / error）；不能看到 success 就当已加载 */
            const status = String(res?.status ?? 'loaded')
            if (status !== 'loaded') {
              console.warn('[share] JupinSerif loadFontFace 状态=' + status + '，退回系统 serif')
              finish(false)
              return
            }
            const sdk = (wx as unknown as { getAppBaseInfo?: () => { SDKVersion?: string } }).getAppBaseInfo?.()?.SDKVersion ?? ''
            console.info('[share] JupinSerif loadFontFace', status, 'SDK=' + sdk)
            finish(true)
          },
          fail: (res: unknown) => {
            clearTimeout(timer)
            console.warn('[share] JupinSerif loadFontFace 失败，退回系统 serif', res)
            finish(false)
          },
        })
      } catch (err) {
        clearTimeout(timer)
        console.warn('[share] JupinSerif loadFontFace 抛错，退回系统 serif', err)
        finish(false)
      }
    })
  })()
  fontReady = ready
  /** 成功才缓存；失败不把一次坏结果留成永久状态，下次分享会再试一次 */
  void ready.then((ok) => {
    /** 真机 Canvas 2D 用单 family 才认（带 fallback 列表会忽略 JupinSerif）；失败才用 UI 同款回退栈 */
    setCanvasSerifFontLoaded(ok)
    if (!ok && fontReady === ready) fontReady = null
  })
  return ready
}

/**
 * 生成分享卡并返回**本地图片路径**。
 * @param model 卡片模型
 * @param qrFile 小程序码本地路径（已由页面取好）
 * @throws 任何一步失败都抛人话，页面弹「暂时不能分享」
 */
export async function exportShareCard(
  model: ShareCardModel,
  qrFile: string,
  presetCanvas?: OffscreenCanvasLike,
): Promise<string> {
  await ensureCanvasFont()
  return exportOffscreenCard(
    {
      width: SHARE_CARD_W * SHARE_CARD_SCALE,
      height: SHARE_CARD_H * SHARE_CARD_SCALE,
      label: '战绩卡',
      draw: async (canvas) => {
        const node = canvas as unknown as ShareCanvasNode
        const ctx = node.getContext('2d')

        console.info('[share] 战绩卡 canvas 字体 family =', canvasSerifFontFamilyOf())

        const [avatar, qr] = await Promise.all([
          /** 头像网络图最多等 2.5s：等不到就画占位字，别让整张卡一直等 */
          loadShareCanvasImage(node, model.avatarUrl, 2500),
          loadShareCanvasImage(node, qrFile, 4000),
        ])
        /** ⚠️ 码没加载出来就不要导出：那会发出一张写着「小程序码」的空框 */
        if (!qr) throw new Error('小程序码图片没加载出来，请重试')

        ctx.setTransform(SHARE_CARD_SCALE, 0, 0, SHARE_CARD_SCALE, 0, 0)
        drawShareCard(ctx, model, { avatar, qr })
      },
      fallbackFile: async (base64) => {
        const filePath = CARD_FILE()
        /** 先删旧图再写（固定文件名），避免系统分享面板读到上一张 / 半张 */
        await unlink(filePath)
        await writeBase64(filePath, base64)
        return filePath
      },
    },
    presetCanvas,
  )
}
