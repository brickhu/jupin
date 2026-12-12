/**
 * ⭐ 用户面板的统一统计卡：能量 / 饼干 / 连战。
 *    只负责 label + value；右侧 chart / icon / emoji 由默认 slot 交给宿主。
 */
Component({
  options: { virtualHost: true },
  externalClasses: ['custom-class', 'label-class', 'value-class'],
  properties: {
    label: { type: String, value: '' },
    value: { type: String, value: '' },
  },
})
