/**
 * ⭐⭐ **扫码回流弹层：TA 的战绩**（prd §7.11a）。
 *
 * 首页照常加载推荐播放列表后，把分享的那一条战绩盖在中间：
 * 头像 / 昵称 / 分数 / 原文（统一主题色）/ 译文 / 四维条 + 「取消 / 加入挑战」。
 *
 * ⚠️ 它**不取数**：数据由首页从公开参与详情 + 个人资料 + 句子详情拼好喂进来。
 * ⚠️ 外框 / 遮罩 / 出入场交给 `ui-dialog`；本组件只加"浮层盖着 ⇒ 暂停原声"的登记
 *    （`lib/overlay-pause`，与 bottom-sheet 同一条规矩）。
 */
import * as overlayPause from '../../lib/overlay-pause'
import { scoreClassOf } from '../../lib/score-colors'

Component({
  properties: {
    show: { type: Boolean, value: false },
    nickname: { type: String, value: '' },
    avatarSrc: { type: String, value: '' },
    scoreText: { type: String, value: '—' },
    /** 逐词：{ text, level: '' | 'good' | 'warn' } */
    tokens: { type: Array, value: [] },
    translation: { type: String, value: '' },
    /** 四维：{ label, pct }[] */
    dims: { type: Array, value: [] },
    /**
     * ⭐ 分享链接带 audio=true 且有录音：显示声波按钮，首页在浮层出现时自动播放。
     * 没有授权时不显示声波按钮 —— 不是"按钮在但点了没声"。
     */
    hasVoice: { type: Boolean, value: false },
  },

  data: {
    /** 头像占位字（昵称第一个字） */
    initial: '句',
    /** 是否已经登记过"浮层盖着" */
    overlayCounted: false,
    /** 用户已经点过取消 / 加入（收回动画期间按钮还在，别让第二下再触发一次） */
    answered: false,
    /** 总分四档色（text-score-bad/low/normal/high） */
    scoreCls: '',
  },

  observers: {
    scoreText(v: string) {
      this.setData({ scoreCls: scoreClassOf(v) })
    },
    nickname(v: string) {
      this.setData({ initial: String(v ?? '').trim().slice(0, 1) || '句' })
    },
    show(v: boolean) {
      if (v && this.data.answered) this.setData({ answered: false })
      /**
       * ⚠️ 与 bottom-sheet 同一条：浮层盖上来 ⇒ 原声暂停；关掉**不自动恢复**
       *    （恢复由首页的「取消」显式 `player.play(0)` 负责）。
       */
      if (v && !this.data.overlayCounted) {
        this.setData({ overlayCounted: true })
        overlayPause.overlayShown()
      } else if (!v && this.data.overlayCounted) {
        this.setData({ overlayCounted: false })
        overlayPause.overlayHidden()
      }
    },
  },

  lifetimes: {
    attached() {
      this.setData({ scoreCls: scoreClassOf(this.data.scoreText) })
    },
    detached() {
      if (this.data.overlayCounted) {
        this.data.overlayCounted = false
        overlayPause.overlayHidden()
      }
    },
  },

  methods: {
    onCancel() {
      if (this.data.answered) return
      this.setData({ answered: true })
      this.triggerEvent('cancel')
    },
    onJoin() {
      if (this.data.answered) return
      this.setData({ answered: true })
      this.triggerEvent('join')
    },
    /** 听分享人这一遍（首页负责播放） */
    onPlayVoice() {
      this.triggerEvent('playvoice')
    },
  },
})
