import type { StreakView } from '@jushuo/shared'

import { BRAND, energyDisplay } from '@jushuo/shared'
import { BUILD_TIME, ENV, ENV_VERSION, MP_VERSION } from '../../config'
import { fetchMe, fetchVocabSummary, fetchWordStats, listFavorites } from '../../lib/api/client'
import { openJoinPage, openProfilePage } from '../../lib/join'
import { resolveAvatarSrc } from '../../lib/avatar'
import { hashAvatarUrl } from '../../lib/hash-avatar'
import {
  openCollectionPage,
  openCookiesPage,
  openEnergyPage,
  openParticipationsPage,
  openPointsPage,
  openProfileHomePage,
  openStreakPage,
  openVocabPage,
  openWordStatsPage,
} from '../../lib/challenges'
import * as me from '../../lib/store'
import { compactNumber, streakDaysText } from '../../lib/number-format'

import { ringDataUri } from '../../lib/ring'
import { COPY } from '../../copy/zh-CN'
import { footerLabel } from '../../lib/user-sheet-footer'

/**
 * 组件实例上的**私有字段**（不参与渲染）。
 * ⚠️ 为什么不用 this.xxx / 为什么不放 data —— 见 nav-bar.ts 里同一段说明。
 */
interface Internals {
  unsub: (() => void) | null
  /** 当前已换址的 fileID —— 用来丢弃"换到一半又被换掉"的旧结果 */
  avatarKey: string
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.unsub === undefined) p.unsub = null
  if (p.avatarKey === undefined) p.avatarKey = ''
  return p
}


/**
 * 全局用户面板。
 *
 * ⚠️ 数据只有两个来源，都不在本组件里自己算：
 *    · 战绩 / 解冻卡 —— 全局 store 的 streak（服务端算好的视图）
 *    · 头像 / 昵称 / 已征服数 —— store 的 profile
 */
/**
 * 用户面板的菜单（顺序即显示顺序）。
 *
 * ⚠️ icon 写 **iconify 名**（唯一名单：lib/icon-names.ts）—— 这样"有哪些图标"
 *    只有一处，不在页面里手写字体类名。
 */
interface MenuEntry {
  key: string
  icon: string
  text: string
  label?: string
  disabled?: boolean
}

