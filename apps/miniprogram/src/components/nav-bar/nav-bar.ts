import * as overlayPause from '../../lib/overlay-pause'
import { ringDataUri } from '../../lib/ring'
import { resolveAvatarSrc } from '../../lib/avatar'
import { hashAvatarUrl } from '../../lib/hash-avatar'
import { refreshMe, retryAuth } from '../../lib/auth'
import { openJoinPage } from '../../lib/join'
import { getNavMetrics, navSolidFrom } from '../../lib/nav'
import * as me from '../../lib/store'
import { streakDaysText } from '../../lib/number-format'
import { COPY } from '../../copy/zh-CN'

/** 首页路径 —— 回首页 / 返回失败时的兜底，只在这里写一次 */
const HOME_URL = '/pages/index/index'
/** ⭐ 顶栏双击的判定窗口（ms）—— 单击标题要等它，双击才能成立 */
const DOUBLE_TAP_MS = 260

/**
 * 组件实例上的**私有字段**（不参与渲染）。
 *
 * ⚠️ 为什么不用 `this.unsub`：miniprogram-api-typings 的 Component.Options 里
 *    没有给自定义实例属性留位置，直接写会编译不过。
 * ⚠️ 更不能塞进 data：data 是**要整份同步给渲染层**的，里面放函数和定时器
 *    是自找麻烦（小程序的 data 只保证可 JSON 化的值）。
 */
interface Internals {
  unsub: (() => void) | null
  /** 标题区单击的延时（双击判定用） */
  titleTapTimer: ReturnType<typeof setTimeout> | null
  /** 顶栏空白 / 状态栏上一次点击的时刻（双击判定用） */
  lastBlankTapAt: number
}

/** 组件实例上另外那个私有字段：当前头像 key（fileID / hash:id；避免换址回来覆盖了新头像） */
interface AvatarHolder {
  avatarKey?: string
}

/** 取私有字段（第一次访问时补上默认值，省掉满地的 ?. 与 !） */
const priv = (ctx: unknown): Internals & AvatarHolder => {
  const p = ctx as Internals & AvatarHolder
  if (p.unsub === undefined) p.unsub = null
  if (p.avatarKey === undefined) p.avatarKey = ''
  if (p.titleTapTimer === undefined) p.titleTapTimer = null
  if (p.lastBlankTapAt === undefined) p.lastBlankTapAt = 0
  return p
}

/**
 * 统一的自定义导航栏。
 *
 * ⚠️ 为什么是组件而不是每页抄一段 WXML：
 *    三个页面的头条必须**长得一模一样**，包括状态栏高度、胶囊避让、
 *    标题基线。抄三份的结果是改一处漏两处，而漏掉的那一页会顶到状态栏上。
 *
 * ⚠️⚠️ 左侧显示什么由**页面栈深度**决定，不是由页面自己声明：
 *    同一个页面既可能是「从首页上来的」（能返回），
 *    也可能就是**栈底**（开发者工具直接编译到这一页、分享卡片 / 扫码直达）。
 *    栈底画一个「返回」点了没反应，比不画更糟 —— 那时要画「回首页」。
 *
 * ⚠️ 首页那一格有**两种形态**：还没加入（服务端还不认识我）是「加入」图标按钮
 *    （点了再确认一次身份），加入之后才是头像（点了拉用户面板）。
 *    判据见 store 的 hasJoined —— **与有没有起昵称无关**。
 */

