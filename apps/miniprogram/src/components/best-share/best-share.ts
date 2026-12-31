/**
 * ⭐ **最佳战绩分享的选项菜单**（prd §7.11a）—— 最佳战绩页与首页浏览态共用。
 *
 * 统一用自研 `action-sheet`：不配标题，不显示标题条；菜单两项「分享最佳战绩」「分享最佳战绩及语音」，
 * 取消走组件默认。选中后只抛 `pick`（`{ articleId, withVoice }`），**不在这里出卡**：
 * 页面收到后查自己的真实 `<canvas type="2d">`，再走 `shareBestRecordFromPage` / `shareBestRecord`。
 * ⚠️ action-sheet 自关闭后还会抛 `close`，这里原样透传给页面把 show 同步成 false。
 */
import type { ActionSheetMenuItem } from '../action-sheet/action-sheet-model'
import { COPY } from '../../copy/zh-CN'

const BEST_SHARE_MENUS: ActionSheetMenuItem[] = [
  { key: 'plain', label: COPY.messages.components.bestShare.bestShareMenusLabel },
  { key: 'voice', label: COPY.messages.components.bestShare.bestShareMenusLabel2 },
]
const PLAIN_ONLY_MENUS: ActionSheetMenuItem[] = [BEST_SHARE_MENUS[0]!]

Component({
  properties: {
    /** 受控开关：关闭时抛 `close`，改不改由页面决定 */
    show: { type: Boolean, value: false },
    /** 当前要分享哪一句（随 pick 带回页面） */
    articleId: { type: String, value: '' },
    /** 是否允许「带语音」分享；用户关闭「展示我的录音」后为 false */
    allowVoice: {
      type: Boolean,
      value: true,
      observer(value: boolean) {
        this.setData({ menus: value === false ? PLAIN_ONLY_MENUS : BEST_SHARE_MENUS })
      },
    },
  },

  data: {
    menus: BEST_SHARE_MENUS,
  },

  lifetimes: {
    attached() {
      /** 初始就是 false 时 observer 不保证触发；这里补一次，避免仍露出带语音项 */
      this.setData({ menus: this.data.allowVoice === false ? PLAIN_ONLY_MENUS : BEST_SHARE_MENUS })
    },
  },

  methods: {
    onClose(): void {
      this.triggerEvent('close')
    },

    /** plain / voice → withVoice；未知 key 不响应。 */
    onSelect(e: WechatMiniprogram.CustomEvent) {
      const key = String(((e.detail || {}) as { key?: unknown }).key ?? '')
      if (key !== 'plain' && key !== 'voice') return
      if (key === 'voice' && this.data.allowVoice === false) return
      this.triggerEvent('pick', {
        articleId: this.data.articleId,
        withVoice: key === 'voice',
      })
    },
  },
})
