import { TAG_VOCABULARY } from '@jushuo/shared'

/** 固定 12 个共鸣标签：组件创建时直接渲染，不请求接口 */
const CATS = TAG_VOCABULARY.map((t) => ({ tag: t.name, emoji: t.emoji, count: 0 }))
const OTHER_MENUS = [
  { key: 'leaderboard', icon: 'local:leaderboard', text: '用户排行榜' },
  { key: 'faq', icon: 'local:info', text: '常见问题' },
  { key: 'about', icon: 'local:info', text: '关于句拼' },
]

Component({
  properties: {
    show: { type: Boolean, value: false },
    category: { type: String, value: '' },
    safeBottom: { type: Number, value: 0 },
  },
  data: { cats: CATS, otherMenus: OTHER_MENUS },
  methods: {
    onClose() { this.triggerEvent('close') },
    onSearch() { this.triggerEvent('search') },
    onClear() { this.triggerEvent('pick', { tag: '' }) },
    onPick(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('pick', { tag: String((e.currentTarget as any).dataset.tag ?? '') })
    },
    onMenu(e: WechatMiniprogram.CustomEvent<{ key?: string }>) { this.triggerEvent('menu', e.detail) },
  },
})
