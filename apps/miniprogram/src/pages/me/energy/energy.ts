import {
  AD_ENERGY_REWARD,
  COOKIES_PER_ENERGY,
  GOODS_KIND,
  cookiesForEnergyRefill,
  energyDisplay,
  energyPassRemainingText,
} from '@jushuo/shared'
import type { AdEnergyResponse, ShopGoodsItem } from '@jushuo/shared'
import { explainXpayError } from '@jushuo/shared'

import {
  checkShopOrder,
  claimAdEnergy,
  createShopOrder,
  exchangeCookies,
  fetchEnergy,
  fetchShopGoods,
  reportAdEvent,
} from '../../../lib/api/client'
import {
  adClaimErrorText,
  adFailureText,
  adRewardPromiseText,
  adRewardToast,
  adTimeoutText,
  forgetPendingClaim,
  rememberPendingClaim,
  type AdFailureLike,
} from '../lib/ad-energy'
import { AD_UNIT_ID, ENV, PLATFORM } from '../../../config'
import { virtualPaymentPlatformError } from '../../../lib/env-routing'
import { applyCookieWallet, applyEnergyState, getState } from '../../../lib/store'
import { newRequestId } from '../lib/request-id'
import { retryPendingAdClaims } from '../../../lib/ad-pending'
import { ROUTES, go } from '../../../lib/route'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { ringDataUri } from '../../../lib/ring'
import { waitForFlashies, type FlashiesFlowHandle } from '../../../lib/flashies-flow'
import type { FlashiesViewInput } from '../../../subpackages/flashies/components/flashies-three/view'
import { DEFAULT_CONFIRM_TEXT, infiniteEnergyFlashStep } from '../../../lib/flashies-steps'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 「能量补给」—— 余额 → 看广告 / 吃饼干 → 无限能量包；底部入口进独立的「能量流水」页
 *    （`pages/me/energy/ledger`，`go(ROUTES.energyLedger.url)`；用户 2026-12-18 把流水列表从本页挪走）。
 *
 * ⚠️⚠️ 两条不变量（都来自 docs/design/payment-and-purchase.md）：
 *
 * 1. **价格只从服务端拿**，端侧一份都不写死 —— 小程序审核 1–3 天，
 *    价格绑在发版上就等于不能调价。
 * 2. **发货不认这里的 success 回调**：支付成功后货是靠**平台推送**到账的
 *    （买能量 → 余额涨；买无限能量包 → 截止日往后挪）。
 *    端侧只负责「等一会儿再看」，而不是直接改本地数字。
 *
 * ⚠️ 流水条目的 reason→文案映射在 `ledger.ts`；条目展示是共享组件 `pages/me/components/ledger-item`
 *    （与饼干流水同一份组件）。本页不再存流水 rows / 分页状态。
 */

/**
 * ⭐ 商品码 → 道具图（打包在 pages/me 分包里的静态资源，200×200；单日 / 单月 / 全年）。
 * ⚠️ 图可以写在端侧（随版本发布）；价格不行，价格一律从服务端拿。
 * ⚠️ 认不出来的商品码不给图 —— WXML 用 ∞ 占位块兜底，新档位先上不会把卡片弄坏。
 */
const GOODS_IMAGE: Record<string, string> = {
  infinite_energy_1d: '/pages/me/energy/assets/1d.png',
  infinite_energy_1m: '/pages/me/energy/assets/1m.png',
  infinite_energy_1y: '/pages/me/energy/assets/1y.png',
}

/** 一位小数都不留的角标数：价格统一用「元」显示，整数元就不带小数点 */
function yuanText(fen: number): string {
  const yuan = fen / 100
  return Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2)
}

/** 支付成功后等余额「涨上来」—— 最多试 3 次。⚠️ 推送可能有几秒延迟，不是失败 */
/**
 * ⭐ **拉起支付后最多等多久**（⭐ 用户 2026-10-09 报的 ✓）
 *
 * ⚠️ `wx.requestVirtualPayment` 的 success / fail **两个都不来**是真会发生的 ✓
 *    （⭐ 平台侧卡住、用户把支付窗挂着不管 ✓）
 *    ⇒ ⚠️ 没有超时的话那个 Promise **永远挂着** ✗
 *      ⇒ ⭐ 症状：「**支付窗关不掉、什么反应都没有**」+ 整页按钮都点不动 ✓
 *
 * ⚠️ 给 90 秒：⭐ 比真人付款的耐心长一点 ✓ 又不至于让人以为死机 ✓
 * ⚠️ 超时**不等于没付成功** ✗ ⇒ ⭐ 文案必须说清、且靠服务端查单兜底 ✓
 */
const PAY_TIMEOUT_MS = 90_000

async function waitArrival(prevEnergy: number, outTradeNo: string): Promise<boolean> {
  /**
   * ⚠️⚠️ **轮五次、每次 2 秒**（⭐ 2026-10-09 从"三次 × 1.2 秒"改 ✓）
   *
   *    原来的 3.6 秒**太短** ✗：⭐ 微信侧还没落账 ⇒ ⚠️ 查单拿不到"已支付" ✓
   *    ⇒ ⚠️ 然后这里就放弃了 ⇒ ⭐ 用户看到"半天不到账"✓（⭐ 用户就是这么报的 ✓）
   *
   *    ⭐ 现在 10 秒 ✓ —— ⚠️ 再长就不礼貌了 ✗（⭐ 用户盯着转圈等 ✓）
   *    ⭐ 而**真正的兜底在服务端**：⭐ `cron /sweep` 会扫 3 分钟以上还 pending 的单 ✓
   *      ⇒ ⭐ 这里等不到也没关系，⭐ **稍后会自动到账** ✓✓
   */
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    /**
     * ⭐⭐ **每轮先让服务端去微信查一次单**（⭐ 用户 2026-10-09 报的 ✓）
     *
     * ⚠️ 没有这一步，本机 / 推送丢了的情况下这一笔**永远不会到账** ✗ ——
     *    因为发货原来只等微信推送，而推送地址只有一个 ✓
     * ⚠️ 失败**不影响**轮询 ✗：⭐ 查单只是"顺手推一把" ✓
     *    真的到账了，下面那次 fetchEnergy 照样能看到 ✓
     */
    await checkShopOrder(outTradeNo).catch(() => {
      /* ⚠️ 查不动就算了 —— 别让一次外部失败把"等货"这件事本身搞挂 ✗ */
    })
    try {
      const res = await fetchEnergy()
      if (res.energy > prevEnergy) return true
    } catch {
      /* 拉不到就再试一次；真的拉不到由调用方兜底提示 */
    }
  }
  return false
}

