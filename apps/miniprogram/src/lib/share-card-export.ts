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
import { SHARE_FONT_URL } from '../config'
import { COPY } from '../copy/zh-CN'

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
/** 稳定的共享字体 URL（tools/deploy-cloud.mjs 上传后写入 .env → build define → config）。 */
export function ensureCanvasFontHttpsSource(): Promise<string | null> {
  const url = SHARE_FONT_URL
  return Promise.resolve(/^https:\/\//.test(url) ? url : null)
}

/**
 * 画布字体：`fonts.wxss` 的 JupinSerif 只作用于 WXSS；Canvas 2D 必须再用 `wx.loadFontFace` 注册。
 * 字体源：优先环境初始化上传到对象存储 CdnDomain 的稳定 https URL；失败再尝试包内 Data URL（fallback）。
 * 成功一次后缓存，后续分享 / 每次绘制都不再 load；只有失败 / 超时才在下次分享重试。
 * 失败 / 超时继续画（退回系统 serif），不阻塞分享。
 *
 * ⚠️ 金句卡也用这一个（`lib/share-thumb.ts` 也 import 它）：字体只注册一份。
 */
type LoadFontFace = (opts: Record<string, unknown>) => void
type FontSourceKind = 'HTTPS' | 'DataURL'

/** 对一个字体源调 loadFontFace（3 秒超时）；只有 status === 'loaded' 才算成功 */
function loadCanvasFontSource(load: LoadFontFace, source: string, kind: FontSourceKind): Promise<boolean> {
  console.info('[share] JupinSerif loadFontFace 源 = ' + kind)
  return new Promise<boolean>((resolve) => {
    let done = false
    const finish = (ok: boolean): void => {
      if (done) return
      done = true
      resolve(ok)
    }
    const timer = setTimeout(() => {
      console.warn('[share] JupinSerif loadFontFace 超时（' + kind + '）')
      finish(false)
    }, 3000)
    try {
      load({
        /** ⚠️ 不能叫 JupinSerif —— WXSS @font-face 已占用同名家族；用独立 alias 才注册进 Canvas */
        family: 'JupinSerifCanvas',
        source,
        /** 官方示例是 webview + native */
        scopes: ['webview', 'native'],
        desc: { style: 'normal', weight: '400' },
        success: (res: { status?: string } | undefined) => {
          clearTimeout(timer)
          /** ⚠️ success 回调的 res.status 才是「字体加载结果」（loaded / error）；不能看到 success 就当已加载 */
          const status = String(res?.status ?? 'loaded')
          if (status !== 'loaded') {
            console.warn('[share] JupinSerif loadFontFace 状态=' + status + '（' + kind + '）')
            finish(false)
            return
          }
          const sdk = (wx as unknown as { getAppBaseInfo?: () => { SDKVersion?: string } }).getAppBaseInfo?.()?.SDKVersion ?? ''
          console.info('[share] JupinSerif loadFontFace', status, 'SDK=' + sdk)
          finish(true)
        },
        fail: (res: unknown) => {
          clearTimeout(timer)
          console.warn('[share] JupinSerif loadFontFace 失败（' + kind + '）', res)
          finish(false)
        },
      })
    } catch (err) {
      clearTimeout(timer)
      console.warn('[share] JupinSerif loadFontFace 抛错（' + kind + '）', err)
      finish(false)
    }
  })
}

let fontReady: Promise<boolean> | null = null
export function ensureCanvasFont(): Promise<boolean> {
  if (fontReady) return fontReady
  const ready = (async (): Promise<boolean> => {
    const load = (wx as unknown as { loadFontFace?: LoadFontFace }).loadFontFace
    if (typeof load !== 'function') {
      console.warn('[share] wx.loadFontFace 不可用，退回系统 serif')
      return false
    }
    /**
     * 字体源顺序：
     *   1. 环境初始化上传到对象存储 CdnDomain 的稳定 https URL（正常路径）
     *   2. 包内 fonts.wxss 的 Data URL（CDN 不可用 / 没配置 URL / loadFontFace 失败时的 fallback）
     * 任一源 loaded 才算成功；两个都失败才用系统 serif 回退栈。
     */
    const sources: { kind: FontSourceKind; source: string }[] = []
    try {
      const https = await ensureCanvasFontHttpsSource()
      if (https) sources.push({ kind: 'HTTPS', source: https })
    } catch { /* 继续 fallback */ }
    const data = typeof __JUPIN_FONT_SOURCE__ === 'string' ? __JUPIN_FONT_SOURCE__ : ''
    if (data && !sources.some((s) => s.source === data)) sources.push({ kind: 'DataURL', source: data })
    if (sources.length === 0) {
      console.warn('[share] JupinSerif 没有可用字体源，退回系统 serif')
      return false
    }
    for (let i = 0; i < sources.length; i++) {
      const ok = await loadCanvasFontSource(load, sources[i]!.source, sources[i]!.kind)
      if (ok) return true
      if (i + 1 < sources.length) {
        console.warn('[share] JupinSerif ' + sources[i]!.kind + ' 字体源失败，改用 ' + sources[i + 1]!.kind + ' fallback')
      }
    }
    return false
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
      label: COPY.messages.lib.shareCardExport.exportShareCardLabel,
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
        if (!qr) throw new Error(COPY.messages.common.wxacodeLoadFailed)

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
