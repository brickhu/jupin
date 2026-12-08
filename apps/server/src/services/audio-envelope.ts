/**
 * ⭐ **标准音的响度包络** —— 服务端唯一一处「音频 → levels」。
 *
 * ## 什么时候算
 *   · **收到标准音的那一刻**（`POST /api/admin/articles/{id}/audio`）——
 *     音频进了系统就带着包络；
 *   · **显式重算**（`POST /api/admin/articles/{id}/envelope`）—— 回填历史句子用。
 *
 * ⚠️ 不在播放时现算：每个请求解码一遍 mp3 太贵。
 *
 * ## 口径（2026-12-08 起）
 * ⚠️ 包络挂在**具体音色**的记录上（`articles.audios[].timing.levels`）：
 *    谁在念，就用谁的那份；两条口音的时间轴本来就不同（实测同句差 0–150ms）。
 * ⚠️ 解码走 ffmpeg（`decodeToPcm16k`，与提交评测同一条），包络计算是 shared 纯函数。
 */
import { ENVELOPE_FRAME_MS, envelopeOfPcm16, type Envelope } from '@jushuo/shared'

import { decodeToPcm16k } from './audio'
import { readAudioBytes, readAudios, saveAudioEnvelope } from './article-audio'

/** mp3（或任何 ffmpeg 认的容器）→ 包络；解不出东西就是 null */
export async function envelopeOfAudio(bytes: Uint8Array): Promise<Envelope | null> {
  const pcm = await decodeToPcm16k(bytes)
  const env = envelopeOfPcm16(pcm, ENVELOPE_FRAME_MS)
  return env.levels.length > 0 ? env : null
}

/**
 * 算**某个音色**那条音频的包络并写进它的显示记录（保留逐词时间戳）。
 *
 * @param bytes 刚收到的音频字节（收音频那条路直接传，省一次读回）；
 *              不传就从"盘上 / 对象存储"读这一条现在的文件。
 * @returns 写进去的格数（0 = 没有这条记录 / 读不到音频 / 解码失败由调用方决定）
 *
 * ⚠️ 解码失败会**抛出**：调用方决定是"上传照常成功 + 记日志"还是"整个操作失败"。
 */
export async function writeEnvelopeForVoice(
  articleId: string,
  voice: string,
  bytes?: Uint8Array,
): Promise<number> {
  const records = await readAudios(articleId)
  const record = records.find((r) => r.voice === voice)
  const data = bytes ?? (record ? await readAudioBytes(record) : null)
  if (!data) return 0
  const env = await envelopeOfAudio(data)
  if (!env) return 0
  const saved = await saveAudioEnvelope(articleId, voice, env)
  return saved?.timing?.levels?.length ?? 0
}
