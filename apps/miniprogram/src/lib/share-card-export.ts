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
  loadShareCanvasImage,
  type ShareCanvasNode,
} from './share-card-canvas'
import { exportOffscreenCard, unlink, writeBase64 } from './canvas-card-export'
import type { ShareCardModel } from './share-card'

/** 固定文件名：每次覆盖上一张，避免 USER_DATA_PATH 越攒越多 */
const CARD_FILE = () => wx.env.USER_DATA_PATH + '/share-card-latest.jpg'

/** 封面加载失败时的默认图（放在包内 assets，构建时自动拷贝） */
const DEFAULT_COVER = '/assets/share-card-default.jpg'

/**
 * 画布字体：`fonts.wxss` 的 JupinSerif 只作用于 WXSS；
 * Canvas 2D 必须再用 `loadFontFace({ scopes:['native'] })` 注册一次。
 * 失败 / 超时都继续画（退回系统 serif），不阻塞分享。
 *
 * ⚠️ 金句卡也用这一个（`lib/share-thumb.ts` 也 import 它）：字体只注册一份。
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

/**
 * 生成分享卡并返回**本地图片路径**。
 * @param model 卡片模型
 * @param qrFile 小程序码本地路径（已由页面取好）
 * @throws 任何一步失败都抛人话，页面弹「暂时不能分享」
 */
export async function exportShareCard(model: ShareCardModel, qrFile: string): Promise<string> {
  await ensureCanvasFont()
  return exportOffscreenCard({
    width: SHARE_CARD_W * SHARE_CARD_SCALE,
    height: SHARE_CARD_H * SHARE_CARD_SCALE,
    label: '战绩卡',
    draw: async (canvas) => {
      const node = canvas as unknown as ShareCanvasNode
      const ctx = node.getContext('2d')

      const [avatar, qr, cover] = await Promise.all([
        /** 头像网络图最多等 2.5s：等不到就画占位字，别让整张卡一直等 */
        loadShareCanvasImage(node, model.avatarUrl, 2500),
        loadShareCanvasImage(node, qrFile, 4000),
        /** 句子封面：最多等 4s；失败时下面用包内默认图兜底 */
        loadShareCanvasImage(node, model.coverUrl, 4000),
      ])
      /** ⚠️ 码没加载出来就不要导出：那会发出一张写着「小程序码」的空框 */
      if (!qr) throw new Error('小程序码图片没加载出来，请重试')

      ctx.setTransform(SHARE_CARD_SCALE, 0, 0, SHARE_CARD_SCALE, 0, 0)
      const coverForCard = cover ?? (await loadShareCanvasImage(node, DEFAULT_COVER, 2000))
      drawShareCard(ctx, model, { avatar, qr, cover: coverForCard })
    },
    fallbackFile: async (base64) => {
      const filePath = CARD_FILE()
      /** 先删旧图再写（固定文件名），避免系统分享面板读到上一张 / 半张 */
      await unlink(filePath)
      await writeBase64(filePath, base64)
      return filePath
    },
  })
}
