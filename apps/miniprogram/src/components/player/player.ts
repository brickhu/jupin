/**
 * ⭐ `<player>` —— 句子播放器（B126 第 1 步：只抽视图，逻辑仍留在首页）。
 *
 * ## 它是什么
 *
 * 首页里「句子滑屏 + 底部操作区 + 录音四态 + pb + 原声渐变光」这一整块。**只有视图**：
 *   · 状态全由首页通过 `properties` 传进来（名字与首页 `data` 完全一致，WXML 不用改）；
 *   · 每个可点元素在下面都有一个**同名方法**，方法体只做一件事：
 *     从 `e.currentTarget.dataset` 取 `data-*`，`triggerEvent('<小写事件名>', …)` 抛给页面。
 *
 * ⚠️ 这里**不要**加业务：请求 / setData / store 订阅 / 计时器都还在首页（第 3 步才搬）。
 * ⚠️ `properties` 的默认值必须与首页 `data` 的初值逐字段一致 —— 否则首帧会闪一下
 *    （页面 setData 到位前组件先用默认值画）。
 * ⚠️ `styleIsolation: "apply-shared"` 写在 player.json 里：不然页面 / app.wxss 的 UnoCSS
 *    工具类（rc-bottom 里的 flex / text-[40rpx] 等）进不来，样式会静默失效。
 */

/**
 * 组件事件 → 首页处理函数（页面的接线见 index.wxml / index.ts 的 onPlayerXxx）。
 * ⚠️ 事件名一律小写连写；载荷约定：
 *   · 点击 / 加载类：`data-*` 原样（`{ i }` / `{ wi }` / `{ i, j }` / `{ tag }`）；
 *   · 手势 / 子组件类：`e.detail` 原样（swiper 的 current、transition 的 dy/dx、
 *     user-voice 的 playing/message、participate-flow 的 state/detail/level…）。
 */
