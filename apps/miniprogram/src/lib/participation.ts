import type { ParticipationRecord } from '@jushuo/shared'

import { fetchParticipation } from './api/client'
import { isUnregistered } from './auth'
import * as me from './store'
import type { SessionState } from './store'
import { invalidatePersistedParticipation } from './item-cache'

/**
 * ⭐⭐ 「一句的参与状态」的**唯一取数入口** —— `GET /api/user/participation/{articleId}`。
 *
 * 用户 2026-09 定的口径（**所有**句子列表与详情都走这条）：
 *    句子数据（列表 / 详情）加载出来之后，再用这个接口逐句拉"我在这一句上的参与信息"，
 *    拉到就写进**全局 store**（见 store 的 applyParticipations）——
 *    页面只读 store，不自己存一份（两份必然对不上）。
 *    今日卡、最新上线列表、竞技场详情、参与场次等**需要展示或读取战绩**的地方走这一条；
 *    收藏页卡片不展示战绩，因此不逐条预取（回首页看某句时再按需拉）。
 *
 * ⚠️⚠️ 三种结局必须分清（见 store 的 MeState.participation）：
 *    · 拉到记录 / 服务端明确说没参与 → 写进 store（后者写 null = 结论）
 *    · 未加入句拼（403 NOT_REGISTERED）→ 那一句必然是"没参与过"，写 null
 *    · 问不到（超时 / 断网）→ **什么都不写**（键保持不存在 = 未知）
 *      ⇒ 把"没问到"写成 null，界面就会肯定地告诉用户"你还没参与过" —— 而那是错的。
 *
 * ⚠️ 两条去重：**已拉过的不再问**（`participationOf().loaded`）、
 *    **正在拉的同句调用共享同一个 Promise 并等它完成**（`inflight`）。
 *    ⚠️ 后者不能"看见 in-flight 就直接 return"：首页预取和真正滑到这一屏的
  *       loadPlayItemInfo 会同时问，直接 return 会让后者把"还不知道"当成
  *       participationReady=false，底部永久显示「跟读金句，说出腔调」。
 * ⚠️ 一屏最多同时打 `CONCURRENCY` 个：首页一次要问七八句，不设上限就是一次并发风暴。
 */

/** 同时进行的请求数上限 */
const CONCURRENCY = 4

/** 正在拉的句子 id → 这次请求的 Promise（同 id 的调用都 await 它，而不是直接返回） */
const inflight = new Map<string, Promise<void>>()
/** 单句正在运行的请求标记；被权威刷新替换的旧回包不能覆盖新结果。 */
const requestTokens = new Map<string, object>()

/**
 * ⭐ 「我参没参与这一句」是否已经有结论。
 *
 * ⚠️ 未加入句拼（session ready 且没有 userInfo）的账号在库里没有行，
 *    任何一句都不可能有参与记录 —— 不必等逐句参与接口，直接视为有结论（未参与）。
 *    身份还是 pending / unknown 时不能猜（否则断网会把老用户画成未参与）。
 */
export function participationReadyOf(input: {
  loaded: boolean
  session: SessionState
  accountJoined: boolean
}): boolean {
  return input.loaded || (input.session === 'ready' && !input.accountJoined)
}

/**
 * ⭐⭐ **批量取数**（列表用）：把这批句子的参与状态拉齐并写进 store。
 * ⚠️ 幂等、可反复调（每次 store 广播都可以调一次，见首页的 fillParticipation）：
 *    已拉过 / 正在拉 / 空 id 都会被过滤掉。
 */
