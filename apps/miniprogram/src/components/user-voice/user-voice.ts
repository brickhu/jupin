import { formatDuration } from '@jushuo/shared'

import { fetchParticipationAudio, fetchSubmissionAudio } from '../../lib/api/client'
/**
 * ⚠️ **用户录音改走 Web Audio 的"旁路通道"**（用户 2026-12-07）。
 *    它与标准音共用同一个音频时钟与解码缓存，但 source / gain / 位置各自独立 ——
 *    不会再出现"停标准音把录音也停了"或"两路声音同时响"。
 *    低版本没有 Web Audio 时回退到原来的 InnerAudioContext 实现。
 */
import { playAudioUrl, pauseAudio, resumeAudio, stopAudio, playbackTime } from '../../lib/audio/play'
import {
  pauseVoice,
  playVoice,
  setVoiceEndedHandler,
  resumeVoice,
  stopVoice,
  voiceElapsedMs,
  voicePlayerStatus,
  webAudioAvailable,
} from '../../lib/audio/webaudio'
import { COPY } from '../../copy/zh-CN'

/** 旁路通道当前位置（秒） */
function voiceSeconds(): number {
  return webAudioAvailable() ? voiceElapsedMs() / 1000 : Math.max(0, playbackTime())
}

/**
 * ⭐ **播放进度文本**：和 `formatDuration` 的差别只有一个 —— 0 返回 `00:00`。
 *    `formatDuration(0)` 返回空串（"没有时长"的语义），直接用在计时器上当起点
 *    会让播放刚开始那一瞬**时长区域变空白**（用户 2026-12-04 报的）。
 */
function progressText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const sec = total % 60
  return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0')
}

