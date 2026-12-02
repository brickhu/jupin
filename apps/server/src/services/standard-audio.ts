import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { and, asc, count, eq, isNotNull, isNull } from 'drizzle-orm'
import { db } from '../db'
import { articles } from '../db/schema'
import { env } from '../env'
import { getStorage } from '../storage'
import { hasContent, readStaticFile, resolveStaticRoot } from './content'
import { mp3DurationMs } from './mp3-duration'

/**
 * ⭐ 标准音进对象存储 —— 内容侧唯一的「写」。
 *
 * ⚠️⚠️ 为什么必须写到对象存储，而不是让服务端从仓库里读文件回吐：
 *
 *   · **云托管通道下没有可用的 URL**。API 走 callContainer 时不拼地址（微信网关代劳），
 *     而 InnerAudioContext 只认 URL —— 服务端自己回吐的音频，客户端根本拿不到地址。
 *   · 对象存储是**云开发自己的存储**，小程序用 wx.cloud.getTempFileURL 就能换取
 *     一个可播的地址，**不需要配 downloadFile 合法域名**。
 *   · 和用户录音走的是同一套设施：一个问题只有一种解法，
 *     以后换 CDN、加防盗链都只动这一处。
 *
 * ⚠️ 盘上（content/audio/）的那一份**仍然要保留** ——
 *    它是源文件，是「重新灌一遍」的依据；对象存储里的只是它的分发副本。
 */

/** 对象存储里的前缀 —— 与 content/ 下的目录结构一一对应 */
const KEY_PREFIX = 'content/audio'

/** 标准音的口音（老句库那条算美音） */
export type AudioAccent = 'us' | 'uk'

/** 这篇文章的标准音在对象存储里的 key */
/**
 * ⭐ **存一条标准音**：写对象存储 → 把 key 记进 `articles.standard_audio`。
 *
 * ⚠️ 收在这里而不是让路由直接写：`standard_audio` 这一列的**唯一写入方是这个服务**
 *    （`domain-write-guard` 会拦别的地方写它，那次拦截是对的）。
 * ⚠️ 顺序：**先存对象、再记列** —— 反过来的话，对象上传失败会留下
 *    "库里有地址、点开没声音"的行（客户端会渲染一个点了没反应的播放钮）。
 * ⚠️ 由 `tools/admin` 在本机生成好 mp3 之后调用（服务端不转码，见路由里的说明）。
 */
export async function storeStandardAudio(
  articleId: string,
  bytes: Uint8Array,
  accent: AudioAccent = 'us',
): Promise<{ audioKey: string }> {
  const key = audioKeyOf(articleId, accent)
  await getStorage().put(key, bytes)
  /**
   * ⭐⭐ **时长在这里量一次、存进库** —— 这一刻我们手里就有字节 ✓
   *    ⚠️ 原来是**每次读的时候**去读文件现算 ✗ —— 那让 `content/` 成了
   *       生产运行时依赖 ✗，而它是个早该没了的遗留目录 ✓（见 0063 迁移的说明）
   *    ⚠️ 量不出来就存 null（不是 0 ✓）—— "不知道"和"零毫秒"是两件事 ✓
   */
  const ms = mp3DurationMs(Buffer.from(bytes))
  await db
    .update(articles)
    .set(
      accent === 'uk'
        ? { standardAudioUk: key, standardAudioMsUk: ms }
        : { standardAudioUs: key, standardAudioMsUs: ms },
    )
    .where(eq(articles.id, articleId))
  return { audioKey: key }
}

/**
 * ⭐⭐ **本机模式下：这个 id 该不该有标准音** —— 纯判断（可注入 root / exists，便于单测）。
 *
 * ⚠️ 判据只有一条：**盘上有没有 `content/audio/<id>.mp3`**。
 *    不查任何清单、不看是谁写的 —— 这正是 2026-09 修的那个缺口：
 *    原来只有"种子清单里的句子"会被挂上，而**管理台新增的句子不在清单里** ⇒
 *    音频文件明明生成好了，`standard_audio` 却永远是 NULL ⇒ 接口不给 audio ⇒
 *    新加的句子在模拟器里"取音频失败 / 没有播放钮"。
 */
export function localStandardAudioKey(
  articleId: string,
  opts: { root?: string | null; exists?: (abs: string) => boolean } = {},
  accent: AudioAccent = 'us',
): string | null {
  const root = opts.root === undefined ? resolveStaticRoot() : opts.root
  if (!root) return null
  const key = audioKeyOf(articleId, accent)
  const hit = (opts.exists ?? existsSync)(resolve(root, key))
  return hit ? key : null
}