Component({
  properties: {
    // ── 句子滑屏 ──────────────────────────────────────────────
    /** 整条滑屏队列（story / ending 两种 kind，字段由首页 syncSlides 组装） */
    slides: { type: Array, value: [] },
    /** 当前停在第几屏 */
    active: { type: Number, value: 0 },
    /** 当前这一屏的主题底色 / 前景色（loading 屏与透明层用） */
    activeBg: { type: String, value: '#ffffff' },
    activeFg: { type: String, value: '#131311' },
    /** 整句 IPA（录音 / 已录态占译文的位置） */
    activeIpa: { type: String, value: '' },
    /** 原声逐词高亮：当前读到第几个词（-1 = 没有） */
    activeWord: { type: Number, value: -1 },
    /** swiper 的目标下标（只在裁剪窗口时由首页改） */
    swiperJump: { type: Number, value: 0 },
    /** 这一屏的标准音还在取（系统底色 + 居中 spinner） */
    slideLoading: { type: Boolean, value: false },
    /** 原声缓冲中（词块做呼吸，且不逐词置灰） */
    npBuffering: { type: Boolean, value: false },
    /** 原声是否暂停（保留位置） */
    paused: { type: Boolean, value: false },
    /** 正在播 / 正在取音的标准音属于哪一句 */
    playingId: { type: String, value: '' },
    /** 正在播 / 正在取音的**我的录音**属于哪一句 */
    playingMine: { type: String, value: '' },
    /** 原声加载失败的人话原因（空 = 正常） */
    audioError: { type: String, value: '' },

    // ── 原声播放时的底部渐变光 ────────────────────────────────
    /** 亮度（0–1，来自响度包络） */
    npLevel: { type: Number, value: 0.55 },
    /** 没有包络的老句子 ⇒ 走呼吸动画 */
    npBreath: { type: Boolean, value: true },
    /** 三团光的颜色（由当前卡背景算出来） */
    glowColors: {
      type: Array,
      value: ['rgba(168,140,255,0.9)', 'rgba(96,214,168,0.85)', 'rgba(110,170,255,0.88)'],
    },

    // ── 顶部 / 底部通用 ──────────────────────────────────────
    /** 顶部安全区高度（px，句子屏的内边距、收尾屏的顶边） */
    navTop: { type: Number, value: 0 },
    /** 录音状态行：与微信胶囊按钮垂直居中对齐（top / height 取自胶囊 rect） */
    rcHeadTop: { type: Number, value: 0 },
    rcHeadH: { type: Number, value: 44 },
    /** 顶栏 / 底部按钮的透明度（首页 applyChrome 写） */
    chromeOpacity: { type: Number, value: 0 },
    /** 当前停在收尾屏（全部浏览完）⇒ dock 不出现 */
    onEnding: { type: Boolean, value: false },
    /** 候选池总数 / 本次队列里几句（收尾屏用来说明"库里有几句"） */
    poolTotal: { type: Number, value: 0 },
    queueCount: { type: Number, value: 0 },
    /** 导航条能量环与连胜（`:host` 不画，保留给后续步骤/一致性） */
    energyPct: { type: Number, value: 0 },
    streakDays: { type: Number, value: 0 },
    streakDone: { type: Boolean, value: false },

    // ── 底部浏览态操作条（三态：CTA / 待确认 / 战绩胶囊） ────
    /** 这一句的 5 份数据齐了没有（未齐 ⇒ 只画骨架 + 透明） */
    dockReady: { type: Boolean, value: false },
    /** 底部状态是否还在加载 */
    dockLoading: { type: Boolean, value: true },
    /** 已参与（画战绩胶囊 + 右侧快捷重录） */
    dockJoined: { type: Boolean, value: false },
    /** 上次出分后没确认就退出 ⇒ 画「待确认测评」胶囊（空 = 不显示） */
    dockPendingText: { type: String, value: '' },
    /** dock 跟着当前这一屏的主色：前景 / 底色 */
    dockFg: { type: String, value: '#131311' },
    dockBg: { type: String, value: '#ffffff' },
    /** 名次（加粗）与总数（50% 透明） */
    dockRankNum: { type: String, value: '' },
    dockRankTotal: { type: String, value: '' },
    /** ⭐ 分数滚动：每一位的目标数字（h/t = -1 ⇒ 不显示该位，showDot 控小数点） */
    dockScore: { type: Object, value: { h: -1, t: -1, o: 0, d: 0, showDot: true } },
    /** 0–9 的竖条内容（静态常量，WXML 的 wx:for 用） */
    rollDigits: { type: Array, value: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] },

    // ── 录音四态 / 出分 / pb ─────────────────────────────────
    /** idle / recording / recorded / checking / pb */
    phase: { type: String, value: 'idle' },
    /** 录音计时（mm:ss） */
    recTimeText: { type: String, value: '00:00' },
    /** 录音中：当前说话强度（0–1，驱动底部多重渐变光；0 = 不画） */
    recLevel: { type: Number, value: 0 },
    /** 顶部「用户声音」按钮：本机录音 / 已提交那一段 + 时长 */
    voiceSrc: { type: String, value: '' },
    voiceSubmissionId: { type: String, value: '' },
    voiceDurMs: { type: Number, value: 0 },
    /** pb 顶部声音按钮：地址来自**参与记录** */
    checkAudioSrc: { type: String, value: '' },
    checkSubmissionId: { type: String, value: '' },
    checkDurMs: { type: Number, value: 0 },
    /** checking 态的备注（消耗 + 剩余能量） */
    checkEnergyText: { type: String, value: '' },
    /** 出分卡：这一把的分 / 四维（swiper 里跟在词块后面） */
    checkScoreText: { type: String, value: '' },
    checkDims: { type: Array, value: [] },
    /** 待确认出分面板（只读 visible：正文变灰 / 停扫光判据） */
    checkPanel: { type: Object, value: { visible: false } },
    /** 出分态：这份分数属于哪一句（按它过滤分数卡与逐词上色） */
    checkArticleId: { type: String, value: '' },
    /** 出分态：逐词上色的类（下标与 parts 一一对应） */
    checkWordCls: { type: Array, value: [] },
    /** pb 态的一句提示（位列 / 距前一位还差几分） */
    pbRankText: { type: String, value: '' },
    /** 待确认面板里的提示（由页面传给 check-sheet，组件这里只保持契约一致） */
    checkHint: { type: String, value: '' },
    /** 正在取音 / 刚播完的那一句的 id（保持契约一致，后续步骤用） */
    loadingId: { type: String, value: '' },

    // ── 参与流程宿主（participate-flow 的入参） ─────────────
    flowArticleId: { type: String, value: '' },
    flowText: { type: String, value: '' },
    flowStdMs: { type: Number, value: 0 },
    flowBest: { type: Number, value: -1 },
  },

  methods: {
    // ── 句子屏 ────────────────────────────────────────────────
    /** 点这一屏的空白处 = 播 / 停原声 */
    onSlideTap(e: WechatMiniprogram.TouchEvent) {
      this.triggerEvent('slidetap', { ...e.currentTarget.dataset })
    },
    /** 点句子里的某个词（checked 态是看讯飞逐词结果） */
    onWordTap(e: WechatMiniprogram.TouchEvent) {
      this.triggerEvent('wordtap', { ...e.currentTarget.dataset })
    },
    /** 点「N 人朗读」/ 名次 ⇒ 跳排行榜 */
    onOpenBoard(e: WechatMiniprogram.TouchEvent) {
      this.triggerEvent('openboard', { ...e.currentTarget.dataset })
    },
    /** 点收藏 */
    onActionFav(e: WechatMiniprogram.TouchEvent) {
      this.triggerEvent('actionfav', { ...e.currentTarget.dataset })
    },
    /** 头像解码完成 ⇒ 翻成可显示（CSS 接着做淡入） */
    onAvaLoad(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('avaload', { ...e.currentTarget.dataset })
    },
    /** 收尾屏点一个标签 ⇒ 换分类继续读 */
    onPickCategory(e: WechatMiniprogram.TouchEvent) {
      this.triggerEvent('pickcategory', { ...e.currentTarget.dataset })
    },
    /** 原声加载失败 ⇒ 重试 */
    onAudioRetry() {
      this.triggerEvent('audioretry')
    },

    // ── swiper 手势 ───────────────────────────────────────────
    onFeedTouchStart() {
      this.triggerEvent('swipetouchstart')
    },
    onFeedTransition(e: WechatMiniprogram.CustomEvent<{ dy?: number; dx?: number }>) {
      this.triggerEvent('swipetransition', e.detail)
    },
    onFeedTouchEnd() {
      this.triggerEvent('swipetouchend')
    },
    onSwiperChange(e: WechatMiniprogram.CustomEvent<{ current: number }>) {
      this.triggerEvent('swipechange', e.detail)
    },
    onSwiperAnimFinish() {
      this.triggerEvent('swiperanimfinish')
    },

    // ── 顶部录音状态行（user-voice） ──────────────────────────
    onVoicePlaying(e: WechatMiniprogram.CustomEvent<{ playing?: boolean }>) {
      this.triggerEvent('voiceplaying', e.detail)
    },
    onVoiceError(e: WechatMiniprogram.CustomEvent<{ message?: string }>) {
      this.triggerEvent('voiceerror', e.detail)
    },

    // ── 底部浏览态操作条 ──────────────────────────────────────
    /** CTA：点击录音，朗读挑战 */
    onRecord() {
      this.triggerEvent('record')
    },
    /** 待确认测评胶囊 ⇒ 打开确认面板 */
    onOpenPending() {
      this.triggerEvent('openpending')
    },
    /** 战绩胶囊 ⇒ 打开 pb */
    onOpenPb() {
      this.triggerEvent('openpb')
    },
    /** 右侧快捷重录 */
    onRerecord() {
      this.triggerEvent('rerecord')
    },

    // ── 录音四态底部操作区 ────────────────────────────────────
    onRecStop() {
      this.triggerEvent('recstop')
    },
    onRecDiscard() {
      this.triggerEvent('recdiscard')
    },
    onRecSubmit() {
      this.triggerEvent('recsubmit')
    },
    onRecRedo() {
      this.triggerEvent('reredo')
    },
    /** pb 左键：回句子浏览态 */
    onPbBack() {
      this.triggerEvent('pback')
    },
    /** pb 中间键：重读挑战 */
    onPbRerecord() {
      this.triggerEvent('pbrerecord')
    },
    /** pb 右键：分享占位 */
    onPbSharePlaceholder() {
      this.triggerEvent('pbshare')
    },

    // ── participate-flow 的事件直通（detail 原样带上去） ─────
    onFlowState(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('flowstate', e.detail)
    },
    onFlowSettled(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('flowsettled', e.detail)
    },
    onFlowDetail(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('flowdetail', e.detail)
    },
    onRecStarted() {
      this.triggerEvent('recstarted')
    },
    onRecLevel(e: WechatMiniprogram.CustomEvent<{ v: number }>) {
      this.triggerEvent('reclevel', e.detail)
    },
    onRecDiscarded() {
      this.triggerEvent('recdiscarded')
    },
    onRecFail() {
      this.triggerEvent('recfail')
    },
  },
})
