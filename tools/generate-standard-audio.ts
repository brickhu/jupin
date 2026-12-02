#!/usr/bin/env node
/**
 * ⭐ 把「库里说有标准音、但文件其实不在」的句子补齐 —— **在 Docker 容器里跑**。
 *
 *   docker compose exec api npx tsx tools/generate-standard-audio.ts          # 只报告
 *   docker compose exec -e FISH_PROXY_URL=socks5://host.docker.internal:1081 \
 *     api npx tsx tools/generate-standard-audio.ts --apply                    # 真的生成
 *
 * 为什么要它：
 *   `content/` 不进 git（历史决定），`articles.standard_audio` 却是一条**持久标记**。
 *   文件一旦被清掉（仓库清理 / 流水线剪枝 / 换机器），接口仍然会发 `/media/articles/<id>.mp3`，
 *   客户端拿到一个点了 404 的播放按钮。这个脚本按「**真的能不能播**」来对账：
 *     · 先 HEAD 一遍媒体地址 —— 200 = 有，跳过
 *     · 404 = 缺 —— 重新合成，写进**对象存储**（本地就是 `.uploads/`，媒体路由会自动回源）
 *   ⚠️ 只写存储、不写 `content/audio/`：那是"源文件"，不该由补数脚本产生；
 *      而媒体路由本来就是「本机没有 ⇒ 回源对象存储」（见 routes/media.ts）。
 *   ⚠️ 不碰 `articles.standard_audio` 那一列 —— 它本来就指向这个 key，
 *      文件补回去之后同一个地址就能播；时长由服务端按需现算（standardAudioMs）。
 *
 * ⚠️ 合成走 FishAudio（线上那套音色），会**按量花钱** —— 所以默认只报告，
 *    必须显式 `--apply` 才真的调用。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/**
 * ⚠️⚠️ 这里必须自己加载 .env / .env.local：
 *    `docker compose exec` 进来的是一个**新 shell**，不是服务端那个进程 ——
 *    服务端在启动时用 tools/env.mjs 读文件写进 process.env，但 exec 看不到那批变量。
 *    不加载的话 FISH_API_KEY 恒为空（实测：17 句全部报"缺少 FISH_API_KEY"）。
 *    ⚠️ 进程里已有的变量优先（loadEnv 就是这么写的）⇒ 命令行 `-e` 传的代理不会被文件盖掉。
 */
const { loadEnv } = (await import('./env.mjs')) as { loadEnv: (mode?: string) => void }
loadEnv('local')

import { synthesizeQwen, voiceOfAccent } from './pipeline/src/lib/qwen-tts'

const BASE = process.env.AUDIO_BASE_URL ?? 'http://localhost:3000'
/** 管理接口的令牌 —— 只有它能读到 `delivery`（那是**只喂 TTS** 的列，公开接口不带） */
const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? ''
const APPLY = process.argv.includes('--apply')
/** 本地对象存储的根（LocalStorage 的默认值 = 仓库根/.uploads） */
const UPLOADS = resolve(process.cwd(), '.uploads')

interface Card {
  articleId: string
  text: string
  audio: { full: string; kind: 'cloud' | 'http'; durationMs: number | null } | null
}

async function listCards(): Promise<Card[]> {
  const res = await fetch(BASE + '/api/articles?limit=100')
  if (!res.ok) throw new Error('拉句库失败：HTTP ' + res.status)
  const body = (await res.json()) as { data?: { items?: Card[] } }
  return body.data?.items ?? []
}

async function playable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' })
    return res.ok
  } catch {
    return false
  }
}

/**
 * ⭐ 这一句的念法指令 —— 补音也要按它念，否则「修一次音频 = 把情绪抹平」。
 *
 * ⚠️ 走**管理接口**读（公开接口刻意不带 instruction）；没有令牌 / 读不到就给 null
 *    （= 中性朗读）——补音不该因为读不到指令就失败。
 */
async function instructionOf(articleId: string): Promise<string | null> {
  if (!ADMIN_TOKEN) return null
  try {
    const res = await fetch(BASE + '/api/admin/articles/' + articleId, {
      headers: { Authorization: 'Bearer ' + ADMIN_TOKEN },
    })
    if (!res.ok) return null
    const j = (await res.json()) as { data?: { instruction?: string | null } }
    return typeof j.data?.instruction === 'string' ? j.data.instruction : null
  } catch {
    return null
  }
}

async function main(): Promise<void> {
  const cards = await listCards()
  const missing: Card[] = []
  for (const card of cards) {
    if (!card.audio) continue
    if (!(await playable(BASE + card.audio.full))) missing.push(card)
  }

  console.log('[audio] 句库 ' + cards.length + ' 句；标准音缺失 ' + missing.length + ' 句')
  for (const m of missing) console.log('  · ' + m.articleId + '  ' + m.text.slice(0, 42) + '…')

  if (!APPLY) {
    if (missing.length > 0) console.log('\n只报告，没有生成。要补跑：加 --apply（会调用 FishAudio，按量计费）')
    return
  }

  let ok = 0
  let failed = 0
  for (const card of missing) {
    try {
      const out = await synthesizeQwen(card.text, {
        voice: voiceOfAccent('us'),
        instruction: await instructionOf(card.articleId),
      })
      const key = 'content/audio/' + card.articleId + '.mp3'
      const file = resolve(UPLOADS, key)
      await mkdir(resolve(UPLOADS, 'content/audio'), { recursive: true })
      await writeFile(file, out.audio)
      ok++
      console.log('  ✓ ' + card.articleId + '  ' + Math.round(out.audio.byteLength / 1024) + 'KB' + (out.cached ? '（缓存）' : ''))
    } catch (err) {
      failed++
      console.error('  ✗ ' + card.articleId + '：' + (err as Error).message)
    }
  }
  console.log('\n[audio] 生成 ' + ok + ' 句，失败 ' + failed + ' 句；写进 ' + resolve(UPLOADS, 'content/audio'))
  if (ok > 0) console.log('⇒ 重启 api 之后标准音就能播（媒体路由会回源对象存储）')
}

void main().catch((err) => {
  console.error((err as Error).message)
  process.exitCode = 1
})