export async function ensureParticipation(
  articleIds: string[],
  opts: { force?: boolean } = {},
): Promise<void> {
  const wanted = unique(articleIds)
  /** 已经在飞的请求：本次调用必须等它结束（不能直接 return 让调用方以为"已问完"） */
  const waits: Promise<void>[] = []
  const ids: string[] = []
  for (const id of wanted) {
    if (opts.force !== true && me.participationOf(id).loaded) continue
    const running = inflight.get(id)
    if (running && opts.force !== true) {
      waits.push(running)
      continue
    }
    if (running) inflight.delete(id)
    ids.push(id)
  }

  if (ids.length > 0) {
    const state = me.getState()
    /**
     * ⚠️ 本机已知「还没加入句拼」（服务端答复过）⇒ 这些句子必然是"没参与过"，
     *    **一个请求都不发**（接口会回 403 —— 一次注定被拒的请求只会刷日志），
     *    批量落 null（一次 commit，见 applyParticipations）。
     */
    if (!state.userInfo) {
      if (state.session === 'ready') {
        me.applyParticipations(ids.map((articleId) => ({ articleId, record: null })))
      }
      // session 为 'pending'/'unknown'：保持未知 —— 别把"还不知道"写成"没参与"
    } else {
      const tokens = new Map(ids.map((id) => [id, {} as object]))
      ids.forEach((id) => requestTokens.set(id, tokens.get(id)!))
      let run!: Promise<void>
      run = (async (): Promise<void> => {
        /** 拿到的结论（记录或 null）—— "没问到"的**不进这个数组** */
        const results: { articleId: string; record: ParticipationRecord | null }[] = []
        try {
          const queue = [...ids]
          const worker = async (): Promise<void> => {
            for (;;) {
              const id = queue.shift()
              if (id === undefined) return
              const record = await fetchOne(id)
              if (record !== undefined && requestTokens.get(id) === tokens.get(id)) {
                results.push({ articleId: id, record })
              }
            }
          }
          await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker))
          // ⚠️ 一次 commit 写完整批：一屏 7 张卡不该触发 7 次重画
          if (results.length > 0) me.applyParticipations(results)
        } finally {
          ids.forEach((id) => {
            if (inflight.get(id) === run) inflight.delete(id)
            if (requestTokens.get(id) === tokens.get(id)) requestTokens.delete(id)
          })
        }
      })()
      ids.forEach((id) => inflight.set(id, run))
      waits.push(run)
    }
  }

  if (waits.length > 0) await Promise.all(waits)
}

/**
 * 单句版 —— 详情页（竞技场）用。
 * ⚠️ 它只是批量版的薄封装：同一套三态规则、同一个 inflight 去重。
 */
export function loadParticipation(articleId: string): Promise<void> {
  return ensureParticipation([articleId])
}

/**
 * ⭐⭐ **强制重拉一句**（忽略"已拉过"）—— 用在**战绩刚刚变过**的地方。
 *
 * ⚠️⚠️ 为什么必须有它：`ensureParticipation` 的判据是"**已拉过的不再问**"，
 *    而"用户确认了一把"之后，服务端那一行**变了**，端侧却因为"已经拉过"**一声不吭**
 *    ⇒ `bestScore` 停在旧值（没有战绩时就是 -1）⇒ **卡片永远切不到 `retry`**
 *      （`try → retry` 这一步就是靠 `bestScore !== null` 判的）。
 *
 * ⚠️ "已拉过"这个去重本身是对的（列表一屏七八句，每次广播都重问就是并发风暴）；
 *    错的是**把"确认"也当成一次普通广播** —— 那是一次**已知的变更**，必须重拉。
 * ⚠️ 仍然复用同一个 `inflight` 去重：连续确认两次不会打两个请求。
 */
export function refreshParticipation(articleId: string): Promise<void> {
  return ensureParticipation([articleId], { force: true })
}

/** 权威刷新：清掉已加载的旧结论及其磁盘副本，再向服务端取当前状态。 */
export async function refreshParticipationAuthoritative(articleId: string): Promise<void> {
  if (me.participationOf(articleId).loaded) {
    me.invalidateParticipation(articleId)
    invalidatePersistedParticipation(articleId)
  }
  await ensureParticipation([articleId], { force: true })
}

/**
 * 拉一句。
 * @returns 记录 / **null（明确没参与）** / **undefined（没问到 —— 绝不写进 store）**
 */
async function fetchOne(articleId: string): Promise<ParticipationRecord | null | undefined> {
  try {
    return await fetchParticipation(articleId)
  } catch (err) {
    // 账号在服务端已经没了（清库等）⇒ 等同于"这一句我没参与过"
    if (isUnregistered(err)) return null
    console.warn('[participation] 拉取失败（保持未知，下次再试）：' + (err as Error).message)
    return undefined
  }
}

/** 去重 + 丢掉空串（hash 缺省、参数没传时会走到这里） */
function unique(ids: string[]): string[] {
  return [...new Set(ids.filter((id) => !!id))]
}
