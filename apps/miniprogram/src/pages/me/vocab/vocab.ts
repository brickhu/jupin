import type { VocabItem } from '@jushuo/shared'

import {
  fetchVocabSummary,
  listVocab,
  removeVocabWord,
  setVocabMastered,
} from '../../../lib/api/client'
import { navPadTop } from '../../../lib/nav'
import { ROUTES, go } from '../../../lib/route'
import { dueTextOf, rewardLineOf, reviewButtonText } from '../../../lib/vocab-view'

/**
 * ⭐ 「生词本」—— 今天到期 → 以后到期 → 已掌握。
 *
 * 一条 = 一个词（只存单词，不存来源句子，prd §7.12）。
 * 页面只做三件事：取列表 / 去复习 / 管理（移出、标掌握）。
 *
 * ⚠️ 复习入口只有一颗按钮：有到期词 → 「一键复习 N 个」；没有 → 「随便复习 10 个」；
 *    空生词本 → 按钮置灰。**不给一个点了没反应的死按钮。**
 * ⚠️ 每次 onShow 重拉：刚复习完回来，到期数与"以后复习"必须当场变。
 */

interface VocabRow extends VocabItem {
  /** 列表右侧的时间文案（今天复习 / 明天 / N 天后 / 已掌握） */
  dueText: string
  /** `/ˌɑːpərˈtuːnəti/`；词典没给音标就是空串 */
  ipaText: string
  /** 今天到期（给「今天复习」上色用） */
  dueToday: boolean
}

Page({
  data: {
    navTop: 0,
    loading: true,
    error: '',
    rows: [] as VocabRow[],
    total: 0,
    dueCount: 0,
    masteredCount: 0,
    todayEarned: 0,
    /** 「今天已得 N 🍪（上限 40）」 */
    rewardLine: '',
    /** 主按钮文案（见 reviewButtonText） */
    buttonText: '还没有生词',
    /** 正在发起复习（防连点） */
    starting: false,
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  /** ⚠️ 每次回到这一页都重拉：刚复习过 / 刚移出，回来必须是新的 */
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
      const [list, sum] = await Promise.all([listVocab(), fetchVocabSummary()])
      const now = Date.now()
      const rows: VocabRow[] = list.items.map((i) => ({
        ...i,
        dueText: i.mastered ? '已掌握' : dueTextOf(i.dueAt, now),
        ipaText: i.phonetic.us ? '/' + i.phonetic.us + '/' : '',
        dueToday: !i.mastered && i.dueAt <= now,
      }))
      this.setData({
        loading: false,
        rows,
        total: list.total,
        dueCount: list.dueCount,
        masteredCount: list.masteredCount,
        todayEarned: sum.todayEarned,
        rewardLine: rewardLineOf(sum.todayEarned, sum.dailyCapWords, sum.rewardPerWord),
        buttonText: reviewButtonText(list.dueCount, list.total),
      })
    } catch (err) {
      /** ⚠️ 失败时保留已有列表 —— 拉不到新的不该把已经看到的内容也清掉 */
      this.setData({ loading: false, error: (err as Error).message || '加载失败' })
    }
  },

  onRetry() {
    void this.load()
  },

  /** ⭐ 一键复习（有到期）或随便复习（0 到期时的兜底） */
  onStart() {
    if (this.data.starting || this.data.total === 0) return
    const mode = this.data.dueCount > 0 ? 'due' : 'extra'
    this.setData({ starting: true })
    void go(ROUTES.vocabReview.url + '?mode=' + mode).finally(() => {
      this.setData({ starting: false })
    })
  },

  /**
   * 移出（要确认）。
   *
   * ⚠️ 先乐观地从列表拿掉；失败整页还原 —— 这一页的真相是服务端那份。
   * ⚠️ 移出会**连带删掉复习流水**（schema 的级联），确认文案里已经说了。
   */
  async onRemove(e: WechatMiniprogram.TouchEvent) {
    const word = String((e.currentTarget.dataset as { word?: string }).word ?? '')
    if (!word) return
    const ok = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: '移出生词本',
        content: '移出后，这个词的复习记录也会一起删掉。',
        confirmText: '移出',
        confirmColor: '#FF4C4C',
        success: (r) => resolve(Boolean(r.confirm)),
        fail: () => resolve(false),
      })
    })
    if (!ok) return
    try {
      await removeVocabWord(word)
      wx.showToast({ title: '已移出', icon: 'none' })
      await this.load()
    } catch (err) {
      wx.showToast({ title: (err as Error).message || '移出失败', icon: 'none', duration: 2000 })
    }
  },

  /**
   * 标为已掌握 / 恢复复习。
   *
   * ⚠️ 取消掌握会把 due_at 拉回现在（服务端做）—— 所以恢复后它立刻排在"今天复习"。
   * ⚠️ 不乐观改本地：mastered 影响排序与到期数，让服务端那一份说了算，失败就重拉。
   */
  async onMaster(e: WechatMiniprogram.TouchEvent) {
    const ds = e.currentTarget.dataset as { word?: string; mastered?: number | string }
    const word = String(ds.word ?? '')
    if (!word) return
    const next = Number(ds.mastered) !== 1
    try {
      await setVocabMastered(word, next)
      wx.showToast({ title: next ? '已标为掌握' : '已恢复复习', icon: 'none' })
      await this.load()
    } catch (err) {
      wx.showToast({ title: (err as Error).message || '操作失败', icon: 'none', duration: 2000 })
    }
  },
})
