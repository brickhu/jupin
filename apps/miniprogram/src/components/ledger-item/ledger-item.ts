/**
 * ⭐ 流水条目（用户 2026-12-18）：**饼干流水 / 能量流水共用同一个组件**。
 *
 * 一条 = 左侧「名目 + 时间」、右侧「变动值（入账绿 / 出账红）」。
 * ⚠️ 组件**不做 reason → 文案映射、不碰接口 / 业务类型**：宿主把自己那一页的 row
 *    （label / timeText / deltaText / income）映射好传进来，两页的条目样式就永远一致。
 * ⚠️ income 决定颜色（green / red），不从 deltaText 的首字符猜 —— 服务端给的 delta 才是真相。
 */
Component({
  properties: {
    label: { type: String, value: '' },
    time: { type: String, value: '' },
    /** 已带 +/- 号的变动文案（+300 / −2） */
    delta: { type: String, value: '' },
    /** 入账（绿）还是出账（红） */
    income: { type: Boolean, value: false },
  },
})
