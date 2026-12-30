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
 * | 我的参与记录 | 只在**我提交/确认**时变 | 落盘 1 小时 + **提交/确认成功时同步失效** |
 *
 * ⚠️⚠️ 参与记录最容易错：不落盘 ⇒ 每次打开都要问一遍（慢且抖）；
 *    落盘但**不失效** ⇒ 我提交完了回到首页还显示"未参与"（更糟）。
 *    ⇒ 这里的规矩是：**任何改变参与状态的 POST 成功后，立刻清 store 与磁盘缓存**。
 *
 * ⚠️ 每个表都有条数上限（按写入时间淘汰）：这是本机存储，不能无限长。
 * ⚠️ 读写走模块级内存镜像；写入只标脏，300ms 合并落盘一次，app 切后台时立即刷盘。
 */
import type { ArticleDetail, ArticleStats, ParticipationRecord } from '@jushuo/shared'

import * as me from './store'

/**
 * ⚠️ **每次"详情里该有的字段"变了就升一版**（形状变了不升 = 老条目 30 天不消失）：
 *    · v1 → v2：服务端开始下发 `audio.timing`（逐词高亮）；
 *    · v2 → v3：新增 `challenge` / `advice`（分享标题）；
 *    · v3 → v4：老条目里 `timing` 是 `null`（管理台新增的句子从来没算过包络）——
 *      2026-12-08 服务端开始补 `levels`，不升版本的话回刷到老句子仍然是"光在呼吸"；
 *    · v4 → v5：v4 抓的是「只有 levels、没有 items」的那一版 —— 随后这些句子补上了
 *      逐词时间戳（B134），但缓存里仍是一份 `items: []`，不升版本要等 30 天才看到高亮；
 *    · v5 → v6：B136 起详情里 `difficulty` 从数字变成标签（A1..C2）、`advice` 换成
 *      `tips`、新增 `lang` —— 老条目里仍是不认识的数字难度与旧字段（页面上就是
 *      难度空白、学习建议不显示），不升版本要等 30 天。
 */
/**
 *    · v6 → v7：B154 起详情多下发 `cover`（句子背景图）；v6 缓存没有这个字段，
 *      不换 key 的话老用户永远看不到已补好的封面。
 */
/**
 *    · v7 → v8：存量封面是后补的；v7 缓存里 `cover` 还是 null，不换 key 会一直没背景。
 *    · v8 → v9：封面后续被替换 / 重新生成过；v8 可能缓存旧封面，与战绩卡新图不一致。
 *    · v9 → v10：v9 可能写于 Abby 重生成之前 —— 声音是 Abby、timing 还是 Betty/Fish；
 *      旧 timing 拉长到 6.4s，Abby 只有 5.6s，长句会越读越落后。
 *    · v10 → v11：Donna 强制对齐补了原先等分/缺失的 timing。
 *    · v11 → v12：dev 全库按 Donna + 共情 instruction 重建，timing 全部换过。
 */
const META_KEY = 'jushuo.item.meta.v12'
const STATS_KEY = 'jushuo.item.stats.v1'
const PART_KEY = 'jushuo.item.part.v1'

const META_MAX = 60
const STATS_MAX = 200
const PART_MAX = 200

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

type CacheName = 'meta' | 'stats' | 'participation'
type CacheMap = Record<string, unknown>

const CACHE_KEYS: Record<CacheName, string> = {
  meta: META_KEY,
  stats: STATS_KEY,
  participation: PART_KEY,
}
const CACHE_MAX: Record<CacheName, number> = {
  meta: META_MAX,
  stats: STATS_MAX,
  participation: PART_MAX,
}

/**
 * 每张表的模块级内存镜像：启动后第一次用到才读 storage，之后读写都只碰这里。
 * `null` = 尚未加载；`dirty` = 内存比 storage 新，等待合并落盘。
 */
const memory: Record<CacheName, CacheMap | null> = {
  meta: null,
  stats: null,
  participation: null,
}
const dirty = new Set<CacheName>()
let flushTimer: ReturnType<typeof setTimeout> | null = null
const FLUSH_DELAY_MS = 300

function readMap(name: CacheName): CacheMap {
  const cached = memory[name]
  if (cached !== null) return cached
  try {
    const raw = wx.getStorageSync(CACHE_KEYS[name]) as CacheMap | string | undefined
    if (!raw) {
      memory[name] = {}
      return memory[name]!
    }
    const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
    memory[name] = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as CacheMap)
      : {}
  } catch {
    memory[name] = {}
  }
  return memory[name]!
}

function markDirty(name: CacheName): void {
  dirty.add(name)
  if (flushTimer !== null) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    flushItemCache()
  }, FLUSH_DELAY_MS)
}

