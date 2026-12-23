import { energyDisplay } from '@jushuo/shared'
import { compactNumber, streakDaysText } from '../../lib/number-format'
import type { CookieView, UserProfileResponse } from '@jushuo/shared'

import { fetchUserProfile } from '../../lib/api/client'
import { resolveAvatarSrc } from '../../lib/avatar'
import { hashAvatarUrl } from '../../lib/hash-avatar'
import { openEnergyPage } from '../../lib/challenges'
import { openJoinPage, refreshMe } from '../../lib/join'
import { navPadTop, notifyNavScroll } from '../../lib/nav'
import * as me from '../../lib/store'
import { openCookiesPage } from '../../lib/challenges'

/**
 * ⭐ 「个人主页」—— **按用户 id 取一份数据**，一页一套渲染。
 *
 * ⚠️⚠️ 没有「本人视角 / 访客视角」之分：`?u=<id>` 就是这一页的地址，
 *    转发出去谁打开看到的都是同一个人的主页（包括我自己那份）：
 *      · 带 ?u=<id> → 看那一份
 *      · 不带       → 看自己的（我的 id 来自 store 里的 profile）
 * ⚠️ 数据只有**一个来源**：GET /api/profile/:id（服务端按 id 给一份快照），
 *    所以每次 onShow 都现取 —— 刚读完一句回到这一页，数字必然是新的。
 *    （之前这里是「自己读 store、别人走接口」两条路，那等于两套真相。）
 * ⚠️ 唯一的例外是**还没有我的 id**（服务端还不认识我）：没有主页可取，
 *    头部画「加入」（见 wxml），其余不画 —— 那不是错误，是还没加入。
 *
 * ⚠️ 这一页**不放**「连战记录 / 参与场次 / 我的挑战」入口：
 *    它们是**看的人的私有列表**，而这一页是给所有人看的。
 *    入口在用户面板的菜单里（那里本来就有这三项）。
 */

/** 当前已换址的 fileID —— 用来丢弃「换到一半又被换掉」的旧结果 */
let avatarKey = ''

interface CookieRow {
  key: string
  icon: string
  name: string
  value: string
  /** 一句话说明这个数是什么 —— 不解释的话"两个饼干数"会让人以为是重复的 */
  blurb: string
}

/**
 * ⭐ **两个位置**：累计获得（只增）+ 可用（可花）。它们都是**饼干**；
 *    「看得见自己在变好」的累计归**积分**（页面单独一行，prd §7.6a）。
 *
 * ⚠️ 两个数共用同一个 🍪 符号，所以必须各配一句说明，否则会被当成重复。
 */
function toCookieRows(cookies: CookieView | undefined): CookieRow[] {
  const c = cookies ?? { total: 0, balance: 0 }
  return [
    {
      key: 'total',
      icon: '🍪',
      name: '累计获得',
      value: compactNumber(c.total),
      blurb: '确认成绩后拿到的饼干总数（新句首次、破前高、连战每满 7 天）；**只增不减**，花掉不影响它',
    },
    {
      key: 'balance',
      icon: '🥛',
      name: '可用饼干',
      value: compactNumber(c.balance),
      blurb: '可以用来补签、吃饼干补能量（消耗饼干；数值待重算）',
    },
  ]
}