/**
 * ⭐ 买**无限能量包**之后等「截止日往后挪」—— 与 waitArrival 同一个节奏。
 *
 * ⚠️ 它**不看能量余额**：无限能量包不改余额，只看 `energyInfiniteUntil` 有没有变大。
 *    （拿 waitArrival 等余额永远等不到，用户会白等 10 秒还看到"到账延迟"。）
 */
async function waitPassArrival(
  outTradeNo: string,
  beforeUntil: string | null,
): Promise<string | null> {
  const before = beforeUntil ? new Date(beforeUntil).getTime() : 0
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await checkShopOrder(outTradeNo).catch(() => {
      /* 查单只是顺手推一把；到账了下面照样能看到 */
    })
    try {
      const res = await fetchEnergy()
      const until = res.energyInfiniteUntil ? new Date(res.energyInfiniteUntil).getTime() : 0
      if (until > before) return res.energyInfiniteUntil || null
    } catch {
      /* 拉不到就再试一次 */
    }
  }
  return null
}

/**
 * ⭐⭐ **激励视频广告实例 —— 模块级单例**（规格 prd §7.7）。
 *
 * ⚠️ 为什么放模块级而不是 `data`：广告对象是**原生对象**，塞进 `data` 会被序列化；
 *    而且官方说明它**默认就是单例**、且**仅当前页面有效** ⇒ 每次进页面重新
 *    `createRewardedVideoAd` 拿到的还是同一个，`data` 里存一份没有任何意义。
 *
 * ⚠️⚠️ 每次进页面必须**先摘掉上一轮的回调再注册**（见 `bindAd`）：
 *    `onClose` 是**可叠加**的 —— 来回进几次能量页就会挂上 N 份，
 *    看一次广告被回调 N 次，而每次用的都是**新生成的 requestId**
 *    ⇒ 服务端幂等键挡不住（id 不同），一次广告发 N 点。这是本功能最容易出事的地方。
 */
let videoAd: WechatMiniprogram.RewardedVideoAd | null = null

/** 拿到（必要时创建）广告实例。⚠️ 基础库过老时 `createRewardedVideoAd` 不存在 → null */
function ensureRewardedAd(): WechatMiniprogram.RewardedVideoAd | null {
  if (videoAd) return videoAd
  if (!wx.createRewardedVideoAd) return null
  videoAd = wx.createRewardedVideoAd({ adUnitId: AD_UNIT_ID })
  return videoAd
}

/** 发奖重试的间隔（毫秒）—— 退避，别把刚抖一下的网又打满 */
const AD_CLAIM_RETRY_DELAYS = [800, 1600]

/** 广告 show 没回调、也没 onClose 的兜底：到点必须结束「播放中…」，不能让按钮永久禁用 */
const AD_OPEN_TIMEOUT_MS = 15_000
/** 广告已展示后的兜底：最长广告 30 秒，90 秒还没 onClose 视为回调丢失，恢复按钮 */
const AD_PLAY_TIMEOUT_MS = 90_000

/** 一次发奖请求的结果 + 请求层给的具体失败原因（网络 / 超时 / 服务异常） */
interface ClaimOutcome {
  res: AdEnergyResponse
  /** 没有送达 / 请求层失败时的具体原因；有值 = 客户端需要本地重试 */
  errorText?: string
}

/** ⭐ 顶部能量数字 / 圆环的增长补间（用户 2026-12-18）：总时长 / 步进 */
const ENERGY_ANIM_MS = 600
const ENERGY_ANIM_STEP_MS = 30
/** 动画里能量环的颜色（与 load() 的固定色一致） */
const ENERGY_RING_COLOR = '#8b5cf6'

