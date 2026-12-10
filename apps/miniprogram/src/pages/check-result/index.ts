import { navPadTop, notifyNavScroll } from '../../lib/nav'
import { ROUTES } from '../../lib/route'
import type { CheckSheetData, CheckWord } from '../index/player-controller'

/**
 * ⭐⭐ **口语测评结果页（独立二级页）** —— 出分后从首页压一页，不再用底部弹层。
 *
 * ## 为什么是独立页
 *
 * 弹层只能盖住句子屏的一部分，逐词染色 / 分数卡在窄屏上挤；而且返回 = 关面板，
 * 用户没有"这是一次结果"的完整感。独立页可以整屏看，也有正常的返回。
 *
 * ## 分工（这条别反过来）
 *
 *   · **本页只做两件事**：把 `CheckSheetData` 摆出来；点按钮时通过 EventChannel
 *     让首页去调 `controller.confirmCheck()`。
 *   · **提交 / 确认 / 结算全在首页控制器里**（那里有当前句子、参与缓存、错误处理与
 *     `personalBest` 切换）。本页**不 import 任何写接口** —— 复制一份就是第二套真相。
 *
 * ## 通道（与首页的契约）
 *
 *   首页 → 本页：`data`（`CheckSheetData` 或它的局部 patch）、`done`（`{ ok: boolean }`）；
 *   本页 → 首页：`confirm`（点「更新 / 保留战绩」）。
 *
 * ⚠️ **直接返回（左上角 / 系统返回）不发任何事件**：那一路的收尾在首页的 `onShow`
 *   （见 pages/index/index.ts 的 checkPageOpen）—— 页面卸载时再 emit 这条通道并不可靠。
 *
 * ⚠️ 数据用 `wx.navigateTo` 的 EventChannel 传（首页 `success` 里 emit），
 *   不落全局 store、也不新增缓存层：缓存的唯一来源仍是参与记录（participation）。
 */

/** 分数卡的一维（与 score-card 的 dims 契约一致） */
interface DimView {
  key: string
  label: string
  value: string
  precise: string
  pct: number
}

/** 逐词着色的一个词 */
interface WordView {
  i: number
  text: string
  cls: string
}

/**
 * 词明细抽屉的视图模型。
 * ⚠️ `bad` 在 JS 里算好：WXML 的属性里写 `{{gwpp < -4}}` 在部分基础库上会被
 *    当成标签开始符，症状是整段模板静默不渲染。
 */
interface WordDetailView {
  text: string
  score: number
  scoreText: string
  ipa: string
  metaText: string
  phoneMode: 'youdao' | 'xfyun'
  phoneTitle: string
  dp: string
  badPhones: string[]
  sylls: { text: string; score: number; bad: boolean }[]
  phones: {
    text: string
    gwppText: string
    bad: boolean
    scoreText: string
    judgeText: string
    detailText: string
  }[]
}

/**
 * 本页真正会用到的通道能力。
 * ⚠️ typings 的 `getOpenerEventChannel()` 返回 `EventChannel | EmptyEventChannel` 的联合，
 *    直接用要处处判别；而由 `navigateTo` 打开的页面拿到的**一定**是 EventChannel。
 *    所以这里收窄成"本页用到的两个方法"，只在 onLoad 的那一处断言。
 */
interface PageChannel {
  emit(name: string, data?: unknown): void
  on(name: string, fn: (data: unknown) => void): void
}

/** 页面实例上的私有字段（**不进 data**：data 会整份同步给渲染层，通道对象不能进去） */
interface Internals {
  channel: PageChannel | null
}

/** 结果页显示的模型名（人看得懂；不显示 xfyun/youdao 这种内部代号） */
function engineLabelOf(engine: string | null | undefined): string {
  if (engine === 'youdao') return '有道语音评测 · iseapi'
  if (engine === 'xfyun') return '讯飞语音评测 · ISE'
  if (engine === 'mock') return 'Mock 测试引擎'
  return '未知引擎（历史数据）'
}

function priv(ctx: unknown): Internals {
  const p = ctx as { channel?: PageChannel | null }
  if (p.channel === undefined || p.channel === null) p.channel = null
  return p as Internals
}

