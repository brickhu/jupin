/**
 * ⭐ 连战火焰（CSS 版，业务页已切到 Canvas 版 flame-canvas；这里保留做对比 / 降级）——
 *    基于现有 `assets/fire.svg`（拆成 fire-outer / fire-inner）的「点燃」动画（纯展示）。
 *
 * **两段式出场**，音效卡的就是这两个点（都在 uno.config.mjs 的 keyframes 里，这里只写 animate-*）：
 *   ① 0ms：内芯小火焰先亮起（320ms）—— `flame-core-ignite`；之后 `flame-core-wobble` 小幅晃
 *   ② 300ms：外层大火焰在它周围爆开（760ms，`flame-ignite`）+ 冲击波（shockwave）+ 白闪（flash-pop）
 *   ③ 1060ms 起：大火焰大幅晃动（flame-flicker）· 光晕呼吸（glow-pulse）· 火星上升（spark-rise）
 *      ⇒ 一小一大两团火按不同节奏晃
 *
 * ⚠️⚠️ 为什么要有 `run`：flow-modal 是**常驻**的（不能 wx:if），图区组件在页面加载时就已经挂上，
 *    一次性动画（点燃 / 白闪 / 冲击波）会在**还看不见的时候**就播完 —— 等流程打开时只剩静态图。
 *    ⇒ 父级传 `run="{{show}}"`：true = 重播整段（先摘动画类、下一帧再挂上，CSS 才会重播）；
 *      false = 摘掉动画类，停在落定后的静态样子（关闭动画里不会闪一下）。
 *
 * ⚠️ 尺寸就是 flow-modal 图区那一格（320rpx 见方）；改这里要连图区一起改（有测试钉着）。
 * ⚠️ 组件本身**不认识**「按钮该等多久 / 音效什么时候响」：那是步骤上的
 *    `animationMs`（这里的入场是 1060ms）与 `sounds`（现用一条 1.05s 的 match.wav：
 *    0–80ms 划擦、300ms 附近火苗腾起，正好盖住内芯点亮 → 外层爆开）。
 */
Component({
  options: { virtualHost: true },

  properties: {
    /** 父级：这次流程是否在展示 —— 每次 false→true 都重播一遍动画 */
    run: { type: Boolean, value: false },
  },

  data: {
    /** 动画类挂没挂上（false = 停在落定后的静态样子；见文件头） */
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
