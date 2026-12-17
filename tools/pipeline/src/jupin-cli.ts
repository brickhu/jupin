#!/usr/bin/env node
/**
 * ⭐ jupin skill 的命令行：把「用户选中的句子」做成结构化草稿，并起一次性的确认页。
 *
 *   pnpm -s jupin prepare --input <文本文件> [--out <draft.json>]
 *   pnpm -s jupin build   --draft <draft.json> --pick 1,3
 *   pnpm -s jupin review  --port 0
 *
 * 分工：
 *   · prepare —— 只调 LLM（纠错 / 译文 / 难度 / 标签 / 词表），产出句子表；**不调 TTS**；
 *   · build   —— 只有用户确认后才跑：两音色 TTS → 逐词时间戳 → 封面 → 写 content/pending/；
 *   · 发布      —— 不由 CLI / skill 做，用户去 admin 的「待发布」页勾环境发布。
 *
 * ⚠️ 所有内容只落在本机（content/pending/ 与 content/audio 缓存），
 *    **不写任何环境的 articles 表**；发布是 admin 的事。
 */

import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import { DEFAULT_LANG, articleIdOf, profileOf, voiceOf } from '@jushuo/shared'

import { loadEnv, ROOT } from '../../env.mjs'
import { gradeArticles } from './lib/article-meta'
import { produceStandardAudio } from './lib/audio-assets'
import { generateCoverArt } from './lib/cover-art'
import {
  candidateTable,
  parsePick,
  pendingProblems,
  prepareCandidates,
  type DraftCandidate,
  type JupinDraft,
} from './lib/jupin-core'
import { createPendingStore, type PendingAudio, type PendingRecord } from './lib/pending-store'
import { buildWordInfo } from './lib/word-info'
import { timingItemsOf } from './lib/word-timing'

const argv = process.argv.slice(2)
const command = argv[0] ?? ''

function flagValue(name: string): string {
  const eq = argv.find((a) => a.startsWith('--' + name + '='))
  if (eq) return eq.slice(name.length + 3)
  const i = argv.indexOf('--' + name)
  return i >= 0 ? String(argv[i + 1] ?? '') : ''
}

function usage(): never {
  console.error(
    [
      '用法：',
      '  pnpm -s jupin prepare --input <文本文件> [--out <draft.json>]',
      '    —— 纠错 / 译文 / 难度 / 标签 / 词表；只出候选表，不调 TTS、不写入任何环境',
      '  pnpm -s jupin build --draft <draft.json> --pick 1,3',
      '    —— 对用户选中的编号生成两音色标准音 + 时间戳 + 封面，存为本机 jupin 草稿',
      '  pnpm -s jupin review --port 0',
      '    —— 起一次性的草稿确认页（免登录；页面点完成 / 取消即停）',
      '',
      '用户选择写 1,3,5 或 1-3；全选用 all。',
    ].join('\n'),
  )
  process.exit(2)
}

