/**
 * ⭐ 自研单行输入框 —— 表单里所有单行文本输入的唯一实现。
 *
 * 原生能力原样往外透：
 *   · 属性：value / type / placeholder / maxlength / focus / disabled / confirm-type；
 *   · 事件：input / blur / focus / confirm，e.detail 与原生事件一致（如 input 带 value / cursor）。
 *     另抛 `valuechange`（与 input 同 detail）给受控表单使用：避免事件名与原生 input 同名时
 *     在部分基础库 / 自定义组件边界上丢回调。
 *   ⇒ 调用方原来的 onNickname / onAge（读 e.detail.value）原样能用。
 *
 * ⚠️⚠️ type="nickname" 必须原样落到原生 input 上 —— 这是微信的规矩：
 *    用户点进输入框，键盘上方才出现他的微信昵称可以一键填入。
 * ⚠️ 对齐只有 left / right 两种（默认 left）：类名在 WXML 里按条件切换，
 *    不拿到 TS 里拼 —— TS 里的 slash 类不会被 build 改写，会静默失效。
 * ⚠️ 统一规格：`text-sm`、输入区高 64rpx（32px）；提交中由调用方传 disabled。
 * ⚠️ placeholder 的颜色固定成主题的 page-on/50；改主题只改 token，不在调用方各写一份。
 * ⚠️ ui-input.json 的 styleIsolation: apply-shared 不能删 ——
 *    UnoCSS 工具类都在 app.wxss 里，默认隔离时输入框的尺寸 / 颜色会静默失效。
 * ⚠️ virtualHost 让原生 input 直接落在父级布局里，不额外生一层无意义的宿主节点。
 */
Component({
  options: { virtualHost: true },

  properties: {
    /** 受控文本值 */
    value: { type: String, value: '' },
    /** 原生 input 的 type：text / number / idcard / digit / safe-password / nickname */
    type: { type: String, value: 'text' },
    placeholder: { type: String, value: '' },
    /** 最大输入长度；默认值与原生 input 一致 */
    maxlength: { type: Number, value: 140 },
    /** 聚焦（由调用方控制；例如加入页等转场结束后再聚焦昵称框） */
    focus: { type: Boolean, value: false },
    disabled: { type: Boolean, value: false },
    /** 文本对齐：left（默认）| right */
    align: { type: String, value: 'left' },
    /** 键盘右下角按钮文案：done / go / next / search / send */
    confirmType: { type: String, value: 'done' },
  },

  methods: {
    /**
     * ⚠️ 每个事件都必须 triggerEvent 原样抛出去：自定义组件的内部事件不会自动过组件边界，
     *    漏一个，调用方的 bind:input / bind:blur 就会静默不触发（输入了但 state 不更新）。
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
