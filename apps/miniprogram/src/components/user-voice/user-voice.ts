import { formatDuration } from '@jushuo/shared'

import { fetchParticipationAudio, fetchSubmissionAudio } from '../../lib/api/client'
/**
 * ⚠️ **用户录音改走 Web Audio 的"旁路通道"**（用户 2026-12-07）。
 *    它与标准音共用同一个音频时钟与解码缓存，但 source / gain / 位置各自独立；
 *    开始播放用户录音前（claimUserVoice）先停掉标准音 / 词音 / 提示音，词音与词级面板起播前
 *    也统一停掉用户录音通道（含在途请求），保证任意时刻只有一路内容音频出声。
 *    低版本没有 Web Audio 时回退到原来的 InnerAudioContext 实现。
 */
import { playAudioUrl, pauseAudio, resumeAudio, playbackTime } from '../../lib/audio/play'
import {
  pauseVoice,
  playVoice,
  setVoiceEndedHandler,
  resumeVoice,
  voiceElapsedMs,
  voicePlayerStatus,
  webAudioAvailable,
} from '../../lib/audio/webaudio'
import {
  claimUserVoice,
  isUserVoiceOwner,
  releaseUserVoice,
} from '../../lib/audio/user-voice-channel'
import {
  recordingAccessMessageOf,
  recordingAccessOf,
  showRecordingBlockedToast,
} from '../../lib/recording-access'
import { ensureCanListen, isListenAuthed } from '../../lib/listen-auth'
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
 * ⭐ 每个组件实例一个递增编号；共享播放通道的 owner / token 在
 *    `lib/audio/user-voice-channel.ts`（页面也能调它立即作废在途取音）。
 */
let nextInstanceId = 1