/**
 * ⭐⭐ **本机模式下把标准音挂到这一行上**（`standard_audio` 原来为空才写）。
 *
 * @returns 写进去的 key；不需要写（云端 / 盘上没文件 / 已经有值）就是 null
 *
 * ⚠️⚠️ **只在 `STORAGE=local` 时写**：这一列的含义是「音频**分发得出去**」，
 *    不是「盘上有文件」。云端由 `seedStandardAudio` 在**上传成功之后**才写
 *    （提前写 ⇒ 客户端拿到指向空桶的 fileID ⇒「按钮在、点了没声音」，比没有按钮更难查）。
 *
 * ⚠️ 两个调用方（都走这一条判断，别再各写一遍）：
 *    · `db/seed-articles.ts` —— 批量补历史行（灌库时对齐盘上的音频）；
 *    · `routes/admin.ts` 的写入接口 —— **发布那一刻就挂上**，
 *      这样"管理台加句子 → 生成音频 → 发布 → 模拟器立刻能播"，不用记得再跑一次种子。
 */
export async function attachLocalStandardAudio(articleId: string): Promise<string | null> {
  if (env.STORAGE !== 'local') return null
  /**
   * ⭐ 两种口音各自挂（盘上有哪条挂哪条）。
   * ⚠️ 只补空值：绝不覆盖运营/部署已经写过的 key。
   */
  let attached: string | null = null
  for (const accent of ['us', 'uk'] as const) {
    const key = localStandardAudioKey(articleId, {}, accent)
    if (!key) continue
    await db
      .update(articles)
      .set(accent === 'uk' ? { standardAudioUk: key } : { standardAudioUs: key })
      .where(
        and(
          eq(articles.id, articleId),
          isNull(accent === 'uk' ? articles.standardAudioUk : articles.standardAudioUs),
        ),
      )
    attached = attached ?? key
  }
  return attached
}

/**
 * ⭐ 对象存储 key = 盘上相对路径（同一处实现，见 audioRefOf 的注释）。
 *
 * ⚠️ **美音沿用老的 `{id}.mp3`**：老句库那条音频就是美音（迁移 0078 直接改名），
 *    不重命名文件 —— 否则要么全库重跑，要么老内容整片没声音。
 * ⚠️ 英音是 `{id}.uk.mp3`。
 */
export function audioKeyOf(articleId: string, accent: AudioAccent = 'us'): string {
  return accent === 'uk' ? `${KEY_PREFIX}/${articleId}.uk.mp3` : `${KEY_PREFIX}/${articleId}.mp3`
}

/**
 * ⭐ 把 key 变成小程序能用的 **fileID**。
 *
 * ⚠️ 格式是 `cloud://<环境ID>.<桶名>/<路径>` —— 两段都**不能省**：
 *    只有桶名的话，小程序无法判断这是哪个环境的对象。
 *    ⚠️ 环境 ID 拿不到时返回 null（而不是拼一个错的），
 *       让调用方明确地「没有音频」而不是「有个播不出来的地址」。
 */
export function fileIdOf(key: string): string | null {
  if (!env.WX_CLOUD_ENV_ID || !env.COS_BUCKET) return null
  return `cloud://${env.WX_CLOUD_ENV_ID}.${env.COS_BUCKET}/${key}`
}

/**
 * 这篇文章要上传的全部文件 —— **现在只有整句**。
 *
 * ⚠️⚠️ 以前这里还有 `{id}/w{i}.mp3`（逐词切片）：点词播放改走微信 TTS 之后
 *    就不再产那些文件了（对象存储里也不用再传 N 份）。删掉它是**有意的**，
 *    不是漏了 —— 如果哪天又冒出 `w{i}.mp3`，那是某个旧路径没清掉。
 */
function filesOf(articleId: string): string[] {
  return [`${articleId}.mp3`, `${articleId}.uk.mp3`]
}

/**
 * ⭐ 一篇文章的标准音引用 —— 云托管给 fileID，本机给服务端路径。
 *
 * ⚠️ 以 **standard_audio 这一列**为准，不是「环境有没有对象存储」：
 *    列是空的 = 这篇还没灌过（内容流水线没跑），必须返回 null，
 *    让客户端**隐藏播放入口** —— 否则会渲染一个能点、点了 404 的按钮。
 *
 * ⚠️⚠️ 走不走云**只由 STORAGE 决定**，不能看 fileIdOf() 成不成功：
 *    .env.local 里同时写着 WX_CLOUD_ENV_ID / COS_BUCKET（本机也要能直传录音、头像），
 *    所以本机 fileIdOf() 也一定成功。照着它判，本机的标准音就会去云桶里找
 *    `content/audio/<文章 id>.mp3` —— 而文章 id 已经是内容 hash，桶里那条 key
 *    还是旧编号，对不上 ⇒ 客户端报「拿不到标准音」。
 *    本机磁盘上有 content/audio/ 这份文件，走下面的 /media 公开路由即可。
 *    （用户录音那条同源，见 services/recording.ts 的 env.STORAGE === 'local'）
 *
 * ⚠️ 本机那条走 /media/ 下的公开路由，不能是 /api/ 下的鉴权路由：
 *    InnerAudioContext 不带 Authorization 头，挂鉴权路由下必然 401。
 *    见 routes/media.ts 的注释。
 */