Page({
  data: {
    copy: COPY.pages.meEnergy,
    navTop: 0,
    loading: true,
    /** 是否成功取到过一份能量 / 商品数据（之后刷新不再盖住已显示的内容） */
    loaded: false,
    error: '',

    energy: 0,
    /** ⭐ 无限能量包截止时间（ISO）；null = 没有。以它判「生效中」，不拿余额猜 */
    energyInfiniteUntil: null as string | null,
    /** ⭐ 生效期显示 ♾️；否则是「80%」 */
    energyText: '0%',
    /** ⭐ 「截止2026年12月07日」—— 只在生效期有值（购买区当前生效中 / 帮助文案用） */
    energyEndText: '',
    /** ⭐ 余额下方「♾️无限能量将于N天N小时后失效」—— 生效期才有（用户 2026-12-18） */
    energyRemainText: '',
    infinite: false,
    /** ⭐ 余额环（SVG data URI）；无限能量时画满环 */
    energyRing: '',
    perChallenge: 20,
    dailyFloor: 100,

    /**
     * ⭐ 吃饼干换能量（prd §7.7）：手上多少块、能换几点。
     * ⚠️ 余额取自全局 store（`/me` 或动作响应回写后广播），端侧**不自己算余额**。
     */
    cookieBalance: 0,
    /** ⭐ 还差多少点能量补满（0 = 已满） */
    cookieNeed: 0,
    /** ⭐ 补满需要的饼干数（0.5 块 / 1%，向上取整到整块） */
    cookieCost: 0,
    /** ⭐ 现在能不能换（补满 & 饼干够） */
    cookieCanExchange: false,
    /** 补 1% 能量要几块 —— 从 shared 拿，端侧不写死 */
    cookiesPerEnergy: COOKIES_PER_ENERGY,
    exchanging: false,

    /**
     * ⭐ 只有无限能量包（`kind === 'infinite_energy'`）。
     * ⚠️ 旧的「买 N% 能量」三档已下线；这里按 kind 过滤，端侧不写死商品码。
     */
    packs: [] as (ShopGoodsItem & { priceText: string; image: string })[],
    /** 0 现网 / 1 沙箱 —— 沙箱时页面上要标出来，免得测试时以为花的是真钱 */
    payEnv: 0,

    paying: false,
    /** 正在买的商品码 —— 只让那一张卡片转圈 */
    payingCode: '',

    /**
     * ⭐ 看激励视频补能量（prd §7.7）。
     * ⚠️ 承诺文案来自 shared 常量（`adRewardPromiseText`）—— 承诺与实发必须同源，
     *    否则就是官方明禁的「播放后未下发所承诺的奖励」。
     */
    adNote: adRewardPromiseText(),
    /** ⚠️ 基础库没有 createRewardedVideoAd 时整个「看广告」区块不展示（prd §7.7） */
    adSupported: true,
    /** ⭐ 一条广告补多少 —— 与标题里的 +N% 同源（shared AD_ENERGY_REWARD） */
    adReward: AD_ENERGY_REWARD,
    /** 正在看 / 正在发奖 —— 两个阶段都要禁用按钮（防连点） */
    adRewarding: false,
    /**
     * 本次观看的幂等键。
     * ⚠️ 放在 `data` 里是因为它要与页面同生命周期：`onClose` 回来时要用**同一个** id，
     *    重试也用它（换个 id 服务端就会再发一次）。
     */
    adRequestId: '',
    /** 广告调起看门狗：只存在页面实例里，不参与渲染（不 setData 它） */
    adOpenWatchdog: null as ReturnType<typeof setTimeout> | null,
    /** 广告展示后的看门狗（onClose 丢失兜底） */
    adPlayWatchdog: null as ReturnType<typeof setTimeout> | null,
  },

  /** ⭐ flashies-three 全屏流程是否在显示（done / interrupt / failed 只收尾一次） */
  flashiesOpen: false,
  /** ⭐ 顶部能量数字 / 圆环补间的定时器（不进 data：不参与渲染） */
  energyAnimTimer: null as ReturnType<typeof setInterval> | null,
  /** ⭐ 吃饼干的确认框是否正开着（防连点弹多个 showModal） */
  exchangeAsking: false,
  /** 能量页加载序号：旧请求晚到不能覆盖新余额 */
  loadSeq: 0,
  /** 广告当前阶段：idle / opening（调起中） / playing（已展示等 onClose） */
  adStage: 'idle' as 'idle' | 'opening' | 'playing',
  /** 本次观看是否已上报过失败（避免 onError + reject 重复上报） */
  adFailureReported: false,

  onLoad() {
    this.setData({ navTop: navPadTop() })
    this.bindAd()
    void this.load()
  },

  /** ⚠️ 上一轮"看完了没到账"的那几笔，每次回到页面都补一次（不只 onLoad） */
  onShow() {
    void this.retryPendingClaims()
  },

  onUnload() {
    this.loadSeq += 1
    this.flashiesOpen = false
    this.clearAdOpenWatchdog()
    this.clearAdPlayWatchdog()
    this.adStage = 'idle'
    this.stopEnergyAnim()
  },

  /** 切后台 / 跳走：常驻组件自己不会通知 interrupt；由页面接住同一语义 */
  onHide() {
    if (this.flashiesOpen) this.onFlashiesInterrupt()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh())
  },

  /** 商品 + 余额 + 第一页流水。品牌页面的「一次拉完」——不要拆成三个先后到达的空白 */
  async load() {
    const seq = ++this.loadSeq
    this.stopEnergyAnim()
    this.setData({ error: '', loading: !this.data.loaded })
    try {
      const [energy, shop] = await Promise.all([fetchEnergy(), fetchShopGoods()])
      if (seq !== this.loadSeq) return
      /** ⭐ 页面拉到的权威余额同时写回全局，后面的动作不再额外发 `/me` */
      applyEnergyState(energy.energy, energy.energyInfiniteUntil)
      /** ⭐ 显示口径统一走 shared：生效期是 ♾️ + 截止日，否则是百分比 */
      const display = energyDisplay(energy.energy, energy.energyInfiniteUntil)
      /** ⭐ 先按**这次拿到的**能量算兑换信息（不能读 this.data 里上一次的值） */
      const cookie = this.cookieData(energy.energy, energy.dailyFloor, display.infinite)
      /**
       * ⭐ 顶部数字 / 圆环的能量增长补间（用户 2026-12-18：看广告成功 → 「能量补给20%」、
       *   数字与圆环都要动起来）。只在「非首次加载、非无限能量、能量变多」时做；
       *   `data.energy` 立刻写服务端权威值，动画只改显示字段 `energyText` / `energyRing`。
       */
      const prevEnergy = Number(this.data.energy) || 0
      const animate = !this.data.loading && !display.infinite && !this.data.infinite && energy.energy > prevEnergy
      /**
       * ⭐ 无限能量生效期内：余额下面的大字显示 **100%**（不再显示 ♾️），
       *    右侧圆环照常画满，圆心用无限图标（与用户面板同一口径，用户 2026-12-18）。
       */
      const balanceText = display.infinite ? '100%' : display.text
      this.setData({
        loading: false,
        loaded: true,
        energy: energy.energy,
        energyInfiniteUntil: energy.energyInfiniteUntil,
        infinite: display.infinite,
        energyText: animate ? this.data.energyText : balanceText,
        energyEndText: display.endText,
        energyRemainText: display.infinite ? energyPassRemainingText(energy.energyInfiniteUntil) : '',
        energyRing: animate ? this.data.energyRing : ringDataUri(display.infinite ? 100 : energy.energy, '#8b5cf6'),
        perChallenge: energy.perChallenge,
        dailyFloor: energy.dailyFloor,
        ...cookie,
        adNote: adRewardPromiseText(),
        packs: shop.items
          .filter((g) => g.kind === GOODS_KIND.infiniteEnergy)
          .map((g) => ({
            ...g,
            priceText: '¥' + yuanText(g.priceFen),
            image: GOODS_IMAGE[g.code] ?? '',
          })),
        payEnv: shop.payEnv,
      })
      if (animate) this.animateEnergyUp(prevEnergy, energy.energy)
    } catch (err) {
      if (seq !== this.loadSeq) return
      // ⚠️ 失败时保留已经画出来的内容 —— 拉不到新的不该把看到的也清掉
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  /**
   * ⭐ 顶部能量数字 + 圆环的增长补间（用户 2026-12-18）：
   *   easeOutCubic 从旧值跑到新值：每帧同时刷新 `energyText`（四舍五入的 N%）与
   *   `energyRing`（`ringDataUri(v)` 重画 SVG 进度环）→ 数字跳动 + 圆环一起长满。
   *   ⚠️ 只改显示字段；`data.energy` 已在 load() 里写成服务端权威值（动画不回写业务字段）。
   */
  animateEnergyUp(fromPct: number, toPct: number) {
    this.stopEnergyAnim()
    const from = Math.max(0, Math.min(100, Number(fromPct) || 0))
    const to = Math.max(0, Math.min(100, Number(toPct) || 0))
    if (!(to > from)) return
    const t0 = Date.now()
    const tick = () => {
      const k = Math.min(1, (Date.now() - t0) / ENERGY_ANIM_MS)
      const eased = 1 - Math.pow(1 - k, 3)
      const v = from + (to - from) * eased
      this.setData({ energyText: Math.round(v) + '%', energyRing: ringDataUri(v, ENERGY_RING_COLOR) })
      if (k >= 1) this.stopEnergyAnim()
    }
    this.energyAnimTimer = setInterval(tick, ENERGY_ANIM_STEP_MS)
  },

  /** 停掉进行中的能量补间（重新 load / 离开页面） */
  stopEnergyAnim() {
    if (this.energyAnimTimer !== null) {
      clearInterval(this.energyAnimTimer)
      this.energyAnimTimer = null
    }
  },

  /**
   * ⭐ 从全局 store 读饼干余额并算「能换几点」。
   *
   * ⚠️ 端侧**不自己记余额**：服务端是唯一来源；`/me`、兑换响应或页面加载拿到
   *    权威值后写回 store，这里重算一遍就自动跟上了。自己维护一份必然漂移。
   */
  cookieData(energyNow?: number, floorNow?: number, infiniteNow?: boolean) {
    const balance = getState().userInfo?.cookies?.balance ?? 0
    /**
     * ⭐⭐ **一次补满**（用户 2026-12-04 定）：
     *    目标是把能量补到 `dailyFloor`（100%），不是把饼干换成尽可能多的能量。
     *    · 已满 ⇒ 没什么可换；
     *    · 饼干不够补满 ⇒ 按钮置灰（不做"换一半"）。
     */
    /**
     * ⚠️⚠️ 能量/上限**必须由调用方传进来**：`load()` 里如果先撒这个、再 setData 能量，
     *    算出来的就是**上一次**的能量 —— 表现是"能量已经 100% 了，按钮还写着补满（消耗 N 块）"
     *    （用户 2026-12-04 报的）。
     */
    const floor = Number(floorNow ?? this.data.dailyFloor) || 100
    /** ⚠️ 无限能量生效期不需要补 —— 补了也用不上，入口置灰 */
    const infinite = infiniteNow ?? this.data.infinite
    const missing = infinite ? 0 : Math.max(0, floor - Number(energyNow ?? this.data.energy ?? 0))
    const cost = cookiesForEnergyRefill(missing)
    return {
      cookieBalance: balance,
      cookieNeed: missing,
      cookieCost: cost,
      cookieCanExchange: !infinite && missing > 0 && balance >= cost,
    }
  },

  /**
   * ⭐⭐ **吃饼干换能量** —— 一次换完（服务端不接受数量）。
   *
   * ⚠️⚠️ `requestId` **按一次动作生成一个**，并在这次动作里复用：
   *    服务端拿它当两个账本的幂等键。随手写 Date.now() 的话，
   *    连点两下就是两个 id ⇒ 白扣一次饼干（见 pages/me/lib/request-id.ts 的说明）。
   *
   * ⚠️ 换不成服务端也回 200，所以这里要自己看 `ok` 再说人话 —— 不会抛。
   */
  async onExchange() {
    if (this.data.infinite) {
      wx.showToast({ title: COPY.messages.common.infiniteEnergyActive, icon: 'none' })
      return
    }
    if (this.data.exchanging || this.exchangeAsking || !this.data.cookieCanExchange) return
    const cost = Number(this.data.cookieCost) || 0
    const floor = Number(this.data.dailyFloor) || 100
    const balance = Number(this.data.cookieBalance) || 0
    const left = Math.max(0, balance - cost)
    /**
     * ⭐ 吃饼干前先弹确认框（用户 2026-12-18）：把「扣多少 / 补到多少 / 还剩多少」一次说清。
     *   wx.showModal 是异步回调 → 包成 Promise；取消 = 什么都不做（不置 exchanging、不领 requestId）。
     *   ⚠️ 防连点：弹框期间置 exchangeAsking，避免一次点击叠多个弹窗。
     */
    this.exchangeAsking = true
    let confirmed = false
    try {
      confirmed = await new Promise<boolean>((resolve) => {
        wx.showModal({
          title: COPY.messages.pages.meEnergy.onExchange + cost + COPY.messages.pages.meEnergy.onExchange2,
          content: COPY.messages.pages.meEnergy.onExchange3 + cost + COPY.messages.pages.meEnergy.onExchange4 + floor + COPY.messages.pages.meEnergy.onExchange5 + left + COPY.messages.common.pieceUnit,
          cancelText: COPY.messages.common.cancel,
          confirmText: COPY.messages.pages.meEnergy.onExchangeConfirmText,
          success: (res) => resolve(!!res.confirm),
          fail: () => resolve(false),
        })
      })
    } finally {
      this.exchangeAsking = false
    }
    if (!confirmed) return
    this.setData({ exchanging: true })
    // ⚠️ 在动作开始时就定下来，之后的重试都用它（幂等的前提）
    const requestId = newRequestId('exchange')
    try {
      const r = await exchangeCookies(requestId)
      if (r.ok) {
        /** ⭐ 成功 toast：能量补充到 100%（数字 / 圆环的补间由随后的 load() 触发），用户 2026-12-18 */
        wx.showToast({ title: COPY.messages.pages.meEnergy.onExchange6 + floor + '%', icon: 'none' })
        /**
         * ⚠️ 余额变了（饼干变少、能量变多）⇒ 刷新全局那份 ——
         *    导航栏 / 用户面板 / 连战页都读它，只刷本页会出现两处数字不一样。
         *    兑换响应已经带回权威值，直接写 store，不再多发一次 `/me`。
         */
        applyEnergyState(r.energy)
        applyCookieWallet(r.cookies)
      } else {
        wx.showToast({
          title: r.reason === 'energy-full' ? COPY.messages.common.energyAlreadyFull : COPY.messages.pages.meEnergy.onExchange7 + this.data.cookieCost + COPY.messages.pages.meEnergy.onExchange8,
          icon: 'none',
        })
      }
      await this.load()
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.pages.meEnergy.onExchange9, icon: 'none' })
    } finally {
      this.setData({ exchanging: false })
    }
  },

  /* ------------------------------------------------------------------ */
  /* ⭐ 看激励视频补能量（prd §7.7 / 调研 docs/research/rewarded-ad-channel.md） */
  /* ------------------------------------------------------------------ */

  /**
   * ⭐⭐ **绑定广告回调** —— 每次进页面都要重新绑，而且要**先摘干净**。
   *
   * ⚠️⚠️ 这是本功能最容易出事的地方：`RewardedVideoAd` 是**单例**、`onClose` **可叠加**。
   *    不先 `offClose()` 就直接 `onClose()` 的话，来回进几次能量页会挂上 N 份回调，
   *    看一次广告被回调 N 次 —— 而每次 onClose 里我们都会**新生成一个 requestId**
   *    ⇒ 服务端幂等键（同一个 id 只发一次）**挡不住**，一次观看发 N 点能量。
   *    `offClose()` 不传参 = 移除该事件**所有**监听函数（官方 API），所以这里最省事也最安全。
   */
  bindAd() {
    const ad = ensureRewardedAd()
    if (!ad) {
      /** ⚠️ 基础库不支持激励视频：整个「看广告」区块隐藏（prd §7.7），吃饼干不受影响 */
      this.setData({ adSupported: false })
      return
    }
    ad.offClose()
    ad.offError()
    ad.offLoad()

    ad.onClose((res) => {
      void this.onAdClosed(res.isEnded)
    })
    /** 拉到了 → 面板回到"承诺文案"（上一次的错误提示该消失） */
    ad.onLoad(() => {
      if (!this.data.adRewarding && !this.data.infinite) {
        this.setData({ adNote: adRewardPromiseText() })
      }
    })
    /**
     * ⚠️ 调起中（adStage='opening'）的 onError 可能先于 show() 的 reject 到达：
     *    这里只记原因，不能清 adRequestId / adRewarding —— show 的 catch 还要 load→show 重试，
     *    重试成功时 onClose 必须还能用这个 id 发奖。最终失败由重试链的 catch 或看门狗收尾。
     * ⚠️ 展示中（adStage='playing'）再 onError 就没有可等的 onClose 了，必须立刻结束「播放中…」。
     */
    ad.onError((err) => {
      const failure = (err ?? undefined) as AdFailureLike | undefined
      const text = adFailureText(failure)
      this.setData({ adNote: text })
      this.reportAdFailure(this.adStage === 'playing' ? 'play' : 'load', failure)
      if (this.adStage === 'playing') this.failAdPlaying(text)
    })
  },

  /** 取消广告调起看门狗（关闭 / 失败 / 重新调起时先清） */
  clearAdOpenWatchdog(): void {
    if (this.data.adOpenWatchdog !== null) {
      clearTimeout(this.data.adOpenWatchdog)
      this.data.adOpenWatchdog = null
    }
  },

  /** 取消广告展示后的看门狗（onClose / 失败 / 重新调起时先清） */
  clearAdPlayWatchdog(): void {
    if (this.data.adPlayWatchdog !== null) {
      clearTimeout(this.data.adPlayWatchdog)
      this.data.adPlayWatchdog = null
    }
  },

  /** 上报一次激励视频失败（每次观看最多一条；上报失败不影响主流程） */
  reportAdFailure(
    stage: 'load' | 'show' | 'play' | 'claim',
    err?: AdFailureLike | null,
    fallbackMsg?: string,
  ): void {
    if (this.adFailureReported) return
    this.adFailureReported = true
    const code =
      typeof err?.errCode === 'number' && Number.isFinite(err.errCode) && err.errCode > 0
        ? err.errCode
        : undefined
    const msg = String(err?.errMsg ?? err?.message ?? fallbackMsg ?? '').trim()
    void reportAdEvent({
      stage,
      errCode: code,
      errMsg: msg ? msg.slice(0, 255) : undefined,
    }).catch(() => {
      /* 上报失败不影响主流程 */
    })
  },

  /** 展示中失败 / 无 onClose：结束「播放中…」并恢复按钮 */
  failAdPlaying(text: string): void {
    this.clearAdOpenWatchdog()
    this.clearAdPlayWatchdog()
    this.adStage = 'idle'
    this.setData({ adRewarding: false, adRequestId: '', adNote: text })
    wx.showToast({ title: text, icon: 'none', duration: 3000 })
  },

  /** 展示看门狗：最长广告 30 秒，90 秒还没 onClose 视为回调丢失 */
  startAdPlayWatchdog(requestId: string): void {
    this.clearAdPlayWatchdog()
    this.data.adPlayWatchdog = setTimeout(() => {
      this.data.adPlayWatchdog = null
      if (this.data.adRequestId !== requestId || this.adStage !== 'playing') return
      this.reportAdFailure('play', { errMsg: 'no-close' })
      this.failAdPlaying(adTimeoutText())
    }, AD_PLAY_TIMEOUT_MS)
  },

  /**
   * ⭐ 广告调起的唯一收尾：清等待态 + 还幂等键 + 写失败文案 + toast。
   *    只有仍是本次 requestId 时才生效，避免旧请求的回调把新一次调起清掉。
   */
  failAdOpening(
    requestId: string,
    text: string,
    err?: AdFailureLike,
    stage: 'load' | 'show' = 'show',
  ): void {
    if (!requestId || this.data.adRequestId !== requestId) return
    this.clearAdOpenWatchdog()
    this.clearAdPlayWatchdog()
    this.adStage = 'idle'
    this.setData({ adRewarding: false, adRequestId: '', adNote: text })
    wx.showToast({ title: text, icon: 'none' })
    this.reportAdFailure(stage, err, err?.errMsg ?? err?.message)
  },

  /**
   * ⭐⭐ **点「看视频补能量」** —— 拉起激励视频。
   *
   * ⚠️ 幂等键在**动作开始时就定下来**（`adRequestId`），`onClose` 回来时用同一个 ——
   *    连点两下 / 响应丢包重试都只会发一次。随手写 Date.now() 就等于放弃了这道保护。
   */
  onAdReward() {
    if (this.data.infinite) {
      wx.showToast({ title: COPY.messages.common.infiniteEnergyActive, icon: 'none' })
      return
    }
    if (this.data.adRewarding) return
    /** ⭐ 能量已经满了 ⇒ 没什么可补的，直接不给看（按钮本身也是禁用态） */
    if (Number(this.data.energy) >= (Number(this.data.dailyFloor) || 100)) {
      wx.showToast({ title: COPY.messages.common.energyAlreadyFull, icon: 'none' })
      return
    }
    const ad = ensureRewardedAd()
    if (!ad) {
      this.setData({ adSupported: false })
      return
    }
    const requestId = newRequestId('ad')
    this.adStage = 'opening'
    this.adFailureReported = false
    this.setData({ adRewarding: true, adRequestId: requestId, adNote: COPY.messages.common.adPlaying })
    this.clearAdOpenWatchdog()
    this.clearAdPlayWatchdog()
    /** 兜底：show 同步抛错、Promise 永不落地、onClose 丢失，都不能永远停在「播放中…」 */
    this.data.adOpenWatchdog = setTimeout(() => {
      this.data.adOpenWatchdog = null
      if (this.data.adRequestId !== requestId) return
      this.failAdOpening(requestId, adTimeoutText(), { errMsg: 'timeout' }, 'load')
    }, AD_OPEN_TIMEOUT_MS)

    /**
     * ⚠️ 官方推荐写法：`show()` 失败先 `load()` 再 `show()` 一次。
     *    ⚠️ `show()` 也可能**同步 throw**（不是返回 rejected promise）——
     *    必须包成 Promise，否则 adRewarding=true 会永久卡在「播放中…」。
     *    ⚠️ 只有最终重试链失败才统一收尾；中间 onError 先到时不能清 requestId，
     *    否则重试成功的广告关掉后没有幂等键，看完不发奖。
     */
    const stillOpening = (): boolean => this.data.adRequestId === requestId
    const opening = Promise.resolve()
      .then(() => ad.show())
      .catch(() => {
        if (!stillOpening()) return
        return ad.load().then(() => {
          if (!stillOpening()) return
          this.setData({ adNote: COPY.messages.common.adPlaying })
          return ad.show()
        })
      })
    /**
     * show 成功 = 广告已经开始展示（接下来等 onClose，不是等“调起完成”）→
     * 这时必须撤掉看门狗，否则看视频超过 15s 会被误判调起失败、清掉等待发奖的 requestId。
     */
    void opening.then(
      () => {
        if (!stillOpening()) return
        this.clearAdOpenWatchdog()
        this.adStage = 'playing'
        this.startAdPlayWatchdog(requestId)
      },
      (err: AdFailureLike | undefined) => {
        const failure = err ?? undefined
        this.failAdOpening(requestId, adFailureText(failure), failure, 'show')
      },
    )
  },

  /**
   * 广告关闭回调。
   *
   * ⚠️⚠️ **只有 `isEnded === true` 才发**（中途关掉不发）——
   *    《小程序流量主行为规范》把「激励视频广告未完全播放（提前关闭），流量主照常下发奖励」
   *    列为**二级违规**（可冻结权限并扣当月收入）。这条不能"通融一下"。
   */
  async onAdClosed(isEnded: boolean) {
    this.clearAdOpenWatchdog()
    this.clearAdPlayWatchdog()
    this.adStage = 'idle'
    const requestId = this.data.adRequestId
    this.setData({ adRewarding: false, adRequestId: '', adNote: adRewardPromiseText() })
    if (!isEnded) {
      wx.showToast({ title: COPY.messages.pages.meEnergy.onAdClosedTitle, icon: 'none' })
      return
    }
    /** ⚠️ 理论到不了：不是我们拉起的那次关闭。真到了也只能什么都不做（没有幂等键） */
    if (!requestId) return
    await this.deliverAdReward(requestId)
  },

  /**
   * ⭐ **把一次观看兑现成能量** —— 失败要重试，重试要用**同一个 requestId**。
   *
   * ⚠️⚠️ 为什么必须重试：官方把「激励视频广告**播放后未下发所承诺的奖励**」也列为二级违规。
   *    用户看完了、我们却没发，是**我们违规**，不是"网络不好"。
   *    ⭐ 而重试之所以安全，正是因为 requestId 是幂等键：重复提交最多多发一次"空请求"，
   *    绝不会多发点数。
   *
   * ⚠️ 三种落点分得很清楚（见 `AdEnergyResponse`）：
   *    · 真发了 → 报 +N，并刷新全局余额；
   *    · 重放（ok 但没发）→ **不弹**：点数早在账上，说 +1 是假的；
   *    · 已受理待补（pending）→ 提示到账后通知，由服务端自动补发；
   *    · 没送达 / 服务不可用 → 记进本地待补并用原 requestId 重试，展示具体原因。
   */
  async deliverAdReward(requestId: string) {
    const outcome = await this.claimWithRetry(requestId)
    const res = outcome.res

    if (res.ok) {
      /** ⚠️ 成功就把它从待补队列里摘掉（也可能本来就不在里面，摘是幂等的） */
      forgetPendingClaim(requestId)
      const toast = adRewardToast(res)
      if (toast) wx.showToast({ title: toast, icon: 'none', duration: res.pending ? 3000 : 2000 })
      /** ⚠️ pending：服务端已受理、稍后自动补发并通知 → 不需要端侧再刷新 / 轮询 */
      if (res.pending) {
        this.setData({ adNote: COPY.messages.pages.meLibAdEnergy.adPendingToast })
        return
      }
      /**
       * ⚠️ 余额变了 ⇒ 刷新全局那份（导航栏 / 用户面板都读它），
       *    只刷本页会让两处数字不一样。
       *    发奖响应已经返回权威能量，直接写 store；随后 load 再拉最新的一份。
       */
      applyEnergyState(res.energy)
      await this.load()
      return
    }

    /**
     * 请求没送达 / 服务暂不可用：记下这笔用原 requestId 继续重试，
     * 并把请求层的**具体原因**展示给用户（不再统一成"暂时没拿到能量"）。
     */
    if (outcome.errorText) {
      rememberPendingClaim(requestId)
      void reportAdEvent({
        stage: 'claim',
        errMsg: outcome.errorText.slice(0, 255),
      }).catch(() => {
        /* 上报失败不影响重试 */
      })
      wx.showToast({ title: outcome.errorText, icon: 'none', duration: 3200 })
      this.setData({ adNote: COPY.messages.pages.meLibAdEnergy.adClaimFailedText })
      return
    }

    /**
     * 服务端明确回了 ok:false（当前只有 unavailable）：不重试，直接展示具体原因。
     */
    wx.showToast({
      title: adRewardToast(res) ?? COPY.messages.pages.meEnergy.deliverAdReward,
      icon: 'none',
      duration: res.reason === 'too-soon' ? 2000 : 3200,
    })
  },

  /**
   * ⭐ **发奖请求（带退避重试）**。
   *
   * ⚠️ 只对**网络/超时**重试；服务端明确回的 `ok:false`（too-soon / unavailable）**不重试** ——
   *    立刻重试只会得到同一个答案，白打两次请求。
   * ⚠️ 三次都用**同一个** requestId（调用方传进来的那个）。
   */
  async claimWithRetry(requestId: string): Promise<ClaimOutcome> {
    let lastErr: unknown
    for (let i = 0; ; i++) {
      try {
        /**
         * ⚠️ 拿到 HTTP 响应就**直接返回**，不管 `ok` 是 true 还是 false：
         *    服务端明确回的 too-soon / unavailable 立刻重试只会得到同一个答案。
         */
        return { res: await claimAdEnergy(requestId) }
      } catch (err) {
        lastErr = err
        if (i >= AD_CLAIM_RETRY_DELAYS.length) {
          return {
            res: { ok: false, energyGained: 0, energy: this.data.energy, reason: 'unavailable' },
            errorText: adClaimErrorText(lastErr),
          }
        }
        await new Promise((resolve) => setTimeout(resolve, AD_CLAIM_RETRY_DELAYS[i]))
      }
    }
  },

  /**
   * ⭐ **补发上一次没到账的那几笔**（进页面就跑一次）。
   *
   * ⚠️ 这是「承诺了必须发」的**兜底闭环**：上一条 `adClaimFailedText()` 里那句
   *    "稍后会补给你"指的就是这里 —— 文案与机制必须成对存在。
   * ⚠️ 每笔都用它**原来那个** requestId（幂等），所以补发绝不会变成发两次。
   */
  async retryPendingClaims() {
    const r = await retryPendingAdClaims()
    if (r.gained > 0) {
      wx.showToast({ title: COPY.messages.pages.meEnergy.retryPendingClaims + r.gained + COPY.messages.pages.meEnergy.retryPendingClaims2, icon: 'none' })
    }
    /** 即便重放（gained=0）也刷新：响应丢包时能量可能早已到账，页面得跟上 */
    if (r.energy !== null) {
      applyEnergyState(r.energy)
      await this.load()
    }
  },

  /**
   * ⭐ 进入独立的「能量流水」页（能量页底部入口，用户 2026-12-18）。
   * ⚠️ 仍走全站唯一跳页入口 `go(ROUTES.…url)`（受保护页由 ensureAuthed 校验）。
   */
  onOpenLedger() {
    void go(ROUTES.energyLedger.url)
  },

  /**
   * ⭐ 购买无限能量包：下单 → 拉起虚拟支付 → 等截止日更新。
   *
   * ⚠️ 支付成功后**不能直接改截止日** —— 到账是平台推送驱动的，
   *    端侧只是「等它到账，然后显示」。直接改会造出第二份真相：
   *    推送失败时用户以为买到了，刷新一下就没了。
   */
  async onBuy(e: WechatMiniprogram.BaseEvent) {
    const code = (e.currentTarget.dataset as { code?: string }).code
    if (!code || this.data.paying) return
    const item = this.data.packs.find((g) => g.code === code)
    if (!item) return
    if (!item.sellable) {
      wx.showToast({ title: COPY.messages.pages.meEnergy.onBuyTitle, icon: 'none' })
      return
    }

    const paymentError = virtualPaymentPlatformError(PLATFORM, ENV === 'dev' ? 1 : 0)
    if (paymentError) {
      if (PLATFORM === 'mac' || PLATFORM === 'macos') {
        wx.showModal({
          title: COPY.messages.common.payPhoneTitle,
          content: COPY.messages.common.payMacHint,
          showCancel: false,
          confirmText: COPY.messages.common.gotIt,
        })
      } else {
        wx.showToast({ title: paymentError, icon: 'none', duration: 3000 })
      }
      return
    }

    this.setData({ paying: true, payingCode: code })
    const beforeEnergy = this.data.energy
    const beforeUntil = this.data.energyInfiniteUntil
    try {
      const order = await createShopOrder(code)

      /** mock 通道（本地）：服务端已经替我们把货发了，不用拉起支付 */
      if (!order.mockPaid) {
        /**
         * ⚠️⚠️ **不支持时先说人话，别去调**（⭐ 官方注意事项 ✓）
         *
         *    「⭐ 目前只有 **>= v2.19.2** 的基础库支持该接口」
         *    ⇒ ⚠️ 低版本调下去**可能一个回调都不给** ✗
         *      ⇒ ⚠️ 症状就是「支付窗关不掉、什么反应都没有」✗✓
         *    ⭐ 官方的判断法就是 `wx.canIUse('requestVirtualPayment')` ✓
         *      （⭐ 用它比自己对版本号可靠 —— 平台还做过灰度 ✓）
         */
        if (typeof wx.requestVirtualPayment !== 'function' || !wx.canIUse('requestVirtualPayment')) {
          throw new Error(
            COPY.messages.common.wxPayUnsupported,
          )
        }
        await new Promise<void>((resolve, reject) => {
          /**
           * ⚠️⚠️ 必须**原样传服务端签好的 signData 字符串**，而且要绕过 typings：
           *
           *    基础库的 d.ts 把 signData 标成了对象（SignData 接口），
           *    但官方文档写得很清楚「该参数需以 **string** 形式传递」。
           *
           *    ⚠️ 千万别为了迁就类型去 JSON.parse 成对象 —— 那等于让平台**重新序列化**一次，
           *       键顺序或空格一变，签名就对不上，报 -15006（支付签名错），
           *       而排查方向会先去怀疑算法和 AppKey。
           *       服务端签的就是这个字符串，必须逐字节一致。
           */
          const payOption = order.payData as unknown as WechatMiniprogram.RequestVirtualPaymentOption
          /**
           * ⚠️⚠️ **必须有超时**（⭐ 用户 2026-10-09 报的 ✓）
           *
           *    success / fail **两个回调都不来**是真会发生的 ✓：
           *      · 基础库版本不够（⭐ 上面那道已经挡了 ✓）
           *      · 平台侧卡住 / 用户把支付窗挂着不管 ✓
           *    ⇒ ⚠️ 没有超时的话这个 Promise **永远挂着** ✗
           *      ⇒ ⭐ 症状就是「**支付窗关不掉、什么反应都没有**」✓✓
           *      ⇒ ⚠️ 而且 `paying` 一直是 true ⇒ ⭐ 整页按钮都点不动 ✓
           *
           * ⚠️ 给 90 秒：⭐ 比真人付款的耐心长一点 ✓ 又不至于让用户以为死机 ✓
           * ⚠️ 超时**不代表没付成功** ✗ ⇒ ⭐ 措辞必须说清"可能已支付" ✓
           *    （⭐ 我们的查单兜底会把它捞回来 ✓）
           */
          let settled = false
          const done = (fn: () => void) => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            fn()
          }
          const timer = setTimeout(() => {
            done(() =>
              reject(
                new Error(
                  COPY.messages.common.payNoResult +
                    COPY.messages.common.retryIfUnpaid,
                ),
              ),
            )
          }, PAY_TIMEOUT_MS)

          try {
            wx.requestVirtualPayment({
              ...payOption,
              success: () => done(resolve),
              fail: (err) =>
                done(() =>
                  reject(
                    new Error(
                      explainXpayError((err as { errCode?: number }).errCode, err.errMsg),
                    ),
                  ),
                ),
            })
          } catch (err) {
            // ⚠️ 同步抛（⭐ 参数不对 / 基础库抽风 ✓）也要收掉 —— 否则同样卡死 ✓
            done(() => reject(err instanceof Error ? err : new Error(String(err))))
          }
        })
      }

      const pass = order.kind === 'infinite_energy'
      let passUntil: string | null = null
      let arrived = false
      if (pass) {
        passUntil = await waitPassArrival(order.outTradeNo, beforeUntil)
        arrived = passUntil !== null
      } else {
        arrived = await waitArrival(beforeEnergy, order.outTradeNo)
      }
      await this.load()
      if (!arrived) {
        /** ⚠️ 支付成功但货还没到：说清是「到账延迟」，而不是「失败」 */
        wx.showToast({ title: COPY.messages.common.paySuccessDelayed, icon: 'none', duration: 2600 })
      } else if (pass) {
        /** ⭐ 到账后的「无限能量激活」flash：标题 / 失效时刻由这里给全屏组件 */
        this.showInfiniteFlash(passUntil)
      } else {
        wx.showToast({ title: COPY.messages.common.receivedPlus + order.points + COPY.messages.pages.meEnergy.onBuy, icon: 'none' })
      }
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.common.payFailed, icon: 'none', duration: 2600 })
    } finally {
      this.setData({ paying: false, payingCode: '' })
    }
  },

  /**
   * ⭐ 无限能量到账后的全屏 flash（单屏）：
   *   show → 用户点「我知道了」→ hide（离场 420ms）→ done；failed/mount 超时兜底 toast；
   *   切后台 / 跳走由 onHide → onFlashiesInterrupt 收起。
   *
   * ⚠️ 「N年N月N日NN:NN失效」取的是服务端返回的 energyInfiniteUntil（不是端侧自己算）；
   *    flash 只是把已到账的事实讲清楚，**不改任何余额 / 截止日**。
   */
  showInfiniteFlash(until: string | null) {
    const step = infiniteEnergyFlashStep(until)
    const view: FlashiesViewInput = {
      cursor: COPY.messages.common.step1,
      title: step.title,
      desc: step.content || '',
      scene: step.scene,
      theme: step.theme,
      actions: [{ key: step.key || 'infinity', label: step.confirm?.text || DEFAULT_CONFIRM_TEXT }],
      tip: '',
    }
    this.flashiesOpen = true
    void waitForFlashies(this, { alive: () => this.flashiesOpen }).then((flow) => {
      if (!this.flashiesOpen) return
      let shown = false
      try { shown = !!flow && flow.show(view) } catch (e) { console.warn('[flashies-three] show 异常:', e) }
      if (!shown) this.finishInfiniteFlash(COPY.messages.common.infiniteEnergyActivated)
    })
  },

  /** 单屏只有「我知道了」：点了就 hide（组件已锁 loading），离场 done 后才收尾 */
  onFlashiesClicked(e: WechatMiniprogram.CustomEvent) {
    if (!this.flashiesOpen) return
    const key = String(((e.detail || {}) as { actionKey?: string }).actionKey || '')
    if (key && key !== 'infinity') return
    const flow = this.selectComponent('#flashies-flow') as unknown as FlashiesFlowHandle | null
    let hidden = false
    try { hidden = !!flow && flow.hide() } catch (e) { console.warn('[flashies-three] hide 异常:', e) }
    if (!hidden) this.finishInfiniteFlash()
  },

  /** render 转场异常组件时钟会走完；其余致命失败立刻收口，别留着黑层（到账本身已经成功） */
  onFlashiesFailed(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { stage?: string; error?: string }
    console.warn('[flashies-three] failed:', d.stage || '', d.error || '')
    if (d.stage === 'render') return
    this.finishInfiniteFlash(COPY.messages.common.infiniteEnergyActivated)
  },

  onFlashiesDone() {
    this.finishInfiniteFlash()
  },

  onFlashiesInterrupt() {
    if (!this.flashiesOpen) return
    const flow = this.selectComponent('#flashies-flow') as unknown as FlashiesFlowHandle | null
    try { flow?.hide?.() } catch (e) { /* 收尾尽力而为 */ }
    this.finishInfiniteFlash()
  },

  /** done / interrupt / failed 共用收尾；只走一次。fallbackText 只在闪屏起不来时提示一下 */
  finishInfiniteFlash(fallbackText?: string) {
    if (!this.flashiesOpen) return
    this.flashiesOpen = false
    if (fallbackText) wx.showToast({ title: fallbackText, icon: 'none' })
  },

  /**
   * ⭐ 余额卡右上角的「?」—— 把规则一次说清（而不是散在三行小字里）。
   * ⚠️ 文案里的数都来自服务端 / shared，不写死。
   */
  onHelp() {
    const lines = [
      COPY.messages.pages.meEnergy.onHelp + this.data.perChallenge + COPY.messages.pages.meEnergy.onHelp2,
      COPY.messages.pages.meEnergy.onHelp3 + this.data.dailyFloor + COPY.messages.pages.meEnergy.onHelp4,
    ]
    if (this.data.infinite) {
      lines.push(COPY.messages.pages.meEnergy.onHelp5 + this.data.energyEndText.replace(/^截止/, '') + COPY.messages.pages.meEnergy.onHelp6)
    }
    lines.push(COPY.messages.pages.meEnergy.onHelp7 + this.data.adReward + COPY.messages.pages.meEnergy.onHelp8)
    wx.showModal({ title: COPY.messages.pages.meEnergy.onHelpTitle, content: lines.join('\n'), showCancel: false, confirmText: COPY.messages.common.gotIt })
  },

  onRetry() {
    this.setData({ loading: true })
    void this.load()
  },
})