function pruneMap(name: CacheName, map: CacheMap): void {
  const max = CACHE_MAX[name]
  const keys = Object.keys(map)
  if (keys.length <= max) return
  /** 按写入时间淘汰最老的（值里都带 at） */
  const sorted = keys.sort((a, b) => {
    const ta = Number((map[a] as { at?: number })?.at ?? 0)
    const tb = Number((map[b] as { at?: number })?.at ?? 0)
    return ta - tb
  })
  for (const k of sorted.slice(0, keys.length - max)) delete map[k]
}

/**
 * ⭐ 立即把所有脏表落盘；小程序切后台（app.onHide）时调用。
 * 正常页面里写入只标脏 + 300ms 合并，避免滑一屏多次序列化整张表。
 */
export function flushItemCache(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  for (const name of [...dirty]) {
    const map = memory[name]
    if (map === null) {
      dirty.delete(name)
      continue
    }
    pruneMap(name, map)
    try {
      wx.setStorageSync(CACHE_KEYS[name], map)
    } catch {
      /* 存不下不影响使用 */
    }
    dirty.delete(name)
  }
}

function clearMap(name: CacheName): void {
  memory[name] = {}
  dirty.delete(name)
  try {
    wx.removeStorageSync(CACHE_KEYS[name])
  } catch {
    /* 清不掉不影响使用 */
  }
}

/* ── 句子 meta ─────────────────────────────────────────────── */

export function readMeta(articleId: string): ArticleDetail | null {
  const map = readMap('meta') as Record<string, { d: ArticleDetail; at: number }>
  const hit = map[articleId]
  if (!hit || !hit.d) return null
  if (Date.now() - Number(hit.at ?? 0) > META_TTL) {
    delete map[articleId]
    markDirty('meta')
    return null
  }
  return hit.d
}

/** ⭐ 清空整份句子 meta（新构建 / 音色重生成后由 app 启动时触发） */
export function clearAllMeta(): void {
  clearMap('meta')
}

export function writeMeta(detail: ArticleDetail): void {
  if (!detail?.id) return
  const map = readMap('meta') as Record<string, { d: ArticleDetail; at: number }>
  map[detail.id] = { d: detail, at: Date.now() }
  markDirty('meta')
}

/* ── 统计（人数 / 收藏） ────────────────────────────────────── */

export function readStats(articleId: string): CachedStats | null {
  const map = readMap('stats') as Record<string, CachedStats>
  const hit = map[articleId]
  if (!hit) return null
  if (Date.now() - Number(hit.at ?? 0) > STATS_TTL) {
    delete map[articleId]
    markDirty('stats')
    return null
  }
  return hit
}

export function writeStats(articleId: string, ps: ArticleStats, fav: number): void {
  const map = readMap('stats') as Record<string, CachedStats>
  map[articleId] = { ps: { ...ps, articleId }, fav, at: Date.now() }
  markDirty('stats')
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
  const map = readMap('participation') as Record<string, { r: ParticipationRecord | null; at: number }>
  const hit = map[key]
  if (!hit) return undefined
  if (Date.now() - Number(hit.at ?? 0) > PART_TTL) {
    delete map[key]
    markDirty('participation')
    return undefined
  }
  return hit.r
}

export function writeParticipation(articleId: string, record: ParticipationRecord | null): void {
  const key = partKey(articleId)
  if (!key) return
  const map = readMap('participation') as Record<string, { r: ParticipationRecord | null; at: number }>
  map[key] = { r: record, at: Date.now() }
  markDirty('participation')
}

/**
 * ⭐⭐ **参与状态失效**（唯一入口）—— 任何改变"我对这一句做了什么"的 POST
 * 成功后都必须调它：提交、确认、放弃。
 *
 * store 和磁盘副本必须一起标成"未知"，否则旧结论会阻止下一次服务端读取。
 */
export function invalidateParticipation(articleId: string): void {
  me.invalidateParticipation(articleId)
  invalidatePersistedParticipation(articleId)
}

/** 清掉当前用户在指定句子上的持久参与缓存。 */
export function invalidatePersistedParticipation(articleId: string): void {
  const key = partKey(articleId)
  if (!key) return
  const map = readMap('participation') as Record<string, { r: ParticipationRecord | null; at: number }>
  if (map[key] !== undefined) {
    delete map[key]
    markDirty('participation')
  }
}

/**
 * ⭐ **清掉参与缓存里的全部条目**（身份变化时调：注销 / 换账号 / 服务端说没我这行）。
 * ⚠️ 键里虽然已经带 uid（不会串号），但旧账号的条目留着只是垃圾，且会占满上限。
 */
export function clearParticipationCache(): void {
  clearMap('participation')
}

/** 运行环境切换时清空三张句子缓存表（内存与落盘一起清）。 */
export function clearAllItemCache(): void {
  clearMap('meta')
  clearMap('stats')
  clearMap('participation')
}
