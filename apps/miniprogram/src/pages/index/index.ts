import { BRAND } from '@jushuo/shared'

import { fetchTags } from '../../lib/api/client'
import { lookupWord } from '../../lib/api/dict'
import { fetchArticleContent } from '../../lib/content'
import { openJoinPage } from '../../lib/join'
import { overlayHidden, overlayShown } from '../../lib/overlay-pause'
import { ROUTES, go } from '../../lib/route'

/**
 * ⭐⭐ **首页 = 导航条 + `<player>` + 弹窗**（B126 第 2 步之后的样子）。
 *
 * 句子滑屏、底部操作区、录音四态、pb、原声渐变光，以及驱动它们的**全部逻辑**
 * （播放列表 / 单句五份数据 / 播放状态机 / 预取 / 缓存 / dock 状态）都搬进了
 * `components/player/`。本页只剩三件事：
 *
 *   ① `<nav-bar>`：头像 / 能量环 / 连胜 / 标题 / 下拉；
 *   ② 页面级弹窗：**词卡浮层**（点词）与**分类浮层**（点标题）；
 *   ③ 把 `<player>` 抛上来的事件翻译成"页面级反应"：标题色、能量环动画、
 *      连胜 toast、榜单跳转、吐司。
 *
 * ⚠️ 本页**不再持有** `slides / cur / activeWord / phase / dock*` 这些字段 ——
 *    两份真相是这一轮重构要消灭的东西。要用就通过 `<player>` 的属性 / 事件 /
 *    `selectComponent('#player')` 的公开方法。
 * ⚠️ 能量 / 连胜的**值也归页面**（导航条要画）：组件算好目标值抛事件，页面负责
 *    环的逐帧动画、火焰灰/彩、以及「连胜 N 天」的 toast。
 */

/** `<player>` 的公开方法（父级只允许走这几个；其余都在组件内部） */
interface PlayerHandle {
  backToLatest(): void
  takeShareInfo(): { title: string; path: string }
  playWordAudio(wi: number, word: string): Promise<void>
}

/** 页面自己的"不参与渲染"的状态（页面实例字段，与 data 分开） */
function newScratch() {
  return {
    /** 能量环动画定时器 */
    energyTimer: null as ReturnType<typeof setInterval> | null,
    /** 刚看完 pb 回到浏览态：下一次连胜事件要检查「灰 → 彩」并 toast */
    justLeftPb: false,
    /** 分类浮层是否已经拉过标签名录 */
    catsLoaded: false,
    catsLoading: false,
    /** 页面级 loading 的延迟兜底定时器 */
    bootTimer: null as ReturnType<typeof setTimeout> | null,
  }
}

