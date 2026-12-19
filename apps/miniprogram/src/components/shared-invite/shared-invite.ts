/**
 * ⭐⭐ **听读挑战邀请 · 扫码回流半屏**（prd §7.11a；2026-12-20 改版，设计稿 1339:2588 / 1557:6173）。
 *
 * 首页照常加载默认推荐流后，把别人分享的那条战绩以半屏盖上来：
 *   · 外层 = `half-screen-dialog`（固定高度 ≈ 满屏减出 180rpx；标题栏「听读挑战邀请」+ 关闭）；
 *   · 主体 = 和排行榜完全同一张 `leaderboard-card`（页面用 leaderboardCardOf 造好 card 视图）；
 *   · 底部两态：已参与「你的最佳得分X，位列第N」+「再次挑战这一句」；
 *     未参与「你还没有参与过」+「参与挑战这一句」。
 *
 * ⚠️ 它**不取数**：数据由首页从参与详情 + 个人资料 + 句子详情拼好喂进来。
 * ⚠️ 外框 / 遮罩 / 出入场 / 暂停原声 全部交给 `half-screen-dialog`；
 *    本组件只做转发（卡片事件上抛给页面，由页面跳页 / 点赞 / 打开词级面板 / 弹听音限制）。
 */
import type { LeaderboardCardView } from '../../lib/leaderboard-view'

Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    show: { type: Boolean, value: false },
    /**
     * 与排行榜同形的战绩卡视图（`leaderboard-view.ts` 的 LeaderboardCardView）。
     * ⚠️ 字段一个都不能少：直接原样喂给排行榜的 leaderboard-card 组件。
     */
    card: { type: Object, value: null as unknown as LeaderboardCardView },
    /** 当前看的人是否参与过这一句（决定底部状态文案与听音资格） */
    participated: { type: Boolean, value: false },
    /** 底部状态文案：参与过「你的最佳得分X，位列第N」/ 未参与「你还没有参与过」 */
    myText: { type: String, value: '' },
    /** 底部主按钮文案：再次挑战这一句 / 参与挑战这一句 */
    ctaText: { type: String, value: '' },
    /** 能不能点听上榜者录音：本句参与者，或分享链接明确带了语音授权 */
    canListen: { type: Boolean, value: false },
  },

  methods: {
    /**
     * 自定义 titlebar 的关闭按钮：直接抛 close，由页面把 show 置 false；
     * half-screen-dialog 的 show observer 会走收回动画（与父级直接隐藏同一条路）。
     */
    onTitleClose() {
      this.triggerEvent('close', { source: 'button' })
    },

    onDialogClose(e: WechatMiniprogram.CustomEvent<{ source?: string }>) {
      this.triggerEvent('close', e.detail || {})
    },

    onJoin() {
      this.triggerEvent('join')
    },

    onStatusTap() {
      this.triggerEvent('statustap')
    },

    /** ↓ 以下都是排行榜战绩卡的原事件，原样转发给页面 */
    onCardLike(e: WechatMiniprogram.CustomEvent<{ participationId?: string }>) {
      this.triggerEvent('like', e.detail || {})
    },
    onCardUser(e: WechatMiniprogram.CustomEvent<{ userId?: number }>) {
      this.triggerEvent('user', e.detail || {})
    },
    onCardWordTap(e: WechatMiniprogram.CustomEvent<{ index?: number; participationId?: string }>) {
      this.triggerEvent('wordtap', e.detail || {})
    },
    onCardVoiceError(e: WechatMiniprogram.CustomEvent<{ message?: string }>) {
      this.triggerEvent('voiceerror', e.detail || {})
    },
    onCardListenDenied() {
      this.triggerEvent('listendenied')
    },
  },
})