export function audioRefOf(
  article: { id: string; standardAudioUs: string | null; standardAudioUk: string | null },
  accent: AudioAccent = 'us',
):
  | { full: string; kind: 'cloud' | 'http' }
  | null {
  const key = accent === 'uk' ? article.standardAudioUk : article.standardAudioUs
  if (!key) return null
  const file = key.slice(key.lastIndexOf('/') + 1)
  const httpRef = { full: `/media/articles/${file}`, kind: 'http' as const }
  if (env.STORAGE === 'local') return httpRef
  const cloud = fileIdOf(key)
  return cloud ? { full: cloud, kind: 'cloud' } : httpRef
}

export interface SeedAudioResult {
  uploaded: number
  skipped: number
  /** 盘上根本没有音频的文章 —— 提示要先去跑生成脚本 */
  missing: string[]
  /**
   * ⭐ 上传失败的文章（连同**真实错误**）。
   *
   * ⚠️⚠️ 加它的原因是一次真实事故：部署后标准音全丢、前端所有播放按钮消失。
   *    旧代码第一行 `storage.put` 一失败就**整趟抛出**，调用方只 catch 打日志，
   *    于是「一个瞬时错误 = 全库没有音频」，而且 CLI/CLS 都看不到容器日志，
   *    只能看到 `fileInBucket: false` —— 连为什么都不知道。
   *    ⇒ 现在单行失败不连坐、错误带回 /health（见 dbState.seedAudioError）。
   */
  failed: { id: string; error: string }[]
}

/** 上传重试次数与退避 —— 启动期的瞬时网络失败不该让整批音频丢掉 */
const PUT_ATTEMPTS = 4
const PUT_BACKOFF_MS = [1_000, 3_000, 8_000]

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * 把错误说清楚 —— Node 的 fetch 失败只给 `TypeError: fetch failed`，
 * 病因在 `err.cause` 里（ENOTFOUND / ECONNREFUSED / 证书 / 超时）。
 * 不把 cause 带出来，/health 上就只剩一句「fetch failed」，等于没信息。
 */
function describeError(err: unknown): string {
  const e = err as Error & { cause?: unknown }
  const cause = e?.cause
  const detail = cause instanceof Error ? cause.message : cause ? String(cause) : ''
  return (e?.message ?? String(err)) + (detail ? ` ← ${detail}` : '')
}

/** 带退避重试的上传 —— 只对 storage.put 重试，不做无差别重试 */
async function putWithRetry(
  storage: { put(key: string, data: Uint8Array): Promise<void> },
  key: string,
  bytes: Uint8Array,
  log: (msg: string) => void,
): Promise<void> {
  let lastErr: unknown
  for (let i = 0; i < PUT_ATTEMPTS; i++) {
    try {
      await storage.put(key, bytes)
      return
    } catch (err) {
      lastErr = err
      if (i < PUT_ATTEMPTS - 1) {
        const wait = PUT_BACKOFF_MS[i] ?? 8_000
        log(`[audio] 上传 ${key} 第 ${i + 1} 次失败，${wait}ms 后重试：${describeError(err)}`)
        await sleep(wait)
      }
    }
  }
  throw lastErr
}

/**
 * 幂等地把 content/audio/** 灌进对象存储。
 *
 * ⚠️ 幂等靠**探测整句音频是否存在**，而不是逐个文件探：
 *    一句话的音和它的逐词音是一起生成的，只要整句在，逐词就在。
 *    省掉的是每次冷启动几十次 head 请求。
 *
 * ⚠️ 刻意**不做全量校验**：内容换了要重新灌，那是内容发布流程该管的事，
 *    不是每次启动都跑一遍的巡检。要强制重灌就先把对象删掉。
 */
