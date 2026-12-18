/**
 * ⭐ **排行榜参与卡**（2026-12-18 排行榜改版）。
 *
 * 一张卡 = 一位用户在这句上的**最佳参与**：头像+昵称、被采纳录音的时长+波形、逐词上色的原句、
 * 总分 + 三条维度条、名次 + 上榜时间、点赞数 + 心形按钮。
 *
 * ⚠️ 纯展示、不取数、不改状态：内容由页面用 `leaderboard-view.ts` 映射好；
 *    用户 / 点赞 / 播放失败都只向上抛事件，跳页与接口请求归页面。
 * ⚠️ 录音走 `participationId`（公开的参与点听接口）——别改回 `submissionId`：
 *    那条接口只放行本人（别人点了会 403，卡片上就听不到）。
 */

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
    timeText: { type: String, value: '' },
    likeCount: { type: Number, value: 0 },
    liked: { type: Boolean, value: false },
    /**
     * ⭐ 当前看我的人是不是已经参与过这一句（页面传 `participated`）。
     *    false ⇒ 顶上的录音按钮被一层透明遮罩接住：不播放、不请求音频，
     *    只抛 `listendenied` 事件（页面弹「仅限参与者可收听上榜者语音」）。
     */
    canListen: { type: Boolean, value: true },
  },

  methods: {
    onLikeTap() {
      this.triggerEvent('like', { participationId: this.data.participationId })
    },

    onUserTap() {
      this.triggerEvent('user', { userId: this.data.userId })
    },

    onVoiceError(e: WechatMiniprogram.CustomEvent<{ message?: string }>) {
      this.triggerEvent('voiceerror', { message: e.detail?.message || '' })
    },

    onListenDenied() {
      this.triggerEvent('listendenied')
    },

    /** 点词块 → 页面按这一行的完整逐词分明细打开统一的 word-score-sheet */
    onWordTap(e: WechatMiniprogram.CustomEvent<{ index?: number }>) {
      this.triggerEvent('wordtap', {
        index: Number(e.detail?.index),
        participationId: this.data.participationId,
      })
    },
  },
})
