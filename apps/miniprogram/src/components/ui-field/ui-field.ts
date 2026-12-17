/**
 * ⭐ 表单字段行 —— 标签 + 控件槽，只管排布与错误态。
 *
 * ⚠️ 输入框自己管值和事件（ui-input / ui-textarea），这一层只负责标签与行布局，
 *    所以 picker / chooseAvatar button 这类非文本控件也能放进来，每一行长得一样。
 * ⚠️ 统一规格：行 `py-sm px-xs`、标签与控件 `gap-sm`、标签 `text-sm`，
 *    同行时标签容器宽 24% 且最小 144rpx（72px）；错误时 label 用错误色
 *    （`error=true`，红色规则只住在这里，不在每个调用方各写一份）。
 *
 * 两种排布：
 *   · 默认（vertical=false）—— 标签在左、控件在右侧占满剩余宽度（单行输入 / 选择器）；
 *   · vertical=true —— 标签在上、控件在下方（多行文本）。
 *
 * ⚠️ 不画分隔线：字段之间留不留线、线从哪开始，是表单（profile-form）的事。
 * ⚠️ 根节点用 virtualHost 直接落进父容器，调用方不需要再包一层。
 * ⚠️ ui-field.json 的 styleIsolation: apply-shared 不能删 ——
 *    UnoCSS 工具类都在 app.wxss 里，默认隔离时这里的每一行都会静默失样式。
 */
Component({
  options: { virtualHost: true },

  properties: {
    /** 左侧 / 上方的字段名 */
    label: { type: String, value: '' },
    /** true = 标签在上、控件在下（多行文本用）；默认同一行 */
    vertical: { type: Boolean, value: false },
    /** 必填标记（只画 *；是否通过校验由 error / 按钮状态表达） */
    required: { type: Boolean, value: false },
    /** 校验失败：整段 label（含必填星号）变红 */
    error: { type: Boolean, value: false },
    /** 提交中整行淡化，与控件的 disabled 同步 */
    disabled: { type: Boolean, value: false },
  },
})
