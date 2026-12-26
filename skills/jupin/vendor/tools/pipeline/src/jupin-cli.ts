#!/usr/bin/env node
/**
 * ⭐ jupin skill 的命令行：把「用户选中的句子」做成 .jupin 里的结构化草稿 + 静态预览，并在对话内推送。
 *
 *   scripts/prepare.sh <输入文件> [draft.json]
 *   scripts/build.sh <编号> [draft.json]
 *   scripts/preview.sh
 *   scripts/push.sh <编号> <环境>
 *
 * 分工：
 *   · prepare —— 只调 LLM（纠错 / 译文 / 难度 / 标签 / 词表），产出句子表；**不调 TTS**；
 *   · build   —— 只有用户确认后才跑：英语老师定读法 → 写讲解 → 两音色 TTS → 逐词时间戳 → 封面 → 写 .jupin/pending/；
 *   · preview —— 生成 .jupin/preview.html（纯静态、无 webserver）；
 *   · push    —— 对话里确认环境后推送，**一律草稿 isActive=false**，上架由编辑人员去 admin。
 *
 * ⚠️ 生成物只在 .jupin/ 与本机 content/audio 缓存；推送才写环境，且不自动上架。
 */

import { mkdir, readFile, readdir, rm, writeFile, copyFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import {
  DEFAULT_LANG,
  articleIdOf,
  profileOf,
  readingForLinks,
  readingWordMarks,
  validateWordReading,
  voiceOf,
} from '@jushuo/shared'
import type { ArticleWordItem } from '@jushuo/shared'

import { MODES, loadEnv, ROOT, envBaseFileOf, envFileOf, parseEnvFile } from '../../env.mjs'
import { writePreview } from '../../jupin/preview'
import { gradeArticles } from './lib/article-meta'
import { produceStandardAudio } from './lib/audio-assets'
import { generateCoverArt } from './lib/cover-art'
import { generateStudy } from './lib/study'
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

/** ⭐ 拆句后统一查 local / dev / prod：远程已有的句子标出来，build 不再重复生成。 */
async function annotateRemoteExistence(candidates: DraftCandidate[]): Promise<string[]> {
  const ids = new Set(candidates.map((c) => c.id))
  const found = new Map<string, string[]>()
  const warnings: string[] = []
  const common = parseEnvFile(envBaseFileOf())
  await Promise.all(
    MODES.map(async (mode) => {
      const env = parseEnvFile(envFileOf(mode))
      const base = (env.ADMIN_API_URL || common.ADMIN_API_URL || (mode === 'local' ? 'http://127.0.0.1:8899' : '')).replace(/\/+$/, '')
      const token = env.ADMIN_TOKEN || common.ADMIN_TOKEN
      if (!base || !token) {
        warnings.push(mode + ' 没配 ADMIN_API_URL / ADMIN_TOKEN，跳过查重')
        return
      }
      try {
        const res = await fetch(base + '/api/admin/articles?ids=' + encodeURIComponent([...ids].join(',')), {
          headers: { Authorization: 'Bearer ' + token },
          signal: AbortSignal.timeout(8000),
        })
        const j = (await res.json().catch(() => ({}))) as { ok?: boolean; data?: { items?: Array<{ id?: string }> }; error?: string }
        if (!res.ok || !j.ok) {
          warnings.push(mode + ' 查询失败：' + (j.error || 'HTTP ' + res.status))
          return
        }
        for (const it of j.data?.items ?? []) {
          if (!it.id || !ids.has(it.id)) continue
          found.set(it.id, [...(found.get(it.id) ?? []), mode])
        }
      } catch (err) {
        warnings.push(mode + ' 查询失败：' + (err as Error).message)
      }
    }),
  )
  for (const c of candidates) {
    const hits = found.get(c.id)
    if (hits && hits.length) c.existsIn = hits
  }
  return warnings
}

function usage(): never {
  console.error(
    [
      '用法：',
      '  scripts/prepare.sh <输入文件> [draft.json]',
      '    —— 英文纠错或中文翻译 / 译文 / 判难度 / 选标签 / 词表；只出候选表，不调 TTS、不写入任何环境',
      '  scripts/build.sh <编号> [draft.json]',
      '    —— 对用户选中的编号生成两音色标准音 + 时间戳 + 封面，存为本机 jupin 草稿',
      '  scripts/preview.sh',
      '    —— 从 .jupin 的草稿 JSON 生成静态预览页 .jupin/preview.html',
      '  scripts/push.sh <编号> <环境>',
      '    —— 推到所选环境（**一律草稿**）；全成功就清理本批临时文件',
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
  if (command === 'preview') {
    await preview()
    return
  }
  if (command === 'push') {
    await push()
    return
  }
  usage()

  async function prepare(): Promise<void> {
    const inputPath = flagValue('input') || flagValue('file')
    if (!inputPath) throw new Error('缺少 --input（要处理的英文或中文金句文本文件）')
    const raw = await readFile(resolve(process.cwd(), inputPath), 'utf8')
    if (!raw.trim()) throw new Error('输入文件是空的')

    console.error('… LLM 正在识别输入语言并生成英文正文 / 中文译文、判难度 / 选标签（不调 TTS）…')
    const list = await gradeArticles(raw)
    if (list.length === 0) throw new Error('没拆出任何句子 —— 请检查输入内容，段落之间要空一行')

    const pendingIds = new Set((await store.list()).map((r) => r.id))
    const candidates = prepareCandidates(list, pendingIds)
    const warnings = await annotateRemoteExistence(candidates)
    for (const w of warnings) console.error('⚠️ ' + w)
    const draft: JupinDraft = { version: 1, createdAt: new Date().toISOString(), candidates }

    const outPath = flagValue('out')
      ? resolve(process.cwd(), flagValue('out'))
      : resolve(ROOT, '.jupin', 'draft.json')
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

    console.log('\n草稿：新增 ' + built + ' · 已存在跳过 ' + skipped + ' · 失败 ' + failed)
    if (built > 0) {
      const list = await store.list()
      const previewPath = await writePreview(list)
      console.log('PREVIEW=' + previewPath)
      console.log('→ 把 .jupin/preview.html 给用户看；要改哪条在对话里说，要推送就等用户说「推送」后弹环境选择。')
    }
    if (failed > 0) process.exitCode = 1

    async function buildOne(c: DraftCandidate): Promise<'built' | 'skipped'> {
      const text = String(c.text ?? '').trim()
      /** 词表必须按**最终正文**重算（draft 可能被用户改过） */
      const info = buildWordInfo({
        text,
        meanings: Array.isArray(c.meanings) ? c.meanings : [],
        reading: readingForLinks(c.tips),
      })
      const problems = pendingProblems({
        text,
        translation: c.translation ?? '',
        difficulty: c.difficulty ?? null,
        tips: c.tips ?? [],
        tags: c.tags ?? [],
        rejected: c.rejected === true,
        rejectReason: c.rejectReason,
        words: info.words,
      })
      if (problems.length > 0) throw new Error(problems.join('；'))

      const id = articleIdOf(text)
      if (c.existsIn && c.existsIn.length) {
        console.log('⏭ #' + c.index + ' 远程已存在（' + c.existsIn.join(' / ') + '），跳过生成：' + id)
        return 'skipped'
      }
      const existing = await store.get(id)
      if (existing) {
        console.log('⏭ #' + c.index + ' 已在待发布，跳过：' + id + '  ' + text.slice(0, 60))
        return 'skipped'
      }

      console.log('· #' + c.index + ' ' + id + '  ' + text.slice(0, 60))
      /**
       * ⭐ 正文确认后才让英语老师出手：先定读法（reading），冻结后再写讲解。
       * 读法最终**只落在词表上**：stress / pauseAfter / after 由这份 reading 草稿解析而来；
       * reading 字符串本身不存（不再是第二份朗读标注）。
       */
      console.log('  🧑‍🏫 英语老师定读法 → 写讲解 → 审校…')
      const { study, reading } = await generateStudy(text, info.words)
      const marks = readingWordMarks(reading)
      if (marks.length !== info.words.length) {
        throw new Error('reading 的词数（' + marks.length + '）与词表（' + info.words.length + '）对不上')
      }
      if (marks.some((m, i) => m.text !== info.words[i]!.text)) {
        throw new Error('reading 的逐词下标与词表对不上')
      }
      const words: ArticleWordItem[] = info.words.map((w, i) => {
        const m = marks[i]!
        const stress = (m.stress ? 1 : m.weak ? -1 : 0) as ArticleWordItem['stress']
        return {
          text: w.text,
          stress,
          ...(m.after ? { after: { type: m.after } } : {}),
          ...(m.pauseAfter ? { pauseAfter: m.pauseAfter } : {}),
        }
      })
      const studyProblems = pendingProblems({
        text,
        translation: c.translation ?? '',
        difficulty: c.difficulty ?? null,
        tips: c.tips ?? '',
        study,
        tags: c.tags ?? [],
        rejected: c.rejected === true,
        rejectReason: c.rejectReason,
        words,
      })
      if (studyProblems.length > 0) throw new Error(studyProblems.join('；'))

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

      /**
       * ⭐ 浏览态点词播原声：`words[i].startMs / endMs` 取默认标准音（Donna，美音）的逐词时间。
       * 其它音色各自的 timing 仍留在 audios[].timing。
       */
      const defaultTiming = audios.find((a) => a.voice === voices[0])?.timing
      if (!defaultTiming || defaultTiming.length !== words.length) {
        throw new Error('默认音色的逐词时间与词表对不上（未写入待发布）')
      }
      const wordsWithTime: ArticleWordItem[] = words.map((w, i) => ({
        ...w,
        startMs: defaultTiming[i]!.startMs,
        endMs: defaultTiming[i]!.endMs,
      }))
      const wordProblems = validateWordReading(wordsWithTime, text)
      if (wordProblems.length > 0) throw new Error('读法不合法：' + wordProblems.slice(0, 3).join('；'))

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
        author: c.author ?? null,
        translation: c.translation,
        lang: DEFAULT_LANG,
        difficulty: c.difficulty,
        tips: c.tips,
        study,
        tags: c.tags,
        instruction: c.instruction ?? null,
        emphasis: Array.isArray(c.emphasis) ? c.emphasis : [],
        words: wordsWithTime,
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
  async function preview(): Promise<void> {
    const list = await store.list()
    const out = await writePreview(list)
    console.log('PREVIEW=' + out)
    console.log('共 ' + list.length + ' 条草稿：')
    list.forEach((r, i) => console.log('  #' + (i + 1) + '  ' + r.id + '  ' + r.text.slice(0, 70)))
  }

  /**
   * ⭐ 全成功才清理；某条只要有一个环境失败就保留（可重试）。
   * 推送后的环境条目**一律是草稿**（见 publishPendingToEnv）。
   */
  async function push(): Promise<void> {
    const list = await store.list()
    if (list.length === 0) throw new Error('没有待推送的草稿')
    const rawPick = flagValue('ids') || flagValue('pick')
    if (!rawPick) throw new Error('缺少 --ids（按 .jupin/preview.html 的 # 编号，如 1,3 或 all）')
    const picks = parsePick(rawPick, list.length)
    // ⚠️ study v2 还没接入 admin 的字段 / 写入校验：宁可拦住，也不能丢下 study 只推旧 tips
    if (picks.some((n) => list[n - 1]?.study)) {
      throw new Error('新知识点 study 还没接入 admin 句库，当前不能推送；请先在本地预览里确认生成效果。')
    }
    const rawEnvs = flagValue('envs') || flagValue('env')
    const envs = [...new Set(rawEnvs.split(/[,，、\s]+/).filter(Boolean))]
    const badEnvs = envs.filter((e) => !(MODES as readonly string[]).includes(e))
    if (badEnvs.length) throw new Error('未知环境：' + badEnvs.join(' / ') + '（可用：' + MODES.join(' / ') + '）')
    if (envs.length === 0) throw new Error('缺少 --envs（例如 dev 或 local,dev）')

    const { publishPendingToEnv } = await import('../../jupin/ops')
    const results: Array<{ index: number; id: string; mode: string; ok: boolean; error?: string }> = []
    for (const n of picks) {
      const rec = list[n - 1]!
      for (const mode of envs) {
        try {
          await publishPendingToEnv(mode as (typeof MODES)[number], rec)
          results.push({ index: n, id: rec.id, mode, ok: true })
          console.log('✓ #' + n + ' → ' + mode + '（草稿）')
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          results.push({ index: n, id: rec.id, mode, ok: false, error: message })
          console.log('✗ #' + n + ' → ' + mode + '：' + message)
        }
      }
    }

    const okCount = results.filter((r) => r.ok).length
    const bad = results.filter((r) => !r.ok)
    console.log('\n推送结果：成功 ' + okCount + ' · 失败 ' + bad.length)
    for (const b of bad) console.log('  ✗ #' + b.index + ' ' + b.id + ' → ' + b.mode + '：' + b.error)

    // 只有「该条选的所有环境都成功」才清理；失败项留着重试
    const failedIds = new Set(bad.map((b) => b.id))
    for (const n of picks) {
      const id = list[n - 1]!.id
      if (failedIds.has(id)) continue
      await store.remove(id)
      await rm(resolve(ROOT, 'content', 'audio', id + '.mp3'), { force: true }).catch(() => {})
      await rm(resolve(ROOT, 'content', 'audio', id + '.uk.mp3'), { force: true }).catch(() => {})
    }
    const remaining = await store.list()
    if (remaining.length) {
      const out = await writePreview(remaining)
      console.log('PREVIEW=' + out + '（还有 ' + remaining.length + ' 条草稿未清）')
    } else {
      await rm(resolve(ROOT, '.jupin'), { recursive: true, force: true })
      console.log('🧹 .jupin 临时文件已清理（draft / preview / 草稿资产）')
    }
    console.log('远程是草稿状态 isActive=false —— 请到 admin 的句库里发布上架。')
    if (bad.length) process.exitCode = 1
  }

}

main().catch((err) => {
  console.error('❌ ' + (err instanceof Error ? err.message : String(err)))
  process.exitCode = 1
})
