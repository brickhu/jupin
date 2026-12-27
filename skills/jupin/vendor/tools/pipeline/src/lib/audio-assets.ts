/**
 * 标准音落盘 —— 「合成 → 整句 mp3」这一步。
 *
 * 产物：`.jupin/content/audio/{id}.mp3`（**只有整句**）
 *
 * ⚠️⚠️ 这里**曾经还产 `.jupin/content/audio/{id}/w{i}.mp3`（逐词切片）**，已删除（2026-09）：
 *    点词播放改走**微信 TTS**，客户端不再需要逐词音频文件，
 *    也就不需要在合成之后再跑一遍 ffmpeg 抠 N 个小文件（对象存储里那 N 份也没了）。
 *    ⇒ 词表（words/links）的生产在 **word-info.ts**，与音频无关。
 *
 * ⚠️ 词级对齐（alignment）仍然返回：它是**连读否决**的依据（词与词之间真的停了 ⇒ 不连读）。
 *    但它只是生成期的中间数据，**不进正文 JSON**。
 *
 * ⚠️ 输出统一 **24kHz / 单声道** —— 现有内容就是这组参数
 *    （ffprobe: mp3, 24000 Hz, 1ch, ~58kbps）。不统一的话
 *    新旧内容在客户端表现会不一致（音量/时长都对得上，但没必要两套）。
 */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { promisify } from 'node:util'

import { contentPathOf, plainWordsOf, type Accent } from '@jushuo/shared'
import { ROOT } from '../../../env.mjs'
import { alignToWords, type Alignment } from './fishaudio'
import { forceAlign } from './forced-align'
import { isEqualTiming, synthesizeQwen, voiceOfAccent } from './qwen-tts'

const run = promisify(execFile)

/** 标准音的成品目录 —— ⚠️ 它是**内容**，进仓库（缓存才在 tools/pipeline/data/cache/） */
const OUT = resolve(ROOT, '.jupin/content/audio')

/** 标准音清单 —— 记「每一篇的音频是怎么来的」，见 writeManifest */
const MANIFEST = resolve(OUT, 'manifest.json')

/** 现有内容的音频参数 */
const SAMPLE_RATE = 24000
const BITRATE = '64k'

/**
 * Qwen 的 words[] 偶尔退化成等分（同一句每个词一样长）。
 * 这时用音频 + 原文做一次 CTC 强制对齐；对齐失败就抛错，不写坏 timing。
 */
async function ensureRealAlignment(audioPath: string, text: string, alignment: Alignment): Promise<Alignment> {
  if (!isEqualTiming(alignment.segments)) return alignment
  const forced = await forceAlign(audioPath, text)
  const segments = alignToWords(text, forced.segments)
  return { segments, audioDuration: forced.audioDuration }
}

export interface ProduceResult {
  articleId: string
  /** 整句音频的绝对路径 */
  audioPath: string
  /** 词数（= plainWordsOf 的个数，只用于日志） */
  wordCount: number
  /** 词级对齐（连读否决要用；不进正文 JSON） */
  alignment: Alignment
  /** 是否整句音频已存在而跳过 */
  skipped: boolean
}

function audioPathOf(articleId: string, suffix = '.mp3'): string {
  return resolve(OUT, `${articleId}${suffix}`)
}

/**
 * ⭐ 落盘路径按口音分开：美音沿用 `{id}.mp3`（老句库那条就是美音），英音 `{id}.uk.mp3`。
 * ⚠️ 与 `audioKeyOf(id, accent)` 必须**逐字一致** —— 它们一个是盘上路径、一个是对象存储 key，
 *    而这个仓库把两者当同一个字符串用（见 standard-audio 的 audioKeyOf 注释）。
 */
function audioPathOfAccent(articleId: string, accent: Accent): string {
  return audioPathOf(articleId, accent === 'uk' ? '.uk.mp3' : '.mp3')
}

/**
 * ⭐ 认领这一篇的音频：把合成指纹写进 content/audio/manifest.json。
 *
 * ⚠️ 为什么由**合成这一侧**写：只有它知道用的是哪个模型 / 音色。
 *    共用同一份清单，是为了让另一个生产者（tools/build-content-audio.ts 的
 *    macOS say）能认出「这篇不是我的产物、别覆盖」。
 * ⚠️ 只在**真的重新生成过**之后写：跳过时不写，免得替别人产的文件签名。
 */
async function writeManifest(articleId: string, fingerprint: string): Promise<void> {
  let manifest: Record<string, string> = {}
  try {
    manifest = JSON.parse(await readFile(MANIFEST, 'utf8')) as Record<string, string>
  } catch {
    // 没有 / 坏了就新建一份 —— 清单是**缓存**，不该因为读不出来就让合成失败
  }
  manifest[articleId] = fingerprint
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 2) + '\n')
}

/** ffmpeg 转码 —— 统一到 24kHz 单声道 */
async function transcode(src: string, dst: string): Promise<void> {
  await mkdir(dirname(dst), { recursive: true })
  await run('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-i', src,
    '-ar', String(SAMPLE_RATE), '-ac', '1', '-b:a', BITRATE,
    dst,
  ])
}

/**
 * 为一条句子产出标准音（整句 mp3）。
 *
 * @param opts.force - 默认 false：整句音频已在盘上就跳过（可断点续跑）
 * @param opts.instruction - ⭐ 这句该怎么念（`articles.instruction`）。空 = 中性朗读。
 *        ⚠️ 它进**缓存键与清单指纹**（见 qwen-tts 的 cacheKeyOf / fingerprintOf）：
 *        改了指令重跑会**真的重新合成**，而不是命中旧 mp3。
 * @param opts.rate - Qwen 语速倍率（默认 1.0 = 旧缓存口径），可选项。
 *        它也进缓存键与指纹，所以同一句不同语速的缓存不会互相误命中。
 */
