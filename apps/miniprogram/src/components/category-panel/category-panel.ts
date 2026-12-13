import { TAG_VOCABULARY } from '@jushuo/shared'

/**
 * ⭐ 分类面板：共鸣词表是**固定**的（packages/shared/src/tags.ts），
 * 组件创建时直接生成，不请求接口、不出现打开才加载/长高。
 */
const CATS = TAG_VOCABULARY.map((t) => ({ tag: t.name, emoji: t.emoji, count: 0 }))

/** 分类浮层「其它」入口（与用户菜单共用 menus 组件） */
const OTHER_MENUS = [
  { key: 'leaderboard', icon: 'local:leaderboard', text: '用户排行榜' },
  { key: 'faq', icon: 'local:info', text: '常见问题' },
  { key: 'about', icon: 'local:info', text: '关于句拼' },
]

Component({
  properties: {
    category: { type: String, value: '' },
    safeBottom: { type: Number, value: 0 },
  },
  data: {
    cats: CATS,
    otherMenus: OTHER_MENUS,
  },
  methods: {
    onSearch() {
      this.triggerEvent('search')
    },
    onClear() {
      this.triggerEvent('pick', { tag: '' })
    },
    onPick(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('pick', { tag: String((e.currentTarget as any).dataset.tag ?? '') })
    },
    onMenu(e: WechatMiniprogram.CustomEvent<{ key?: string }>) {
      this.triggerEvent('menu', e.detail)
    },
  },
})
