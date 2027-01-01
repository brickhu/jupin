/**
 * ⭐ **排行榜参与卡**（2026-12-18 排行榜改版）。
 *
 * 一张卡 = 一位用户在这句上的**最佳参与**：头像+昵称、被采纳录音的时长+波形、逐词上色的原句、
 * 总分 + 三条维度条、名次 + 上榜时间、点赞数 + 心形按钮。
 *
 * ⚠️ 纯展示、不取数、不改状态：内容由页面用 `leaderboard-view.ts` 映射好；
 *    用户 / 点赞 / 播放失败都只向上抛事件，跳页与接口请求归页面。
 * ⚠️ 榜单 / 分享回流的录音走 `participationId`（公开的参与点听接口）；
 *    「我的跟读」等本人页面才传 `submissionId`（走只放行本人的提交音频接口，
 *    这样关闭单条榜单收听也能回听自己的录音）。
 * ⚠️ 每次句子区实测成功都抛 `layoutready`（带 `layoutKey`）；页面可据此等布局落定后
 *    再整体揭示首屏，避免底部按钮先闪出、swiper 后出现。
 */
import {
  fitSentenceFontRpx,
  leaderboardSentenceLineHeightRpx,
  type FitPart,
} from '../../lib/leaderboard-card-fit'

interface FitInternals {
  fitTimer: ReturnType<typeof setTimeout> | null
  fitRetries: number
}

const fitPriv = (ctx: unknown): FitInternals => {
  const p = ctx as FitInternals
  if (p.fitTimer === undefined) p.fitTimer = null
  if (p.fitRetries === undefined) p.fitRetries = 0
  return p
}

