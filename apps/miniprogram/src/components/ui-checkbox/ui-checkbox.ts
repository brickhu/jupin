/**
 * 统一勾选控件（受控）：只抛 change，checked 由调用方持有。
 *
 * ⚠️ 命中区 48rpx（24px），可见圆 40rpx（20px）；禁用时既变灰也不抛事件。
 * ⚠️ 根节点 catchtap 防止勾选冒泡后又触发外层的“切换条款”处理器。
 */
Component({
  options: { virtualHost: true },

  properties: {
    checked: { type: Boolean, value: false },
    disabled: { type: Boolean, value: false },
  },

  methods: {
    onTap() {
      if (this.data.disabled) return
      this.triggerEvent('change', { checked: !this.data.checked })
    },
  },
})
