/**
 * ⭐⭐ **待确认出分面板**（设计稿 3.pages/index/unconfirm）—— 从底部滑上来，
 *    覆盖在当前页面状态之上：句子页在背后，面板负责「更新 / 保留战绩」。
 *
 * ⚠️ 它只负责**展示与一个确认动作**；确认之后页面切到 pb 态（最佳战绩页）由宿主做。
 * ⚠️ 外框（遮罩/滑入/圆角）用共用 `bottom-sheet`；这里只排内容。
 */
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false },
    /** 这一把的分（'98.7'） */
    scoreText: { type: String, value: '' },
    /** 前高（'85.9'）；空 = 第一次读 */
    prevText: { type: String, value: '' },
    /** 录音时长（'00:23'） */
    durText: { type: String, value: '' },
    /** 分项（score-card 的 dims） */
    dims: { type: Array, value: [] },
    /** 逐词着色后的句子 */
    wordViews: { type: Array, value: [] },
    /** 主按钮文案（更新战绩：85.9 → 98.9 / 保留战绩） */
    btnText: { type: String, value: '更新战绩' },
    /** 按钮下面的说明 */
    hint: { type: String, value: '' },
    /** ⭐ 正在提交确认：按钮置灰 + 转圈 */
    busy: { type: Boolean, value: false },
  },
  data: {},
  methods: {
    onConfirm() {
      /** ⚠️ 请求在飞时忽略重复点击（确认是写操作，双击会发两次） */
      if (this.data.busy) return
      this.triggerEvent('confirm')
    },
    onClose() {
      /** ⚠️ 确认请求在飞时关闭不可用（避免"请求还在跑、面板已经没了"） */
      if (this.data.busy) return
      this.triggerEvent('close')
    },
    noop() {},
  },
})
