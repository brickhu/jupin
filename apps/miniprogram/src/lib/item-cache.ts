/**
 * ⭐⭐ **一句的数据缓存（落盘，跨启动）**（用户 2026-12-06 定）。
 *
 * 为什么要它：一句 = 5 份数据，而它们的**变化频率完全不同** ——
 * 分开取就会"接口又多又散、界面元素一个个跳出来"。现在统一走
 * `loadPlayItemInfo`，**每份先查本地，缺了才拉远程**。
 *
 * | 数据 | 可变性 | 缓存策略 |
 * |---|---|---|
 * | 句子 meta（正文/词表/时间戳） | **永不变**（id = 内容 hash） | 落盘，30 天 |
 * | 参与人数 / 收藏人数 | 慢变（分钟级） | 落盘，10 分钟 |
 * | 我的参与记录 | 只在**我提交/确认**时变 | 落盘 1 小时 + **写入时失效** |
 *
 * ⚠️⚠️ 参与记录最容易错：不落盘 ⇒ 每次打开都要问一遍（慢且抖）；
 *    落盘但**不失效** ⇒ 我提交完了回到首页还显示"未参与"（更糟）。
 *    ⇒ 这里的规矩是：**任何改变参与状态的 POST 成功后，立刻 `invalidateParticipation(id)`**。
 *
 * ⚠️ 每个表都有条数上限（按写入时间淘汰）：这是本机存储，不能无限长。
 */
import type { ArticleDetail, ArticleStats, ParticipationRecord } from '@jushuo/shared'

import * as me from './store'

/**
 * ⚠️ v2 → **v3**（用户 2026-12-07：分享标题没变成挑战宣言）。
 *    v2 里存的是"服务端还没下发 `challenge` 时"抓的详情 —— 老条目没有这个字段，
 *    TTL 30 天 ⇒ 分享标题一直回退成正文。
 *    详情形状变了（新增 `challenge` / `advice`）⇒ 升版本让老缓存失效。
 */
const META_KEY = 'jushuo.item.meta.v3'
const STATS_KEY = 'jushuo.item.stats.v1'
const PART_KEY = 'jushuo.item.part.v1'

const META_MAX = 60
const STATS_MAX = 200
const PART_MAX = 200

/**
 * ⚠️⚠️ **版本号必须跟着"meta 的形状"走**（用户 2026-12-06：回刷时逐词不跟随）。
 *
 * v1 写进本机的详情是**服务端还没下发 `audio.timing` 时**抓的 —— 那些条目里
 * `timing` 是 null，而 TTL 有 30 天 ⇒ 回刷到老句子时组件永远拿不到逐词时间戳，
 * 只能走等分估算，看起来就是"词块不动"。
 * ⇒ 形状变了就换 KEY（v1 → v2），老条目自然被忽略、重新拉一次。
 */
const META_TTL = 30 * 24 * 60 * 60 * 1000
const STATS_TTL = 10 * 60 * 1000
const PART_TTL = 60 * 60 * 1000

/**
 * 统计缓存：**直接存 store 需要的那两份结构**（参与统计 + 收藏数）。
 * ⚠️ 存成自己的中间形状会让"命中之后还要拼一次"，不如直接存能回灌 store 的。
 */
export interface CachedStats {
  ps: ArticleStats
  fav: number
  at: number
}

function readMap<T>(key: string): Record<string, T> {
  try {
    const raw = wx.getStorageSync(key) as Record<string, T> | string | undefined
    if (!raw) return {}
    return typeof raw === 'string' ? (JSON.parse(raw) as Record<string, T>) : raw
  } catch {
    return {}
  }
}

function writeMap<T>(key: string, map: Record<string, T>, max: number): void {
  try {
    const keys = Object.keys(map)
    if (keys.length > max) {
      /** 按写入时间淘汰最老的（值里都带 at） */
      const sorted = keys.sort((a, b) => {
        const ta = Number((map[a] as { at?: number })?.at ?? 0)
        const tb = Number((map[b] as { at?: number })?.at ?? 0)
        return ta - tb
      })
      for (const k of sorted.slice(0, keys.length - max)) delete map[k]
    }
    wx.setStorageSync(key, map)
  } catch {
    /* 存不下不影响使用 */
  }
}

/* ── 句子 meta ─────────────────────────────────────────────── */

