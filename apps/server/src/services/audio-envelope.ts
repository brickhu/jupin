/**
 * ⭐ **标准音的响度包络** —— 服务端唯一一处「音频 → levels」。
 *
 * ## 什么时候算
 *   · **收到标准音的那一刻**（`POST /api/admin/articles/{id}/audio`）——
 *     音频进了系统就带着包络，谁传（管理台批量 / 单句重生成 / 将来别的入口）都覆盖到；
 *   · **显式重算**（`POST /api/admin/articles/{id}/envelope`）—— 回填历史句子用。
 *
 * ⚠️ 不在播放时现算：每个请求解码一遍 mp3 太贵，而且客户端拿不到结果之外的缓存。
 *
 * ## 口径
 * ⚠️ 包络只跟**会被播放的那条**音频走：**美音优先，没有美音才是英音**
 *    （与 `standardAudioOf` / `audioRefOf` 一致 —— 端侧拿到的是同一条）。
 *    传英音时不重算（美音已经在播），否则两条口音会互相覆盖同一列。
 *
 * ⚠️ 解码走 ffmpeg（`services/audio.ts` 的 `decodeToPcm16k`，与提交评测同一条），
 *    包络计算是 shared 的纯函数（`envelopeOfPcm16`）。
 */
import { ENVELOPE_FRAME_MS, envelopeOfPcm16, type Envelope } from '@jushuo/shared'
import { eq } from 'drizzle-orm'

import { db } from '../db'
import { articles } from '../db/schema'
import { decodeToPcm16k } from './audio'
import { saveArticleEnvelope } from './article-timing'
import { readStandardAudioBytes } from './standard-audio-meta'
import type { AudioAccent } from './standard-audio'

/** mp3（或任何 ffmpeg 认的容器）→ 包络；解不出东西就是 null */
export async function envelopeOfAudio(bytes: Uint8Array): Promise<Envelope | null> {
  const pcm = await decodeToPcm16k(bytes)
  const env = envelopeOfPcm16(pcm, ENVELOPE_FRAME_MS)
  return env.levels.length > 0 ? env : null
}

/** 这一句**会被播放的**是哪种口音（美音优先）；一个音频都没有就是 null */
export async function audioAccentOf(articleId: string): Promise<AudioAccent | null> {
  const [row] = await db
    .select({ us: articles.standardAudioUs, uk: articles.standardAudioUk })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)
  if (!row) return null
  if (row.us) return 'us'
  return row.uk ? 'uk' : null
}

/**
 * 算这一句的包络并写进 `articles.timing`（保留逐词时间戳）。
 *
 * @param bytes 刚收到的音频字节（收音频那条路直接传，省一次读回）；
 *              不传就从"盘上 / 对象存储"读现在这一份（回填那条路）。
 * @returns 写进去的格数；**这条口音不是会被播放的那条**时返回 0（跳过）
 *
 * ⚠️ 解码失败会**抛出** —— 调用方决定是"上传照常成功 + 记日志"还是"整个操作失败"。
 */
export async function writeEnvelopeFromAudio(
  articleId: string,
  accent: AudioAccent,
  bytes?: Uint8Array,
): Promise<number> {
  const played = await audioAccentOf(articleId)
  if (played !== accent) return 0
  const data = bytes ?? (await readStandardAudioBytes(articleId, accent))
  if (!data) return 0
  const env = await envelopeOfAudio(data)
  if (!env) return 0
  const saved = await saveArticleEnvelope(articleId, env)
  return saved?.levels?.length ?? 0
}
