/**
 * ⭐ 句子封面：两个视觉元素
 *   ① 底层全屏图片（带 scale / blur / opacity 过渡）
 *   ② 上层全屏遮盖：
 *        - 80% page 色均匀层
 *        - 顶部/底部 100% page 色渐变
 *      ⇒ 顶部、底部 100% page 色；中间 80% page 色。
 *
 * ⚠️ 不做 phase 判断，show 由 player 传；本组件只负责过渡。
 */
Component({
  options: { virtualHost: true },
  properties: {
    src: { type: String, value: '' },
    show: { type: Boolean, value: false },
    scale: { type: Number, value: 1 },
    /** 中间遮盖透明度：安静 0.80，响度最高 0.70 */
    centerOpacity: { type: Number, value: 0.85 },
    blur: { type: Number, value: 0 },
  },
})
