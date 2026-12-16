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
  setCanvasSerifFontFamily,
  setCanvasSerifFontLoaded,
  type ShareCanvasNode,
} from './share-card-canvas'
import { exportOffscreenCard, unlink, writeBase64, type OffscreenCanvasLike } from './canvas-card-export'
import type { ShareCardModel } from './share-card'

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
let fontReady: Promise<boolean> | null = null
export function ensureCanvasFont(): Promise<boolean> {
  if (fontReady) return fontReady
  const ready = new Promise<boolean>((resolve) => {
    const source = typeof __JUPIN_FONT_SOURCE__ === 'string' ? __JUPIN_FONT_SOURCE__ : ''
    const load = (wx as unknown as { loadFontFace?: (opts: Record<string, unknown>) => void }).loadFontFace
    if (!source || typeof load !== 'function') {
      console.warn('[share] JupinSerif 字体源缺失或 wx.loadFontFace 不可用，退回系统 serif')
      resolve(false)
      return
    }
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
        family: 'JupinSerif',
        source,
        global: true,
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
 * `wx.loadFontFace` + base64 在真机 Canvas 2D 上一直不命中（loaded 但画出来是系统黑体）。
 * Canvas 2D 的 `canvas.loadFont` 只认**本地文件路径**：把同一份 TTF 写进 USER_DATA，再交给 canvas 注册。
 * 文件每个 app 生命周期只写一次（成功或失败均缓存；失败下次导出再试）。
 */
let canvasFontFileReady: Promise<string | null> | null = null
export function ensureCanvasFontFile(): Promise<string | null> {
  if (canvasFontFileReady) return canvasFontFileReady
  const source = typeof __JUPIN_FONT_SOURCE__ === 'string' ? __JUPIN_FONT_SOURCE__ : ''
  const base64 = source.match(/;base64,([A-Za-z0-9+/=]+)/)?.[1] ?? ''
  if (!base64) {
    console.warn('[share] JupinSerif 字体源缺失，无法写本地 TTF')
    return Promise.resolve(null)
  }
  const filePath = wx.env.USER_DATA_PATH + '/jupin-serif-canvas.ttf'
  const ready = writeBase64(filePath, base64)
    .then(() => {
      console.info('[share] JupinSerif 本地 TTF 已写入', filePath)
      return filePath
    })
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

/** 一张 canvas 只调一次 canvas.loadFont（WeakMap 缓存）；返回字体族名 / null */
const canvasFontFamilyCache = new WeakMap<object, string>()
export async function loadCanvasFontLocal(canvas: OffscreenCanvasLike): Promise<string | null> {
  const cached = canvasFontFamilyCache.get(canvas)
  if (cached) return cached
  const path = await ensureCanvasFontFile()
  if (!path) return null
  const loadFont = (canvas as unknown as {
    loadFont?: (filePath: string, fallbackFamily?: string) => string
  }).loadFont
  if (typeof loadFont !== 'function') {
    console.warn('[share] 当前 canvas 没有 loadFont（基础库不支持），继续用 loadFontFace 的结果')
    return null
  }
  try {
    let family = loadFont.call(canvas, path)
    if (typeof family !== 'string' || !family.trim()) {
      /** 有的基础库版本要第二参；成功后返回空，用文档里的别名兜底 */
      loadFont.call(canvas, path, 'JupinSerif')
      family = 'JupinSerif'
    }
    const name = String(family ?? '').trim()
    if (!name) return null
    canvasFontFamilyCache.set(canvas, name)
    /** ⚠️ 直接用 canvas.loadFont 返回的内部 family（不能再写 CSS 别名） */
    setCanvasSerifFontFamily(name)
    /** 真机注册后要喘一口气再画（社区实踩约 120ms） */
    await new Promise<void>((r) => setTimeout(r, 120))
    console.info('[share] canvas.loadFont 成功 family =', name)
    return name
  } catch (err) {
    console.warn('[share] canvas.loadFont 失败', err)
    return null
  }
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

        /**
         * ⭐ 先走 Canvas 2D 自己的 `canvas.loadFont(本地 TTF)`（USER_DATA）。
         *    `wx.loadFontFace` + base64 在真机一直 loaded 但 canvas 不命中；loadFont 返回的内部 family 直接用于 ctx.font。
         */
        const localFamily = await loadCanvasFontLocal(canvas)
        console.info(
          '[share] 战绩卡 canvas 字体 family =',
          canvasSerifFontFamilyOf(),
          localFamily ? '(canvas.loadFont)' : '(loadFontFace)',
        )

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
