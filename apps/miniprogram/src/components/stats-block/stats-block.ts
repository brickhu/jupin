/**
 * ⭐ 用户面板的统一统计卡：能量 / 饼干 / 连战。
 *    只负责 label + value + 右侧 chart / icon / emoji；点击由宿主 bindtap。
 */
Component({
  options: { virtualHost: true },
  properties: {
    label: { type: String, value: '' },
    value: { type: String, value: '' },
    /** 图片 chart（如能量环 data URI） */
    chart: { type: String, value: '' },
    /** 单色图标名（如 mdi:infinity） */
    icon: { type: String, value: '' },
    /** 彩色 emoji（如 🍪 🔥） */
    emoji: { type: String, value: '' },
    /** 能量卡用强调底色 */
    emphasis: { type: Boolean, value: false },
    /** 图标语气：energy 时用紫色 */
    tone: { type: String, value: 'default' },
  },
})
