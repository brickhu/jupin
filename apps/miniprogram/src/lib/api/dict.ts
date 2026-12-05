/**
 * ⭐ **词典**：查一个词的完整信息（音标 / 全部义项 / 双语例句），并**本地缓存**。
 *
 * ## 用哪个接口
 *
 * `https://dict.youdao.com/jsonapi?q=<word>` —— 实测 200 / JSON / **无需 key**，
 * 一次给全：`ec.word[0].usphone|ukphone`（音标）、`trs[].tr[].l.i[]`（义项）、
 * `blng_sents_part['sentence-pair'][]`（双语例句）。
 *
 * ⚠️ 为什么不用 `suggest`：那个只给一条**被截断**的 `explain`（末尾就是 "..."），
 *    而用户要的是"完整展示"。
 * ⚠️ 单次响应约 90KB（gzip 后小得多），所以**必须缓存**：同一个词只拉一次。
 *
 * ## 缓存
 *
 * 两级：模块内存（本次运行）→ Storage（跨启动），键 `jushuo.dict.v1`。
 * · 按**词**存，上限 300 词（超了丢最早写的 —— obj key 顺序即写入顺序）；
 * · 有效期 30 天（词典义不会天天变，但也不能永久留）；
 * · 存的是**解析后的结构**，不是原始 JSON（原始那份 90KB，存 300 个就是 27MB）。
 *
 * ⚠️⚠️ **必须配 `request` 合法域名**：小程序后台 → 开发设置 → 服务器域名 →
 *    **request 合法域名** 加 `https://dict.youdao.com`。
 *    （发音走 downloadFile 栏，同一个域，两栏都要加。）
 */

export interface DictSentence {
  en: string
  zh: string
}

export interface DictEntry {
  /** 美音 / 英音（词典给的音标，不带斜杠） */
  usphone: string
  ukphone: string
  /** 全部义项，每条形如「v. 回想起，记得；记起…」 */
  senses: string[]
  /** 双语例句（最多 3 条） */
  sents: DictSentence[]
  /** 写入时间（ms）—— 过期判断用 */
  at: number
}

const STORAGE_KEY = 'jushuo.dict.v1'
/** 缓存上限：300 词 ≈ 每个 1–2KB，几百 KB 以内 */
const MAX_WORDS = 300
/** 有效期：30 天 */
const TTL_MS = 30 * 24 * 60 * 60 * 1000
/** 例句最多取几条（再多卡片就太长了） */
const MAX_SENTS = 3

/** 本次运行的内存缓存（避免每次读 storage） */
let mem: Record<string, DictEntry> | null = null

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

/** 只留字母/连字符（词典查的是词形） */
function cleanWord(raw: string): string {
  return String(raw ?? '')
    .replace(/[^A-Za-z'-]/g, '')
    .trim()
    .toLowerCase()
}

/** 从 jsonapi 的响应里抽出我们要的三样（结构见文件头） */
export function parseDictEntry(json: unknown): DictEntry | null {
  const d = json as {
    ec?: { word?: { usphone?: string; ukphone?: string; trs?: { tr?: { l?: { i?: string[] } }[] }[] }[] }
    blng_sents_part?: { 'sentence-pair'?: { sentence?: string; 'sentence-translation'?: string }[] }
  }
  const w = d?.ec?.word?.[0]
  if (!w) return null
  const senses: string[] = []
  for (const tr of w.trs ?? []) {
    for (const one of tr.tr ?? []) {
      for (const line of one.l?.i ?? []) {
        /**
         * ⭐ **按「；」拆成逐条义项**：词典给的是「v. 回想起，记得；记起，忆起…」一整串，
         *    拆开之后每行一条，卡片里才读得动（内容一条都不丢）。
         */
        for (const part of String(line ?? '').split(/[；;]/)) {
          const t = part.trim()
          if (t) senses.push(t)
        }
      }
    }
  }
  const sents: DictSentence[] = []
  for (const s of d?.blng_sents_part?.['sentence-pair'] ?? []) {
    const en = String(s?.sentence ?? '').trim()
    const zh = String(s?.['sentence-translation'] ?? '').trim()
    if (en && zh) sents.push({ en, zh })
    if (sents.length >= MAX_SENTS) break
  }
  if (senses.length === 0 && sents.length === 0) return null
  return {
    usphone: String(w.usphone ?? '').trim(),
    ukphone: String(w.ukphone ?? '').trim(),
    senses,
    sents,
    at: Date.now(),
  }
}

/**
 * 查一个词。命中缓存直接返回（**不发网络**）；否则拉 jsonapi 并写入缓存。
 *
 * ⚠️ **失败要带原因**：`error` 是给界面的（也可能是给排查的）那句话 ——
 *    "没展示"分不清是域名没配、网络断了、还是解析失败，而这三种处理方式不同。
 *    `wx.request` 的 `fail` 里 `errMsg` 会明说 `url not in domain list` 这类。
 */
export function lookupWord(raw: string): Promise<{ entry: DictEntry | null; error?: string }> {
  const word = cleanWord(raw)
  if (!word) return Promise.resolve({ entry: null, error: '空词' })

  const store = load()
  const hit = store[word]
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve({ entry: hit })

  return new Promise<{ entry: DictEntry | null; error?: string }>((resolve) => {
    let settled = false
    const done = (v: DictEntry | null, error?: string): void => {
      if (settled) return
      settled = true
      resolve({ entry: v, error })
    }
    const timer = setTimeout(() => done(null, '请求超时'), 6000)
    try {
      wx.request({
        url: 'https://dict.youdao.com/jsonapi?q=' + encodeURIComponent(word),
        timeout: 6000,
        success: (res) => {
          clearTimeout(timer)
          let body = res.data as unknown
          if (typeof body === 'string') {
            try {
              body = JSON.parse(body)
            } catch {
              done(null, '返回的不是 JSON')
              return
            }
          }
          const entry = parseDictEntry(body)
          if (entry) {
            store[word] = entry
            save()
          }
          done(entry, entry ? undefined : '词典里查不到这个词')
        },
        fail: (err) => {
          clearTimeout(timer)
          done(null, String((err as { errMsg?: string })?.errMsg ?? '请求失败'))
        },
      })
    } catch (e) {
      clearTimeout(timer)
      done(null, (e as Error)?.message ?? '请求异常')
    }
  })
}

/** 已缓存的词条数（自检/调试用） */
export function dictCacheSize(): number {
  return Object.keys(load()).length
}