export function readMeta(articleId: string): ArticleDetail | null {
  const map = readMap<{ d: ArticleDetail; at: number }>(META_KEY)
  const hit = map[articleId]
  if (!hit || !hit.d) return null
  if (Date.now() - Number(hit.at ?? 0) > META_TTL) {
    delete map[articleId]
    writeMap(META_KEY, map, META_MAX)
    return null
  }
  return hit.d
}

export function writeMeta(detail: ArticleDetail): void {
  if (!detail?.id) return
  const map = readMap<{ d: ArticleDetail; at: number }>(META_KEY)
  map[detail.id] = { d: detail, at: Date.now() }
  writeMap(META_KEY, map, META_MAX)
}

/* ── 统计（人数 / 收藏） ────────────────────────────────────── */

export function readStats(articleId: string): CachedStats | null {
  const map = readMap<CachedStats>(STATS_KEY)
  const hit = map[articleId]
  if (!hit) return null
  if (Date.now() - Number(hit.at ?? 0) > STATS_TTL) {
    delete map[articleId]
    writeMap(STATS_KEY, map, STATS_MAX)
    return null
  }
  return hit
}

export function writeStats(articleId: string, ps: ArticleStats, fav: number): void {
  const map = readMap<CachedStats>(STATS_KEY)
  map[articleId] = { ps: { ...ps, articleId }, fav, at: Date.now() }
  writeMap(STATS_KEY, map, STATS_MAX)
}

/* ── 我的参与记录 ──────────────────────────────────────────── */

/**
 * ⭐⭐ **参与记录的 key 必须带 uid**（用户 2026-12-06 指出）。
 *
 * 这份数据回答的是「**我**在这一句上做过什么」——它是**账号相关**的。
 * 只用 articleId 当 key 就是错的：**换账号登录时，上一个账号的战绩会原样显示给下一个人**
 * （落盘缓存跨启动存活，清身份也不保证每个入口都清到）。
 * ⇒ key = `${uid}:${articleId}`，不同账号天然不共享。
 *
 * ⚠️ 没有 uid（未加入 / 身份还没解析出来）时：**不读也不写** ——
 *    那正是"不知道我是谁"的时刻，此时落任何结论都会串给别人。
 */
function partKey(articleId: string): string | null {
  const uid = me.getState().userInfo?.id
  if (!uid) return null
  return String(uid) + ':' + articleId
}

export function readParticipation(articleId: string): ParticipationRecord | null | undefined {
  const key = partKey(articleId)
  if (!key) return undefined
  const map = readMap<{ r: ParticipationRecord | null; at: number }>(PART_KEY)
  const hit = map[key]
  if (!hit) return undefined
  if (Date.now() - Number(hit.at ?? 0) > PART_TTL) {
    delete map[key]
    writeMap(PART_KEY, map, PART_MAX)
    return undefined
  }
  return hit.r
}

export function writeParticipation(articleId: string, record: ParticipationRecord | null): void {
  const key = partKey(articleId)
  if (!key) return
  const map = readMap<{ r: ParticipationRecord | null; at: number }>(PART_KEY)
  map[key] = { r: record, at: Date.now() }
  writeMap(PART_KEY, map, PART_MAX)
}

/**
 * ⭐⭐ **参与状态失效**（唯一入口）—— 任何改变"我对这一句做了什么"的 POST
 * 成功后都必须调它：提交、确认、放弃。
 *
 * ⚠️ 只删缓存不够：`store` 里那份也要标成"未知"，否则界面还画着旧结论。
 */
export function invalidateParticipation(articleId: string): void {
  const key = partKey(articleId)
  if (!key) return
  const map = readMap<{ r: ParticipationRecord | null; at: number }>(PART_KEY)
  if (map[key] !== undefined) {
    delete map[key]
    writeMap(PART_KEY, map, PART_MAX)
  }
}

/**
 * ⭐ **清掉参与缓存里的全部条目**（身份变化时调：注销 / 换账号 / 服务端说没我这行）。
 * ⚠️ 键里虽然已经带 uid（不会串号），但旧账号的条目留着只是垃圾，且会占满上限。
 */
export function clearParticipationCache(): void {
  try {
    wx.removeStorageSync(PART_KEY)
  } catch {
    /* ignore */
  }
}
