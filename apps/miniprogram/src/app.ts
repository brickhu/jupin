import type { MeResponse } from '@jushuo/shared'
import { initPlayback } from './lib/playback'
import { BUILD_TIME, CLOUD_ENV_ID, ENV, TARGET } from './config'
import { login, markCloudInit } from './lib/api/client'
import { refreshMe } from './lib/join'
import { applyEnergyState, hydrate, hasJoined, markSessionUnknown, reset } from './lib/store'
import { retryPendingAdClaims } from './lib/ad-pending'
import { ENERGY_DAILY_FLOOR, today as dayKeyOf } from '@jushuo/shared'
import { warmCues } from './lib/audio/play'
import { clearUnsubmittedParticipates } from './lib/participate-cache'
import { sweepCaches } from './lib/cache/sweep'
import type { MeState } from './lib/store'
import { pageColors } from './lib/page-theme'
import { clearAllMeta, clearAllItemCache, flushItemCache } from './lib/item-cache'
import { clearAudioCache } from './lib/audio/standard'
import { invalidateTags, loadTags } from './lib/tags-cache'
import { clearDictCache } from './lib/api/dict'
import { clearCoverCache } from './lib/cover-cache'
import { envScopeChanged, resetStorageForEnv } from './lib/cache/env-scope'
import { COPY } from './copy/zh-CN'

/**
 * 小程序入口。
 *
 * ⭐ 打开即拿到**授权身份**（wx.login → openid），无密码、无验证码。
 *
 * ⚠️⚠️ 但**注册是另一件事**（2026-09 用户定：注册不能做成自动的）：
 *    打开小程序**不会**在 `users` 里建行 —— 那只发生在用户于「加入句拼」页
 *    按下「确认加入」时（见 lib/auth 与 components/profile-form）。
 *    在那之前他只有只读浏览：首页 / 句库 / 榜单 / 竞技场都能看，
 *    挑战、能量、参与记录、收藏一律先跳加入页。
 */
/**
 * ⭐⭐ **跨天补足的一次性提示**（用户 2026-12-08：「页面加载成功时弹 ⚡️能量已恢复至100%」）。
 *
 * 判据（必须同时成立，否则宁可不弹）：
 *   · 刷新前有旧余额（`before` 是数字）—— 冷启动没缓存时不弹，避免"本来就满"也弹；
 *   · 刷新后 `after > before`；
 *   · 刷新后 `after >= ENERGY_DAILY_FLOOR`（服务端的补足目标就是它）。
 *
 * ⚠️ **一天只弹一次**：存 `jushuo.energy.noticeDay`。
 *    因为补足是惰性的，同一天多处读余额都会"补"，不挡就会反复弹。
 * ⚠️ 用 `wx.showToast({icon:'none'})`（默认 success 图标会和「⚡️」同框，看着像报错）。
 */
function maybeNoticeEnergyRestored(before: number | null | undefined, after: number | null | undefined): void {
  if (typeof before !== 'number' || typeof after !== 'number') return
  if (!(after > before)) return
  if (after < ENERGY_DAILY_FLOOR) return
  const day = dayKeyOf()
  const KEY = 'jushuo.energy.noticeDay'
  try {
    if (String(wx.getStorageSync(KEY) || '') === day) return
    wx.setStorageSync(KEY, day)
  } catch {
    /* 存不了就还可能再弹一次，比"一次都不弹"好 */
  }
  /**
   * ⚠️ 延后一点点：这段代码可能在页面还没画完时跑（冷启动紧跟着 onLaunch），
   *    立刻弹会被启动遮罩盖住 / 看起来像"莫名弹了一下"。
   */
  setTimeout(() => {
    try {
      wx.showToast({ title: COPY.messages.app.maybeNoticeEnergyRestoredTitle, icon: 'none', duration: 2200 })
    } catch {
      /* toast 失败不影响任何逻辑 */
    }
  }, 400)
}

