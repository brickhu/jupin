import { formatScore } from '@jushuo/shared'
import type { ParticipationRecord } from '@jushuo/shared'

import { fetchParticipations } from '../../../lib/api/client'
import { renderParts } from '../../../lib/score-parts'
import { renderWordColors } from '../../../lib/word-colors'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { backToHome } from '../../../lib/route'
import * as me from '../../../lib/store'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 「参与场次」—— 我在哪些句子上参与过，最近参与的排前面。
 *
 * ⚠️⚠️ 一条 = **一句**（= 一个竞技场 = 一场），不是一次提交：
 *    同一句读十次也只有一张卡，「挑战几次 / 最高 / 最低」是卡里的数字。
 *    想看每一次的明细，去「我的挑战」—— 那一页才是提交粒度。
 *
 * ⚠️ 点卡片**直接进朗读页**（用户 2026-09 定）：这一页是"我读过哪些句子"的清单，
 *    点进去的自然动作是**再读一遍这一句**（卡片上的数字是"我在这一句上的战绩"）。
 *    ⚠️ 原来点的是竞技场（看那一场的榜单）—— 想看榜从那句的挑战页/朗读页都能到，
 *      而"再读一遍"在竞技场里还要多点一次。

/** 列表里一行（显示形态与接口字段分开：WXML 里没法算） */
/** rich-text 的节点形状（见页面 wxml 的 rich-text 说明） */
interface RichNode {
  name: string
  attrs?: { style?: string }
  children?: { type: 'text'; text: string }[]
}

interface Row {
  articleId: string
  /** 逐词着色后的整句（rich-text 节点） */
  rich: RichNode[]
  /** 最高分（score-card 自己拆整数/小数） */
  scoreText: string
  /** 四根维度条（score-card 的入参形状：{ label, pct }，pct = 0–100） */
  dims: { label: string; pct: number }[]
  /** 被采纳那份提交 id（user-voice 按它取音） */
  submissionId: string
  /** 有没有可播的录音（没有就不画播放钮） */
  hasAudio: boolean
  /** 录音时长（ms），给 user-voice 显示 00:23 */
  audioMs: number
  /** '2 / 34' */
  rankText: string
}

function toRow(r: ParticipationRecord): Row {
  const scoreText = formatScore(r.bestScore)
  /**
   * ⭐ 分项用**我们自己的五项**（与最终分同一定义，用户 2026-12-02 定）；
   *    老成绩没有 scoreParts 时退回讯飞四维（历史数据不重算）。
   */
  const pctOf = (v: number): number => {
    const n = Number(v)
    if (!Number.isFinite(n)) return 0
    const p = n <= 1 ? n * 100 : n
    return Math.round(Math.max(0, Math.min(100, p)))
  }
  const partsView = renderParts(r.scoreParts ?? null)
  const d = r.dimensions
  const dims: { label: string; pct: number }[] =
    partsView.length > 0
      ? partsView.map((v) => ({ label: v.label, pct: Math.round(v.pct) }))
      : d
        ? [
            { label: COPY.messages.pages.meParticipations.toRowLabel, pct: pctOf(d.accuracy) },
            { label: COPY.messages.pages.meParticipations.toRowLabel2, pct: pctOf(d.fluency) },
            { label: COPY.messages.pages.meParticipations.toRowLabel3, pct: pctOf(d.standard) },
            { label: COPY.messages.pages.meParticipations.toRowLabel4, pct: pctOf(d.integrity) },
          ]
        : []
  const text = r.text ?? r.words.map((w) => w.text).join(' ')
  /**
   * ⭐ 逐词下划线复用 `renderWordColors`（与结果弹窗、排行榜同一套 0–90 十档色阶与对齐）。
   * ⚠️ 没有逐词分（老数据 / 未采纳）时全部 color 为空 ⇒ 继承当前色，不猜。
   */
  /**
   * ⚠️⚠️ 用 **rich-text 节点**而不是「一堆内联 <text>」：
   *    内联元素之间没有空白字符时**不产生换行机会**，整句会溢出卡片（真机实测）。
   *    这里每个词带上尾随空格 ⇒ 正常换行；颜色用内联 style（rich-text 支持）。
   */
  /** 分值色只画下划线，不再给字上色（rich-text 用 border-bottom 模拟）；颜色来自词分所在刻度 */
  const rich: RichNode[] = renderWordColors(text, r.wordScores ?? []).map((w) => ({
    name: 'span',
    attrs: { style: w.color ? 'line-height:1;border-bottom:2px dotted ' + w.color : '' },
    children: [{ type: 'text', text: w.text + ' ' }],
  }))
  return {
    articleId: r.articleId,
    rich,
    scoreText,
    dims,
    submissionId: r.bestSubmissionId,
    /**
     * ⚠️ 不能拿 `r.audio` 判：本地存储只写 `audio_key`（audio.url 恒 null），
     *    但录音其实存在、`user-voice` 可以按 submissionId 取到。
     *    ⇒ 只要被采纳的那份提交在，就画播放钮；取不到音由组件抛 error。
     */
    hasAudio: !!r.bestSubmissionId,
    audioMs: Number(r.bestDurationMs ?? 0),
    rankText: r.rank + '/' + r.participantCount,
  }
}

