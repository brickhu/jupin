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
import { ensureLocalCover } from './cover-cache'
import { fetchArticleContent } from './content'
import { ensureParticipation } from './participation'
import { ensureStats } from './stats'
import * as me from './store'
import { readMeta, readParticipation, readStats, writeMeta, writeParticipation, writeStats } from './item-cache'
import { COPY } from '../copy/zh-CN'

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
  /** ⭐ 已下载到本地的封面路径；没有封面 / 下载失败 = '' */
  coverSrc: string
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
  if (!id) throw new PlayItemError(COPY.messages.lib.playItem.loadPlayItemInfo)

  /**
   * ① 详情（关键）：**内存 → 落盘 → 网络**，逐层查。
   * ⚠️ 句子 meta **永不变**（id = 内容 hash）⇒ 落盘 30 天，命中就一个请求都不发。
   *    这是"接口干净"的关键：用户刷回看过的句子时，meta 不该再拉一次。
   */
  let detail: ArticleDetail
  try {
    const fromDisk = readMeta(id)
    detail = fromDisk ?? (await fetchArticleContent(id))
    if (!fromDisk) writeMeta(detail)
    else if (!me.getArticleDetail(id)) me.applyArticleDetail(detail)
  } catch (err) {
    throw new PlayItemError((err as Error)?.message || COPY.messages.lib.playItem.loadPlayItemInfo2)
  }

  /**
   * ⭐ 封面（句子信息的一部分）：与音频并行下载，**返回前必须等到位**。
   *    ⚠️ 失败不算关键数据：返回空串，界面退回纯背景色。
   */
  const coverTask = ensureLocalCover(detail.cover)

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
        throw new PlayItemError((err as Error)?.message || COPY.messages.common.standardAudioUnavailable)
      }
      if (!audioSrc) throw new PlayItemError(COPY.messages.common.standardAudioUnavailable)
    }
  }

  const coverSrc = await coverTask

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

  /** ②' 我的参与记录：内存已有结论就不问；否则看落盘（1 小时内）；再没有才请求 */
  if (me.participationOf(id).loaded) {
    participationReady = true
  } else {
    const disk = readParticipation(id)
    if (disk !== undefined) {
      me.applyParticipations([{ articleId: id, record: disk }])
      participationReady = true
    } else {
      try {
        await ensureParticipation([id])
        participationReady = me.participationOf(id).loaded
        if (participationReady) writeParticipation(id, me.participationOf(id).record)
      } catch {
        participationReady = false
      }
    }
  }

  /** ③④ 参与人数 / 收藏人数：内存 → 落盘（10 分钟）→ 批量接口 */
  const statMem = me.getArticleStats(id)
  const favMem = me.getFavoriteCount(id)
  if (statMem !== null && favMem !== null) {
    statsReady = true
  } else {
    const disk = readStats(id)
    if (disk) {
      /** 命中落盘：直接回灌 store（界面立刻就有数字，零请求） */
      if (statMem === null) me.applyArticleStats([disk.ps])
      if (favMem === null) me.applyFavoriteCounts([{ articleId: id, favoriteCount: disk.fav }])
      statsReady = true
    } else {
      try {
        await ensureStats([id], { withFolloweeNames: true })
        const ps = me.getArticleStats(id)
        const fav = me.getFavoriteCount(id)
        statsReady = ps !== null && fav !== null
        if (ps !== null && fav !== null) writeStats(id, ps, fav)
      } catch {
        statsReady = false
      }
    }
  }

  return { detail, audioSrc, coverSrc, participationReady, statsReady }
}

/** 这一句的音频是否已在本地（不发请求的同步判断） */
export function isAudioReady(detail: ArticleDetail | null | undefined): boolean {
  const full = detail?.audio?.full
  if (!full) return false
  return hasLocalAudio(full, detail!.audio!.kind)
}