export async function seedStandardAudio(
  log: (msg: string) => void = console.log,
): Promise<SeedAudioResult> {
  const out: SeedAudioResult = { uploaded: 0, skipped: 0, missing: [], failed: [] }
  const root = resolveStaticRoot()
  if (!root) {
    log('[audio] 找不到静态资源根目录，跳过标准音灌入')
    return out
  }

  const rows = await db.select().from(articles)
  const storage = getStorage()

  for (const row of rows) {
    /**
     * ⚠️ 只要**这一行有正文**就够（灌标准音与词表无关，只看这个 id 该不该有音频）——
     *    但要确认它在，否则会灌一个孤儿音频。
     * ⚠️ 2026-09：判据从"仓库里有没有那个 json 文件"改成"库里这一行有没有正文"
     *    （正文已经搬进 `articles.content`，见 services/content.ts）。
     */
    if (!hasContent(row)) continue

    const localFull = resolve(root, KEY_PREFIX, `${row.id}.mp3`)
    if (!existsSync(localFull)) {
      // ⚠️ 盘上没有 = 还没跑生成脚本。这不该让服务起不来，但必须留下痕迹
      out.missing.push(row.id)
      continue
    }

    /**
     * ⚠️⚠️ 单行失败**不能连坐** —— 旧代码第一行失败就整趟抛出，
     *    结果是「一个瞬时错误 ⇒ 全库 audio 为 null ⇒ 前端一个播放入口都不渲染」。
     *    现在这一行失败只记进 out.failed，后面照灌。
     */
    try {
      if (await storage.exists(audioKeyOf(row.id))) {
        out.skipped++
      } else {
        for (const rel of filesOf(row.id)) {
          const bytes = await readStaticFile(`${KEY_PREFIX}/${rel}`)
          if (!bytes) continue
          await putWithRetry(storage, `${KEY_PREFIX}/${rel}`, bytes, log)
          out.uploaded++
        }
        log(`[audio] 已灌入 #${row.id}（${filesOf(row.id).length} 个文件）`)
      }

      // ⭐ 把 key 记进库 —— /api/articles/:id/content 要靠它拼 fileID
      if (row.standardAudioUs !== audioKeyOf(row.id)) {
        await db.update(articles).set({ standardAudioUs: audioKeyOf(row.id) }).where(eq(articles.id, row.id))
      }
    } catch (err) {
      const msg = describeError(err)
      out.failed.push({ id: row.id, error: msg })
      log(`[audio] ⚠️ #${row.id} 灌入失败（其余继续）：${msg}`)
    }
  }

  if (out.missing.length > 0) {
    log(`[audio] ⚠️ 这些文章盘上没有标准音，请先跑 pnpm content:audio：#${out.missing.join(', ')}`)
  }
  if (out.failed.length > 0) {
    log(`[audio] ⚠️ ${out.failed.length} 篇标准音灌入失败（真实错误见 /health 的 seedAudioError）`)
  }
  return out
}

/**
 * 深度自检：标准音这条链路**到底通没通**。
 *
 * ⭐ 为什么值得单独查：这条链路跨三层，任何一层断了客户端表现都一样 ——
 *    「朗读页没有喇叭 / 点了没声音」，而从那个现象倒推是哪一层几乎不可能：
 *      ① 库里的 standard_audio 有没有值   （没值 → 接口直接不给 audio，按钮都不渲染）
 *      ② 对象存储里那个文件在不在        （不在 → 客户端拿到 fileID 也播不出来）
 *      ③ 客户端最终会拿到什么样的引用    （cloud fileID / http 路径 / 什么都没有）
 *    这里把三层一次列清楚。
 */
export async function probeStandardAudio(sample = 3): Promise<Record<string, unknown>> {
  const rows = await db.select().from(articles).orderBy(asc(articles.id)).limit(sample)
  const storage = getStorage()
  const items: Record<string, unknown>[] = []

  for (const row of rows) {
    const key = audioKeyOf(row.id)
    let exists: boolean | string = false
    try {
      exists = await storage.exists(key)
    } catch (err) {
      exists = '探测失败: ' + (err as Error).message.slice(0, 120)
    }
    const ref = audioRefOf(row)
    items.push({
      id: row.id,
      dbColumn: row.standardAudioUs ?? '(空 —— 接口不会返回 audio，客户端连按钮都不渲染)',
      fileInBucket: exists,
      clientRef: ref ? ref.kind + (ref.kind === 'cloud' ? '（免域名，走 wx.cloud.downloadFile）' : '') : '(null)',
    })
  }

  const [total] = await db.select({ n: count() }).from(articles)
  const [configured] = await db
    .select({ n: count() })
    .from(articles)
    .where(and(isNotNull(articles.standardAudioUs), isNotNull(articles.standardAudioUk)))

  return {
    articles: Number(total?.n ?? 0),
    standardAudioConfigured: Number(configured?.n ?? 0),
    sample: items,
  }
}

