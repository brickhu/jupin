/**
 * ⭐ **词典**：查一个词的完整信息（音标 / 义项 / 例句 / 变体 / 助记 / AI 释义），并**本地缓存**。
 *
 * ## 数据从哪来（2026-12-14 改）
 *
 * 现在走**我们自己的服务端** `GET /api/dict/:word`（`lib/api/client.ts` 的 `lookupDict`）：
 *   服务端先查词库 → 未命中从有道 jsonapi 拉 → 解析写库 → 返回；
 *   有道查不到就回 `entry: null`（**纯词典 API，不拿正文兜底**）。
 *
 * ⚠️ 端上**不再直连 `dict.youdao.com`**：
 *   · 不用再配 `request` 合法域名（有道那个域从 request 栏可以撤了）；
 *   · 同一个词在别人手机上查过，这次就是服务端缓存命中；
 *   · 给词卡加字段（变体 / 助记 / AI 释义）不用等用户升级小程序。
 *
 * ## 本地缓存
 *
 * 服务端已经缓存了，这里再存一份是为了**同一次使用里不重复发请求**、
 * 以及切页/重开词卡时秒开：
 * · 按**词**存，上限 300 词（超了丢最早写的 —— obj key 顺序即写入顺序）；
 * · 有效期 30 天；
 * · 存的是**解析后的结构**，不是原始 JSON。
 *
 * ⚠️ 缓存键是 `jushuo.dict.v2`：v1 存的是旧结构（没有变体/助记），
 *    两个结构混在一个键里会让旧词卡缺字段。
 */

import {
  VOCAB_CLIENT_CACHE_DAYS,
  VOCAB_CLIENT_CACHE_WORDS,
  type DictAudioRefs,
  type DictEntryView,
} from '@jushuo/shared'

import { lookupDict } from './client'
import { COPY } from '../../copy/zh-CN'

export interface DictSentence {
  en: string
  zh: string
}

export interface DictVariantView {
  name: string
  value: string
}

export interface DictEntry {
  /** 美音 / 英音（词典给的音标，不带斜杠） */
  usphone: string
  ukphone: string
  /** 全部义项，每条形如「v. 回想起，记得；记起…」 */
  senses: string[]
  /** 双语例句（最多 3 条） */
  sents: DictSentence[]
  /** 变体：复数 / 比较级… */
  variants: DictVariantView[]
  /** 助记（谐音 / 词根，最多 2 条） */
  mnemonics: string[]
  /** AI 释义（纯文本；没有就是空串） */
  aiDefinition: string
  /** 词典原形（seashells → seashell） */
  headword: string
  /** 英美发音（我们自己的静态存储；null = 没存到，播放时回退直连/TTS） */
  audio: DictAudioRefs
  /** 写入时间（ms）—— 过期判断用 */
  at: number
}

const STORAGE_KEY = 'jushuo.dict.v3'
/** 缓存上限：300 词 ≈ 每个 1–2KB，几百 KB 以内（常量在 shared/vocab.ts） */
const MAX_WORDS = VOCAB_CLIENT_CACHE_WORDS
/** 有效期：30 天 */
const TTL_MS = VOCAB_CLIENT_CACHE_DAYS * 24 * 60 * 60 * 1000

/** 本次运行的内存缓存（避免每次读 storage） */
let mem: Record<string, DictEntry> | null = null
/** 在途查词：同一词的并发调用共用一条 Promise（连续短按 / 词卡同时查词只发一次请求） */
const inflight = new Map<string, Promise<{ entry: DictEntry | null; error?: string }>>()

function load(): Record<string, DictEntry> {
  if (mem) return mem
  try {
    const raw = wx.getStorageSync(STORAGE_KEY) as Record<string, DictEntry> | string | undefined
    mem =
      typeof raw === 'string'
        ? ((JSON.parse(raw) as Record<string, DictEntry>) ?? {})
        : ((raw as Record<string, DictEntry>) ?? {})
  } catch {
    mem = {}
  }
  return mem
}

function save(): void {
  if (!mem) return
  try {
    /** 超上限就丢最早写进来的（对象 key 顺序 = 写入顺序） */
    const keys = Object.keys(mem)
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_WORDS))) delete mem[k]
    wx.setStorageSync(STORAGE_KEY, mem)
  } catch {
    /* 存储满了不该影响查词 */
  }
}

/** 运行环境切换时清空词典内存缓存与落盘缓存。 */
export function clearDictCache(): void {
  mem = null
  inflight.clear()
  try {
    wx.removeStorageSync(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

/** 只留字母/连字符（词典查的是词形） */
function cleanWord(raw: string): string {
  return String(raw ?? '')
    .replace(/[^A-Za-z'-]/g, '')
    .trim()
    .toLowerCase()
}

/** 服务端的词条 → 端上缓存/渲染用的形状（只做字段改名，不加工内容） */
export function toDictEntry(view: DictEntryView): DictEntry {
  return {
    usphone: view.phonetic.us,
    ukphone: view.phonetic.uk,
    senses: view.senses,
    sents: view.examples,
    variants: view.variants,
    mnemonics: view.mnemonics,
    aiDefinition: view.aiDefinition,
    headword: view.headword,
    audio: view.audio,
    at: Date.now(),
  }
}

/**
 * 查一个词。命中本地缓存直接返回（**不发网络**）；否则调服务端并写缓存。
 *
 * ⚠️ **失败要带原因**：`error` 是给界面的那句话 ——
 *    "没展示"分不清是没网、服务端挂了、还是词典真没有，而处理方式不同。
 */
export function lookupWord(
  raw: string,
): Promise<{ entry: DictEntry | null; error?: string }> {
  const word = cleanWord(raw)
  if (!word) return Promise.resolve({ entry: null, error: COPY.messages.lib.apiDict.lookupWordError })

  const store = load()
  const hit = store[word]
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve({ entry: hit })

  /**
   * ⭐ **同一词的查词还在路上**：后来者直接等这一条，不再打一次 `/api/dict/:word`。
   *   连续短按 / 词卡与短按撞车都走这里；请求结束（成功或失败）就释放，失败可重试。
   */
  const running = inflight.get(word)
  if (running) return running

  const task = (async (): Promise<{ entry: DictEntry | null; error?: string }> => {
    try {
      const { entry } = await lookupDict(word)
      if (!entry) return { entry: null, error: COPY.messages.lib.apiDict.lookupWordError2 }
      const parsed = toDictEntry(entry)
      store[word] = parsed
      save()
      return { entry: parsed }
    } catch (err) {
      return { entry: null, error: (err as Error)?.message || COPY.messages.lib.apiDict.lookupWord }
    } finally {
      inflight.delete(word)
    }
  })()
  inflight.set(word, task)
  return task
}

/** 已缓存的词条数（自检/调试用） */
export function dictCacheSize(): number {
  return Object.keys(load()).length
}