async function main(): Promise<void> {
  // TTS / LLM / 图库都是本机生产凭据；CLI 只为 local 的内容生产工作。
  loadEnv('local')
  const store = createPendingStore()

  if (command === 'prepare') {
    await prepare()
    return
  }
  if (command === 'build') {
    await build()
    return
  }
  if (command === 'review') {
    await import('../../jupin/server')
    return
  }
  usage()

  async function prepare(): Promise<void> {
    const inputPath = flagValue('input') || flagValue('file')
    if (!inputPath) throw new Error('缺少 --input（要处理的英文文本文件）')
    const raw = await readFile(resolve(process.cwd(), inputPath), 'utf8')
    if (!raw.trim()) throw new Error('输入文件是空的')

    console.error('… LLM 正在纠错 / 翻译 / 判难度 / 选标签（不调 TTS）…')
    const list = await gradeArticles(raw)
    if (list.length === 0) throw new Error('没拆出任何句子 —— 输入是英文吗？段落之间要空一行')

    const pendingIds = new Set((await store.list()).map((r) => r.id))
    const candidates = prepareCandidates(list, pendingIds)
    const draft: JupinDraft = { version: 1, createdAt: new Date().toISOString(), candidates }

    const outPath = flagValue('out')
      ? resolve(process.cwd(), flagValue('out'))
      : resolve(ROOT, 'content', 'jupin-drafts', 'draft-' + Date.now() + '.json')
    await mkdir(dirname(outPath), { recursive: true })
    await writeFile(outPath, JSON.stringify(draft, null, 2) + '\n', 'utf8')

    /**
     * ⚠️ 编号是**人类确认用的**（表格第 # 列）；机器调用 `build --draft --pick`。
     *    路径用单独一行 DRAFT=，方便工具 / agent 只取路径不解析整张表。
     */
    console.log('DRAFT=' + outPath)
    console.log('共 ' + candidates.length + ' 条候选：')
    console.log(candidateTable(candidates))
    console.log('\n> 请用户确认要发布的编号（例如 1,3 或 1-3 / all），确认前不要 build。')
  }

  async function build(): Promise<void> {
    if (!process.env.PIXABAY_API_KEY && !process.env.PEXELS_API_KEY) {
      throw new Error('缺少 PIXABAY_API_KEY / PEXELS_API_KEY —— 抓不了封面')
    }
    const draftPath = flagValue('draft')
    if (!draftPath) throw new Error('缺少 --draft（prepare 输出的 JSON 文件）')
    const raw = JSON.parse(await readFile(resolve(process.cwd(), draftPath), 'utf8')) as Partial<JupinDraft>
    if (raw.version !== 1 || !Array.isArray(raw.candidates)) throw new Error('draft 文件格式不对（不是 jupin prepare 的输出）')
    const draft = raw as JupinDraft

    const picks = parsePick(flagValue('pick'), draft.candidates.length)
    const usedPages = new Set(
      (await store.list()).map((r) => r.cover?.meta.pageUrl).filter((x): x is string => Boolean(x)),
    )
    const voices = profileOf(DEFAULT_LANG).voices
    let built = 0
    let skipped = 0
    let failed = 0

    for (const n of picks) {
      const c = draft.candidates.find((x) => x.index === n)
      if (!c) {
        failed++
        console.log('❌ #' + n + ' 不在候选表里')
        continue
      }
      try {
        const done = await buildOne(c)
        if (done === 'skipped') skipped++
        else built++
      } catch (err) {
        failed++
        console.log('❌ #' + n + ' ' + (err instanceof Error ? err.message : String(err)))
      }
    }

    console.log('\n待发布：新增 ' + built + ' · 已存在跳过 ' + skipped + ' · 失败 ' + failed)
    if (built + skipped > 0) {
      console.log('→ 下一步：pnpm -s jupin review --port 0（把打印出来的 URL 给用户；免登录编辑并确认推送）')
    }
    if (failed > 0) process.exitCode = 1

    async function buildOne(c: DraftCandidate): Promise<'built' | 'skipped'> {
      const text = String(c.text ?? '').trim()
      /** 词表必须按**最终正文**重算（draft 可能被用户改过） */
      const info = buildWordInfo({ text, meanings: Array.isArray(c.meanings) ? c.meanings : [] })
      const problems = pendingProblems({
        text,
        translation: c.translation ?? '',
        difficulty: c.difficulty ?? null,
        tips: c.tips ?? [],
        tags: c.tags ?? [],
        challenge: c.challenge ?? '',
        rejected: c.rejected === true,
        rejectReason: c.rejectReason,
        words: info.words,
      })
      if (problems.length > 0) throw new Error(problems.join('；'))

      const id = articleIdOf(text)
      const existing = await store.get(id)
      if (existing) {
        console.log('⏭ #' + c.index + ' 已在待发布，跳过：' + id + '  ' + text.slice(0, 60))
        return 'skipped'
      }

      console.log('· #' + c.index + ' ' + id + '  ' + text.slice(0, 60))
      const audios: PendingAudio[] = []
      for (const voice of voices) {
        const accent = voiceOf(voice)?.accent === 'uk' ? 'uk' : 'us'
        const prod = await produceStandardAudio(id, text, {
          force: true,
          instruction: c.instruction ?? null,
          accent,
        })
        const timing = timingItemsOf(text, prod.alignment)
        if (!timing) {
          throw new Error(voice + ' 的对齐段数 ' + prod.alignment.segments.length + ' 与正文词数对不上（未写入待发布）')
        }
        const file = accent + '.mp3'
        const dest = store.assetPath(id, file)
        if (!dest) throw new Error('非法的待发布音频文件名：' + file)
        await mkdir(dirname(dest), { recursive: true })
        await copyFile(prod.audioPath, dest)
        audios.push({
          voice,
          accent,
          file,
          durationMs: Math.round(prod.alignment.audioDuration * 1000),
          timing,
        })
        console.log('  🔊 ' + voice + ' · ' + prod.alignment.audioDuration.toFixed(2) + 's · ' + timing.length + ' 词')
      }

      const art = await generateCoverArt(
        { text, translation: c.translation, tags: c.tags },
        { pixabayKey: process.env.PIXABAY_API_KEY, pexelsKey: process.env.PEXELS_API_KEY, usedPages },
      )
      if (!art) throw new Error('没搜到可用的封面图')
      const fullPath = store.assetPath(id, 'cover.jpg')
      const thumbPath = store.assetPath(id, 'cover.thumb.jpg')
      if (!fullPath || !thumbPath) throw new Error('非法的待发布封面文件名')
      await writeFile(fullPath, art.full)
      await writeFile(thumbPath, art.thumb)
      console.log('  🖼️ ' + art.meta.source + ' ' + art.meta.width + '×' + art.meta.height)

      const record: PendingRecord = {
        version: 1,
        id,
        text,
        translation: c.translation,
        lang: DEFAULT_LANG,
        difficulty: c.difficulty,
        challenge: c.challenge,
        tips: c.tips,
        tags: c.tags,
        instruction: c.instruction ?? null,
        emphasis: Array.isArray(c.emphasis) ? c.emphasis : [],
        words: info.words,
        links: info.links,
        audios,
        cover: { fullFile: 'cover.jpg', thumbFile: 'cover.thumb.jpg', meta: art.meta },
        createdAt: new Date().toISOString(),
        publishes: {},
      }
      /** 最后才写 record：前面的资产没写全，list() 看不到半条 */
      await store.save(record)
      console.log('  ✅ 已存入待发布：' + id)
      return 'built'
    }
  }
}

main().catch((err) => {
  console.error('❌ ' + (err instanceof Error ? err.message : String(err)))
  process.exitCode = 1
})
