/**
 * 统一下拉选择器：左侧展示当前值 / placeholder，右侧是下拉箭头。
 *
 * ⚠️ 箭头 24rpx×24rpx（12px），装在 48rpx×48rpx（24px）的居中容器里；
 *    图标统一用 .icons.json 的 <Dropdown>（发布名 local:dropdown）。
 * ⚠️ selector / date 两种模式都交给原生 picker；change 事件原样抛给调用方。
 * 控件统一 text-sm、高度 64rpx（32px）；字符超宽时截断，不挤掉箭头。
 */
Component({
  options: { virtualHost: true },

  properties: {
    /** selector（索引选择）| date（出生日期） */
    mode: { type: String, value: 'selector' },
    /** selector 的候选项；date 模式忽略 */
    options: { type: Array, value: [] },
    /** selector 为索引（number）；date 为 YYYY-MM-DD（string） */
    value: { type: null, value: '' },
    /** 已选中的展示文案；空串时显示 placeholder */
    display: { type: String, value: '' },
    placeholder: { type: String, value: '' },
    disabled: { type: Boolean, value: false },
    start: { type: String, value: '' },
    end: { type: String, value: '' },
  },

  methods: {
    onChange(e: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
      if (this.data.disabled) return
      this.triggerEvent('change', e.detail)
    },
  },
})