Component({
  properties: {
    /** true ⇒ 用户面板由宿主 Page 级 drawer 接管，本组件只发事件 */
    externalUserSheet: { type: Boolean, value: false },
    /**
     * ⭐ 整条导航的透明度（0–1）—— 首页滑屏时跟着手指淡出/淡入（用户 2026-12-04 定）。
     * ⚠️ 只加 opacity（不改 transform/filter）：那会成为包含块，用户面板就盖不住整屏了。
     */
    opacity: { type: Number, value: 1 },
    /** ⭐ 透明度是否走过渡（拖拽中要即时跟随，松手后才过渡） */
    anim: { type: Boolean, value: true },
    /** 中间标题 */
    title: { type: String, value: '' },
    /**
     * 左侧显示什么：
     *   'avatar' —— 首页：点头像拉开用户面板
     *   'auto'   —— 其余页面：按页面栈深度自动决定（回首页 / 返回）
     */
    left: { type: String, value: 'auto' },
    /**
     * ⭐ 头像外圈的能量环（0–100，-1 = 不画）。
     *    只有首页传：能量余额做成头像的环形进度条。
     */
    ringPct: {
      type: Number,
      value: -1,
      observer(v: number) {
        this.data.ringPctCache = v
        this.renderRing()
      },
    },
    /** ⭐ 头像右边的小字（如 `5🔥` = 连战天数） */
    /**
     * ⭐ 连胜天数（用户 2026-12-06：图标 + 数字，不再拼 emoji）
     * ⚠️ 与 `streakDone` 一起用：天数决定显不显示，done 决定图标颜色。
     */
    streakDays: {
      type: Number,
      value: 0,
      observer(v: number) {
        this.setData({ streakText: streakDaysText(v) })
      },
    },
    /** 今天是否已经参与过（= StreakView.readToday）⇒ 决定火焰是灰还是彩 */
    streakDone: { type: Boolean, value: false },
    /** 标题后面要不要画下拉箭头（点了抛 `titleTap`）——首页切分类用 */
    dropdown: { type: Boolean, value: false },
    /**
     * ⭐ 左侧（返回 / 回首页）**暂时不可点** —— 只有「口语测评结果页」在确认请求在飞时传 true：
     *    那一瞬间返回会把人带走，而提交还在跑（确认是写操作，必须等它回来）。
     * ⚠️ 只管左侧这一格；头像 / 加入入口不走这里。
     */
    leaveDisabled: { type: Boolean, value: false },
    /**
     * ⭐ 整条导航栏的 loading 态 —— 页面提交（加入 / 保存资料）期间传 true：
     *    · 左侧（返回 / 回首页 / 加入）统一换成 spinner，不允许任何左侧动作；
     *    · 标题仍显示，页面自己的表单同时也 disabled，两者由同一个 saving 状态驱动。
     */
    loading: { type: Boolean, value: false },
    /**
     * ⭐ 覆盖标题颜色（内联 style）——首页的背景是**句子的主题色**（始终浅色），
     *    暗色模式下 `--colors-page-on` 会翻成白色、贴在浅底上看不见。传 `color:<句子 fg>`。
     *    ⚠️ 只作用在标题 + 下拉箭头，不影响其它页面。
     */
    titleStyle: { type: String, value: '' },
    /**
     * ⭐ **整条导航的前景色**（首页传句子主题的 fg）。
     *    · 标题仍由 `titleStyle` 控制（兼容旧用法）；
     *    · **🔥N 这类"附属文字"用 `currentColor` 跟随它** ——
     *      以前它们写死 `var(--colors-page-on)`，在句子主题背景上和标题不同色。
     *    不传 ⇒ 退回系统前景色（其它页面行为不变）。
     */
    /**
     * ⭐ 导航前景色（首页 = 句子主题的文字色）。
     * ⚠️ 能量环的**底环**就是它（不做透明度），所以 fg 变了必须重画环。
     */
    fg: {
      type: String,
      value: '',
      observer() {
        this.renderRing()
        this.syncLoginStyle()
      },
    },
    /**
     * ⭐ 导航背景色（首页 = 句子主题的背景色）。
     *    用于「重新连接」按钮的 **outline 风格**：底 = 主题背景、边与字 = 主题文字色。
     */
    bg: {
      type: String,
      value: '',
      observer() {
        this.syncLoginStyle()
      },
    },
  },

  data: {
    /** ⭐ 最近一次的进度（环的渲染参数，fg 变化时要用它重画） */
    copy: COPY.components.navBar,
    ringPctCache: -1,
    /** ⭐ 能量环的 data URI 图片（空 = 不画） */
    ringSrc: '',
    /** ⭐ 「重新连接」按钮的内联样式（outline：底=主题背景、边字=主题文字色） */
    loginStyle: '',
    /** ⭐ 「加入」圆形 glass 图标按钮的基色（= 导航前景色，玻璃底/边/图标随之走） */
    joinIconStyle: '',
    // 下面四个由 getNavMetrics() 在 attached 里填，初值只是为了让首帧有个形状
    statusBarHeight: 20,
    barHeight: 44,
    totalHeight: 64,
    sideWidth: 87,

    /** 'avatar' | 'home' | 'back' */
    leftMode: 'back' as 'avatar' | 'home' | 'back',
    /** 已加入 = 有账号（见 store 的 hasJoined）—— 还没加入时这一格画的是「加入」按钮 */
    joined: false,
    /** 连战天数的展示文案（365 天以上折成 N年M天） */
    streakText: COPY.messages.common.days0,
    /**
     * ⭐ 身份还没解析完（启动登录中）—— 这时左侧画 spinner，而不是「加入」。
     * ⚠️ 「还没问到」和「问到了但没有账号」是两件事，见 store 的 SessionState。
     */
    sessionPending: true,
    /** ⭐ 问不到（断网）—— 这一格画「重新连接」而不是「加入」（见 store 的 SessionState） */
    sessionUnknown: false,
    /**
     * 头像的**可显示地址**（库里存的是 cloud:// fileID，要先换一次）。
     * ⭐ 没有头像 ⇒ 用 user id 生成的 hash-avatar；初值先给 anon，避免首帧闪默认图。
     */
    avatarSrc: hashAvatarUrl('anon'),

    /**
     * 导航栏落不落白底 —— 默认**透明**，只在页面内容滚到它底下时才变白。
     * 由页面通过 notifyNavScroll() 喂进来（见 methods.applyScrollTop）。
     */
    solid: false,

    /** 用户面板开着没有 */
    sheetOpen: false,
    /** ⭐ 是否已登记"面板盖着"（与 lib/overlay-pause 配对） */
    sheetCounted: false,

    /** 正在判定「已经加入过、还是新人」—— 只用来挡住连点，别让两次判定各弹一个层 */
    joinBusy: false,
  },

  lifetimes: {
    attached() {
      const m = getNavMetrics()
      this.setData({
        statusBarHeight: m.statusBarHeight,
        barHeight: m.navBarHeight,
        totalHeight: m.totalHeight,
        sideWidth: m.sideWidth,
      })
      this.syncLoginStyle()
      this.syncLeft()
      this.syncProfile()
      priv(this).unsub = me.subscribe(() => this.syncProfile())
    },
    detached() {
      // ⚠️ 必须退订：不退的话组件销毁后回调还在跑，里面一句 setData 就报错
      const p = priv(this)
      p.unsub?.()
      p.unsub = null
      // ⚠️ 双击判定用的延时也要撤：否则组件销毁后还会 triggerEvent
      if (p.titleTapTimer !== null) {
        clearTimeout(p.titleTapTimer)
        p.titleTapTimer = null
      }
    },
  },

  pageLifetimes: {
    /**
     * ⚠️ 每次 show 都要重算左侧 —— resolveLeft 依赖**当时**的页面栈深度，
     *    而同一个组件实例会经历进栈 / 出栈。
     */
    show() {
      this.syncLeft()
      this.syncProfile()
    },
  },

  methods: {
    /**
     * ⭐ **按当前进度 + 当前前景色重画能量环**（用户 2026-12-08：底环直接用主题文字色）。
     * ⚠️ 进度弧固定紫色 #8b5cf6；底环 = 导航前景色（首页即句子主题的文字色）。
     */
    /**
     * ⭐ **「重新连接」按钮 = outline 风格**（用户 2026-12-08）：
     *    背景 = 主题背景色、边框与文字 = 主题文字色。没传 fg/bg 的页面退回系统色。
     * ⭐ **「加入」按钮 = 圆形 glass 图标按钮**（用户 2026-12-30）：
     *    玻璃基色走导航前景色，由 ui-button 现算 5% 底 / 20% 边 / currentColor 图标。
     */
    syncLoginStyle(): void {
      const fg = this.data.fg || 'var(--colors-page-on, #111111)'
      const bg = this.data.bg || 'var(--colors-page-1)'
      const style = `background:${bg};border-color:${fg};color:${fg};`
      const joinIconStyle = `--btn-bg:${fg};`
      if (this.data.loginStyle !== style || this.data.joinIconStyle !== joinIconStyle) {
        this.setData({ loginStyle: style, joinIconStyle })
      }
    },

    renderRing(): void {
      const pct = Number(this.data.ringPctCache)
      if (!(pct >= 0)) {
        if (this.data.ringSrc) this.setData({ ringSrc: '' })
        return
      }
      const trackColor = this.data.fg || '#111111'
      this.setData({ ringSrc: ringDataUri(pct, '#8b5cf6', 72, trackColor) })
    },

    /** ⚠️ 环形进度用 canvas（真机不渲染 SVG data URI、也不支持 conic-gradient） */
    drawRing() {
      this.createSelectorQuery()
        .select('#nvRing')
        .boundingClientRect((rect) => {
          const box = rect as WechatMiniprogram.BoundingClientRectCallbackResult | null
          const size = Number(box?.width ?? 0)
          if (!size) return
          const ctx = wx.createCanvasContext('nvRing', this)
          const cx = size / 2
          const cy = size / 2
          const lw = Math.max(2, size * 0.09)
          const r = size / 2 - lw / 2
          ctx.clearRect(0, 0, size, size)
          ctx.beginPath()
          ctx.arc(cx, cy, r, 0, Math.PI * 2)
          ctx.setStrokeStyle('rgba(139, 92, 246, 0.14)')
          ctx.setLineWidth(lw)
          ctx.stroke()
          const pct = Math.max(0, Math.min(100, Number(this.data.ringPct) || 0))
          if (pct > 0) {
            ctx.beginPath()
            ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pct) / 100)
            ctx.setStrokeStyle('#8b5cf6')
            ctx.setLineWidth(lw)
            ctx.setLineCap('round')
            ctx.stroke()
          }
          ctx.draw()
        })
        .exec()
    },

    /** 左侧该显示什么 */
    resolveLeft(): 'avatar' | 'home' | 'back' {
      if (this.data.left === 'avatar') return 'avatar'
      // 深度 = 我在页面栈里**下面还压着几页**。0 表示回不去（见组件头的说明）。
      const depth = getCurrentPages().length - 1
      return depth < 1 ? 'home' : 'back'
    },

    syncLeft() {
      const leftMode = this.resolveLeft()
      if (leftMode !== this.data.leftMode) this.setData({ leftMode })
    },

    /**
     * 头像 / 昵称变了就重画左侧那一格（store 广播过来）。
     *
     * ⚠️ 库里存的是 cloud:// fileID，不能直接塞给 <image src> ——
     *    要先换成临时地址。换址是异步的，所以分两步 setData：
     *    先定下"加入过没有 / 显示什么字"，地址到了再补上。
     */
    syncProfile() {
      const st = me.getState()
      const p = st.userInfo
      const joined = me.hasJoined()
      this.setData({
        joined,
        // ⚠️ pending = 还在问 ⇒ 画 spinner，别先画一个假的「加入」再闪掉
        sessionPending: st.session === 'pending',
        // ⚠️ unknown = 问不到（断网）⇒ 画「重新连接」，**不画「加入」**：
        //    库里有没有我这一行，这会儿谁都不知道（见 store 的 SessionState）
        sessionUnknown: st.session === 'unknown',
      })

      const fileId = p?.avatarUrl ?? ''
      const userId = p?.id ?? 0
      const key = fileId ? 'file:' + fileId : 'hash:' + userId
      const self = priv(this)
      if (key === self.avatarKey) return
      self.avatarKey = key
      /** 先立刻显示 hash-avatar（不闪默认图）；真实头像换址到了再覆盖 */
      this.setData({ avatarSrc: hashAvatarUrl(userId) })
      if (!fileId) return
      void resolveAvatarSrc(fileId, userId).then((url) => {
        // ⚠️ 换址期间用户可能又换了头像，回来的是旧地址就别覆盖了
        if (priv(this).avatarKey === key) this.setData({ avatarSrc: url })
      })
    },

    /**
     * 标题区点击（只有 dropdown 时才往外抛）。
     *
     * ⭐⭐ **单击要等一个双击窗口**（用户 2026-12-05 定）：
     *    顶栏双击 = 回到最新，而标题区也是顶栏的一部分。
     *    不等的话第一次点击就先把分类面板打开了，第二次点击落在面板遮罩上，
     *    双击永远不成立。
     */
    onTitleTap() {
      if (!this.data.dropdown) return
      const p = priv(this)
      if (p.titleTapTimer !== null) {
        clearTimeout(p.titleTapTimer)
        p.titleTapTimer = null
        this.triggerEvent('barDoubleTap')
        return
      }
      p.titleTapTimer = setTimeout(() => {
        p.titleTapTimer = null
        this.triggerEvent('titleTap')
      }, DOUBLE_TAP_MS)
    },

    /**
     * ⭐ 顶栏空白区 / 状态栏点击：**双击**才有效（回到最新），单击什么都不做。
     * ⚠️ 与标题区分开：标题单击有动作，必须延时判定；空白区没有单击动作，直接数两下。
     */
    onBarBlankTap() {
      const p = priv(this)
      const now = Date.now()
      if (now - p.lastBlankTapAt < DOUBLE_TAP_MS) {
        p.lastBlankTapAt = 0
        this.triggerEvent('barDoubleTap')
        return
      }
      p.lastBlankTapAt = now
    },

    onLeftTap() {
      /** ⚠️ 确认请求在飞 / 导航 loading 时，左侧一律不可用 */
      if (this.data.leaveDisabled || this.data.loading) return
      if (this.data.leftMode === 'avatar') {
        // ⚠️ 身份还在解析中：这一格是 spinner，不接受点击（也避免误触重试）
        if (this.data.sessionPending) return
        /**
         * ⭐⭐ 这一格是「加入 / 重新连接」—— 两种状态的去处**不同**，别混：
         *
         *   · 「加入」（session ready + 库里没我）—— 用户明确要加入 ⇒ 去加入页。
         *     **注册就发生在那一页按下「确认加入」的那一下**（2026-09 定：
         *     注册不能是自动的）。这里绝不替他建号。
         *   · 「重新连接」（session unknown，问不到）—— 他想的是**再试一次**，
         *     不是"加入"：只重新问一次；问到"未加入"才去加入页，
         *     仍然问不到就提示一句，**不乱跳**（跳到加入页也提交不了，那一页同样要连服务端）。
         *
         * ⚠️ 判据 `hasJoined()`（= `userInfo !== null`）与 `lib/auth` 的 `isAuthed()`
         *    是**同一个**（两处必须一致，否则界面说"没记录"、按钮却说"能动手"）。
         */
        if (!this.data.joined) {
          if (this.data.joinBusy) return
          this.setData({ joinBusy: true })
          void this.onRetryIdentity().finally(() => this.setData({ joinBusy: false }))
          return
        }
        if (this.data.externalUserSheet) {
          this.triggerEvent('usersheet')
          return
        }
        this.setData({ sheetOpen: true })
        /**
         * ⭐ **面板是浮层 ⇒ 自己登记"盖着"**（用户 2026-12-05：点头像不暂停）。
         * ⚠️ 面板在组件内部，页面看不见它 —— 以前靠宿主绑事件，漏一个就没人管。
         * ⇒ 组件自己调全局登记处（lib/overlay-pause），宿主什么都不用写。
         */
        if (!this.data.sheetCounted) {
          this.setData({ sheetCounted: true })
          overlayPause.overlayShown()
        }
        return
      }
      // ⚠️ navigateBack 也可能失败（页面栈被别处清过），失败时不能什么都不做 ——
      //    那看起来就是「返回按钮坏了」。所以一律兜底成回首页。
      if (getCurrentPages().length > 1) {
        wx.navigateBack({ delta: 1, fail: () => wx.reLaunch({ url: HOME_URL }) })
        return
      }
      wx.reLaunch({ url: HOME_URL })
    },

    /**
     * ⭐ 左上一格是「加入 / 重新连接」时的处置（见 onLeftTap 的说明）。
     *
     * ⚠️ 两条路**不能合并**：`retryAuth()` 的语义是"用户明确要加入"——
     *    它在问不到时也会把人带去加入页。而「重新连接」那一格**不是**要加入，
     *    只是要再连一次；连不上就提示，别把人推进一个同样连不上的表单。
     */
    async onRetryIdentity() {
      if (!this.data.sessionUnknown) {
        // 已知"库里没我" + 用户点了「加入」⇒ 去加入页（注册发生在那一页）
        await retryAuth()
        return
      }
      const r = await refreshMe()
      if (r === 'unknown') {
        // 仍然连不上：说一句能做什么，别乱跳
        wx.showToast({ title: COPY.messages.components.navBar.onRetryIdentityTitle, icon: 'none' })
        return
      }
      if (r === 'unregistered') {
        openJoinPage()
        return
      }
      // r === 'joined'：store 广播已经让这一格画成头像，什么都不用做
    },

    /**
     * 页面滚动到哪了 —— 由页面的 onPageScroll 调过来（见 lib/nav.ts 的 notifyNavScroll）。
     *
     * ⚠️ 只在**翻面时**才 setData：onPageScroll 每帧都触发，
     *    每帧写一次 data 就是每帧一次跨层通信，滚动会立刻掉帧。
     *    而这里要的本来也只是一个布尔。
     */
    applyScrollTop(scrollTop: number) {
      const solid = scrollTop >= navSolidFrom()
      if (solid !== this.data.solid) this.setData({ solid })
    },

    onSheetClose() {
      this.setData({ sheetOpen: false })
      /** ⭐ 关掉面板 ⇒ 注销"盖着"，原声从原处继续（与上面成对） */
      if (this.data.sheetCounted) {
        this.setData({ sheetCounted: false })
        overlayPause.overlayHidden()
      }
    },
  },
})
