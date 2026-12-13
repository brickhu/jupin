import { cachedTags, loadTags, type TagItem } from '../../lib/tags-cache'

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
    cats: [] as TagItem[],
    catLoading: false,
    otherMenus: OTHER_MENUS,
  },
  lifetimes: {
    attached() {
      const hit = cachedTags()
      if (hit) this.setData({ cats: hit })
      void this.loadTags()
    },
  },
  methods: {
    async loadTags() {
      if (this.data.catLoading || this.data.cats.length > 0) return
      this.setData({ catLoading: true })
      try {
        this.setData({ cats: await loadTags() })
      } catch {
        /* 拉不到就保持空；下次打开抽屉再试 */
      } finally {
        this.setData({ catLoading: false })
      }
    },

    /** 页面打开分类时调用；命中缓存立即返回，不会重复请求 */
    ensureTags() {
      const hit = cachedTags()
      if (hit && this.data.cats.length === 0) this.setData({ cats: hit })
      void this.loadTags()
    },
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
