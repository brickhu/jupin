declare const __MP_BUILD_TIME__: string
import type { StreakView } from '@jushuo/shared'

import { fetchMe, fetchNotificationUnreadCount, fetchVocabSummary, listFavorites } from '../../lib/api/client'
import { openJoinPage, openProfilePage } from '../../lib/join'
import { resolveAvatarSrc } from '../../lib/avatar'
import { hashAvatarUrl } from '../../lib/hash-avatar'
import {
  openCollectionPage,
  openCookiesPage,
  openEnergyPage,
  openNotificationsPage,
  openParticipationsPage,
  openPointsPage,
  openProfileHomePage,
  openStreakPage,
  openVocabPage,
} from '../../lib/challenges'
import * as me from '../../lib/store'
import { energyDisplay } from '@jushuo/shared'
import { compactNumber, streakDaysText } from '../../lib/number-format'

import { ringDataUri } from '../../lib/ring'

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
    /** ⭐ 站内通知中心（prd §7.13）：右侧是未读数；没有未读就不显示 */
    { key: 'notifications', icon: 'mdi:bell-outline', text: '通知' },
    { key: 'participations', icon: 'mdi:book-open-outline', text: '读过的金句' },
    { key: 'collection', icon: 'clarity:favorite-line', text: '喜欢的金句' },
    /**
     * ⭐ 生词本（prd §7.12）—— 右侧灰字是「今天 N」（有待复习才显示）。
     * ⚠️ 图标是 bookmark 空心态：生词本是"收起来的词"，与收藏同一个语义家族。
     */
    { key: 'vocab', icon: 'mdi:bookmark-outline', text: '生词本' },
    /**
     * ⭐ 学习报告 —— 先占位、暂不可点（用户 2026-12 定）。
     *    disabled 由 menu-item 收起点击；label 说明原因，避免"按钮坏了"。
     */
    { key: 'report', icon: 'mdi:clipboard-text-outline', text: '学习报告', label: '敬请期待', disabled: true },
    /** ⭐ 个人主页永远排最后（设计稿顺序：读过的 / 收藏的 / 学习报告 / 个人主页） */
    { key: 'home', icon: 'mdi:home', text: '个人主页' },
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
    /** ⭐ 构建标记：排查"真机看到的是旧包"用（每次构建更新这里） */
    buildStamp: __MP_BUILD_TIME__,
    nickname: '未设置昵称',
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
     * ⭐ 第一项「通知」是全局通知中心（prd §7.13）的唯一入口；右侧未读数由 refresh() 拉。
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
    /** ⭐ 当前积分（只增不减；右上角入口，用户 2026-12-25 定） */
    pointsText: '0',
    /** ⭐ 未读通知数（「通知」菜单右侧的 `N 条未读`；0 时不显示） */
    notificationUnreadCount: 0,
    /** ⭐ 能量主文案：无限期固定 100%，否则「80%」 */
    energyText: '0%',
    /** 饼干余额（1.1k / 100k / 1m） */
    cookiesText: '0块',
    /** 连战天数（1年N天） */
    streakText: '0天',
    /** 0 值时数值降到 50% 透明度 */
    energyZero: true,
    cookiesZero: true,
    streakZero: true,
    /** ⭐ 无限能量生效期：右侧圆环换成 ∞（小面板不显示截止日） */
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
        nickname: (p?.nickname ?? '').trim() || '未设置昵称',
        named: !!p?.nickname,
        avatarUrl: p?.avatarUrl ?? '',
        conqueredCount: p?.conqueredCount ?? 0,
        energyText: display.infinite ? '100%' : display.text,
        energyInfinite: display.infinite,
        energyZero: !display.infinite && (p?.energy ?? 0) <= 0,
        cookies: p?.cookies ?? { total: 0, balance: 0 },
        cookiesText: compactNumber(p?.cookies?.balance ?? 0) + '块',
        cookiesZero: (p?.cookies?.balance ?? 0) <= 0,
        streakText: streakDaysText(p?.streak?.streakDays ?? 0),
        streakZero: (p?.streak?.streakDays ?? 0) <= 0,
        pointsText: compactNumber(p?.points ?? 0),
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
          }
          const n = countMap[m.key]
          /**
           * ⚠️ 生词本那个数字是「**今天待复习**」而不是总数 —— 它要促成一个动作，
           *    所以写「今天 N」；0 个就整块不显示（不画「今天 0」）。
           */
          const auto =
            m.key === 'notifications'
              ? this.data.notificationUnreadCount > 0
                ? this.data.notificationUnreadCount + ' 条未读'
                : ''
              : m.key === 'vocab'
              ? this.data.vocabDueCount > 0
                ? '今天 ' + this.data.vocabDueCount
                : ''
              : n === undefined
                ? ''
                : String(n)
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
      try {
        me.applyProfile(await fetchMe())
      } catch (err) {
        console.warn('[user-sheet] 刷新用户资料失败：' + (err as Error).message)
      }
      /**
       * ⭐ 菜单右侧的三个数字（收藏数 / 生词本今日到期 / 未读通知）—— **并行拉**：
       *    串行会让面板在慢网下多等两个往返，而这三个数互不依赖。
       * ⚠️ 任何一个失败都只沿用上次的数字，不影响面板打开。
       */
      const [fav, vocab, notice] = await Promise.allSettled([
        listFavorites(),
        fetchVocabSummary(),
        fetchNotificationUnreadCount(),
      ])
      if (fav.status === 'fulfilled') this.setData({ favoritesCount: fav.value.items.length })
      if (vocab.status === 'fulfilled') this.setData({ vocabDueCount: vocab.value.dueCount })
      if (notice.status === 'fulfilled') this.setData({ notificationUnreadCount: notice.value.unreadCount })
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
     * ⭐ 用 canvas 画能量环（紫色进度 + 同色 14% 底环）。
     * ⚠️ 不用 SVG data URI / conic-gradient：前者真机 <image> 不渲染，后者 WeChat WebView 不支持。
     */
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
      if (key === 'notifications') {
        openNotificationsPage()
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
      if (key === 'home') {
        openProfileHomePage()
        return
      }
    },

    /**
     * ⭐ 名字下面那行「⚡ 能量 N 点」→ 能量页（余额 / 充值 / 流水）。
     *
     * ⚠️⚠️ WXML 那边用的是 **catchtap**（阻止冒泡），因为这一行在 us-head 里面，
     *    而 us-head 整块是「改资料」—— 不 catch 的话点能量会连带跳去改资料。
     * ⚠️ 先收面板再跳（同菜单）：面板盖在页面上，不收的话返回时它还开着。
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

    /**
     * ⭐ 去「我的饼干」—— 与能量**并列**的第二个入口（名字下面那一行）。
     *
     * ⚠️ 与 onOpenEnergy 完全同构：也用 catchtap（见那边那段说明）、
     *    也先收面板再跳。两处入口写成一个样子，改的时候才不会漏一个。
     */
    onOpenCookies() {
      this.triggerEvent('close')
      openCookiesPage()
    },

    /** ⭐ 连战卡 → 连战记录页 */
    onOpenStreak() {
      this.triggerEvent('close')
      openStreakPage()
    },

    /** ⭐ 右上角积分入口 —— 进「积分」详情页（总数 + 流水） */
    onOpenPoints() {
      this.triggerEvent('close')
      openPointsPage()
    },

    onClose() {
      this.triggerEvent('close')
    },

  },
})
