import type { UserProfileResponse } from '@jushuo/shared'

import { fetchUserProfile, followUser, unfollowUser } from '../../lib/api/client'
import { ensureAuthed } from '../../lib/auth'
import { resolveAvatarSrc } from '../../lib/avatar'
import { hashAvatarUrl } from '../../lib/hash-avatar'
import { openJoinPage, refreshMe } from '../../lib/join'
import { navPadTop, notifyNavScroll } from '../../lib/nav'
import {
  buildLevelRows,
  buildWeekChart,
  compactParts,
  type ProfileLevelRow,
  type WeekChartView,
} from '../../lib/profile-view'
import * as me from '../../lib/store'

/**
 * ⭐ 「个人主页」—— 按**用户 id** 取一份（prd §7.10，2026-12-25 设计稿 v3）。
 *
 * ⚠️ 公开主页：谁打开都一样；跟着「看的人」变的只有 `isSelf` / `isFollowing` / weekly.viewer。
 *    · `?u=<id>` → 看那一份；不带 → 看自己的（id 从 store 里取）；
 *    · 本人不画关注按钮，也不画「你」的第二条线（服务端已把 viewer 置 null）。
 * ⚠️ 数据只有**一个来源**：GET /api/profile/:id；onShow 每次都现取。
 * ⚠️ 页面不显示能量 / 饼干 / 挑战回合 —— 这些不属于这张对外 performance 名片。
 *    分享按钮只在本人主页（与关注按钮同一位置）；访客主页只显示关注。
 *    个人简介在页面最尾部，`bio` trim 后非空才显示（没有就整块不渲染）。
 */

/** 当前已换址的 fileID —— 用来丢弃「换到一半又被换掉」的旧结果 */
let avatarKey = ''