Page({
  data: {
    copy: COPY.pages.meParticipations,
    navTop: 0,
    loading: true,
    error: '',
    rows: [] as Row[],
    empty: false,
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  /** ⚠️ 每次回到这一页都重拉：刚挑战完返回时，这一句的卡片必须是新的 */
  onShow() {
    if (!this.data.loading) void this.load()
  },

  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh())
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  async load() {
    this.setData({ error: '', loading: this.data.rows.length === 0 })
    try {
      const res = await fetchParticipations()
      /**
       * ⭐⭐ **顺手把这一批参与记录回填进全局 store** —— 这一页拿到的 `items`
       *    本身就是 `ParticipationRecord`（与 `/api/user/participation/{id}` 同形），
       *    所以它是"所有句子列表都进 store"这条口径里**唯一不需要再逐句请求**的一页：
       *    一份数据，两处用（本页渲染 + 全站参与状态），不重复打接口。
       */
      me.applyParticipations(res.items.map((r) => ({ articleId: r.articleId, record: r })))
      const rows = res.items.map(toRow)
      this.setData({ loading: false, rows, empty: rows.length === 0 })
    } catch (err) {
      // ⚠️ 失败时保留已有列表 —— 拉不到新的不该把已经看到的内容也清掉
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  onRetry() {
    void this.load()
  },

  /** 录音取不到 / 播放失败 —— 组件只抛事实，怎么说是这一页的事 */
  onAudioError(e: WechatMiniprogram.CustomEvent<{ message?: string }>) {
    wx.showToast({ title: e.detail?.message || COPY.messages.common.playFailed, icon: 'none' })
  },

  /**
   * ⭐ 点一张卡 → **直接进朗读页**（用户 2026-09 定）。
   *
   * ⚠️⚠️ **不带 `date`**（2026-09 删）：以前这里要把服务端的 `lastScheduleDate` 传过去，
   *    让"再次挑战"归到那一天。现在**归哪一天由服务端受理时取它的今天**，
   *    端侧不传、也不拿本地时钟算 —— 所以这条链接只剩 `?id=`。
   * ⚠️ 朗读页是**受保护页**（要花能量、成绩要有归属）⇒ 走带守卫的 go，不是 goPublic。
   */
  onOpen(e: WechatMiniprogram.BaseEvent) {
    const i = Number((e.currentTarget.dataset as { i?: number }).i)
    const row = this.data.rows[i]
    if (!row) return

    /**
     * ⭐ **回首页并锁到那一句**（用户 2026-12 定）—— 不再压一层竞技场页。
     *    用户在「我读过的」里点一条，想看的是"这一句在首页那张卡上长什么样"。
     */
    backToHome(row.articleId)
  },
})