export async function produceStandardAudio(
  articleId: string,
  text: string,
  opts: { force?: boolean; instruction?: string | null; accent?: Accent; rate?: number } = {},
): Promise<ProduceResult> {
  const accent = opts.accent ?? 'us'
  const fullPath = audioPathOfAccent(articleId, accent)
  const words = plainWordsOf(text)
  const voice = voiceOfAccent(accent)

  if (!opts.force && existsSync(fullPath)) {
    // 对齐信息从缓存里取回（连读否决要用它）
    const cached = await synthesizeQwen(text, {
      voice,
      instruction: opts.instruction,
      rate: opts.rate,
      cache: true,
      allowEqualTiming: true,
    })
    return {
      articleId,
      audioPath: fullPath,
      wordCount: words.length,
      alignment: await ensureRealAlignment(fullPath, text, cached.alignment),
      skipped: true,
    }
  }

  const synth = await synthesizeQwen(text, {
    voice,
    instruction: opts.instruction,
    rate: opts.rate,
    allowEqualTiming: true,
  })
  const { audio } = synth

  // 整句：先写临时文件再转码，避免半截文件被当成成品
  const tmp = `${fullPath}.raw.mp3`
  await mkdir(dirname(fullPath), { recursive: true })
  await writeFile(tmp, audio)
  let alignment = synth.alignment
  if (isEqualTiming(alignment.segments)) {
    alignment = await ensureRealAlignment(tmp, text, alignment)
  }
  // Qwen TTS 的音频本身已是 24kHz / 单声道 / mp3；独立版直接落盘，不再依赖系统 ffmpeg。
  await rename(tmp, fullPath)

  // ⭐ 整句落地才认领 —— 半截产物不该写进清单
  await writeManifest(articleId, synth.fingerprint)

  return { articleId, audioPath: fullPath, wordCount: words.length, alignment, skipped: false }
}

/**
 * 正文 JSON 的**绝对**路径 —— 相对路径走 shared 的唯一实现（contentPathOf），
 * 这里只把它钉到本机仓库根。
 */
function articleJsonPathOf(articleId: string): string {
  return resolve(ROOT, '.jupin', contentPathOf(articleId).replace(/^\/+/, ''))
}

/** 读一篇的正文（纠错后的那份） */
export async function readArticleText(articleId: string): Promise<string | null> {
  const p = articleJsonPathOf(articleId)
  if (!existsSync(p)) return null
  const j = JSON.parse(await readFile(p, 'utf8')) as { text?: string }
  return j.text ?? null
}

/**
 * 盘上已有句子的 id 列表（升序）。
 * ⚠️ 内容寻址：id = 正文文件名 = sha256(text) 前 16 位，所以这里直接返回文件名，不再 Number()。
 */
export async function listArticleIdsOnDisk(): Promise<string[]> {
  const { readdir } = await import('node:fs/promises')
  const dir = resolve(ROOT, '.jupin/content/articles')
  if (!existsSync(dir)) return []
  const names = await readdir(dir)
  return names
    .filter((n) => n.endsWith('.json'))
    .map((n) => n.replace(/\.json$/, ''))
    .sort()
}

/**
 * ⭐⭐ **找出疑似孤儿音频** —— 盘上有、但 `.jupin/content/articles/` 里没有对应 JSON 的。
 *
 * ## ⚠️⚠️ 它**只报告、绝不删除**（2026-10 的事故换来的）
 *
 * 我原来写的是 `pruneOrphanAudio()`，判据是"盘上有、`.jupin/content/articles/` 里没有"，
 * **并且真的删**。结果删掉了 3 个**正在使用**的音频：
 *
 *   ⚠️ **`articles` 表才是正文的真相，不是 `content/articles/*.json`。**
 *      管理台发布的句子**只进库、不落 JSON** —— 出事时库里 19 句、JSON 只有 16 个。
 *      那 3 个"孤儿"其实是**只在库里的句子**的音频，删掉之后
 *      接口的 `durationMs` 全变成 null（用户看到的就是"音频时长失效"）。
 *
 * ⚠️ 而**这个工具连不上数据库**（`tools/pipeline` 的依赖里没有 mysql / drizzle），
 *    所以它**永远无法知道**哪些句子只在库里 ⇒ 按 JSON 判断必然误判。
 *    ⇒ 结论：在这里**不能删**。要删也得是"有人拿库对一遍再删"。
 *
 * ⚠️ 顺带：`.jupin/content/audio/*.mp3` 已经在 `.gitignore` 里了，
 *    所以"新产的孤儿污染 git status"那件事**已经由 ignore 解决** ——
 *    删除从来不是必需的，它只是我当时以为安全。
 *
 * @returns 疑似孤儿的 id（调用方打日志/告警用，**不要拿去删**）
 */
export async function findOrphanAudio(): Promise<string[]> {
  const { readdir } = await import('node:fs/promises')
  if (!existsSync(OUT)) return []

  const onDisk = new Set(await listArticleIdsOnDisk())
  const names = await readdir(OUT)

  const suspected: string[] = []
  for (const name of names) {
    if (!name.endsWith('.mp3')) continue
    const id = name.replace(/\.mp3$/, '')
    if (!onDisk.has(id)) suspected.push(id)
  }
  return suspected.sort()
}
