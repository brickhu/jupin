/**
 * ⭐ 句子封面：两个视觉元素
 *   ① 底层全屏图片（带 scale / blur / opacity 过渡）
 *   ② 上层全屏遮盖：
 *        - page 色均匀层（centerOpacity，随响度变）
 *        - 顶部/底部 100% page 色渐变（10% 全遮 → 60% 最透 → 95% 全遮）
 *      ⇒ 顶部/底部最实，中线最透；不是整块平铺的 80%。
 *
 * ⚠️ 封面是 1:1 正方形，只在首页句子屏做全屏背景：
 *    aspectFill 在竖屏下按高度铺满、横向居中裁，不拉伸。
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
