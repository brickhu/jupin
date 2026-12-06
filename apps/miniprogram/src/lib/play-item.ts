/**
 * ⭐⭐ **一句的完整数据**（用户 2026-12-06 定的形态）。
 *
 * 一句要的东西是**五份**，以前散在四个地方各拉各的：
 *
 * | # | 数据 | 接口 | 关键性 |
 * |---|---|---|---|
 * | 1 | 句子详情（词表 / IPA / 时间戳） | `GET /api/article/{id}` | **关键**（没有它没词可显示） |
 * | 2 | 标准音（本地文件） | downloadFile | **关键**（没有它没声音） |
 * | 3 | 我的参与记录 | `GET /api/user/participation/{id}` | 次要（底部按钮，晚到没关系） |
 * | 4 | 参与人数 | `GET /api/stats/participation?ids=` | 次要（「N 人朗读」） |
 * | 5 | 收藏人数 | `GET /api/stats/favorite-count?ids=` | 次要 |
 *
 * ## 失败口径（用户 2026-12-06 定）
 *
 * **关键数据（1/2）失败 ⇒ 抛 `PlayItemError`**，由页面统一处理：
 * toast「句子加载失败」并**自动滑到下一句**。
 * 次要数据（3/4/5）失败**绝不抛** —— 它们只是按钮和一行小字，
 * 拿不到就保持"未知"，不能因为它把一句能读能听的句子判死刑。
 *
 * ## 缓存
 *
 * · 详情 / 统计：内存 store 优先（会话级）；
 * · 音频：本地临时文件（`ensureLocalAudio` 自带 inflight 去重 + LRU）；
 * · 参与记录：内存 store（**不落盘**：它是"我的"数据，跨账号会串）。
 *
 * ⚠️ `preload: true` 只做 1/2（详情 + 音频），**不等** 3/4/5 ——
 *    预取是为了"下一句就绪"，不该把按钮/人数也搬进预取链路。
 */
import type { ArticleDetail } from '@jushuo/shared'

import { ensureLocalAudio, hasLocalAudio } from './audio/standard'
import { fetchArticleContent } from './content'
import { ensureParticipation } from './participation'
import { ensureStats } from './stats'
import type { StatsFetchResult as StarsResult } from './stats'

/** 关键数据缺失（页面据此 toast + 跳过这一句） */
export class PlayItemError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PlayItemError'
  }
}

export interface PlayItemInfo {
  detail: ArticleDetail
  /** 本地可播文件路径；`withAudio: false` 时为 null */
  audioSrc: string | null
  /** 参与记录（已写进 store；这里只是"等到了没有"） */
  participationReady: boolean
  /** 参与人数 / 收藏人数（已写进 store；null 仍表示"不知道"） */
  statsReady: boolean
}

export interface LoadPlayItemOptions {
  /** 预取模式：只做详情 + 音频，不拉参与/统计 */
  preload?: boolean
  /** 要不要下载音频（默认 true；预取时也是 true） */
  withAudio?: boolean
}

/**
 * 加载一句的完整数据（关键部分）。**关键数据失败会抛 `PlayItemError`**。
 */
export async function loadPlayItemInfo(
  articleId: string,
  opts: LoadPlayItemOptions = {},
): Promise<PlayItemInfo> {
  const id = String(articleId ?? '').trim()
  if (!id) throw new PlayItemError('这一句没有 id')

  /** ① 详情（关键）：store 命中就零请求 */
  let detail: ArticleDetail
  try {
    detail = await fetchArticleContent(id)
  } catch (err) {
    throw new PlayItemError((err as Error)?.message || '句子详情取不到')
  }

  /** ② 音频（关键）：已缓存就立刻返回，不再下载 */
  let audioSrc: string | null = null
  if (opts.withAudio !== false) {
    const full = detail.audio?.full
    if (!full) {
      /**
       * ⚠️ 这条**不算失败**：有些句子就是没有标准音（内容没生成）。
       *    此时"能读不能听"，页面照常展示，只是播放会进 error 状态给重试条。
       */
      audioSrc = null
    } else {
      try {
        audioSrc = await ensureLocalAudio(full, detail.audio!.kind)
      } catch (err) {
        throw new PlayItemError((err as Error)?.message || '标准音取不到')
      }
      if (!audioSrc) throw new PlayItemError('标准音取不到')
    }
  }

  /**
   * ③④⑤ 参与记录 / 参与人数 / 收藏人数。
   *
   * ⚠️⚠️ 用户 2026-12-06 选了 **B（五份数据齐了才展示）** ⇒ 这里要 **await**。
   *    但不能无限等：这三个都是"次要数据"，接口挂了也不该让句子永远不出现
   *    ⇒ **最多等 1.2s**，超时就当"还不知道"（界面画骨架，晚点自己会补上）。
   * ⚠️ 失败一律吞掉：不抛 —— 只有详情和音频才是"关键数据"（失败要跳过这一句）。
   * ⚠️ 预取（`preload: true`）也拉这三份：B 口径下"下一句就绪"包含按钮和人数。
   */
  let participationReady = false
  let statsReady = false
  const secondary = (async (): Promise<void> => {
    const [pOk, st] = await Promise.all([
      ensureParticipation([id]).then(
        () => true,
        () => false,
      ),
      ensureStats([id]).then(
        (r) => r,
        () => ({ participation: false, favorite: false }) as StarsResult,
      ),
    ])
    participationReady = pOk
    statsReady = st.participation === true
  })()
  await Promise.race([
    secondary,
    new Promise<void>((resolve) => setTimeout(resolve, 1200)),
  ])

  return { detail, audioSrc, participationReady, statsReady }
}

/** 这一句的音频是否已在本地（不发请求的同步判断） */
export function isAudioReady(detail: ArticleDetail | null | undefined): boolean {
  const full = detail?.audio?.full
  if (!full) return false
  return hasLocalAudio(full, detail!.audio!.kind)
}