/**
 * ⭐⭐ **用户声音播放条** —— 全站用户录音的播放按钮统一用它。
 *
 * ## 属性（页面只传数据，不叠透明拦截层）
 *   · **音源**（优先级从高到低）：`src` 直接可播地址（本机录音 / 带语音分享回流）→
 *     `submissionId` 本人提交 → `participationId` 榜单公开参与记录。
 *     有 `src` 就直接播，不再先向服务端取址（本机 / 授权地址）。
 *   · **收听权限**：`recordingHidden`（主人关闭收听）→ 锁图标 + toast；
 *     `canListen=false`（无收听权限，如分享回流未带音频授权）→ 保持波形图标 + toast 原因。
 *   · **自动播放**：`autoplay=true` 且允许收听时，挂载 / 当前卡切到它即进入 loading，
 *     加载完成自动播放；`autoplay=false` / 页面隐藏 / 卸载时停止并作废在途请求。
 *
 * ## 事件
 *   · `playing({ playing })`：播放 / 暂停 / 自然播完（页面用它让出分音效让路）；
 *   · `error({ message })`：播放失败（页面 toast）；
 *   · `unavailable({ reason, message })`：无收听权限（组件已统一 toast，页面一般不用接）。
 *
 * ## 关键交互
 *   · 第一次点击在同步调用里进入 `loading`（spinner 替换图标），再取址 / 解码；
 *     loading 中重复点击直接忽略，防止双击发两次请求；
 *   · 图标 + 时长 + 外围留白在同一个 `catchtap` 容器里，点整块都触发同一动作；
 *   · 失败回落停止态可重试，不会停在一直转的 spinner 上。
 */
Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    /** 直接可播地址（优先级最高）：本机录音 / 分享回流已授权音频 */
    src: { type: String, value: '' },
    /** 本人的提交 id（`GET /api/challenge/{sid}/audio`，只放行本人） */
    submissionId: { type: String, value: '' },
    /** 榜单参与记录 id（`GET /api/participation/{id}/audio`，公开、受单条收听开关控制） */
    participationId: { type: String, value: '' },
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
     *    ⚠️ 只改这一处的排布，播放 / 暂停的交互与尺寸都不变。
     */
    reverse: { type: Boolean, value: false },
    /** 允许收听时为 true：挂载 / 当前卡切到它立即 loading → 自动播放；false 立即停止 */
    autoplay: { type: Boolean, value: false },
    /** 是否允许收听（false = 无收听权限，如分享回流未带音频授权；图标不变锁，点击 toast） */
    canListen: { type: Boolean, value: true },
    /** 录音主人关闭了榜单收听（true = 锁图标，点击 toast；不请求、不自动播） */
    recordingHidden: { type: Boolean, value: false },
    /**
     * 公开用户录音需要已加入才能收听（false = 本人本机录音 / 本人页面，不拦）。
     * 未加入点击会弹「需要加入后才能收听」，确认后跳加入页；自动播放静默跳过。
     */
    requireAuth: { type: Boolean, value: false },
  },

  data: {
    /** idle 停止（显示总时长）；loading 取址 / 下载 / 解码；playing 正在播；paused 暂停 */
    state: 'idle' as 'idle' | 'loading' | 'playing' | 'paused',
    durationText: '',
    /** ⭐ 播放计时器（放 data 只因 Component 不接受顶层自定义字段；从不 setData 它） */
    tickTimer: null as ReturnType<typeof setInterval> | null,
    /** 播放代次：stop 后让还在 await 的 onTap 收尾时不把录音又播起来 */
    playSeq: 0,
    /** 实例编号：共享播放通道用它判断"当前是不是我在播" */
    instanceId: 0,
    /** 本次取音 / 播放的 token（与 user-voice-channel 的当前 token 对应） */
    ownerToken: 0,
    /** 同步防重入标记（setData 的视图刷新是异步的，但 data 更新是同步的） */
    starting: false,
    /** 自动播放是否由本实例发起 */
    autoActive: false,
    /** 上一次自动播放的入参签名，避免无关属性刷新反复重启 */
    autoKey: '',
    /** 组件是否已 ready（observer 在 attach 前也会触发） */
    ready: false,
    /** 正在弹加入面板：避免连续点击叠多个 modal */
    authing: false,
  },

  observers: {
    durationMs(v: number) {
      this.setData({ durationText: Number(v) > 0 ? formatDuration(Number(v)) : '' })
    },
    /**
     * 自动播放 / 音源 / 权限变化：只对真正变化的组合做一次动作。
     * ⚠️ 排行榜 swiper 的 current 变化会让所有卡片的 autoplay 一起翻转：
     *    旧卡 stop（不碰新卡已接管的通道），新卡立即 loading → 播放。
     */
    'autoplay, src, submissionId, participationId, canListen, recordingHidden, requireAuth'() {
      this.syncAutoPlay()
    },
  },

  lifetimes: {
    attached() {
      if (!this.data.instanceId) this.data.instanceId = nextInstanceId++
    },
    ready() {
      this.data.ready = true
      this.data.autoKey = ''
      this.syncAutoPlay()
    },
    detached() {
      this.stop()
    },
  },

  pageLifetimes: {
    hide() {
      this.stop()
    },
  },

  methods: {
    access() {
      return recordingAccessOf({
        recordingHidden: this.data.recordingHidden,
        canListen: this.data.canListen,
      })
    },

    hasSource(): boolean {
      return !!(this.data.src || this.data.submissionId || this.data.participationId)
    },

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

    isOwnerToken(token: number): boolean {
      return isUserVoiceOwner(this.data.instanceId, token)
    },

    /** 领本次播放的 token，并立即停掉上一段（切卡 / 新请求先让旧声停下来） */
    claimVoice(): number {
      if (!this.data.instanceId) this.data.instanceId = nextInstanceId++
      const token = claimUserVoice(this.data.instanceId)
      this.data.ownerToken = token
      return token
    },

    /** 释放自己持有的通道（不影响另一个实例刚接管的播放） */
    releaseOwnedVoice(): boolean {
      const token = this.data.ownerToken
      this.data.ownerToken = 0
      return token ? releaseUserVoice(this.data.instanceId, token) : false
    },

    /** ⭐ 播放计时器：每 200ms 把时长换成当前播放位置 */
    startTick(seq: number, token: number) {
      this.stopTick()
      this.data.tickTimer = setInterval(() => {
        if (this.data.state !== 'playing') return
        /** 自己已被停止 / 被别的按钮接管：只复位本组件，不碰全局通道 */
        if (seq !== this.data.playSeq || !this.isOwnerToken(token)) {
          this.stopTick()
          if (seq === this.data.playSeq) {
            this.data.starting = false
            this.setData({ state: 'idle', durationText: this.totalText() })
            this.triggerEvent('playing', { playing: false })
          }
          return
        }
        /**
         * ⚠️ 被**外部**停掉（页面切屏 / 打开浮层会调 stopAllSound）时，
         *    播放器已经不在出声了但组件不知道 ⇒ 这里自查一次，回到停止态、显示总时长。
         */
        if (webAudioAvailable() && voicePlayerStatus() === 'idle') {
          this.stopTick()
          this.data.ownerToken = 0
          releaseUserVoice(this.data.instanceId, token)
          this.setData({ state: 'idle', durationText: this.totalText() })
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
      this.data.starting = false
      this.stopTick()
      const was = this.data.state
      this.releaseOwnedVoice()
      this.setData({ state: 'idle', durationText: this.totalText() })
      if (was === 'playing' || was === 'paused') this.triggerEvent('playing', { playing: false })
    },

    /**
     * 自动播放入口：
     *    · 仅 `autoplay=true` 且允许收听时启动；
     *    · 权限 / 音源 / 开关变化时作废旧请求；
     *    · 页面隐藏 / 半屏关闭由 `autoplay=false` 触发停止。
     */
    syncAutoPlay() {
      if (!this.data.ready) return
      const key = [
        this.data.autoplay ? '1' : '0',
        this.data.src,
        this.data.submissionId,
        this.data.participationId,
        this.data.canListen ? '1' : '0',
        this.data.recordingHidden ? '1' : '0',
        this.data.requireAuth ? '1' : '0',
      ].join('|')
      if (key === this.data.autoKey) return
      this.data.autoKey = key
      if (!this.data.autoplay || this.access() !== 'allowed') {
        if (this.data.autoActive || this.data.state !== 'idle' || this.data.starting) {
          this.data.autoActive = false
          this.stop()
        }
        return
      }
      /** 自动播的源 / 入参变了：先彻底收掉上一段，再开始新的 loading */
      if (this.data.state !== 'idle' || this.data.starting) this.stop()
      this.data.autoActive = true
      this.autoPlay()
    },

    /**
     * 进入已录态后由 player 自动调用（或组件自己的 autoplay）。
     * 只从「未播」启动一次；用户已手动点击（loading / paused）时不抢状态。
     */
    autoPlay(): void {
      /** 未加入：自动播放静默跳过（不取音、不弹加入面板；点击按钮才弹） */
      if (this.data.requireAuth && !isListenAuthed()) return
      if (this.access() !== 'allowed') return
      if (!this.hasSource()) return
      if (this.data.state !== 'idle' || this.data.starting) return
      this.startPlay()
    },

    /** 同步切 loading 并领取播放通道；取址 / 解码都在 async 里做 */
    startPlay() {
      if (this.data.starting || this.data.state === 'loading') return
      this.data.starting = true
      const seq = ++this.data.playSeq
      this.setData({ state: 'loading' })
      const token = this.claimVoice()
      void this.runPlay(seq, token)
    },

    /** 当前请求是否仍是有效的播放请求 */
    isLive(seq: number, token: number): boolean {
      return seq === this.data.playSeq && this.isOwnerToken(token)
    },

    /**
     * 取音地址优先级：直接地址 → 本人提交 → 榜单参与记录。
     * ⚠️ 有 `src`（本机 / 已授权分享音频）时不再走服务端：本机录音零网络等待，
     *    分享音频直放且不受榜单开关影响。
     */
    async resolveUrl(): Promise<string> {
      const src = String(this.data.src || '')
      if (src) return src
      const submissionId = String(this.data.submissionId || '')
      if (submissionId) {
        const r = await fetchSubmissionAudio(submissionId)
        return r.audio?.src ?? ''
      }
      const participationId = String(this.data.participationId || '')
      if (participationId) {
        const r = await fetchParticipationAudio(participationId)
        return r.audio?.src ?? ''
      }
      return ''
    },

    /** 直接地址播放失败时，若还有 id 通道再按优先级兜底解析一次 */
    async fallbackUrlOf(used: string): Promise<string> {
      if (used !== String(this.data.src || '')) return ''
      const submissionId = String(this.data.submissionId || '')
      if (submissionId) {
        try {
          const r = await fetchSubmissionAudio(submissionId)
          if (r.audio?.src) return r.audio.src
        } catch {
          /* 继续尝试参与记录通道 */
        }
      }
      const participationId = String(this.data.participationId || '')
      if (participationId) {
        try {
          const r = await fetchParticipationAudio(participationId)
          if (r.audio?.src) return r.audio.src
        } catch {
          /* 下面统一报播放失败 */
        }
      }
      return ''
    },

    async runPlay(seq: number, token: number) {
      try {
        const url = await this.resolveUrl()
        if (!this.isLive(seq, token)) return this.abandonStale(seq)
        if (!url) throw new Error(COPY.messages.components.userVoice.onTapMessage2)
        let playedUrl = url
        try {
          await this.playResolved(playedUrl, seq, token)
        } catch (firstErr) {
          /** 本机临时文件可能已被清理：按 id 兜底再试一次（只在还有 id 时） */
          const fallback = await this.fallbackUrlOf(playedUrl)
          if (!this.isLive(seq, token)) return this.abandonStale(seq)
          if (!fallback || fallback === playedUrl) throw firstErr
          playedUrl = fallback
          await this.playResolved(playedUrl, seq, token)
        }
        if (!this.isLive(seq, token)) return this.abandonStale(seq)
        this.data.starting = false
        this.setData({ state: 'playing', durationText: progressText(0) })
        this.startTick(seq, token)
        this.triggerEvent('playing', { playing: true })
      } catch {
        if (!this.isLive(seq, token)) return this.abandonStale(seq)
        this.data.starting = false
        this.releaseOwnedVoice()
        if (webAudioAvailable()) setVoiceEndedHandler(null)
        this.setData({ state: 'idle', durationText: this.totalText() })
        this.triggerEvent('error', { message: COPY.messages.common.recordingPlayFailed })
      }
    },

    /** 请求已过时：若只是被别的按钮接管（playSeq 没变），把自己的 loading 收回 idle */
    abandonStale(seq: number) {
      if (seq !== this.data.playSeq) return
      this.data.starting = false
      if (this.data.state === 'loading') {
        this.setData({ state: 'idle', durationText: this.totalText() })
      }
    },

    async playResolved(url: string, seq: number, token: number): Promise<void> {
      if (webAudioAvailable()) {
        /**
         * ⭐ 旁路通道播放：自然播完由 `onended` 回调（`setVoiceEndedHandler` 在别处订阅）。
         * ⚠️ 这里不 await 到"播完"（那要等整段录音）—— 只要起播成功就进入播放态。
         */
        setVoiceEndedHandler(() => {
          if (!this.isLive(seq, token) || this.data.state === 'idle') return
          this.releaseOwnedVoice()
          this.stopTick()
          this.setData({ state: 'idle', durationText: this.totalText() })
          this.triggerEvent('playing', { playing: false })
        })
        await playVoice(url, 0)
      } else {
        await playAudioUrl(url, COPY.messages.components.userVoice.onTap, () => {
          if (!this.isLive(seq, token) || this.data.state === 'idle') return
          this.releaseOwnedVoice()
          this.stopTick()
          this.setData({ state: 'idle', durationText: this.totalText() })
          this.triggerEvent('playing', { playing: false })
        })
      }
    },

    async onTap() {
      /**
       * 公开用户录音：未加入不能收听。点击直接弹「需要加入后才能收听」面板，
       * 确认后由 listen-auth 统一跳加入页；已加入（本地身份快照在）同步放行，
       * 不破坏「第一次点击同步进入 loading」。
       */
      if (this.data.requireAuth && !isListenAuthed()) {
        if (this.data.authing) return
        this.data.authing = true
        try {
          const ok = await ensureCanListen()
          if (!ok) return
        } finally {
          this.data.authing = false
        }
      }
      const access = this.access()
      if (access !== 'allowed') {
        /** 不允许收听：统一由组件 toast 原因（不取音、不进入 loading） */
        showRecordingBlockedToast(access)
        this.triggerEvent('unavailable', {
          reason: access,
          message: recordingAccessMessageOf(access),
        })
        return
      }
      /** 播放中再点 = **暂停**（停在当前位置，时长停在暂停处） */
      if (this.data.state === 'playing') {
        /** 通道已被别的按钮接管：本组件只是还没到下一次 tick，不要误暂停别人 */
        if (!this.isOwnerToken(this.data.ownerToken)) {
          this.setData({ state: 'idle', durationText: this.totalText() })
          this.startPlay()
          return
        }
        if (webAudioAvailable()) pauseVoice()
        else pauseAudio()
        this.stopTick()
        this.setData({ state: 'paused' })
        this.triggerEvent('playing', { playing: false })
        return
      }
      /** 暂停中再点 = **继续**（从暂停处接着播，计时器接着走） */
      if (this.data.state === 'paused') {
        if (webAudioAvailable()) {
          /** 暂停期间被外部停掉 / 被别的按钮接管 ⇒ 从头发起一轮新的 loading */
          if (!this.isOwnerToken(this.data.ownerToken) || voicePlayerStatus() !== 'paused') {
            this.startPlay()
            return
          }
          try {
            await resumeVoice()
          } catch {
            this.setData({ state: 'idle', durationText: this.totalText() })
            this.triggerEvent('error', { message: COPY.messages.common.recordingPlayFailed })
            return
          }
        } else resumeAudio()
        this.setData({ state: 'playing' })
        this.startTick(this.data.playSeq, this.data.ownerToken)
        this.triggerEvent('playing', { playing: true })
        return
      }
      /** 取音途中再点 = 忽略（还没出声；同步 starting 防止双击） */
      if (this.data.state === 'loading' || this.data.starting) return
      if (!this.hasSource()) {
        /** 没有音源就**明说**（静默返回在真机上看起来就是"点了没反应"） */
        this.triggerEvent('error', { message: COPY.messages.components.userVoice.onTapMessage })
        return
      }
      /** 手动点击：即使不是当前卡的自动播放，也让该按钮开始 loading 并播放 */
      this.data.autoActive = false
      this.startPlay()
    },
  },
})