Page({
  data: {
    /** 顶部安全区高度（px）—— 页面算一次，既给 nav-bar 也用 player 的 nav-top */
    /** 导航标题（品牌名 / 分类名）—— 由 themechange 的 title 驱动 */
    navTitle: BRAND.name as string,
    /** 当前句主题的前景色 —— nav-bar 的文字色跟着它 */
    activeFg: '#131311',
    /** 顶栏透明度（滑动淡出）—— 视觉归页面，手势在组件里，经 themechange 传上来 */
    chromeOpacity: 0,
    chromeAnim: true,
    /** 能量环（0–100）与连胜 */
    energyPct: 0,
    streakDays: 0,
    streakDone: false,
    /** 从列表点进来锁定的句子（`?articleId=`）；换分类时清空 */
    lockedId: '',
    /** 当前分类（空 = 全部）—— 是 `<player>` 的 category 属性的来源 */
    category: '',
    /** 页面是否前台（`active` 属性） */
    /** `<player>` 报上来的相位（browsing / recording / recorded / checking / personbest） */
    playerPhase: 'loading',
    /** 导航条是否可见（录音四态 / pb 时收起） */
    navVisible: true,
    /** `<player>` 是否已经报过 ready（正常情况下组件挂载后立刻就是 true） */
    playerReady: false,
    /**
     * 页面级 loading 是否真的要画。
     * ⚠️ 初值 **false**（不画）：句子面板的 loading 由组件自己画（带主题色的那一屏），
     *    页面这一层只在"组件迟迟没就绪"时才作为兜底出现 —— 否则首帧会先闪一块白底。
     */
    bootLoadVisible: false,
    /** 分类选择浮层 */
    catVisible: false,
    catLoading: false,
    cats: [] as { tag: string; count: number }[],
    /**
     * 词卡（点词释义）：页面保留的弹窗。
     * `dict` 是完整词典信息（音标 / 全部义项 / 双语例句），`wi` 是词在句中的下标。
     */
    /**
     * ⚠️ 不参与渲染的内部状态（定时器 / 几个布尔）—— 放 data 只是因为"组件的类型
     *    不会因自定义实例字段整体退化"；这里**直接改它、不 setData**，所以不会同步给渲染层。
     * ⚠️ 每实例一份：onLoad 里 `newScratch()` 换掉，别让两个页面实例共享同一个对象。
     */
    scratch: newScratch(),
    wordSheet: {
      visible: false,
      text: '',
      ipa: '',
      meaning: '',
      tip: '',
      wi: -1,
      dict: {
        usphone: '',
        ukphone: '',
        senses: [] as string[],
        sents: [] as { en: string; zh: string }[],
        loaded: false,
      },
    },
  },

  onLoad(options?: Record<string, string | undefined>) {
    this.data.scratch = newScratch()
    /**
     * ⭐ 顶部安全区在这里算一次：nav-bar 与 `<player>`（nav-top 属性）都用它。
     * ⚠️ 必须在首帧之前 setData —— 组件 attached 时拿到的 nav-top 就是这里写的值。
     */
    /** ⭐ 支持 `?articleId=`（锁定到这一句）；没有参数就是正常的推荐流 */
    const lockedId = typeof options?.articleId === 'string' ? options.articleId : ''
    this.setData({ ...(lockedId ? { lockedId } : {}) })
    /**
     * ⭐ 页面级 loading 是**兜底**，不是常规路径：1.2s 内组件还没报 ready 才画出来。
     *    ⚠️ 直接按 `!playerReady` 画的话，首帧（组件还没挂载）会先闪一块白底 ——
     *       而真正该看到的是组件自己那块带主题色的 loading 屏。
     */
    this.data.scratch.bootTimer = setTimeout(() => {
      this.data.scratch.bootTimer = null
      if (!this.data.playerReady) this.setData({ bootLoadVisible: true })
    }, 1200)
  },

  /**
   * ⭐ **前后台用方法告诉组件**（用户 2026-12-06：不需要 `active` 属性）。
   * ⚠️ `pageShow` **不会**自动续播：组件只做"恢复界面 + 预取"，声音仍等用户点。
   */
  /** ⭐ 组件实例（方法调用入口；取不到就静默跳过） */
  player(): {
    pageShow?: () => void
    pageHide?: () => void
    backToLatest?: () => void
    takeShareInfo?: () => unknown
    playWordAudio?: (wi: number, word: string) => void
  } | null {
    return this.selectComponent('#player') as never
  },

    onShow() {
    this.player()?.pageShow?.()
  },

  onHide() {
    this.player()?.pageHide?.()
  },

  // ── `<player>` 的事件接线 ────────────────────────────────────
  /**
   * ⭐ 首批可展示 ⇒ 收起页面级 loading。
   * ⚠️ 正常情况下这一层根本看不到：句子面板的 loading 是**组件自己画**的
   *    （带主题色的 loading 屏），页面级 loading 只是最后一道兜底。
   */
  onPlayerReady() {
    if (this.data.scratch.bootTimer !== null) {
      clearTimeout(this.data.scratch.bootTimer)
      this.data.scratch.bootTimer = null
    }
    if (!this.data.playerReady) this.setData({ playerReady: true, bootLoadVisible: false })
  },

  /**
   * ⭐ 主题变化 ⇒ 顶栏文字色 + 导航标题（+ 分类的高亮）+ 顶栏透明度。
   *
   * ⚠️ `title` 是"当前分类名 / 品牌名"：收尾屏点标签换分类时也走这一条，
   *    所以页面要把它反解回 `category`（组件内部也有一份），否则分类浮层的
   *    高亮会停在旧分类上。
   * ⚠️ `chrome` / `chromeAnim` 是契约之外的两个字段 —— 页面保留了 `<nav-bar>`，
   *    而滑屏淡出的手势在组件里，没有这两个值顶栏就不会跟着淡。
   */
  onPlayerTheme(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as {
      bg?: string
      fg?: string
      title?: string
      chrome?: number
      chromeAnim?: boolean
    }
    const patch: Record<string, unknown> = {}
    if (typeof d.fg === 'string' && d.fg && d.fg !== this.data.activeFg) patch.activeFg = d.fg
    if (typeof d.chrome === 'number' && d.chrome !== this.data.chromeOpacity) patch.chromeOpacity = d.chrome
    if (typeof d.chromeAnim === 'boolean' && d.chromeAnim !== this.data.chromeAnim) patch.chromeAnim = d.chromeAnim
    if (typeof d.title === 'string' && d.title) {
      if (d.title !== this.data.navTitle) patch.navTitle = d.title
      const cat = d.title === BRAND.name ? '' : d.title
      if (cat !== this.data.category) patch.category = cat
    }
    if (Object.keys(patch).length > 0) this.setData(patch)
  },

  /** ⭐ 相位变化 ⇒ 录音四态 / pb 时收起导航条 */
  onPlayerPhase(e: WechatMiniprogram.CustomEvent) {
    const phase = String((e.detail as { phase?: string } | undefined)?.phase || '')
    if (!phase || phase === this.data.playerPhase) return
    const prev = this.data.playerPhase
    this.setData({
      playerPhase: phase,
      navVisible: phase === 'browsing' || phase === 'loading',
    })
    /**
     * ⭐ 从 pb 回到浏览态 ⇒ 下一次「连胜」事件要检查灰→彩并 toast
     *    （只有页面知道"刚看完战绩回来"这件事，组件只报数值）。
     */
    if (prev === 'personbest' && phase === 'browsing') this.data.scratch.justLeftPb = true
  },

  /**
   * ⭐ 点词 ⇒ 打开词卡浮层（词典 / 发音都在页面这一侧）。
   *
   * ⚠️ 词表只用来补 IPA / tip（**不全**，且下标可能对不上）——
   *    卡片主体是词典，拿不到词表也照样查。
   * ⚠️ 浮层出来 ⇒ `overlayShown()`（暂停原声）；关掉不自动续播。
   */
  async onPlayerWord(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { articleId?: string; word?: string; index?: number }
    const articleId = String(d.articleId || '')
    const clean = String(d.word || '')
    if (!articleId || !clean) return
    const wi = Number(d.index)
    overlayShown()
    this.setData({
      wordSheet: {
        visible: true,
        text: clean,
        ipa: '',
        meaning: '查询中…',
        tip: '',
        wi,
        dict: { usphone: '', ukphone: '', senses: [], sents: [], loaded: false },
      },
    })
    /** ① 词表（会话缓存）只补 IPA / tip —— 拿不到不影响查词典 */
    let ipa = ''
    let tip = ''
    try {
      const detail = await fetchArticleContent(articleId)
      const w = detail.words?.[wi]
      if (w) {
        ipa = w.ipa || ''
        tip = w.tip || ''
      }
    } catch {
      /* 词表拿不到不影响查词典 */
    }
    if (!this.data.wordSheet.visible || this.data.wordSheet.text !== clean) return
    this.setData({ 'wordSheet.ipa': ipa, 'wordSheet.tip': tip })
    /** ② 词典（卡片主体） */
    void lookupWord(clean).then(({ entry, error }) => {
      /** ⚠️ 期间用户可能已经关了 / 换了词 ⇒ 只更新还停在同一个词上的那一次 */
      if (!this.data.wordSheet.visible || this.data.wordSheet.text !== clean) return
      if (!entry) {
        this.setData({ 'wordSheet.meaning': '词典没取到：' + (error || '未知原因') })
        return
      }
      this.setData({
        'wordSheet.meaning': entry.senses[0] ?? '',
        'wordSheet.ipa': this.data.wordSheet.ipa || (entry.usphone ? '/' + entry.usphone + '/' : ''),
        'wordSheet.dict': {
          usphone: entry.usphone,
          ukphone: entry.ukphone,
          senses: entry.senses,
          sents: entry.sents,
          loaded: true,
        },
      })
    })
  },

  onWordClose() {
    this.setData({ 'wordSheet.visible': false })
    overlayHidden()
  },

  /**
   * ⭐ 词卡里那颗喇叭 = 这个词的发音。
   * ⚠️ 它要走**播放单元**（词典音 / 标准音切片 / 插件兜底三级来源都在组件里），
   *    页面只负责转调和错误提示。
   */
  onWordSpeak() {
    const { text: word, wi } = this.data.wordSheet
    const player = this.selectComponent('#player') as unknown as PlayerHandle | null
    const p = player?.playWordAudio(wi, word)
    if (!p) return
    void p.catch((err: Error) => {
      wx.showToast({ title: err?.message || '这个词的发音取不到', icon: 'none', duration: 2500 })
    })
  },

  /**
   * ⭐ 点「N 人朗读」/名次 ⇒ 跳独立榜单页（页面负责导航）。
   * ⚠️ 组件在抛事件前已经把原声暂停了（跳二级页不带着声音走）。
   */
  onPlayerParticipants(e: WechatMiniprogram.CustomEvent) {
    const articleId = String((e.detail as { articleId?: string } | undefined)?.articleId || '')
    if (!articleId) return
    void go(ROUTES.leaderboard.url + '?articleId=' + encodeURIComponent(articleId))
  },

  /**
   * ⭐ 收藏状态变了。
   * ⚠️ **收藏请求本身留在组件里**：收藏状态与滑屏数据同源，失败要回滚组件那份；
   *    这里只是对外通知（埋点 / 后续浮层都能挂在这）。
   */
  onPlayerFav(e: WechatMiniprogram.CustomEvent) {
    void e
  },

  /**
   * ⭐ 能量变化 ⇒ 能量环动画。
   * ⚠️ 口径与搬家前一致：确认 / 出分那两条路径是**逐帧过渡**；
   *    首次进页面、回到页面是**直接落值**（不弹动画）。
   */
  onPlayerEnergy(e: WechatMiniprogram.CustomEvent) {
    const to = Number((e.detail as { to?: number } | undefined)?.to)
    if (!Number.isFinite(to)) return
    if (this.data.playerPhase === 'personbest') this.animateEnergy(to)
    else this.setData({ energyPct: Math.max(0, Math.min(100, Math.round(to))) })
  },

  /** ⭐ 连胜变化 ⇒ 火焰灰/彩 + 刚参与完那一下 toast「连胜 N 天」 */
  onPlayerStreak(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { days?: number; doneToday?: boolean }
    const days = Number(d.days) || 0
    const done = d.doneToday === true
    const wasDone = this.data.streakDone
    const patch: Record<string, unknown> = {}
    if (days !== this.data.streakDays) patch.streakDays = days
    if (done !== this.data.streakDone) patch.streakDone = done
    if (Object.keys(patch).length > 0) this.setData(patch)
    const s = this.data.scratch
    if (s.justLeftPb) {
      s.justLeftPb = false
      if (!wasDone && done) {
        /**
         * ⚠️ 只在**灰 → 彩**这一下 toast（用户 2026-12-06 定）：
         *    每次回浏览态都弹一遍会让"连胜"从反馈变成噪音。
         * ⚠️ 文案按服务端给的天数，别自己 +1（补签 / 断档都可能有别的算法）。
         */
        wx.showToast({ title: '连胜 ' + Math.max(1, days) + ' 天', icon: 'none' })
      }
    }
  },

  /** ⭐ 组件内部不弹原生吐司（每页只有一个），统一由页面弹 */
  onPlayerToast(e: WechatMiniprogram.CustomEvent) {
    const text = String((e.detail as { text?: string } | undefined)?.text || '')
    if (text) wx.showToast({ title: text, icon: 'none' })
  },

  /** ⭐ 未加入句拼时把用户送去加入页（当前由 participate-flow 内部处理，这里兜底） */
  onPlayerNeedLogin() {
    openJoinPage()
  },

  // ── 顶栏 ────────────────────────────────────────────────────
  /** 双击顶栏「回到最新」→ 交给组件定位（只有它知道队列与窗口裁剪） */
  onBackToLatest() {
    const player = this.selectComponent('#player') as unknown as PlayerHandle | null
    player?.backToLatest()
  },

  async onOpenCategory() {
    overlayShown()
    this.setData({ catVisible: true })
    if (this.data.scratch.catsLoaded || this.data.scratch.catsLoading) return
    this.data.scratch.catsLoading = true
    this.setData({ catLoading: true })
    try {
      const r = await fetchTags()
      this.data.scratch.catsLoaded = true
      this.setData({ cats: r.items.map((t) => ({ tag: t.tag, count: t.count })) })
    } catch {
      /* 拉不到就先只给「全部」—— 不拦住浮层 */
    } finally {
      this.data.scratch.catsLoading = false
      this.setData({ catLoading: false })
    }
  },

  onCloseCategory() {
    this.setData({ catVisible: false })
    overlayHidden()
  },

  /**
   * ⭐ 选一个分类 ⇒ 标题变成分类名，整条 feed 只放这个标签的句子。
   * ⚠️ 换分类会清掉 `?articleId=` 的锁定（"看某一句"与"看某个分类"互斥）。
   * ⚠️ 真正的重载在组件里（`category` 属性的观察者），页面只改属性。
   */
  onPickCategory(e: WechatMiniprogram.TouchEvent) {
    const tag = String(e.currentTarget.dataset.tag ?? '')
    if (tag === this.data.category) {
      this.onCloseCategory()
      return
    }
    this.setData({ category: tag, navTitle: tag || BRAND.name, lockedId: '' })
    this.onCloseCategory()
  },

  // ── 能量环动画 ──────────────────────────────────────────────
  /** ⭐ 从当前值逐帧过渡到目标值（28ms × 14 帧，与搬家前一致） */
  animateEnergy(to: number) {
    const target = Math.max(0, Math.min(100, Math.round(Number(to) || 0)))
    const s = this.data.scratch
    if (s.energyTimer !== null) clearInterval(s.energyTimer)
    s.energyTimer = null
    const from = Number(this.data.energyPct) || 0
    if (from === target) return
    const steps = 14
    const stepMs = 28
    let i = 0
    s.energyTimer = setInterval(() => {
      i += 1
      const v = Math.round(from + ((target - from) * i) / steps)
      this.setData({ energyPct: v })
      if (i >= steps) {
        if (s.energyTimer !== null) clearInterval(s.energyTimer)
        s.energyTimer = null
      }
    }, stepMs)
  },

  /**
   * ⭐ 分享：**分享当前这一句**（带 `articleId`），点开的人直接停在这一句上；
   *    没有句子（空态）才退回品牌分享。
   * ⚠️ 当前句与"停声音"都在组件里，页面只转调它的公开方法。
   */
  onShareAppMessage() {
    const player = this.selectComponent('#player') as unknown as PlayerHandle | null
    if (player) return player.takeShareInfo()
    return { title: BRAND.name + ' · 每天读一句，AI 给你打分', path: '/pages/index/index' }
  },
})
