/**
 * ⭐ 自研多行输入框 —— 简介这类长文本用（和 ui-input 同属一套输入组件）。
 *
 * 原生能力原样往外透：
 *   · 属性：value / placeholder / maxlength / focus / disabled / auto-height；
 *   · 事件：input / blur / focus / confirm，e.detail 与原生事件一致。
 *     另抛 `valuechange`（与 input 同 detail）给受控表单使用，避免同名事件在组件边界丢回调。
 *
 * ⚠️ auto-height 默认 false（与原生 textarea 一致）；要随内容长高的调用方显式传 true。
 * ⚠️ 与单行输入同一套字号（text-sm）；最小高度 64rpx，行高 1.6 是多行正文的排版口径。
 * ⚠️ placeholder 颜色固定成主题的 page-on/50。
 * ⚠️ ui-textarea.json 的 styleIsolation: apply-shared 不能删 ——
 *    UnoCSS 工具类都在 app.wxss 里，默认隔离时尺寸 / 颜色会静默失效。
 * ⚠️ virtualHost 让原生 textarea 直接落在父级布局里，不额外生一层无意义的宿主节点。
 */
Component({
  options: { virtualHost: true },

  properties: {
    /** 受控文本值 */
    value: { type: String, value: '' },
    placeholder: { type: String, value: '' },
    /** 最大输入长度；默认值与原生 textarea 一致 */
    maxlength: { type: Number, value: 140 },
    /** 聚焦（由调用方控制） */
    focus: { type: Boolean, value: false },
    disabled: { type: Boolean, value: false },
    /** true = 随内容自动长高（原生 auto-height），默认 false */
    autoHeight: { type: Boolean, value: false },
  },

  methods: {
    /**
     * ⚠️ 事件不会自动过组件边界，必须逐个原样转出去，
     *    否则调用方 bind:input 静默不触发（输入了但 state 不更新）。
     */
    onInput(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('valuechange', e.detail)
      this.triggerEvent('input', e.detail)
    },
    onBlur(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('blur', e.detail)
    },
    onFocus(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('focus', e.detail)
    },
    onConfirm(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('confirm', e.detail)
    },
  },
})