Page({
  data: {
    navTop: 0,
    /** 正在取那一份主页 */
    loading: true,
    /** 取不到时的文案（id 不存在 / 账号被关 / 网络失败） */
    error: '',
    /** 有没有主页可画（false = 还没有我的 id ⇒ 还没加入） */
    hasProfile: true,
    nickname: '',
    /** 没有头像 ⇒ 由 user id 生成的 hash-avatar；初值先给 anon，避免首帧闪默认图 */
    avatarSrc: hashAvatarUrl('anon'),
    /** ⭐ 能量 / 解冻卡只有本人才有（别人的主页服务端返回 null）—— 决定那一行显不显示 */
    hasEnergy: false,
    /** ⭐ 是不是我自己 —— 决定饼干那两行能不能点进流水 */
    isMe: false,
    /** ⭐ 能量那一行的完整文案（♾️ 或百分比 + 截止日），端侧不在 WXML 里拼 */
    energyLine: '',
    streakDays: 0,
    streakText: '0天',
    conqueredCount: 0,
    rounds: 0,
    /** ⭐ 积分（只增不减的参与累积，prd §7.6a） */
    pointsText: '0',
    cookieRows: [] as CookieRow[],
  },

  /** 这一页要看谁的：URL 里的 `u`；0 = 不带参数（看自己的） */
  targetId: 0,
  /** 这次真正取的是谁 —— 分享路径用它（targetId 或我自己的 id） */
  viewId: 0,

  onLoad(query: Record<string, string | undefined>) {
    this.setData({ navTop: navPadTop() })

    /**
     * ⭐ 打开右上角「转发 / 分享到朋友圈」菜单。
     * ⚠️ 菜单只是入口，真正决定分享内容的是 onShareAppMessage / onShareTimeline
     *    （与 pages/challenge 同一套）。
     */
    wx.showShareMenu?.({ menus: ['shareAppMessage', 'shareTimeline'] })

    this.targetId = Number(query.u ?? '') || 0
  },

  /**
   * ⚠️ 用 onShow 而不是 onLoad：从朗读页挑战完回来时，这一页的数字必须是新的。
   */
  onShow() {
    void this.load()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  /** 取这一页要看的那一份（同一个 id 对所有人都返回同一份） */
  async load() {
    if (!this.targetId) {
      /**
       * 不带参数 = 看自己的：id 来自 store 里那份 /me。
       * ⚠️ 顺手让 store 刷一次（用户面板与导航栏都靠它）；刷到了 id 就补取一次 ——
       *    否则这一页会停在「加入」上，要等用户离开再进来才看得到自己的主页。
       */
      void refreshMe().then(() => {
        if (!this.viewId && me.getState().userInfo?.id) void this.load()
      })
    }

    const id = this.targetId || me.getState().userInfo?.id || 0
    this.viewId = id
    if (!id) {
      // ⚠️ 没有 id 不是「取不到」：那是「还没加入」，画「加入」，其余不画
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
    const self = me.getState().userInfo
    const d = energyDisplay(self?.energy ?? 0, self?.energyInfiniteUntil)
    this.setData({
      loading: false,
      error: '',
      hasProfile: true,
      nickname: (p.nickname ?? '').trim() || '未设置昵称',
      /**
       * ⚠️ 能量是**账号余额**，不在公开主页那一条里（公开接口只给公开数据）。
       *    所以看自己主页时，这两个数从「我是谁」那一份取（store 里的 /api/user/me）；
       *    看别人的主页时没有这一份 —— 那一行不显示（hasEnergy=false）。
       */
      hasEnergy: self?.id === p.id,
      isMe: self?.id === p.id,
      energyLine: d.infinite ? '⚡ 能量 ♾️（' + d.endText + '）' : '⚡ 能量 ' + d.text,
      streakDays: p.streakDays,
      streakText: streakDaysText(p.streakDays),
      conqueredCount: p.conqueredCount,
      rounds: p.challengedRounds,
      pointsText: compactNumber(p.points),
      cookieRows: toCookieRows(p.cookies),
    })
    this.loadAvatar(p.avatarUrl ?? '', p.id)
  },

  /**
   * ⭐ 去「我的饼干」看流水。
   * ⚠️ 只在**看自己**的时候可用（见 WXML 里的 isMe）——
   *    别人的余额是公开的，但流水是私事。
   */
  onOpenCookies() {
    if (!this.data.isMe) return
    // ⚠️ 走共用的 openCookiesPage（它带去重）—— 与用户面板那处入口同一个函数
    openCookiesPage()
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

  /** 头部那个「加入」—— 进补昵称 / 头像那一页（判据见 load()：还没有我的 id） */
  onJoin() {
    openJoinPage()
  },

  /** 能量那一行 —— 与用户面板同一个去处（解冻卡没有独立页面，入口在连战记录里） */
  onEnergy() {
    openEnergyPage()
  },

  /** ⭐ 转发给好友 —— 路径就是**这一页**（带 ?u=<id>） */
  onShareAppMessage() {
    return {
      title: this.data.nickname + ' 的句拼主页',
      path: '/pages/profile/profile?u=' + this.viewId,
    }
  },

  /** ⭐ 分享到朋友圈 —— 朋友圈只能用 query 带参数 */
  onShareTimeline() {
    return { title: this.data.nickname + ' 的句拼主页', query: 'u=' + this.viewId }
  },
})
