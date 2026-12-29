import { formatScore, wordStatKeyOf } from '@jushuo/shared'

import { addVocabWord, fetchWordStats, listVocab } from '../../../lib/api/client'
import { AUTH_RETRY_HINT, ensureAuthed } from '../../../lib/auth'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 单词统计（prd §7.15，用户 2026-12-29 定）—— 用户面板「单词统计」入口进来。
 *
 *   · 顶部：读过 N 个单词、累计 M 次；
 *   · 列表：全部读过的单词（归一化词形）、累计次数、平均得分；
 *     按平均分从低到高（薄弱词优先），并列次数多在前（服务端排好，端侧不重排）；
 *   · 每个词右侧一个加号 → 加入生词本；已加入的显示勾（生词本用同一套
 *     `wordStatKeyOf` 归一后比对，避免 `dont` / `don't` 这类因标点口径差异误判未加入）；
 *   · 点一行打开现有词典词卡；空态 / 加载 / 重试 / 下拉刷新齐全。
 *
 * ⚠️ 数据只来自 `GET /api/user/word-stats`（只统计已确认朗读），端侧不自己算平均分。
 */
interface WordStatRow {
  word: string
  count: number
  averageText: string
  /** 是否已在生词本里 —— 控制右侧显示加号还是勾 */
  added: boolean
}

Page({
  data: {
    copy: COPY.pages.meWordStats,
    navTop: 0,
    loading: true,
    error: '',
    totalWords: 0,
    totalReads: 0,
    rows: [] as WordStatRow[],
    wordSheet: { visible: false, word: '' },
  },

  /** 正在加入生词本的词（不参与渲染；挡住同一行连点重复请求） */
  addingWords: new Set<string>(),

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  /** 从词典词卡返回时重新拉一次（服务端统计可能在别处变化） */
  onShow() {
    if (!this.data.loading) void this.load()
  },

  /** 页面上滚后给顶部导航条统一底色（与其他二级页同一套，见 lib/nav.ts） */
  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  async onPullDownRefresh() {
    await this.load()
    wx.stopPullDownRefresh()
  },

  async load() {
    this.setData({ error: '', loading: this.data.rows.length === 0 })
    try {
      /** 生词本列表只用来判断每行是加号还是勾；统计与列表并行拉 */
      const [res, vocab] = await Promise.all([fetchWordStats(), listVocab()])
      const addedKeys = new Set(vocab.items.map((item) => wordStatKeyOf(item.word)))
      this.setData({
        loading: false,
        totalWords: res.totalWords,
        totalReads: res.totalReads,
        rows: res.items.map((item) => ({
          word: item.word,
          count: item.count,
          averageText: formatScore(item.averageScore),
          added: addedKeys.has(item.word),
        })),
      })
    } catch (err) {
      this.setData({
        loading: false,
        error: (err as Error).message || COPY.messages.common.loadFailed,
      })
    }
  },

  onRetry() {
    void this.load()
  },

  /**
   * ⭐ 点单词右侧的加号 → 加入生词本；成功后这一行变成勾。
   *
   * ⚠️ `catchtap`：不能顺带触发整行的「打开词典」。
   * ⚠️ 已加入（勾）状态点击不做事，也不做移除（移除在词典词卡 / 生词列表里）。
   */
  async onAddVocab(e: WechatMiniprogram.TouchEvent) {
    const word = String((e.currentTarget.dataset as { word?: string }).word ?? '')
    if (!word) return
    const row = this.data.rows.find((r) => r.word === word)
    if (!row || row.added || this.addingWords.has(word)) return

    const auth = await ensureAuthed()
    if (auth === 'unknown') {
      wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none', duration: 2000 })
      return
    }
    if (auth !== 'joined') return

    this.addingWords.add(word)
    try {
      const res = await addVocabWord(word)
      this.setData({
        rows: this.data.rows.map((r) => (r.word === word ? { ...r, added: true } : r)),
      })
      wx.showToast({
        title: res.added
          ? COPY.messages.components.wordSheet.onToggleVocab
          : COPY.messages.components.wordSheet.onToggleVocab2,
        icon: 'none',
      })
    } catch (err) {
      wx.showToast({
        title: (err as Error).message || COPY.messages.components.wordSheet.onToggleVocab4,
        icon: 'none',
        duration: 2000,
      })
    } finally {
      this.addingWords.delete(word)
    }
  },

  /** 点一行：打开词典词卡（articleId 空 —— 词卡不依赖句子分拍） */
  onOpenWord(e: WechatMiniprogram.TouchEvent) {
    const word = String((e.currentTarget.dataset as { word?: string }).word ?? '')
    if (!word) return
    this.setData({ wordSheet: { visible: true, word } })
  },

  onWordSheetClose() {
    this.setData({ 'wordSheet.visible': false })
    /** 词典词卡里也能加/移出生词本 —— 回来重新拉一次，让每行的加号 / 勾同步 */
    void this.load()
  },
})