Page({
  data: {
    navTop: 0,
    loading: true,
    error: '',
    hasProfile: true,
    nickname: '',
    avatarSrc: hashAvatarUrl('anon'),
    isSelf: false,
    isFollowing: false,
    followBusy: false,
    followingCount: 0,
    followerCount: 0,
    showFollowButton: false,
    showShareButton: false,
    /** ⭐ 个人简介：trim 后为空就是没有，尾部整块不渲染 */
    bioText: '',
    conqueredCount: 0,
    pointsMain: '0',
    pointsSuffix: '',
    streakDays: 0,
    weekChart: null as WeekChartView | null,
    levelRows: [] as ProfileLevelRow[],
  },

  /** 这一页要看谁的：URL 里的 `u`；0 = 不带参数（看自己的） */
  targetId: 0,
  /** 这次真正取的是谁 —— 拉头像等用 */
  viewId: 0,

  onLoad(query: Record<string, string | undefined>) {
    this.setData({ navTop: navPadTop() })
    this.targetId = Number(query.u ?? '') || 0
    /** 分享入口只在本人主页：取到 isSelf 之前先收起菜单，避免访客看到转发入口。 */
    wx.hideShareMenu?.()
  },

  onShow() {
    void this.load()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  /** 取这一页要看的那一份（同一个 id 对所有人都返回同一份；viewer 决定「你」和关注态） */
  async load() {
    if (!this.targetId) {
      // 不带参数 = 看自己的：id 来自 store 里那份 /me；顺手让 store 刷一次
      void refreshMe().then(() => {
        if (!this.viewId && me.getState().userInfo?.id) void this.load()
      })
    }

    const id = this.targetId || me.getState().userInfo?.id || 0
    this.viewId = id
    if (!id) {
      // ⚠️ 没有 id 不是「取不到」：那是「还没加入」
      this.setData({ loading: false, hasProfile: false, error: '', nickname: '还没加入句拼' })
      return
    }

    this.setData({ loading: true, error: '' })
    try {
      this.render(await fetchUserProfile(id))
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || String(err) })
    }
  },

  /** 服务端那一份 → 展示视图（**唯一的渲染入口**） */
  render(p: UserProfileResponse) {
    const points = compactParts(p.points)
    this.setData({
      loading: false,
      error: '',
      hasProfile: true,
      nickname: (p.nickname ?? '').trim() || '未设置昵称',
      isSelf: p.isSelf,
      isFollowing: p.isFollowing,
      followBusy: false,
      followingCount: p.followingCount,
      followerCount: p.followerCount,
      showFollowButton: !p.isSelf,
      showShareButton: p.isSelf,
      bioText: (p.bio ?? '').trim(),
      conqueredCount: p.conqueredCount,
      pointsMain: points.main,
      pointsSuffix: points.suffix,
      streakDays: p.streakDays,
      weekChart: buildWeekChart(p.weekly),
      levelRows: buildLevelRows(p.levelStats),
    })
    if (p.isSelf) {
      wx.showShareMenu?.({ menus: ['shareAppMessage', 'shareTimeline'] })
    } else {
      wx.hideShareMenu?.()
    }
    this.loadAvatar(p.avatarUrl ?? '', p.id)
  },

  /** 重试（加载失败那一屏） */
  onRetry() {
    void this.load()
  },

  /**
   * ⚠️ 库里存的是 cloud:// fileID，不能直接给 <image src> —— 先换成临时地址。
   *    换址期间头像可能又被换掉，回来的是旧地址就不覆盖（比 fileID）。
   */
  loadAvatar(fileId: string, userId: number | string) {
    const key = fileId ? 'file:' + fileId : 'hash:' + userId
    if (key === avatarKey) return
    avatarKey = key
    /** ⭐ 没有头像 ⇒ 立刻显示 id 生成的 hash-avatar；真实头像换址到了再覆盖 */
    this.setData({ avatarSrc: hashAvatarUrl(userId) })
    if (!fileId) return
    void resolveAvatarSrc(fileId, userId).then((url) => {
      if (avatarKey === key) this.setData({ avatarSrc: url })
    })
  },

  /** 还没有账号时：进加入页 */
  onJoin() {
    openJoinPage()
  },

  /**
   * 关注 / 取关（prd §7.10）。
   * ⚠️ 先走通用门禁：未加入 / 未登录会被送去加入页，不直接撞 401/403。
   * ⚠️ 写接口本身幂等；响应里的 followerCount 是写完后的权威值，拿来覆盖本地。
   */
  async onFollowTap() {
    if (this.data.followBusy || !this.data.showFollowButton) return
    this.setData({ followBusy: true })
    const auth = await ensureAuthed()
    if (auth !== 'joined') {
      this.setData({ followBusy: false })
      if (auth === 'unknown') wx.showToast({ title: '网络不太好，请再试一次', icon: 'none' })
      return
    }
    try {
      const result = this.data.isFollowing
        ? await unfollowUser(this.viewId)
        : await followUser(this.viewId)
      this.setData({
        isFollowing: result.following,
        followerCount: result.followerCount,
        followBusy: false,
      })
    } catch (err) {
      this.setData({ followBusy: false })
      wx.showToast({ title: (err as Error).message || '操作失败', icon: 'none' })
    }
  },

  /** 右上角「？」的口径说明 */
  onWeekHelp() {
    const hasViewer = !!this.data.weekChart?.hasViewer
    wx.showModal({
      title: '近 7 日表现',
      content:
        '每天获得的积分，按北京时间自然日汇总。朗读积分归提交当天，背单词积分归结算当天。' +
        (hasViewer ? '橙线是 TA，灰线是你。' : ''),
      showCancel: false,
      confirmText: '知道了',
    })
  },

  /** ⭐ 本人主页的「分享」按钮（open-type=share）：分享的是个人主页地址。 */
  onShareAppMessage() {
    return {
      title: this.data.nickname + ' 的句拼主页',
      path: '/pages/profile/profile?u=' + this.viewId,
    }
  },

  /** 朋友圈只能用 query 带参数 */
  onShareTimeline() {
    return { title: this.data.nickname + ' 的句拼主页', query: 'u=' + this.viewId }
  },
})
