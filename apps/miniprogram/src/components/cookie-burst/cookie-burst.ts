/**
 * ⭐ 饼干到账 —— 基于现有 `assets/cookie.svg` 的「弹出 + 碎屑炸开」动画（纯展示）。
 *
 * 动画分三层（都在 uno.config.mjs 的 keyframes 里，这里只写 animate-*）：
 *   ① 弹出：22% 起步、过冲 120% 再回弹 —— `cookie-pop 720ms`；落定后轻微浮动 `cookie-bob`
 *   ② 冲击：碎屑六向飞出（crumb-fly，靠父级 rotate-* 复用同一段）、金色冲击波、闪白
 *   ③ 环境：金色光晕呼吸（glow-pulse）
 *
 * ⚠️⚠️ `run` 与 `on` 的原因同 flame-ignite：flow-modal 常驻，组件在页面加载时就挂上了，
 *    一次性动画会在看不见的时候播完。父级传 `run="{{show}}"`，每次打开重播。
 *
 * ⚠️ 碎屑用「外层旋转 + 内层统一向右飞」：一段 keyframe 就够六个方向（见 WXML 的注释）。
 * ⚠️ 尺寸就是 flow-modal 图区那一格（320rpx 见方）；改这里要连图区一起改（有测试钉着）。
 */
Component({
  options: { virtualHost: true },

  properties: {
    /** 父级：这次流程是否在展示 —— 每次 false→true 都重播一遍动画 */
    run: { type: Boolean, value: false },
  },

  data: {
    /** 动画类挂没挂上（false = 停在落定后的静态样子） */
    on: true,
  },

  observers: {
    run(v: boolean) {
      if (!v) {
        this.setData({ on: false })
        return
      }
      /** ⚠️ 必须分两帧：先摘掉、下一帧再挂上，否则 CSS 动画不会重播 */
      this.setData({ on: false }, () => this.setData({ on: true }))
    },
  },
})
