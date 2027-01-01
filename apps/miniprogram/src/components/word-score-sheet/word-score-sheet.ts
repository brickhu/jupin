import { fetchParticipationAudio, fetchSubmissionAudio } from '../../lib/api/client'
import { lookupWord } from '../../lib/api/dict'
import { dictAudioSrcOfEntry, markDictWordKnown } from '../../lib/audio/dict-audio'
import { speak } from '../../lib/audio/tts'
import { playAudioUrl, stopVoiceAndWordAudio } from '../../lib/playback'
import { refinedWordSegmentOf } from '../../lib/audio/word-segment'
import { wordScoreViewOf, type WordScoreDetail } from '../../lib/word-score-detail'
import { recordingAccessOf, showRecordingBlockedToast } from '../../lib/recording-access'
import { ensureCanListen } from '../../lib/listen-auth'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐ **词级评分明细抽屉**（half-screen-dialog 外壳）—— 确认页 / 最佳战绩页共用。
 *
 * 显示：分数 / 错法 / 句重音 / 读不准的音 / 音节明细 / 音素明细 / 释义，
 * 并可「听我这一遍」（只播这个词的录音区间）与「听标准」。
 *
 * · 入参 `detail` 用 `lib/word-score-detail.ts` 造（两页共用同一套对齐 / 映射）；
 * · `submissionId` 是「听我这一遍」取录音要的提交 id（确认页 = 这一把，最佳战绩 = 被采纳那份）；
 * · 释义 / 标准发音按 word 调词典（与 word-sheet 同一条 lookupWord 缓存）；
 * · 外壳（遮罩 / 抓手 / 上滑动画 / 下拉关闭）全部交给 half-screen-dialog，不自己再写一份。
 *
 * ⚠️ 不再在页面里内联一份：旧的 `pages/index` 逐词 bottom-sheet 已删（2026-12-16）。
 */

interface Internals {
  /** 词典查询代次：关掉/换词后，上一次的异步结果不能再覆盖当前词的释义 */
  lookupSeq: number
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.lookupSeq === undefined) p.lookupSeq = 0
  return p
}

