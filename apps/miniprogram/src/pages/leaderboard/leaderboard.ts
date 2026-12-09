import { formatScore } from '@jushuo/shared'

import { fetchArticleParticipations } from '../../lib/api/client'
import { attachAvatarSrc } from '../../lib/avatar'
import { hashAvatarDataUri } from '../../lib/hash-avatar'
import { navPadTop } from '../../lib/nav'
import { ROUTES, go } from '../../lib/route'
import * as me from '../../lib/store'
import { relTimeText } from '../../lib/time-text'

/**
 * ⭐ **排行榜（独立页）** —— 用户 2026-12-05 定：原来它是首页里的一个抽屉，
 *    改成独立页面，**内容与抽屉一致**（概要一行 / 名次列表 / 我那一句）。
 *
 * ⚠️ 为什么独立：抽屉遮住句子、也分享不出去；而"这一句谁读得最好"是能拿出去看的东西。
 * ⚠️ 数据一条来源：`GET /api/article/{id}/participations?sort=score&limit=100`
 *    （按最高分算名次；`rank` 与排序无关，全局名次由服务端给）。
 * ⚠️ 中位数在**端侧**算：接口只给逐行分数，不给分位数 —— 不要为了它再加接口。
 */
interface Row {
  rank: number
  userId: number
  nickname: string
  bestScore: number
  lastAt?: string | null
  avatarUrl?: string | null
}

interface RowView {
  rank: number
  userId: number
  nickname: string
  avatar: string
  timeText: string
  scoreText: string
  scoreCls: string
  rankCls: string
  isMe: boolean
}

Page({
  data: {
    navTop: 0,
    loading: true,
    error: '',
    summary: '',
    footer: '',
    rows: [] as RowView[],
  },

  /** 这一屏看的是哪一句（页面参数） */
  articleId: '',

  onLoad(query: Record<string, string | undefined>) {
    this.setData({ navTop: navPadTop() })
    this.articleId = String(query.articleId ?? '')
    void this.load()
  },

  onRetry() {
    void this.load()
  },

  async load() {
    if (!this.articleId) {
      this.setData({ loading: false, error: '没有指定是哪一句' })
      return
    }
    this.setData({ loading: true, error: '' })
    try {
      const r = await fetchArticleParticipations(this.articleId, { sort: 'score', limit: 100 })
      const rows = (await attachAvatarSrc(r.items as never)) as unknown as Row[]

      const scores = rows.map((x) => Number(x.bestScore)).sort((a, b) => a - b)
      const n = scores.length
      const max = n > 0 ? scores[n - 1]! : 0
      const min = n > 0 ? scores[0]! : 0
      /** 中位数：偶数个取中间两个的平均（与抽屉里的口径一致） */
      const median =
        n === 0 ? 0 : n % 2 === 1 ? scores[(n - 1) / 2]! : (scores[n / 2 - 1]! + scores[n / 2]!) / 2

      const meUser = me.getState().userInfo as { id?: number } | null
      const myId = meUser ? Number(meUser.id) : 0
      const myRow = rows.find((x) => Number(x.userId) === myId)
      const myIdx = myRow ? rows.indexOf(myRow) : -1
      const above = myIdx > 0 ? rows[myIdx - 1] : null

      this.setData({
        loading: false,
        summary:
          r.total +
          '人参与，最高分' +
          formatScore(Number(max)) +
          '，最低分' +
          formatScore(Number(min)) +
          '，中位分' +
          formatScore(Number(median)),
        rows: rows.map((x) => {
          const score = Number(x.bestScore)
          return {
            rank: x.rank,
            userId: Number(x.userId),
            nickname: x.nickname,
            avatar: (x as unknown as { avatarSrc?: string }).avatarSrc || hashAvatarDataUri(x.userId),
            timeText: relTimeText(x.lastAt),
            scoreText: formatScore(score),
            scoreCls: score >= 90 ? 'lb-a' : score >= 80 ? 'lb-b' : score >= 60 ? 'lb-c' : 'lb-d',
            rankCls: x.rank === 1 ? 'lb-r1' : x.rank === 2 ? 'lb-r2' : x.rank === 3 ? 'lb-r3' : '',
            isMe: Number(x.userId) === myId,
          }
        }),
        footer: !myRow
          ? '还没有你的成绩，读一遍就能上榜'
          : myRow.rank === 1
            ? '你的最佳得分' + formatScore(Number(myRow.bestScore)) + '，目前位列第 1'
            : '你的最佳得分' +
              formatScore(Number(myRow.bestScore)) +
              '，位列第' +
              myRow.rank +
              '，提升' +
              formatScore(Math.max(0, Number(above?.bestScore ?? 0) - Number(myRow.bestScore))) +
              '分超越前者',
      })
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || '榜单加载失败' })
    }
  },

  /** 点一行 ⇒ 去那个人的主页（"这个人在这句上读得怎么样"是另一个问题，这里先给主页） */
  onTapRow(e: WechatMiniprogram.TouchEvent) {
    const u = Number(e.currentTarget.dataset.u)
    if (!u) return
    void go(ROUTES.profileHome.url + '?u=' + u)
  },
})
