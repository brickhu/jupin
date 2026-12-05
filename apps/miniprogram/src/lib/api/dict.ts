/**
 * ⭐ **词义兜底查询** —— 词表里 `meaning` 为空时，现查一条中文释义。
 *
 * ## 为什么需要
 *
 * 释义本来在**内容生成时**用 ECDICT 烘进词表（`ArticleWordItem.meaning`）。
 * 但实测本地句库：**IPA 都有，虚词（that / you / are / always）的 meaning 是空的** ——
 * 生成那一步没给功能词填释义，于是点词面板上是一片空白。
 *
 * ## 为什么是这一个接口
 *
 * 实测（2026-12-05）：
 *   · 有道 `dict.youdao.com/suggest` ✅ 200 / JSON / **无需 key**，返回中文释义
 *     （`data.entries[0].explain`，形如「det. 那，那个；那，那种」）；
 *   · Free Dictionary API ❌ 只有**英文**释义，且音频已经不可用；
 *   · ECDICT 要在端侧查表，76 万词条（几十 MB）—— 小程序装不下。
 *
 * ⚠️⚠️ **必须配 `request` 合法域名**：小程序后台 → 开发设置 → 服务器域名 →
 *    **request 合法域名** 加 `https://dict.youdao.com`。
 *    （发音那条加的是 **downloadFile** 那一栏，同一个域，一次配两栏就都通了。）
 *
 * ⚠️ 这是**兜底**，不是主路径：绝大多数词在词表里就有释义，不该为一句释义多跑一次网络。
 *    返回的释义是**词典义**（不是"这句里的意思"）—— 所以只在没有语境义时才用它补。
 */

/** 词 → 释义（同一次运行内缓存；空串表示查过但没有，不重复查） */
const cache = new Map<string, string>()

/** 只留字母/连字符（词典查的是词形，不带标点） */
function cleanWord(raw: string): string {
  return String(raw ?? '')
    .replace(/[^A-Za-z'-]/g, '')
    .trim()
    .toLowerCase()
}

/**
 * 把词典的长释义压到**卡片能放的一行**。
 * ⚠️ 只取前两条义项（'；' 或 ';' 分隔）——「det. 那，那个；那，那种；…」后面全是重复。
 * ⚠️ 去掉词性前缀（`det.` `pron.` `adv.`）：面板上已经显示音标，词性对用户是噪音。
 */
export function shortMeaning(explain: string): string {
  const body = String(explain ?? '')
    .replace(/^[a-z]+\.\s*/i, '')
    .trim()
  const senses = body
    .split(/[；;]/)
    .map((x) => x.trim())
    .filter(Boolean)
  const picked = senses.slice(0, 2).join('；')
  const text = picked || body
  return text.length > 40 ? text.slice(0, 40) + '…' : text
}

/**
 * 查一个词的中文释义；查不到 / 超时 / 没配域名都返回空串（调用方回落到原文案）。
 * ⚠️ 自带 4 秒超时：词典慢不能把词卡一直挂在"查询中…"。
 */
export function lookupMeaning(raw: string): Promise<string> {
  const word = cleanWord(raw)
  if (!word) return Promise.resolve('')
  const hit = cache.get(word)
  if (hit !== undefined) return Promise.resolve(hit)

  return new Promise<string>((resolve) => {
    let settled = false
    const done = (v: string): void => {
      if (settled) return
      settled = true
      cache.set(word, v)
      resolve(v)
    }
    const timer = setTimeout(() => done(''), 4000)
    try {
      wx.request({
        url: 'https://dict.youdao.com/suggest?num=1&doctype=json&le=en&q=' + encodeURIComponent(word),
        timeout: 4000,
        success: (res) => {
          clearTimeout(timer)
          const data = res.data as { data?: { entries?: { explain?: string }[] } } | string
          let explain = ''
          if (typeof data === 'string') {
            try {
              explain = (JSON.parse(data) as { data?: { entries?: { explain?: string }[] } }).data?.entries?.[0]?.explain ?? ''
            } catch {
              explain = ''
            }
          } else {
            explain = data?.data?.entries?.[0]?.explain ?? ''
          }
          done(explain ? shortMeaning(explain) : '')
        },
        fail: () => {
          clearTimeout(timer)
          done('')
        },
      })
    } catch {
      clearTimeout(timer)
      done('')
    }
  })
}