/** ⭐ 原生窗口 / 状态栏 / 底部安全区的底色（部分 Android 不吃 theme.json，只能运行时再设一次） */
function applyNativeTheme(): void {
  const c = pageColors()
  const dark = c.bg !== '#FFFFFF'
  try {
    wx.setBackgroundColor({
      backgroundColor: c.bg,
      backgroundColorTop: c.bg,
      backgroundColorBottom: c.bg,
    })
  } catch {
    /* 老基础库没有就算了 */
  }
  try {
    wx.setNavigationBarColor({
      frontColor: dark ? '#ffffff' : '#000000',
      backgroundColor: c.bg,
      animation: { duration: 0, timingFunc: 'linear' },
    })
  } catch {
    /* 自定义导航下部分机型不支持，不影响页面 */
  }
}

App({
  globalData: {
    ready: false,
    // ⚠️ 这里原来有 nextFreeAt（冷却时间戳）—— 冷却已下线，见 services/quota.ts
    /**
     * ⭐ 数据的**挂载点** —— 由 lib/store 的 commit() / hydrate() 统一写入。
     * ⚠️ 它就是 store 里那份 state 的**同一引用**，不是副本；
     *    别在这里单独改，改状态一律走 store 的 action（见 lib/store 顶部说明）。
     */
    state: null as MeState | null,
    /** ⭐ 快捷入口，= state.userInfo（GET /api/user/me 的原始返回体） */
    userInfo: null as MeResponse | null,
  },

  /**
   * ⭐⭐ **回到前台时，跨天了就重新问一次「我是谁」**（用户 2026-12-08：能量次日没恢复 100%）。
   *
   * 服务端的每日补足是**惰性**的：`topUpEnergy()` 在**读余额**时发现 `energyDate != 今天`
   * 就补到「今天至少 100」并写流水（见 services/energy.ts）—— 前提是**有人去读**。
   *
   * ⚠️⚠️ 而小程序没有 `onShow` 时就整天不读：只有冷启动才 `onLaunch → refreshMe()`。
   *    用户把小程序留在后台过夜、第二天从后台切回来 ⇒ 走**热启动**，`onLaunch` 不执行
   *    ⇒ `/me` 不重拉 ⇒ 界面能量停在昨天的数字（看起来就是"次日没有自动恢复"）。
   *
   * ⇒ 按**自然日**（北京时间，`today()`）判断：跨天就刷一次 `/me`；
   *    刷新成功后记下"今天已刷过"，同一天反复切前台不再发请求。
   */
  onShow() {
    /** 12 个标签启动即预取；分类面板首帧用本地词表，不阻塞 */
    void loadTags().catch(() => {})
    applyNativeTheme()
    if (!this.globalData.ready) return
    /**
     * ⭐ 看完广告没到账的本地待补：每次回前台补投一次（服务端幂等；有记录才会发请求）。
     *    服务端已受理的待补（pending）由服务端自动补发并通知，不依赖用户回到能量页。
     */
    void retryPendingAdClaims().then((r) => {
      if (r.gained > 0) {
        wx.showToast({
          title: COPY.messages.pages.meEnergy.retryPendingClaims + r.gained + COPY.messages.pages.meEnergy.retryPendingClaims2,
          icon: 'none',
        })
      }
      if (r.energy !== null) applyEnergyState(r.energy)
    })
    const day = dayKeyOf()
    const KEY = 'jushuo.me.day'
    let last = ''
    try {
      last = String(wx.getStorageSync(KEY) || '')
    } catch {
      last = ''
    }
    if (last === day) return
    void this.refreshMeForToday()
  },

  /**
   * ⭐ **刷新「我是谁」+ 记下今天 + 必要时提示能量已补足** —— 冷启动与跨天切前台共用这一条路。
   *
   * ⚠️ 别在调用处各自写一份：提示的判据（前后余额 / 一天只弹一次）必须只有一份，
   *    否则冷启动和热启动会表现出不一样的行为。
   */
  async refreshMeForToday(): Promise<void> {
    /** 刷新前的余额（服务端补足前，来自本机缓存 / 上一次 /me） */
    const before = this.globalData.userInfo?.energy
    try {
      await refreshMe()
    } finally {
      /** ⭐ 无论成功失败都标记"今天刷过"：失败时也别每个 onShow 都重试轰炸 */
      try {
        wx.setStorageSync('jushuo.me.day', dayKeyOf())
      } catch {
        /* 写不进去不影响正确性：下次 onShow 会再刷一次 */
      }
    }
    maybeNoticeEnergyRestored(before, this.globalData.userInfo?.energy)
  },

  /** 切后台 / 退出前把 item-cache 的合并写入立即落盘，不丢最后几屏的缓存。 */
  onHide() {
    flushItemCache()
  },

  async onLaunch() {
    /**
     * ⭐ **第一行就打出版本** —— 用来回答"我看的到底是哪一版"，别再靠猜。
     *
     * ⚠️ 真实踩过（2026-09）：改完图标、构建、编译，界面上就是不变 ——
     *    因为跑的是旧包 / 旧字体缓存，而**没有任何地方能一眼看出跑的是哪一版**，
     *    于是来回怀疑代码。这一行把「构建时刻 + 打到哪儿」摆在控制台最前面。
     */
    console.log(`[app] 构建于 ${BUILD_TIME} · 环境 ${ENV} · ${TARGET}`)
    /**
     * 运行环境切换（dev ↔ prod ↔ local）时一次性清空本机缓存：
     * token、用户资料、参与状态、未确认录音等都没有环境前缀，不能跨环境复用。
     * 升级到这一版时旧版本没有环境标记，所以会先清一次；同一环境内不重复清。
     */
    if (envScopeChanged(ENV)) {
      clearCoverCache()
      clearAllItemCache()
      clearAudioCache()
      clearDictCache()
      invalidateTags()
      resetStorageForEnv(ENV)
      reset()
      console.info('[cache] 运行环境切换，已清理本地缓存：' + ENV)
    }
    /**
     * ⭐ 缓存触发器：**每次新构建只清一次**。
     *    音频/timing 是在服务端重生成的，但端上无法靠 URL 判断内容变没变；
     *    用构建时间当 epoch，发新体验版 = 自动丢掉旧句子 meta 与音频路径。
     */
    try {
      const KEY = 'jushuo.cacheEpoch'
      const prev = String(wx.getStorageSync(KEY) || '')
      if (prev !== BUILD_TIME) {
        clearAllMeta()
        clearAudioCache()
        wx.setStorageSync(KEY, BUILD_TIME)
        console.info('[cache] 新构建，已清句子 meta + 音频缓存')
      }
    } catch {
      /* 清缓存失败不影响启动 */
    }
    applyNativeTheme()
    try {
      wx.onThemeChange?.(() => applyNativeTheme())
    } catch {
      /* 老基础库没有主题变化回调 */
    }
    /** ⭐ 预热「嘟 / 叮」的音频上下文（首次创建要一两百毫秒，不能让它拖慢开麦） */
    warmCues()
    /**
     * ⭐ 朗读类小程序**不应该被静音开关吞掉声音**（用户 2026-12-04 报"默认不播放声音"）：
     *    iOS 静音开关默认会让 InnerAudioContext 静音 —— 但打开句拼就是为了听读音。
     *    ⚠️ 失败不拦启动（老基础库可能没有这个方法）。
     */
    try {
      wx.setInnerAudioOption({ obeyMuteSwitch: false })
    } catch {
      /* 老版本不支持就算了 */
    }

    /**
     * ⭐ 录音中 / 录完未提交 ⇒ 不跨启动保留（用户 2026-12-01 定）：
     *    先把上次残留下来的"未提交录音缓存"清掉，再 hydrate。
     */
    /**
     * ⭐ **播放中断守卫**（用户 2026-12-06）：切后台 / 回前台 / 系统音频打断 / 被平台停掉，
     *    全部收在 `lib/playback/guard.ts` —— 播放器本身不监听任何外部事件。
     */
    initPlayback()

    clearUnsubmittedParticipates()

    /**
     * ⭐ **统一缓存回收**（用户 2026-12-05 定）：句子与音频尽量留在本地，
     *    但落盘的那几份（词典 / 队列快照 / 刷过的句子）每次启动收一次，不能无限长。
     *    ⚠️ 放在 hydrate 之前：清完再读，读到的一定是"还该留着的"。
     */
    sweepCaches()

    // ⭐ 先把上次的「我的参与记录 / streak」读回来 —— 首页首帧就有数据，不必先白一下。
    //    ⚠️ 它只是缓存：各页面照常会向服务端刷一遍，以服务端为准。
    hydrate()

    // ⭐ 初始化云能力 —— 对象存储直传（wx.cloud.uploadFile）依赖它。
    //    免域名、免备案，且不受云托管服务请求体大小限制。
    //
    // ⚠️ 用 touristappid（游客模式）或未开通云开发时，init 会抛异常。
    //    单独 try 住，不要让它连累后面的登录。
    try {
      if (wx.cloud) {
        wx.cloud.init({
          ...(CLOUD_ENV_ID ? { env: CLOUD_ENV_ID } : {}),
          traceUser: true,
        })
        // ⭐ 记下「init 这一步没抛异常」—— 云通道失败时要靠它区分
        //    「基础库太旧」和「云能力根本没起来」（见 client.ts 的 containerDiag）
        markCloudInit(true)
        console.log('[app] 云能力已初始化' + (CLOUD_ENV_ID ? ' env=' + CLOUD_ENV_ID : ' (默认环境)'))
      } else {
        markCloudInit(false, COPY.messages.app.onLaunch)
        console.warn('[app] 当前基础库不支持 wx.cloud，音频直传不可用')
      }
    } catch (err) {
      markCloudInit(false, err)
      console.warn('[app] 云能力初始化失败（游客模式或未开通云开发）:', err)
      console.warn('[app] 音频直传不可用，但接口联调不受影响')
    }

    // ⚠️⚠️ iOS 上 InnerAudioContext **默认遵守静音键**（obeyMuteSwitch 默认 true）。
    //    手机拨到静音/震动档时，播放会**完全无声、且不报任何错** ——
    //    真机试听「点了没反应也没报错」的头号原因就是这个，模拟器/开发工具里看不出来。
    //    ⭐ 「语音类」小程序应当关掉它：用户明确点了播放，就是要出声。
    try {
      wx.setInnerAudioOption({
        obeyMuteSwitch: false,
        // 录音结束后音频会话可能还没释放，允许混音能让试听更稳
        mixWithOther: true,
        success: () => console.log('[app] 已关闭静音键跟随（obeyMuteSwitch=false）'),
        fail: (err) => console.warn('[app] setInnerAudioOption 失败：', err.errMsg),
      })
    } catch (err) {
      console.warn('[app] setInnerAudioOption 不可用：', err)
    }

    try {
      await login()
      this.globalData.ready = true
      console.log('[app] 登录完成')
      /**
       * ⭐⭐ 授权的下一步：把「我是谁」问一次，结果写进全局 store（用户 2026-09 定的首屏数据流）。
       *
       *   wx.login → code →（服务端换 openid；云托管通道由网关注入）
       *     → GET /api/user/me → store.userInfo（缓存 + 全局唯一来源）
       *
       * ⚠️ 不 await：它是"页面数据"而不是"能不能用"—— `await login()` 已经保证了后者。
       *    在它落地之前，**每个页面的 `boot-overlay` 会整页盖住**
       *    （判据是 store.session === 'pending'，见 components/boot-overlay）——
       *    所以不会出现"先画一个假的「加入」再闪成头像"。
       * ⚠️ refreshMe 自己吞掉失败（分三态写 store，见 lib/auth）：它供的是界面，
       *    不该连累启动流程；问不到时画「重新连接」，**绝不画「加入」**。
       */
      void this.refreshMeForToday()
    } catch (err) {
      // ⚠️ 刻意**不弹 toast**：当前阶段后端经常没起来（尤其真机上），
      //    弹「登录失败」会让人以为是账号问题，而其实是「后端未连接」。
      //    首页的自检卡片会把这个错误连同原始 errMsg 一起展示，信息量更大也更准。
      //
      //    另外：真机自检页（T1–T6）是**纯端侧**的，后端连不上完全不影响它。
      this.globalData.ready = false
      /**
       * ⚠️⚠️ 登录失败要分成两种情况（见 store 的 SessionState）：
       *   · 本机缓存里**已经有身份**（hydrate 读回来的）→ 保持原样：
       *     账号在服务端，不因这一次请求失败而消失；
       *   · 本机什么都没有 → 标 `unknown`（画「重新连接」）。
       * ⚠️ 绝不能标 `ready`：那会让界面画出一个**假的「加入」** ——
       *    而"库里有我、只是这次没问到"的人会以为账号没了（B31 定下的）。
       */
      if (!hasJoined()) markSessionUnknown()
      console.warn('[app] 登录失败（后端未连接？）', err)
    }
  },
})