/**
 * ⭐⭐ **用户声音播放条** —— 全站用户录音的播放按钮统一用它。
 *
 * 两路来源（同一颗钮）：
 *   · `src`：本机的临时录音（刚录完 / 录音落地的这一段，不走网络）；
 *   · `submissionId`：已经提交过的那一段（地址按需向服务端要，见 user-voice）。
 *
 * ⚠️ 为什么把「播放/停止/取音/时长」收在一个组件里：首页的 recorded / checking / checked
 *    三个态顶部都是**同一颗按钮**，各写一遍必然分叉（时长格式、播放状态、失败说法）。
 * ⚠️ 远程取址 / 下载 / 解码期间（state === 'loading'）图标显示 spinner；真正出声后的
 *    playing 态才显示 <user-voice> 波形图标并用强调色闪烁。失败回到 unplay 可重试。
 * ⚠️ 图标与时长在同一个 catchtap 区域里：点整块（含时长）都走 onTap。
 * ⚠️ 全站共用一个播放器（lib/audio/play.ts）：同时只可能响一段。
 */
Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    /** 本机录音地址（优先） */
    src: { type: String, value: '' },
    /** 已提交的那一段（没有 src 时用） */
    submissionId: { type: String, value: '' },
    /**
     * ⭐ **排行榜卡片上的参与记录 id**（公开可点听，2026-12-18）——
     * 与 submissionId 的区别：submissionId 那条路只放行本人，不能拿来听别人的录音。
     * 有它时按参与记录地址取**被采纳那一份**的录音（`GET /api/participation/{id}/audio`）。
     */
    participationId: { type: String, value: '' },
    /**
     * ⭐ 带语音分享回流：直接使用分享详情已经下发的音频地址，不再走榜单公开接口。
     * 榜单接口受单条「允许别人收听这条录音」开关控制，分享回流不受它影响。
     */
    preferSrc: { type: Boolean, value: false },
    /** 时长（毫秒）—— 0 = 不显示 */
    durationMs: { type: Number, value: 0 },
    /** 右侧跟不跟时长 */
    showDuration: { type: Boolean, value: true },
    /**
     * ⭐ 紧凑档（排行榜卡片用）：图标 32rpx、间距 gap-2（8px）——
     * 对齐设计稿 1551:5201 卡片右上角的「00:23 + 波形」；默认档给首页 / 最佳战绩。
     */
    compact: { type: Boolean, value: false },
    /**
     * ⭐ **倒序**：时长在左、波形在右（设计稿「最佳战绩」页头部的排法）。
     *    ⚠️ 只改这一处的排布，播放/暂停的交互与尺寸都不变。
     */
    reverse: { type: Boolean, value: false },
  },

  data: {
    /** unplay = 没在播（显示总时长）；playing = 正在播；paused = 暂停（显示暂停处） */
    state: 'unplay' as 'unplay' | 'loading' | 'playing' | 'paused',
    durationText: '',
    /** ⭐ 播放计时器（放 data 只因 Component 不接受顶层自定义字段；从不 setData 它） */
    tickTimer: null as ReturnType<typeof setInterval> | null,
    /** 播放代次：stop 后让还在 await 的 onTap 收尾时不把录音又播起来 */
    playSeq: 0,
  },

  observers: {
    durationMs(v: number) {
      this.setData({ durationText: Number(v) > 0 ? formatDuration(Number(v)) : '' })
    },
  },

  lifetimes: {
    detached() {
      this.stop()
    },
  },

  methods: {
    /**
     * ⭐⭐ 时长显示规则（用户 2026-12-04 定）：
     *    · **停止态**：总时长（如 00:08）；
     *    · **播放中**：播放计时器（00:00 → 00:01 → …）；
     *    · **暂停**：停在暂停处（如 00:03）；
     *    · **播完 / 被外部停掉**：回到总时长。
     */
    totalText(): string {
      const v = Number(this.data.durationMs)
      return v > 0 ? formatDuration(v) : ''
    },

    /** ⭐ 播放计时器：每 200ms 把时长换成当前播放位置 */
    startTick() {
      this.stopTick()
      this.data.tickTimer = setInterval(() => {
        if (this.data.state !== 'playing') return
        /**
         * ⚠️ 被**外部**停掉（页面切屏 / 打开浮层会调 stopAllSound）时，
         *    播放器已经不在出声了但组件不知道 ⇒ 这里自查一次，回到停止态、显示总时长。
         */
        if (webAudioAvailable() && voicePlayerStatus() === 'idle') {
          this.stopTick()
          this.setData({ state: 'unplay', durationText: this.totalText() })
          this.triggerEvent('playing', { playing: false })
          return
        }
        const text = progressText(Math.max(0, voiceSeconds() * 1000))
        if (text !== this.data.durationText) this.setData({ durationText: text })
      }, 200)
    },

    stopTick() {
      if (this.data.tickTimer !== null) {
        clearInterval(this.data.tickTimer)
        this.data.tickTimer = null
      }
    },

    stop() {
      this.data.playSeq += 1
      this.stopTick()
      if (webAudioAvailable()) {
        setVoiceEndedHandler(null)
        stopVoice()
      }
      else stopAudio()
      this.setData({ state: 'unplay', durationText: this.totalText() })
    },

    /**
     * ⭐ 进入 recorded 后由 player 自动调用：只从「未播」启动一次。
     * 用户已经手动点了播放 / 暂停 / loading 时不要抢状态（否则再调 onTap 会把播放暂停）。
     */
    autoPlay(): void {
      if (this.data.state !== 'unplay') return
      void this.onTap()
    },

    async onTap() {
      // 播放中再点 = **暂停**（停在当前位置，时长停在暂停处）
      if (this.data.state === 'playing') {
        if (webAudioAvailable()) pauseVoice()
        else pauseAudio()
        this.stopTick()
        this.setData({ state: 'paused' })
        this.triggerEvent('playing', { playing: false })
        return
      }
      // 暂停中再点 = **继续**（从暂停处接着播，计时器接着走）
      if (this.data.state === 'paused') {
        if (webAudioAvailable()) void resumeVoice()
        else resumeAudio()
        this.setData({ state: 'playing' })
        this.startTick()
        this.triggerEvent('playing', { playing: true })
        return
      }
      // 取音途中再点 = 忽略（还没出声）
      if (this.data.state === 'loading') return
      const src = this.data.src
      const submissionId = this.data.submissionId
      const participationId = this.data.participationId
      /** ⚠️ 没有音源就**明说**（静默返回在真机上看起来就是"点了没反应"） */
      if (!src && !submissionId && !participationId) {
        this.triggerEvent('error', { message: COPY.messages.components.userVoice.onTapMessage })
        return
      }

      this.setData({ state: 'loading' })
      const seq = this.data.playSeq
      try {
        let url = ''
        /**
         * ⭐⭐ **有 submissionId 就先问服务端**（用户 2026-12-09：dev 真机 PB 播不出来）。
         *    PB 页面带过来的 `src` 是参与记录里落库的地址 —— 客户端拿到的可能已经过期
         *    （云端是临时地址）或指向已被清理的文件。
         *    服务端 `/api/challenge/:id/audio` 会**现场解析**成当前可播地址，
         *    所以只要知道是哪一条提交，就优先用它；失败再退回传进来的 src。
         */
        /**
         * ⭐ 排行榜卡片：按**参与记录**取被采纳的录音（公开可听）。
         *    ⚠️ 不能走 `fetchSubmissionAudio`：那条接口只放行本人，别人点会 403。
         */
        if (participationId && !(this.data.preferSrc && src)) {
          try {
            const r = await fetchParticipationAudio(participationId)
            url = r.audio?.src ?? ''
          } catch {
            /* 没有可播录音 ⇒ 走下面的兜底 */
          }
        }
        if (!url && submissionId) {
          try {
            const r = await fetchSubmissionAudio(submissionId)
            url = r.audio?.src ?? ''
          } catch {
            /* 服务端解析失败 ⇒ 下面用 src 兜底 */
          }
        }
        if (!url) url = src
        if (!url && !participationId) {
          const r = await fetchSubmissionAudio(submissionId)
          url = r.audio?.src ?? ''
        }
        if (seq !== this.data.playSeq) return
        if (!url) {
          this.setData({ state: 'unplay' })
          this.triggerEvent('error', { message: COPY.messages.components.userVoice.onTapMessage2 })
          return
        }
        if (webAudioAvailable()) {
          /**
           * ⭐ 旁路通道播放：自然播完由 `onended` 回调（`setVoiceEndedHandler` 在别处订阅）。
           * ⚠️ 这里不 await 到"播完"（那要等整段录音）—— 只要起播成功就进入播放态。
           */
          /** ⭐ 自然播完：回到停止态、时长恢复总时长（与回退路径同一套收尾） */
          setVoiceEndedHandler(() => {
            this.stopTick()
            this.setData({ state: 'unplay', durationText: this.totalText() })
            this.triggerEvent('playing', { playing: false })
          })
          await playVoice(url, 0)
        } else {
          await playAudioUrl(url, COPY.messages.components.userVoice.onTap, () => {
            /** ⭐ 播完：回到停止态，时长恢复总时长 */
            this.stopTick()
            this.setData({ state: 'unplay', durationText: this.totalText() })
            this.triggerEvent('playing', { playing: false })
          })
        }
        if (seq !== this.data.playSeq) return
        this.setData({ state: 'playing', durationText: progressText(0) })
        this.startTick()
        this.triggerEvent('playing', { playing: true })
      } catch {
        if (seq !== this.data.playSeq) return
        this.setData({ state: 'unplay' })
        this.triggerEvent('error', { message: COPY.messages.common.recordingPlayFailed })
      }
    },
  },
})