const MENU: MenuEntry[] = [
    { key: 'participations', icon: 'coolicons:chat-circle-quote-sharp', text: COPY.messages.components.userSheet.menuText },
    { key: 'collection', icon: 'local:heart-outline', text: COPY.messages.components.userSheet.menuText2 },
    /**
     * ⭐ 生词本（prd §7.12）—— 右侧灰字是「今天 N」（有待复习才显示）。
     * ⚠️ 图标是 bookmark 空心态：生词本是"收起来的词"，与收藏同一个语义家族。
     */
    { key: 'vocab', icon: 'mdi:bookmark-outline', text: COPY.messages.components.userSheet.menuText3 },
    /**
     * ⭐ 「读过的单词」（prd §7.15，用户 2026-12-29 定）—— 原「学习统计」占位改为可点入口，
     *    右侧显示读过的单词总量；二级页列出所有单词、累计次数和平均分。
     */
    { key: 'wordStats', icon: 'keyline-icons:whole-word-sharp', text: COPY.messages.components.userSheet.menuText4 },
    /** ⭐ 个人主页永远排最后（设计稿顺序：读过的 / 收藏的 / 生词复习 / 单词统计 / 个人主页） */
    { key: 'home', icon: 'mdi:home', text: COPY.messages.components.userSheet.menuText5 },
  ]

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    show: {
      type: Boolean,
      value: false,
      observer(v: boolean) {
        /** ⚠️ 外壳（遮罩/抓手/滑动）在 half-screen-dialog 组件里 —— 这里只负责数据。 */
        if (v) {
          this.refreshView()
          void this.refresh()
        }
      },
    },
  },

  data: {
    copy: COPY.components.userSheet,
    /**
     * ⭐ 底部小字：生产环境（正式版 / 体验版）显示「句拼 + 线上版本号」；
     *    本地与开发版显示「构建 + 构建时刻」，用于排查"真机看到的是旧包"。
     */
    footerText: footerLabel({
      env: ENV,
      envVersion: ENV_VERSION,
      version: MP_VERSION,
      buildTime: BUILD_TIME,
      brandName: BRAND.name,
      buildPrefix: COPY.components.userSheet.buildPrefix,
    }),
    nickname: COPY.messages.common.noNickname,
    /** 有没有起过名字 —— 决定点进去的是「补资料」还是「修改资料」 */
    named: false,
    avatarUrl: '',
    /**
     * 头像的**可显示地址** —— 库里存的是 cloud:// fileID，要先换一次。
     * ⭐ 没有头像 ⇒ 由 user id 生成的 hash-avatar；初值先给 anon，避免首帧闪默认图。
     */
    avatarSrc: hashAvatarUrl('anon'),
    conqueredCount: 0,
    /**
     * ⚠️⚠️ 这里**曾经有过**一个 `growth: { self, diligence, standout }` 默认值 ——
     *    **三维成长值（自我超越 / 坚持不懈 / 人中翘楚）已整体废弃**：
     *    `users` 表那三列已删、`SubmitResponse` 也不再下发（代码里 `grep growth_` 为空）。
     *    ⚠️ 它当时就是个**僵尸字段**：模板从来没渲染过、全仓也没有赋值点。
     *    ⇒ 别再把它加回来；面板的职责是**找入口**（见下面 menu），不是读数。
     */
    /**
     * ⭐ 菜单项。
     * ⚠️ 通知入口不在这个面板里（用户 2026-12-28 定）：只留首页浏览态底部的「N 条未读」。
     * ⚠️ 图标写的是 **iconify 名**（不是 emoji）：彩色 emoji 在深浅底上会打架，
     *    图标字体跟随文字颜色。名单见 lib/icon-names.ts（自动生成）。
     *    ⚠️ 直接把名字交给 <ui-icon name="…"> 渲染 —— wxml 拿不到 TS 函数，
     *      所以这里不能存"类名"，只能存名字。
     */
    menu: [] as MenuEntry[],
    /** ⭐ 三张卡与菜单的数字（全部来自 store / 收藏接口） */
    challengedCount: 0,
    challengedRounds: 0,
    streakDays: 0,
    favoritesCount: 0,
    /** ⭐ 今天到期的生词数（菜单右侧「今天 N」） */
    vocabDueCount: 0,
    /** ⭐ 读过的单词总量（菜单「读过的单词」右侧数字） */
    wordCount: 0,
    /** ⭐ 当前积分（只增不减；统计卡第一格入口，用户 2026-12-28 定） */
    pointsText: '0',
    /** ⭐ 能量主文案（头像右侧）：无限期固定 100%，否则「80%」 */
    energyText: '0%',
    /** 饼干余额（1.1k / 100k / 1m） */
    cookiesText: COPY.messages.components.userSheet.CookiesText,
    /** 连战天数（1年N天） */
    streakText: COPY.messages.common.days0,
    /** 0 值时数值降到 50% 透明度 */
    energyZero: true,
    pointsZero: true,
    cookiesZero: true,
    streakZero: true,
    /** ⭐ 无限能量生效期：头像右侧的小能量环换成 ∞（小面板不显示截止日） */
    energyInfinite: false,
    /** 能量环（SVG data URI）：黑色环一直能渲染，这里只是把颜色换成紫色 */
    energyRing: '',
  },

  lifetimes: {
    attached() {
      this.refreshView()
      priv(this).unsub = me.subscribe(() => {
        // 面板没开时不用白刷 —— 里面显示的是打开那一刻的数据
        if (this.data.show) this.refreshView()
      })
    },
    detached() {
      // ⚠️ 必须退订：不退的话组件销毁后回调还在跑，里面一句 setData 就报错
      const p = priv(this)
      p.unsub?.()
      p.unsub = null
    },
  },

  methods: {
    /**
     * 从 store 重画。store 里没有的就用兜底值 ——
     * 冷启动、还没拉到 profile 时也要能拉开，不能白屏。
     */
    refreshView() {
      const st = me.getState()
      const p = st.userInfo
      /** ⭐ 能量页显示 ♾️ + 截止日；用户面板改成左侧 100% + 右侧 ∞，不显示截止日 */
      const display = energyDisplay(p?.energy ?? 0, p?.energyInfiniteUntil)
      this.setData({
        nickname: (p?.nickname ?? '').trim() || COPY.messages.common.noNickname,
        named: !!p?.nickname,
        avatarUrl: p?.avatarUrl ?? '',
        conqueredCount: p?.conqueredCount ?? 0,
        energyText: display.infinite ? '100%' : display.text,
        energyInfinite: display.infinite,
        energyZero: !display.infinite && (p?.energy ?? 0) <= 0,
        cookies: p?.cookies ?? { total: 0, balance: 0 },
        cookiesText: compactNumber(p?.cookies?.balance ?? 0) + COPY.messages.common.pieceUnit,
        cookiesZero: (p?.cookies?.balance ?? 0) <= 0,
        streakText: streakDaysText(p?.streak?.streakDays ?? 0),
        streakZero: (p?.streak?.streakDays ?? 0) <= 0,
        pointsText: compactNumber(p?.points ?? 0),
        pointsZero: (p?.points ?? 0) <= 0,
        challengedCount: p?.challengedCount ?? 0,
        challengedRounds: p?.challengedRounds ?? 0,
        streakDays: p?.streak?.streakDays ?? 0,
        energyRing: ringDataUri(display.infinite ? 100 : (p?.energy ?? 0), '#8b5cf6'),
      })
      /** ⭐ 菜单右侧灰字：数量按 key 填，静态 label（如「敬请期待」）优先 */
      this.setData({
        menu: MENU.map((m) => {
          const countMap: Record<string, number> = {
            participations: p?.challengedCount ?? 0,
            collection: this.data.favoritesCount,
            challenges: p?.challengedRounds ?? 0,
            streak: p?.streak?.streakDays ?? 0,
            wordStats: this.data.wordCount,
            vocab: this.data.vocabDueCount,
          }
          const n = countMap[m.key]
          /**
           * ⭐ 生词本那个数字是「**当前到期待复习**」（SM-2 `dueCount`）——
           *    用户 2026-12-29 定：0 也要显示 `0`，不再隐藏。
           */
          const auto = n === undefined ? '' : String(n)
          return { ...m, label: m.label ?? auto }
        }),
      })

      // ⚠️ 库里存的是 cloud:// fileID，不能直接给 <image src> —— 先换成临时地址。
      //    ⭐ 没有头像 ⇒ 立刻用 user id 生成 hash-avatar；真实头像换址到了再覆盖。
      const fileId = p?.avatarUrl ?? ''
      const userId = p?.id ?? 0
      const key = fileId ? 'file:' + fileId : 'hash:' + userId
      const self = priv(this)
      if (key !== self.avatarKey) {
        self.avatarKey = key
        this.setData({ avatarSrc: hashAvatarUrl(userId) })
        if (fileId) {
          void resolveAvatarSrc(fileId, userId).then((url) => {
            if (priv(this).avatarKey === key) this.setData({ avatarSrc: url })
          })
        }
      }
    },

    /**
     * 每次拉开都向服务端要一次最新的「我是谁」。
     *
     * ⚠️ 失败只警告：面板里那几个数字取不到就用缓存里的，绝不能让面板打不开。
     *    写回 store 之后上面的订阅会重画，这里不用再 setData 一次。
     */
    async refresh() {
      /**
       * ⭐ `/me` 与菜单右侧的三个数字互不依赖，**四路一起发出**：
       *    串行会让面板在慢网下多等一个 `/me` 往返。
       * ⚠️ 任何一个失败都只沿用上次的数字，不影响面板打开。
       */
      const profileTask = fetchMe()
        .then((profile) => {
          me.applyProfile(profile)
        })
        .catch((err) => {
          console.warn('[user-sheet] 刷新用户资料失败：' + (err as Error).message)
        })
      const [fav, vocab, words] = await Promise.allSettled([
        listFavorites(),
        fetchVocabSummary(),
        fetchWordStats(),
      ])
      await profileTask
      if (fav.status === 'fulfilled') this.setData({ favoritesCount: fav.value.items.length })
      if (vocab.status === 'fulfilled') this.setData({ vocabDueCount: vocab.value.dueCount })
      if (words.status === 'fulfilled') this.setData({ wordCount: words.value.totalWords })
      this.refreshView()
    },

    /**
     * ⭐ 补 / 改头像和昵称。
     *
     * ⚠️⚠️ 两个页面按**有没有起过名字**分流，不能合成一个：
     *    没起过名字的人看到的是「加入句拼 / 确认加入」—— 那是邀请；
     *    已经起过名字的人再看到一次，那一瞬间他会以为自己的账号没了。
     *    两页的表单是同一个组件，差别只在说法（见 pages/join 与 pages/me/edit-user）。
     *
     * ⚠️ 它**不是登录**：账号（openid）早就有了，这里补的只是
     *    榜上显示成什么 —— **因此不点它也完全不影响使用**。
     * ⚠️ 先收面板再弹层：两层叠在一起，用户看到的是点了没反应。
     */
    onEditProfile() {
      this.triggerEvent('close')
      if (this.data.named) openProfilePage()
      else openJoinPage()
    },

    /**
     * ⭐ 菜单点击。
     * ⚠️ 先收面板再跳：面板盖在页面上，不收的话返回时它还开着。
     */
    onTapItem(e: WechatMiniprogram.CustomEvent) {
      const key = (e.detail as { key?: string }).key
      this.triggerEvent('close')

      if (key === 'participations') {
        openParticipationsPage()
        return
      }
      if (key === 'collection') {
        openCollectionPage()
        return
      }
      if (key === 'vocab') {
        openVocabPage()
        return
      }
      if (key === 'wordStats') {
        openWordStatsPage()
        return
      }
      if (key === 'home') {
        openProfileHomePage()
        return
      }
    },

    /**
     * ⭐ 头像右侧的能量入口（百分比 + 小能量环 / 无限能量 ∞）→ 能量页（余额 / 充值 / 流水）。
     *
     * ⚠️ WXML 那边用 **catchtap**：同一行还有「改资料」点击区，独立响应不冒泡；
     *    能量环本身点击也进能量页。先收面板再跳（同菜单）：面板盖在页面上，不收的话返回时它还开着。
     *
     * ⚠️ 一个踩过的坑：WXML 里写了 catchtap="onOpenEnergy" 而这里**没有这个方法**时，
     *    表现是「点了完全没反应」—— 既不报错也不跳转，控制台最多一行 warning。
     *    所以 build.mjs 现在会检查「WXML 里绑的每个事件名，同名 .ts 里都得有」
     *    （见 assertHandlersExist）。
     */
    onOpenEnergy() {
      this.triggerEvent('close')
      openEnergyPage()
    },

    /** ⭐ 去「我的饼干」—— 与积分 / 连战并列的统计卡入口；先收面板再跳。 */
    onOpenCookies() {
      this.triggerEvent('close')
      openCookiesPage()
    },

    /** ⭐ 连战卡 → 连战记录页 */
    onOpenStreak() {
      this.triggerEvent('close')
      openStreakPage()
    },

    /** ⭐ 统计卡第一格积分入口 —— 进「积分」详情页（总数 + 流水） */
    onOpenPoints() {
      this.triggerEvent('close')
      openPointsPage()
    },

    onClose() {
      this.triggerEvent('close')
    },

  },
})
