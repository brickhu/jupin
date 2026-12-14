import type { VocabItem } from '@jushuo/shared'

import { listVocab } from '../../../lib/api/client'
import { navPadTop } from '../../../lib/nav'
import { ROUTES, go } from '../../../lib/route'

/**
 * ⭐ 生词本首页（用户 2026-12-14 设计稿的 pages/me/words/index）：
 *   · 中间：「N 个待复习生词」+「复习生词」；
 *   · 底部：「已添加 N 个生词 >」→ 生词列表；掌握 / 待掌握统计；
 *   · 悬浮的淡色单词胶囊只是背景装饰（取真实生词，不参与点击）。
 * 具体生词列表在 pages/me/vocab-list；复习在 vocab-review。
 */

/** 背景单词胶囊的位置（顺序固定，词从真实生词里取） */
const CHIP_CLASSES = [
  'left-[4%] top-[14%] -rotate-6',
  'right-[4%] top-[20%] rotate-3',
  'left-[-6%] top-[38%] rotate-2',
  'right-[-4%] top-[38%] -rotate-2',
  'left-[10%] top-[60%] -rotate-3',
  'right-[8%] top-[64%] rotate-3',
]
/** 背景色用主题变量（动态 slash 类不会被 Uno 改写，改用 style + 变量） */
const CHIP_COLORS = [
  'var(--colors-success)',
  'var(--colors-accent)',
  'var(--colors-error)',
  'var(--colors-accent)',
  'var(--colors-primary)',
  'var(--colors-error)',
]

interface FloatingWord {
  text: string
  cls: string
  color: string
}

Page({
  data: {
    navTop: 0,
    loading: true,
    error: '',
    rows: [] as VocabItem[],
    total: 0,
    dueCount: 0,
    masteredCount: 0,
    starting: false,
    floatingWords: [] as FloatingWord[],
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  onShow() {
    if (!this.data.loading) void this.load()
  },

  async onPullDownRefresh() {
    await this.load()
    wx.stopPullDownRefresh()
  },

  async load() {
    this.setData({ error: '' })
    try {
      const list = await listVocab()
      const floatingWords: FloatingWord[] = list.items.slice(0, CHIP_CLASSES.length).map((i, k) => ({
        text: i.word,
        cls: CHIP_CLASSES[k % CHIP_CLASSES.length] as string,
        color: CHIP_COLORS[k % CHIP_COLORS.length] as string,
      }))
      this.setData({
        loading: false,
        rows: list.items,
        total: list.total,
        dueCount: list.dueCount,
        masteredCount: list.masteredCount,
        floatingWords,
      })
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || '加载失败' })
    }
  },

  onRetry() {
    void this.load()
  },

  /** 中间按钮：有到期先复习到期的；没有到期时由复习页给「随便复习」兜底 */
  onStart() {
    if (this.data.starting || this.data.total === 0) return
    const mode = this.data.dueCount > 0 ? 'due' : 'extra'
    this.setData({ starting: true })
    void go(ROUTES.vocabReview.url + '?mode=' + mode).finally(() => {
      this.setData({ starting: false })
    })
  },

  /** 底部「已添加 N 个生词」→ 生词列表 */
  onOpenList() {
    void go(ROUTES.vocabList.url)
  },
})
