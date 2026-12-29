/**
 * ⭐⭐ **生成并分享金句卡**（prd §7.11b）—— 首页浏览态与句子详情页**共用这一个函数**。
 *
 * 流程：
 *   ① `wx.showLoading('金句卡生成中')`；
 *   ② 取这句的小程序码（`pages/index/index?articleId=<id>`）；
 *   ③ 离屏画布 640×1160 → 本地图片（临时路径优先，兜底写 `quote-card-<id>.jpg`）；
 *   ④ **先 hideLoading** 再 `wx.showShareImageMenu`（原生面板上不能再压 loading）。
 *
 * ⚠️ 调用方只负责把**这一句**的数据传进来（正文 / 译文 / 封面）：两页的取数方式不同，
 *    但卡片完全一样 —— 别再各写一份绘制。
 * ⚠️ `sharing` 是模块级的：两页都可能触发，防连点要跨页面成立。
 */
import { articleEntrancePath } from '@jushuo/shared'

import { exportOffscreenCard } from './canvas-card-export'
import {
  SHARE_CARD_H,
  SHARE_CARD_SCALE,
  SHARE_CARD_W,
  drawQuoteCard,
  loadShareCanvasImage,
  type ShareCanvasNode,
} from './share-card-canvas'
import {
  markQuoteCardInUse,
  pruneQuoteCardFiles,
  releaseQuoteCardInUse,
  writeQuoteCardFile,
} from './share-card-files'
import { ensureCanvasFont } from './share-card-export'
import { openShareImageMenu } from './share-image-menu'
import { ensureArticleQrFile } from './share-qr'
import { quoteCardModelOf } from './share-quote'
import { COPY } from '../copy/zh-CN'

/** 封面加载失败时的默认图（与战绩卡同一张，包内 assets） */
const DEFAULT_COVER = '/assets/share-card-default.jpg'
/** 卡片右上角的麦克风（包内 PNG：canvas 不能解 SVG，图标字体也进不了画布） */
const MIC = '/assets/share-thumb-mic.png'

let sharing = false

export interface QuoteShareSource {
  articleId: string
  /** 这一句的英文正文 */
  text: string
  /** 译文（可空） */
  translation?: string | null
  /** 封面地址（可空；本地 / 网络都行，内部会先落到本地） */
  coverUrl?: string | null
}

/**
 * 打开生成 + 分享流程。页面只需要 `void shareQuoteCard({...})`。
 * 重复触发直接忽略（第一张卡还在生成时再点会生成两张、弹两次系统面板）。
 */
export async function shareQuoteCard(src: QuoteShareSource): Promise<void> {
  const articleId = String(src.articleId ?? '').trim()
  if (!articleId || sharing) return
  sharing = true
  wx.showLoading({ title: COPY.messages.lib.shareQuoteRun.shareQuoteCardTitle, mask: true })
  let filePath = ''
  try {
    await ensureCanvasFont()
    /** ⚠️ 生成前清一次旧图：只在兜底写盘时才有文件要管（见 share-card-files） */
    pruneQuoteCardFiles()

    /**
     * ⚠️ 封面地址由页面**先落成本地**（首页 `coverSrc` / 详情页 `coverUrl` 都已经是本地路径）：
     *    这里不再重复下载 —— canvas 的图片加载器只认本地路径和已配置的 https 域名。
     */
    const model = quoteCardModelOf({
      articleId,
      text: src.text,
      translation: src.translation,
      coverUrl: src.coverUrl,
    })
    const qrFile = await ensureArticleQrFile(articleId)

    filePath = await exportOffscreenCard({
      width: SHARE_CARD_W * SHARE_CARD_SCALE,
      height: SHARE_CARD_H * SHARE_CARD_SCALE,
      label: COPY.messages.lib.shareQuoteRun.shareQuoteCardLabel,
      draw: async (canvas) => {
        const node = canvas as unknown as ShareCanvasNode
        const ctx = node.getContext('2d')
        const [qr, cover, mic] = await Promise.all([
          loadShareCanvasImage(node, qrFile, 4000),
          /** 封面最多等 4s：拿不到就用包内默认图，别让整张卡一直等 */
          loadShareCanvasImage(node, model.coverUrl || DEFAULT_COVER, 4000),
          loadShareCanvasImage(node, MIC, 2000),
        ])
        /** ⚠️ 码没加载出来就不要导出：那会发出一张写着「小程序码」的空框 */
        if (!qr) throw new Error(COPY.messages.common.wxacodeLoadFailed)
        ctx.setTransform(SHARE_CARD_SCALE, 0, 0, SHARE_CARD_SCALE, 0, 0)
        drawQuoteCard(ctx, model, { qr, cover, mic })
      },
      fallbackFile: async (base64) => writeQuoteCardFile(articleId, base64),
    })

    wx.hideLoading()
    /** 面板打开期间这张图不许被轮转删掉 */
    markQuoteCardInUse(filePath)
    openShareImageMenu({
      path: filePath,
      entrancePath: articleEntrancePath(articleId),
      onDone: () => releaseQuoteCardInUse(filePath),
    })
  } catch (err) {
    wx.hideLoading()
    /** ⚠️ 把服务端原因带出来：真机上"没生成"到底是 404 / 502 / 权限，一眼能分 */
    const raw = String((err as Error)?.message || '').trim()
    /**
     * ⚠️ 路由还没上线时，网关回的是 text/plain 的 `404 Not Found` —— 客户端拿不到信封，
     *    最终只会得到一句笼统的「请求失败」（见 api/client.ts 的 handleResponse）。
     *    所以「请求失败」也要带上这条提示，否则真机上根本看不出是后端没部署。
     */
    const hint = /404|not found|不存在|接口|请求失败/i.test(raw) ? COPY.messages.common.devDeployHint : ''
    wx.showModal({
      title: COPY.messages.lib.shareQuoteRun.shareQuoteCardTitle2,
      content: (raw || COPY.messages.lib.shareQuoteRun.shareQuoteCard) + hint,
      showCancel: false,
      confirmText: COPY.messages.common.gotIt,
    })
  } finally {
    sharing = false
  }
}
