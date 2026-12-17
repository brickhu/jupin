import { participationEntrancePath } from '@jushuo/shared'

import { fetchArticleContent } from './content'
import { fetchParticipation } from './api/client'
import * as me from './store'
import { resolveShareCardAvatar } from './avatar'
import { exportShareCard } from './share-card-export'
import { openShareImageMenu } from './share-image-menu'
import { ensureShareQrFile } from './share-qr'
import { shareCardModelOf } from './share-card'
import type { OffscreenCanvasLike } from './canvas-card-export'

/**
 * ⭐⭐ **分享最佳战绩**（prd §7.11a）—— 从首页 pb 态搬到「最佳战绩」二级页（用户 2026-12-11）。
 *
 * 交互与内容**一点没变**，只是入口换了页面：
 *   ① 原生 ActionSheet 问「带不带语音」；
 *   ② 拉参与记录 + 句子详情，拼分享卡模型；
 *   ③ 离屏画布生成 640×1080 的卡片 → 本地 JPEG；
 *   ④ `wx.showShareImageMenu` 交给系统面板（保存 / 发朋友 / 朋友圈）。
 *
 * ⚠️ **两个选择的本质是两个 URL**：
 *    · 不带语音：`pages/index/index?participation=<id>`
 *    · 带语音：  `pages/index/index?participation=<id>&audio=true`
 *    （只要带 participation 就弹回流浮层、标准音不自动播；带 audio=true 才下发录音）
 * ⚠️ 系统分享面板是原生浮层：**不能由小程序主动关闭**，用户选完 / 取消后由微信自己收起。
 * ⚠️ `sharing` 是**模块级**的（不是页面字段）：两个页面都能触发分享，防连点要跨页面成立。
 */

let sharing = false

/**
 * 打开分享流程。页面只需要 `void shareBestRecord(articleId)`。
 * 重复点击直接忽略（第一张卡还在生成时再点一次会生成两张、弹两次系统面板）。
 */
export async function shareBestRecord(
  articleId: string,
  /** 页面上的真实 <canvas type="2d"> 节点（可取不到 ⇒ 退回离屏画布） */
  shareCanvas?: WechatMiniprogram.Canvas | null,
): Promise<void> {
  if (!articleId || sharing) return
  sharing = true
  try {
    /**
     * ① 先问「带不带语音」—— 用微信原生 ActionSheet（自带取消）。
     *    `tapIndex`：0 = 不带语音，1 = 带语音；取消走 fail（errMsg 含 cancel）。
     */
    const withVoice = await new Promise<boolean | null>((resolve) => {
      wx.showActionSheet({
        itemList: ['分享最佳战绩', '分享最佳战绩及语音'],
        success: (r) => {
          if (r.tapIndex === 0) resolve(false)
          else if (r.tapIndex === 1) resolve(true)
          else resolve(null)
        },
        fail: (e) => {
          const msg = String(e?.errMsg || '')
          if (!/cancel/i.test(msg)) wx.showToast({ title: msg || '打开分享菜单失败', icon: 'none' })
          resolve(null)
        },
      })
    })
    if (withVoice === null) return

    let rec = me.participationOf(articleId).record
    if (!rec) {
      try {
        rec = await fetchParticipation(articleId)
      } catch {
        rec = null
      }
    }
    if (!rec) {
      wx.showToast({ title: '这一句还没有战绩', icon: 'none' })
      return
    }
    let detail: Awaited<ReturnType<typeof fetchArticleContent>> | null = null
    try {
      detail = await fetchArticleContent(articleId)
    } catch {
      /* 详情拿不到：卡片仍可用参与记录里的快照（译文会空着） */
    }
    const user = me.getState().userInfo
    const avatarUrl = await resolveShareCardAvatar(user?.avatarUrl, rec.userId)
    const model = shareCardModelOf({
      record: rec,
      nickname: user?.nickname,
      avatarUrl,
      detail,
      /** ⭐ 语音选择同时决定卡片声波态 + 小程序码 URL */
      voiceOpen: withVoice,
    })

    wx.showLoading({ title: '正在生成分享卡', mask: true })
    try {
      const qrFile = await ensureShareQrFile(rec.id, withVoice)
      /** ⭐ 离屏画布生成 → 保存成本地图片 → 交给系统分享面板（页面里没有 canvas） */
      const tempFilePath = await exportShareCard(
        model,
        qrFile,
        (shareCanvas ?? undefined) as unknown as OffscreenCanvasLike | undefined,
      )
      wx.hideLoading()
      /** ⭐ 图片消息的入口 = 与小程序码完全同一条回流路径（带 voice 时带 audio=true） */
      openShareImageMenu({
        path: tempFilePath,
        entrancePath: participationEntrancePath(rec.id, withVoice),
      })
    } catch (err) {
      wx.hideLoading()
      /** ⚠️ 把服务端原因带出来：真机上"没生成"到底是 404 / 502 / 权限，一眼能分 */
      const raw = String((err as Error)?.message || '').trim()
      const hint = /404|not found|不存在|接口/i.test(raw) ? '\n如果刚更新过功能，请先部署 dev 后端。' : ''
      wx.showModal({
        title: '暂时不能分享',
        content: (raw || '生成分享卡失败，请稍后再试') + hint,
        showCancel: false,
        confirmText: '知道了',
      })
    }
  } finally {
    sharing = false
  }
}

/** 能提供页面级 `<canvas type="2d">` 的宿主（Page 实例 / 测试替身） */
export interface ShareCanvasPage {
  createSelectorQuery(): WechatMiniprogram.SelectorQuery
}

/**
 * ⭐ **页面级分享入口**：先从页面取真实 canvas 2d 节点，再走 `shareBestRecord`。
 *
 * 最佳战绩页 / 首页浏览态的战绩胶囊共用这一条。
 * ⚠️ 离屏 Canvas 2D 的自定义字体在部分设备不生效（loadFontFace 成功也画成系统字体）——
 *    所以两个页面都放了一张移出屏幕的 `<canvas type="2d" id="share-card-canvas">`；
 *    这里查询节点传给 `shareBestRecord`，取不到时它自己回退离屏画布。
 */
export function shareBestRecordFromPage(page: ShareCanvasPage, articleId: string): void {
  console.info('[share] onShare 点击')
  if (!articleId) {
    console.warn('[share] 暂无 articleId，不能分享')
    return
  }
  page
    .createSelectorQuery()
    .select('#share-card-canvas')
    .fields({ node: true, size: true })
    .exec((res) => {
      console.info('[share] share-card-canvas 查询完成', Array.isArray(res) && res.length > 0)
      const node = ((res?.[0] as { node?: WechatMiniprogram.Canvas } | undefined)?.node) ?? null
      if (!node) console.warn('[share] 没取到 share-card-canvas 节点，退回离屏画布')
      else console.info('[share] 战绩卡 canvas 2d = 页面节点')
      void shareBestRecord(articleId, node)
    })
}
