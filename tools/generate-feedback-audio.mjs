#!/usr/bin/env node
/**
 * 生成出分面板的 9 条人声反馈（Fish Audio）。
 *
 *   node tools/generate-feedback-audio.mjs            # 只报告要生成什么，不发请求
 *   node tools/generate-feedback-audio.mjs --apply    # 真合成（会产生 Fish 调用 / 免费额度）
 *   node tools/generate-feedback-audio.mjs --apply --force
 *   node tools/generate-feedback-audio.mjs --apply --voice shihan --out content/voice-feedback-shihan
 *   node tools/generate-feedback-audio.mjs --apply --voice selene --model drama-3 --out content/voice-feedback-selene
 *
 * 默认音色：Selene（drama-3 + 英文音色库里的柔和女声，用户选定）；也可 --voice daxuesheng / shihan 对比。
 * 9 条 = 3 个结果 × 3 个维度；每条都是完整句子，不在运行时拼接。
 * 情绪标签走 Fish 的 `[happy] / [excited] / [optimistic]` 文本控制。
 * 输出：apps/miniprogram/src/assets/voice-feedback/<key>.mp3 + manifest.json
 */
import { request } from 'node:https'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SocksProxyAgent } from 'socks-proxy-agent'

import { loadEnv } from './env.mjs'

loadEnv('local')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
function argValue(flag) {
  const i = process.argv.indexOf(flag)
  return i >= 0 ? process.argv[i + 1] || '' : ''
}
const VOICES = {
  daxuesheng: {
    id: '5c353fdb312f4888836a9a5680099ef0',
    title: '女大学生',
    tags: ['female', 'young', 'social-media', 'conversational', 'bright', 'energetic', 'cheerful', 'friendly', 'Chinese'],
  },
  shihan: {
    id: '91ec588cf8ef443a9c0d5b21d0c1fa36',
    title: '詩涵 Shihan',
    tags: ['female', 'young', 'conversational', 'professional', 'clear', 'confident', 'brisk', 'chinese'],
  },
  selene: {
    id: 'b347db033a6549378b48d00acb0d06cd',
    title: 'Selene',
    tags: ['female', 'middle-aged', 'narration', 'soft', 'calm', 'gentle', 'intimate', 'breathy', 'asmr'],
  },
}
const VOICE_KEY = argValue('--voice') || 'selene'
const VOICE = VOICES[VOICE_KEY]
if (!VOICE) throw new Error('未知音色：' + VOICE_KEY)
const OUT_DIR = argValue('--out')
  ? resolve(ROOT, argValue('--out'))
  : resolve(ROOT, 'apps/miniprogram/src/assets/voice-feedback')
const MODEL = argValue('--model') || process.env.FISH_MODEL || 's2.1-pro-free'
const APPLY = process.argv.includes('--apply')
const FORCE = process.argv.includes('--force')
const COMPRESS = !process.argv.includes('--no-compress')

const CLIPS = [
  { key: 'first-standard', outcome: 'first', dimension: 'standard', emotion: 'happy', text: '开局漂亮，读得很地道！' },
  { key: 'first-accuracy', outcome: 'first', dimension: 'accuracy', emotion: 'happy', text: '第一遍就读那么准，真不错！' },
  { key: 'first-fluency', outcome: 'first', dimension: 'fluency', emotion: 'happy', text: '真流利，开局漂亮！' },
  { key: 'newhigh-standard', outcome: 'newHigh', dimension: 'standard', emotion: 'excited', text: '地道像母语者，刷新最佳！' },
  { key: 'newhigh-accuracy', outcome: 'newHigh', dimension: 'accuracy', emotion: 'excited', text: '精准度拉满，超越前高了！' },
  { key: 'newhigh-fluency', outcome: 'newHigh', dimension: 'fluency', emotion: 'excited', text: '越来越流利了，最佳记录刷新了！' },
  { key: 'keep-standard', outcome: 'keep', dimension: 'standard', emotion: 'optimistic', text: '虽然没有突破前高，但是依然地道！' },
  { key: 'keep-accuracy', outcome: 'keep', dimension: 'accuracy', emotion: 'optimistic', text: '读得够精准，不过比上次还差一点！' },
  { key: 'keep-fluency', outcome: 'keep', dimension: 'fluency', emotion: 'optimistic', text: '依然流利，再读准一点就能突破前高啦！' },
]

