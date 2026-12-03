import { formatDuration } from '@jushuo/shared'

import { fetchSubmissionAudio } from '../../lib/api/client'
import { playAudioUrl, stopAudio } from '../../lib/audio/play'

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
     * ⭐ 时长**始终显示总时长**（用户 2026-12-04 定：不要在播放时重置成 00:00）。
     *    播放中只让图标闪烁表示"正在播"，数字不跟着进度跳。
     */
    stop() {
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
          this.setData({ state: 'unplay' })
          this.triggerEvent('playing', { playing: false })
        })
        this.setData({ state: 'playing' })
        this.triggerEvent('playing', { playing: true })
      } catch {
        this.setData({ state: 'unplay' })
        this.triggerEvent('error', { message: '这段录音播不出来' })
      }
    },
  },
})
