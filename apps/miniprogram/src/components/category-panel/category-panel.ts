import { cachedTags, FALLBACK_TAGS, loadTags, type TagItem } from '../../lib/tags-cache'

/**
 * ⭐ 分类面板：固定 12 个共鸣标签。
 * 首帧用本地词表直接渲染；服务端接口在挂载/启动时预取，回来后原地替换。
 * ⚠️ 不在“打开面板”时请求，也不出现 loading 行 —— 面板几何从第一帧就是稳定的。
 */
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
    cats: (cachedTags() ?? FALLBACK_TAGS) as TagItem[],
    otherMenus: OTHER_MENUS,
  },
  lifetimes: {
    attached() {
      void this.refresh()
    },
  },
  methods: {
    async refresh() {
      const hit = cachedTags()
      if (hit) {
        this.setData({ cats: hit })
        return
      }
      try {
        this.setData({ cats: await loadTags() })
      } catch {
        /* 接口失败就保持本地词表，面板不动 */
      }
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