/**
 * 结果页真正要渲染的字段。
 * ⚠️ 事件里会带 `visible` / `submissionId` / `articleId` 这类**只给首页看**的字段 ——
 *    它们不进 data，免得渲染层多存一份用不上的状态。
 */
const VIEW_KEYS = ['scoreText', 'scorePrecise', 'dims', 'wordViews', 'words', 'engineRaw', 'btnText', 'hint', 'busy'] as const

/** 从通道 payload 里挑出要 setData 的字段（完整数据与局部 patch 都走它） */
function viewPatch(src: Partial<CheckSheetData>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of VIEW_KEYS) {
    if (src[key] !== undefined) out[key] = src[key]
  }
  return out
}

function hasYoudaoPhones(phones: CheckWord['phones']): boolean {
  return phones.some((p) => p.judge !== undefined || p.score !== undefined)
}

Page({
  data: {
    /** 顶部要让开自定义导航栏的高度（见 lib/nav 的说明） */
    navTop: 0,
    /** 这一把的分（'98.7'） */
    scoreText: '',
    scorePrecise: '',
    /** 分项（score-card 的 dims） */
    dims: [] as DimView[],
    /** 逐词着色后的句子 */
    wordViews: [] as WordView[],
    /** ⭐ 逐词明细（音节 / 音素）—— 点词展开；与 wordViews 同源同序 */
    words: [] as CheckWord[],
    /** ⭐ 引擎原始返回（XML / JSON）—— 页面尾部「原始返回」 */
    engineRaw: '',
    /** ⭐ 实际调用的模型名（人看得懂） */
    engineLabel: '未知引擎（历史数据）',
    /** 引擎原始返回是否展开 */
    engOpen: false,
    /** 正在看的那个词（null = 抽屉收起） */
    activeWord: null as WordDetailView | null,
    /** 主按钮文案（更新战绩：85.9 → 98.9 / 保留战绩） */
    btnText: '',
    /** 按钮下面的说明（没突破前高时那句） */
    hint: '',
    /** ⭐ 确认请求在飞：按钮转圈 + 文案换掉 + 顶部返回不可点 */
    busy: false,
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    const raw = this.getOpenerEventChannel() as unknown as Partial<PageChannel>
    /**
     * ⚠️ 通道不可用 = 不是从首页 `navigateTo` 打开的（开发者工具直接编译到本页 / 分享直达）：
     *    既没有数据可摆，也没有人能结算。说一句原因，别让页面白着看不出来。
     *    （回到正常路径的唯一入口仍是首页。）
     */
    if (typeof raw.on !== 'function' || typeof raw.emit !== 'function') {
      wx.showToast({ title: '请从首页进入', icon: 'none' })
      return
    }
    priv(this).channel = raw as PageChannel
    raw.on('data', (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return
      const p = payload as Partial<CheckSheetData>
      this.setData({
        ...viewPatch(p),
        engineLabel: engineLabelOf(p.engine),
      })
    })
    raw.on('done', (result: unknown) => this.onDone(result))
  },

  /** 内容滚到导航栏底下时让它落白底（与其它页同一条：导航栏是 fixed 的，只有页面知道滚到哪了） */
  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  /**
   * 点「更新 / 保留战绩」。
   * ⚠️ 确认是**写操作**：请求在飞时连点会发两份，所以先自己置 busy 再 emit
   *    （首页控制器那边还有一道 checkBusy，两道都在）。
   */
  onConfirm() {
    if (this.data.busy) return
    this.setData({ busy: true })
    const channel = priv(this).channel
    if (!channel) {
      /**
       * 通道不在（不是从首页打开的 / 通道丢了）：**不能假装在确认** ——
       * 解除 loading 并说明原因，让用户能返回重来。
       */
      this.setData({ busy: false })
      wx.showToast({ title: '确认通道已断开，请返回重试', icon: 'none' })
      return
    }
    channel.emit('confirm')
  },

  /**
   * ⭐ 点句子里的某个词 ⇒ 打开它的明细抽屉。
   *
   * ⚠️ 用 `wordViews` 的 `i` 去取 `words[i]`：两者都来自同一份 `r.words`，
   *    顺序天然一致。取不到就**什么都不做**（老数据 / mock 引擎没有词级结果，
   *    那时句子本来也不上色，点了没反应是合理的）。
   */
  onWordTap(e: WechatMiniprogram.TouchEvent) {
    const i = Number((e.currentTarget.dataset as { i?: unknown }).i)
    const w: CheckWord | undefined = Number.isFinite(i) ? this.data.words[i] : undefined
    if (!w) return
    this.setData({
      activeWord: {
        text: w.text,
        score: w.score,
        dp: w.dp,
        badPhones: w.badPhones,
        sylls: w.sylls.map((s) => ({ text: s.text, score: s.score, bad: s.err !== 0 })),
        scoreText: w.score.toFixed(5),
        ipa: w.ipa,
        metaText: [
          '发音 ' + w.score.toFixed(5),
          w.startMs || w.endMs ? w.startMs + '–' + w.endMs + 'ms' : '',
          w.dp && w.dp !== 'normal' ? '标记：' + w.dp : '',
        ].filter(Boolean).join(' · '),
        phoneMode: hasYoudaoPhones(w.phones) ? 'youdao' : 'xfyun',
        phoneTitle: hasYoudaoPhones(w.phones)
          ? '音素（有道 iseapi：分数 / 对错 / 读成 / 重音 / 时间）'
          : '音素（讯飞音标，括号内为 gwpp，低于 -4 判读错）',
        phones: w.phones.map((p) => {
          const youdao = p.judge !== undefined || p.score !== undefined
          if (youdao) {
            const detail = [
              p.calibration ? '读成 /' + p.calibration + '/' : '',
              p.prominence !== undefined ? '重音 ' + Number(p.prominence).toFixed(2) : '',
              p.stressRef !== undefined ? '参考重音 ' + (p.stressRef ? '是' : '否') : '',
              p.stressDetect !== undefined ? '实际重音 ' + (p.stressDetect ? '是' : '否') : '',
              p.startMs !== undefined && p.endMs !== undefined ? p.startMs + '–' + p.endMs + 'ms' : '',
            ].filter(Boolean).join(' · ')
            return {
              text: p.text,
              gwppText: '',
              bad: p.judge === false,
              scoreText: p.score !== undefined ? Number(p.score).toFixed(5) : '',
              judgeText: p.judge === false ? '✗' : '✓',
              detailText: detail,
            }
          }
          const g = p.gwpp ?? 0
          return {
            text: p.text,
            gwppText: g.toFixed(1),
            bad: g < -4,
            scoreText: '',
            judgeText: '',
            detailText: '',
          }
        }),
      },
    })
  },

  /** 关掉词明细抽屉 */
  onWordClose() {
    this.setData({ activeWord: null })
  },

  /** 展开 / 收起页面尾部的「引擎全量反馈」 */
  onToggleEngine() {
    this.setData({ engOpen: !this.data.engOpen })
  },

  /**
   * 首页控制器确认结束（唯一的结算在那边）。
   *
   * · `ok: true` —— 控制器已经把这一句切进 `personalBest`；本页返回即可。
   * · `ok: false` —— **不关页面**：解除 loading 让用户重试（原因由控制器 toast）。
   */
  onDone(result: unknown) {
    const ok = !!result && typeof result === 'object' && (result as { ok?: unknown }).ok === true
    if (!ok) {
      this.setData({ busy: false })
      return
    }
    /**
     * ⭐⭐ **成功 ⇒ 在 `navigateBack` 的 complete 里弹提示**（用户 2026-12-07）：
     *    那一刻首页已经回到前台，toast 不会再被页面切换吞掉。
     *    ⚠️ 不用 `wx.showToast` 放在返回之前 —— 那正是"提示消失"的原因。
     */
    const toast =
      typeof result === 'object' && result !== null ? String((result as { toast?: unknown }).toast || '') : ''
    wx.navigateBack({
      delta: 1,
      complete: () => {
        if (toast) wx.showToast({ title: toast, icon: 'none' })
      },
      fail: () => wx.reLaunch({ url: ROUTES.home.url }),
    })
  },
})