function fishEnv() {
  const key = String(process.env.FISH_API_KEY || '').trim()
  if (!key) throw new Error('缺少 FISH_API_KEY：先写进 .env.local')
  return {
    key,
    baseUrl: (process.env.FISH_BASE_URL || 'https://api.fish.audio').replace(/\/+$/, ''),
    proxy: (process.env.FISH_PROXY_URL || '').replace(/^socks5:\/\//, 'socks5h://') || undefined,
  }
}

function synthesize(env, clip) {
  const body = JSON.stringify({
    text: '[' + clip.emotion + '] ' + clip.text,
    reference_id: VOICE.id,
    format: 'mp3',
    mp3_bitrate: 64,
    language: 'zh-CN',
  })
  const url = new URL(env.baseUrl + '/v1/tts')
  return new Promise((resolvePromise, reject) => {
    const req = request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname,
        method: 'POST',
        agent: env.proxy ? new SocksProxyAgent(env.proxy) : undefined,
        headers: {
          Authorization: 'Bearer ' + env.key,
          'Content-Type': 'application/json',
          model: MODEL,
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const data = Buffer.concat(chunks)
          if (res.statusCode !== 200) {
            reject(new Error('Fish ' + res.statusCode + '：' + data.toString('utf8').slice(0, 400)))
            return
          }
          if (res.headers['content-type'] && !String(res.headers['content-type']).includes('audio')) {
            reject(new Error('Fish 没有返回音频：' + data.toString('utf8').slice(0, 200)))
            return
          }
          resolvePromise(data)
        })
      },
    )
    req.setTimeout(120_000, () => req.destroy(new Error('Fish 超过 120s 没有返回')))
    req.on('error', reject)
    req.end(body)
  })
}

async function main() {
  const env = fishEnv()
  const model = { id: VOICE.id, title: VOICE.title }
  console.log('音色 key：' + VOICE_KEY)
  console.log('音色：' + model.title + '（' + model.id + '）')
  console.log('模型：' + MODEL + ' · 9 条 · mp3 64kbps')
  for (const clip of CLIPS) {
    console.log('  ' + clip.key + ' [' + clip.emotion + '] ' + clip.text)
  }
  if (!APPLY) {
    console.log('\n只报告，未请求 Fish。真合成请加 --apply（会调用接口 / 额度）。')
    return
  }
  await mkdir(OUT_DIR, { recursive: true })
  const manifestPath = resolve(OUT_DIR, 'manifest.json')
  let old = null
  try { old = JSON.parse(await readFile(manifestPath, 'utf8')) } catch { /* 首次生成 */ }

  for (const clip of CLIPS) {
    const outPath = resolve(OUT_DIR, clip.key + '.mp3')
    if (!FORCE && old?.clips?.some((x) => x.key === clip.key && x.text === clip.text && x.voiceId === VOICE.id)) {
      console.log('· 跳过（manifest 已记录同一文案/音色）：' + clip.key)
      continue
    }
    let data = null
    let lastErr = null
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        data = await synthesize(env, clip)
        break
      } catch (err) {
        lastErr = err
        console.warn('· ' + clip.key + ' 第 ' + attempt + ' 次失败：' + (err?.message || err))
        if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1000))
      }
    }
    if (!data) throw lastErr || new Error(clip.key + ' 没有生成音频')
    const rawTmp = outPath + '.raw.tmp'
    const tmp = outPath + '.tmp'
    await writeFile(rawTmp, data)
    if (COMPRESS) {
      try {
        execFileSync('ffmpeg', [
          '-hide_banner', '-loglevel', 'error', '-y', '-i', rawTmp,
          '-map_metadata', '-1', '-codec:a', 'libmp3lame', '-b:a', '32k',
          '-ar', '22050', '-ac', '1', tmp,
        ])
        await unlink(rawTmp)
        await rename(tmp, outPath)
      } catch (err) {
        await unlink(rawTmp).catch(() => {})
        throw new Error('ffmpeg 压缩失败（需要本机有 ffmpeg；或加 --no-compress）：' + (err?.message || err))
      }
    } else {
      await rename(rawTmp, outPath)
    }
    console.log('✓ ' + clip.key + '.mp3 · ' + (await readFile(outPath)).length + ' bytes' + (COMPRESS ? ' · 32kbps/22050Hz' : ' · 64kbps/44100Hz'))
  }

  const manifest = {
    provider: 'fish-audio',
    model: MODEL,
    voiceKey: VOICE_KEY,
    voiceId: VOICE.id,
    voiceTitle: VOICE.title,
    voiceTags: VOICE.tags,
    format: 'mp3',
    mp3Bitrate: COMPRESS ? 32 : 64,
    sampleRate: COMPRESS ? 22050 : 44100,
    channels: 1,
    sourceBitrate: 64,
    compressed: COMPRESS,
    language: 'zh-CN',
    emotionTags: { first: 'happy', newHigh: 'excited', keep: 'optimistic' },
    generatedAt: new Date().toISOString(),
    clips: CLIPS.map((clip) => ({
      key: clip.key,
      outcome: clip.outcome,
      dimension: clip.dimension,
      emotion: clip.emotion,
      text: clip.text,
      file: clip.key + '.mp3',
      voiceId: VOICE.id,
    })),
  }
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  console.log('manifest → ' + manifestPath)
}

main().catch((err) => {
  console.error(err?.stack || err)
  process.exitCode = 1
})