/** 点赞按钮：抛 `like`（页面带上它自己的 index 调用数据） */
Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    rank: { type: Number, value: 0 },
    userId: { type: Number, value: 0 },
    nickname: { type: String, value: '' },
    avatar: { type: String, value: '' },
    scoreInt: { type: String, value: '' },
    scoreDec: { type: String, value: '' },
    /** `[{ key,label,value,pct,tone }]` —— score-bar 的入参 */
    dims: { type: Array, value: [] },
    /** 句子词块（按 plainWords 顺序）与这一行的逐词底色 variant */
    parts: { type: Array, value: [] },
    variants: { type: Array, value: [] },
    durationMs: { type: Number, value: 0 },
    /** 参与记录地址：录音用 `GET /api/participation/{id}/audio`（公开可听） */
    participationId: { type: String, value: '' },
    /**
     * 本人提交 id（仅「我的跟读」等本人页面传）：走 `GET /api/challenge/{sid}/audio`，
     * 不受单条榜单收听开关影响；公开榜单 / 分享回流不传。
     */
    submissionId: { type: String, value: '' },
    /**
     * 带语音分享回流已取得的音频地址（仅回流卡片传）。
     * 非空时作为 user-voice 的直接音源优先播放，不再走受榜单开关控制的公开音频接口。
     */
    audioSrc: { type: String, value: '' },
    timeText: { type: String, value: '' },
    likeCount: { type: Number, value: 0 },
    liked: { type: Boolean, value: false },
    /** 是否允许在榜单收听这条录音；false ⇒ 录音按钮显示锁图标，点击只 toast 原因 */
    showRecording: { type: Boolean, value: true },
    /**
     * 当前看的人是否有收听权限（单句听读排行榜已不限参与，恒为默认 true；
     * 分享回流未带音频授权时页面传 false）。
     * false ⇒ 录音按钮保持波形图标，点击由 user-voice 统一 toast 原因；不变锁。
     */
    canListen: { type: Boolean, value: true },
    /** 当前卡允许收听时自动加载并播放（排行榜当前卡 / 分享回流半屏） */
    autoplay: { type: Boolean, value: false },
    /** 是否显示评分词块底色（目标态）；swiper 切卡结束 / 弹层出现后才打开，以重播逐词过渡 */
    reveal: { type: Boolean, value: true },
    /**
     * 公开用户录音需已加入才能收听（默认 true，榜单 / 分享回流都要）；
     * 仅「我的跟读」等本人页面传 false。
     */
    requireAuth: { type: Boolean, value: true },
    /** 页面布局令牌：测量完成时原样随 `layoutready` 抛回，页面据此忽略上一轮迟到的回包 */
    layoutKey: { type: Number, value: 0 },
  },

  data: {
    /** 长按触发的时刻：微信随后补的 tap 不再当成"单击词块" */
    suppressTapAt: 0,
    /** 句子区由卡片实测宽高算出的字号 / 行高（rpx） */
    fontRpx: 46,
    lineHeight: '62rpx',
  },

  lifetimes: {
    ready() {
      this.scheduleFit()
    },
    detached() {
      const p = fitPriv(this)
      if (p.fitTimer !== null) clearTimeout(p.fitTimer)
      p.fitTimer = null
    },
  },

  pageLifetimes: {
    resize() {
      this.scheduleFit()
    },
  },

  observers: {
    'parts, dims, layoutKey'() {
      this.scheduleFit()
    },
  },

  methods: {
    /** 等当前渲染 / 布局落定后再量句子区尺寸，避免量到旧的占位高度 */
    scheduleFit() {
      const p = fitPriv(this)
      if (p.fitTimer !== null) clearTimeout(p.fitTimer)
      p.fitTimer = setTimeout(() => {
        p.fitTimer = null
        this.fitSentence()
      }, 0)
    },

    /** 实测句子区的可用宽高 → 算能完整放下整句的最大字号 */
    fitSentence() {
      const parts = Array.isArray(this.data.parts) ? (this.data.parts as FitPart[]) : []
      if (parts.length === 0) return
      const query =
        typeof this.createSelectorQuery === 'function'
          ? this.createSelectorQuery()
          : wx.createSelectorQuery().in(this as unknown as WechatMiniprogram.Component.TrivialInstance)
      query
        .select('#lb-sentence')
        .boundingClientRect((rect) => {
          const box = rect as WechatMiniprogram.BoundingClientRectCallbackResult | null
          if (!box || !(box.width > 0) || !(box.height > 0)) {
            const p = fitPriv(this)
            if (p.fitRetries < 2) {
              p.fitRetries += 1
              this.scheduleFit()
            }
            return
          }
          const p = fitPriv(this)
          p.fitRetries = 0
          let windowWidth = 375
          try {
            const w = wx as unknown as {
              getWindowInfo?: () => { windowWidth?: number }
              getSystemInfoSync?: () => { windowWidth?: number }
            }
            const info = typeof w.getWindowInfo === 'function' ? w.getWindowInfo() : w.getSystemInfoSync?.()
            windowWidth = Number(info?.windowWidth) || 375
          } catch {
            /* 拿不到窗口宽度时用 375 兜底换算 */
          }
          const rpxPerPx = 750 / Math.max(1, windowWidth)
          const next = fitSentenceFontRpx(
            parts,
            box.width * rpxPerPx,
            box.height * rpxPerPx,
            rpxPerPx,
          )
          const lineHeight = leaderboardSentenceLineHeightRpx(next) + 'rpx'
          const detail = { layoutKey: this.data.layoutKey }
          if (next !== this.data.fontRpx || lineHeight !== this.data.lineHeight) {
            this.setData({ fontRpx: next, lineHeight }, () => {
              this.triggerEvent('layoutready', detail)
            })
          } else {
            this.triggerEvent('layoutready', detail)
          }
        })
        .exec()
    },

    onLikeTap() {
      this.triggerEvent('like', { participationId: this.data.participationId })
    },

    onUserTap() {
      this.triggerEvent('user', { userId: this.data.userId })
    },

    onVoiceError(e: WechatMiniprogram.CustomEvent<{ message?: string }>) {
      this.triggerEvent('voiceerror', { message: e.detail?.message || '' })
    },

    /** 单击词块 → 页面播这个词的用户录音 + 显示带分数的 toast */
    onWordTap(e: WechatMiniprogram.CustomEvent<{ index?: number }>) {
      /** ⚠️ 长按后微信还会补一个 tap：那是"看面板"的尾巴，不能再当成点词播一遍 */
      if (Date.now() - this.data.suppressTapAt < 600) {
        this.setData({ suppressTapAt: 0 })
        return
      }
      this.triggerEvent('wordtap', {
        index: Number(e.detail?.index),
        participationId: this.data.participationId,
      })
    },

    /** 长按词块 → 页面按完整逐词分录打开统一的 word-score-sheet */
    onWordLongPress(e: WechatMiniprogram.CustomEvent<{ index?: number }>) {
      this.setData({ suppressTapAt: Date.now() })
      this.triggerEvent('wordlongpress', {
        index: Number(e.detail?.index),
        participationId: this.data.participationId,
      })
    },
  },
})
