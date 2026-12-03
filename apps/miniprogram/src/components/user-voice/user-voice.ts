import { formatDuration } from '@jushuo/shared'

import { fetchSubmissionAudio } from '../../lib/api/client'
import { playAudioUrl, playbackTime, stopAudio } from '../../lib/audio/play'

/**
 * ⭐⭐ **用户声音播放条** —— 全站用户录音的播放按钮统一用它。
 *
 * 两路来源（同一颗钮）：
 *   · `src`：本机的临时录音（刚录完 / 录音落地的这一段，不走网络）；
 *   · `submissionId`：已经提交过的那一段（地址按需向服务端要，见 user-voice）。
 *
 * ⚠️ 为什么把「播放/停止/取音/时长」收在一个组件里：首页的 recorded / checking / checked
 *    三个态顶部都是**同一颗按钮**，各写一遍必然分叉（时长格式、播放状态、失败说法）。
 * ⚠️ 图标来自 .icons.json 的 <user-voice>；播放中闪烁，本组件只加时长。
 * ⚠️ 全站共用一个播放器（lib/audio/play.ts）：同时只可能响一段。
 */
Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    /** 本机录音地址（优先） */
    src: { type: String, value: '' },
    /** 已提交的那一段（没有 src 时用） */
    submissionId: { type: String, value: '' },
    /** 时长（毫秒）—— 0 = 不显示 */
    durationMs: { type: Number, value: 0 },
    /** 右侧跟不跟时长 */
    showDuration: { type: Boolean, value: true },
  },

  data: {
    state: 'unplay' as 'unplay' | 'loading' | 'playing',
    durationText: '',
    /**
     * ⭐ 播放中跟随进度的计时器。
     * ⚠️ 放 data 里只是"有个类型明确的家"：小程序的 Component 不接受顶层自定义字段；
     *    这里从不 setData 它，只直接读写，不会触发渲染。
     */
    tickTimer: null as ReturnType<typeof setInterval> | null,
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
    /** ⭐ 总时长（停止时的显示） */
    totalText(): string {
      const v = Number(this.data.durationMs)
      return v > 0 ? formatDuration(v) : ''
    },

    /** ⭐ 播放中：把时长数字换成**当前播放进度**（用户 2026-12-04 定） */
    startTick() {
      this.stopTick()
      this.data.tickTimer = setInterval(() => {
        if (this.data.state !== 'playing') return
        const sec = playbackTime()
        if (!(sec > 0)) return
        const text = formatDuration(sec * 1000)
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
      this.stopTick()
      /** ⚠️ 停下后时长**恢复成总时长**，不要停在播放到一半的数字上 */
      this.setData({ durationText: this.totalText() })
      stopAudio()
      if (this.data.state !== 'unplay') this.setData({ state: 'unplay' })
    },

    async onTap() {
      // 再点一次 = 停
      if (this.data.state === 'playing') {
        this.stop()
        return
      }
      // 取音途中再点 = 忽略（还没出声）
      if (this.data.state === 'loading') return
      const src = this.data.src
      const submissionId = this.data.submissionId
      /** ⚠️ 没有音源就**明说**（静默返回在真机上看起来就是"点了没反应"） */
      if (!src && !submissionId) {
        this.triggerEvent('error', { message: '没有录音地址' })
        return
      }

      this.setData({ state: 'loading' })
      try {
        let url = src
        if (!url) {
          const r = await fetchSubmissionAudio(submissionId)
          url = r.audio?.src ?? ''
        }
        if (!url) {
          this.setData({ state: 'unplay' })
          this.triggerEvent('error', { message: '这段录音已经不在了' })
          return
        }
        await playAudioUrl(url, '我的录音', () => {
          this.stopTick()
          this.setData({ state: 'unplay', durationText: this.totalText() })
          this.triggerEvent('playing', { playing: false })
        })
        this.setData({ state: 'playing', durationText: formatDuration(playbackTime() * 1000) })
        this.startTick()
        this.triggerEvent('playing', { playing: true })
      } catch {
        this.setData({ state: 'unplay' })
        this.triggerEvent('error', { message: '这段录音播不出来' })
      }
    },
  },
})