Component({
  properties: {
    show: { type: Boolean, value: false },
    /** WordScoreDetail（lib/word-score-detail.ts）；没有评分时也可传（显示「—」） */
    detail: { type: Object, value: {} as WordScoreDetail },
    /** 「听我这一遍」的提交 id（取这段录音用） */
    submissionId: { type: String, value: '' },
    /**
     * ⭐ 排行榜场景：按**参与记录**取被采纳录音（公开可听，`GET /api/participation/{id}/audio`）。
     *    ⚠️ 不能拿 submissionId 代替：那条接口只放行本人，别人点会 403。
     */
    participationId: { type: String, value: '' },
    /**
     * 当前用户能不能听这段录音（false = 无收听权限，如分享回流未带音频授权）。
     * false ⇒ 点「听我这一遍」不取音频、不播放，由组件统一 toast 原因。
     */
    canListen: { type: Boolean, value: true },
    /**
     * 带语音分享回流已下发的音频地址：点「听我这一遍」直接用它，不再请求受榜单开关控制的接口。
     * 普通页面为空，仍按 submissionId / participationId 走原通道。
     */
    audioSrc: { type: String, value: '' },
    /** 这条参与的主人关闭了榜单收听：不取音，统一 toast「用户未开放这条语音」 */
    recordingHidden: { type: Boolean, value: false },
    /** 公开用户录音需已加入才能收听（false = 确认页 / 最佳战绩 / 我的跟读等本人场景） */
    requireAuth: { type: Boolean, value: false },
  },

  data: {
    copy: COPY.components.wordScoreSheet,
    view: wordScoreViewOf(null),
    /** 词典释义（加载中时是「查询中…」） */
    meaning: '',
  },

  observers: {
    'show, detail'(show: boolean, detail: WordScoreDetail | null) {
      const p = priv(this)
      p.lookupSeq++
      /** 面板打开 / 关闭 / 换词都先停背景用户录音与上一轮试听，避免叠音 */
      stopVoiceAndWordAudio()
      if (!show) return
      const view = wordScoreViewOf(detail)
      this.setData({ view, meaning: view.word ? COPY.messages.common.querying : '' })
      if (view.word) void this.loadMeaning(view.word)
    },
  },

  lifetimes: {
    detached() {
      priv(this).lookupSeq++
      stopVoiceAndWordAudio()
    },
  },

  methods: {
    onClose() {
      this.triggerEvent('close')
    },

    async loadMeaning(word: string) {
      const p = priv(this)
      const seq = ++p.lookupSeq
      const { entry, error } = await lookupWord(word)
      if (seq !== p.lookupSeq) return
      if (!this.data.show || this.data.view.word !== word) return
      this.setData({
        meaning: entry?.senses?.[0] ?? COPY.messages.common.dictMissingPrefix + (error || COPY.messages.common.unknownReason),
      })
    },

    /** 只播这个词在「这一遍」录音里的那一段 */
    async onPlayMine() {
      /** 未加入先弹「需要加入后才能收听」面板；确认后跳加入页 */
      if (this.data.requireAuth) {
        const ok = await ensureCanListen()
        if (!ok) return
      }
      const access = recordingAccessOf({
        recordingHidden: this.data.recordingHidden,
        canListen: this.data.canListen,
      })
      if (showRecordingBlockedToast(access)) return
      const detail = this.data.detail as WordScoreDetail | null
      if (!detail) return
      if (!(detail.endMs > detail.startMs)) {
        wx.showToast({ title: COPY.messages.common.noSegmentedRecording, icon: 'none' })
        return
      }
      const participationId = String(this.data.participationId || '')
      const sid = String(this.data.submissionId || '')
      if (!sid && !participationId) {
        wx.showToast({ title: COPY.messages.common.noSegmentedRecording, icon: 'none' })
        return
      }
      try {
        stopVoiceAndWordAudio()
        /**
         * 音源优先级：分享回流已下发地址 → 本人提交（确认页 / 最佳战绩 / 我的跟读）→
         * 榜单公开参与记录（别人的录音）。
         */
        let src = String(this.data.audioSrc || '')
        if (!src) {
          const r = sid ? await fetchSubmissionAudio(sid) : await fetchParticipationAudio(participationId)
          src = r.audio?.src ?? ''
        }
        if (!src) throw new Error(COPY.messages.common.recordingGone)
        stopVoiceAndWordAudio()
        const segment = await refinedWordSegmentOf(src, { startMs: detail.startMs, endMs: detail.endMs })
        stopVoiceAndWordAudio()
        await playAudioUrl(src, COPY.messages.common.myPronunciation, () => {}, segment)
      } catch (err) {
        wx.showToast({ title: (err as Error).message || COPY.messages.common.cannotPlay, icon: 'none' })
      }
    },

    /** 听标准：静态词典音频优先 → 有道直连 → 微信 TTS */
    async onPlayStd() {
      const word = String(this.data.view.word || '')
      if (!word) return
      stopVoiceAndWordAudio()
      try {
        const { entry } = await lookupWord(word)
        const src = await dictAudioSrcOfEntry(word, 1, entry)
        if (src) {
          stopVoiceAndWordAudio()
          await playAudioUrl(src, COPY.messages.common.standardPronunciation, () => {})
          markDictWordKnown(word)
          return
        }
      } catch {
        /* 词典音频不行 ⇒ 退 TTS */
      }
      try {
        const file = await speak(word)
        if (file) {
          stopVoiceAndWordAudio()
          await playAudioUrl(file, COPY.messages.common.standardPronunciation, () => {})
        }
      } catch (err) {
        wx.showToast({ title: (err as Error).message || COPY.messages.common.cannotPlay, icon: 'none' })
      }
    },
  },
})
