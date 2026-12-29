import { formatScore } from '@jushuo/shared'

import { fetchWordStats } from '../../../lib/api/client'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 单词统计（prd §7.15，用户 2026-12-29 定）—— 用户面板「单词统计」入口进来。
 *
 *   · 顶部：读过 N 个单词、累计 M 次；
 *   · 列表：全部读过的单词（归一化词形）、累计次数、平均得分；
 *     按平均分从低到高（薄弱词优先），并列次数多在前（服务端排好，端侧不重排）；
 *   · 点一行打开现有词典词卡；空态 / 加载 / 重试 / 下拉刷新齐全。
 *
 * ⚠️ 数据只来自 `GET /api/user/word-stats`（只统计已确认朗读），端侧不自己算平均分。
 */
interface WordStatRow {
  word: string
  count: number
  averageText: string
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
      const res = await fetchWordStats()
      this.setData({
        loading: false,
        totalWords: res.totalWords,
        totalReads: res.totalReads,
        rows: res.items.map((item) => ({
          word: item.word,
          count: item.count,
          averageText: formatScore(item.averageScore),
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

  /** 点一行：打开词典词卡（articleId 空 —— 词卡不依赖句子分拍） */
  onOpenWord(e: WechatMiniprogram.TouchEvent) {
    const word = String((e.currentTarget.dataset as { word?: string }).word ?? '')
    if (!word) return
    this.setData({ wordSheet: { visible: true, word } })
  },

  onWordSheetClose() {
    this.setData({ 'wordSheet.visible': false })
  },
})
