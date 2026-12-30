/**
 * ⭐ 句子知识点的生成（2026-12-30 精简）：一次调用同时返回“读法 + 一段建议”。
 *
 *   · `reading` —— 英语老师在原句上用行内标记定读法（意群、停顿、重读、弱读、连读、失爆）。
 *     这仍是中间草稿：落盘前代码用 `readingWordMarks` 拆进 `words[].stress / pauseAfter / after`，
 *     不另存 reading 字符串。
 *   · `tips` —— 一段用 `1. 2. 3.` 编号的学习建议，**每条单独一行**，最多 5 条、总长不超过 120 字符；
 *     有就写，没有就是空字符串。只写真正有效的知识点，不为了凑数硬写。
 *
 * ⚠️ 不再生成 pronunciation / grammar / lexis 三组数组，也不再做审校调用；
 *    读法必须先通过 shared `validateReading`，建议由 `normalizeStudyTips` 做格式与上限校验。
 */

import { readFileSync } from 'node:fs'

import { validateReading } from '@jushuo/shared'

import { chatJson } from './llm'

export const MAX_STUDY_TIPS = 5
export const MAX_STUDY_TIPS_CHARS = 120

/**
 * 唯一提示词：英语老师定读法 + 写一段建议。
 * skill 打包版的同文文件在 prompts/study.md（由 JUPIN_STUDY_PROMPT_FILE 指过来）。
 */
export const STUDY_SYSTEM = `你是一位教中国学习者朗读的英语老师。你的目标是帮学生建立正确的发音、读出自然的节奏，并在需要时给出一小段真正有用的提示。

一次处理一句英文原句，只输出两部分：

【reading：怎么读】
在句子上直接用下面这套通行的行内符号标出读法。可用符号只有这几种：
- 重读：把重读的词用 ** 包起来，如 **word**
- 弱读：把弱读的词用 ~~ 包起来，如 ~~word~~
- 连读：在两个词之间写 ‿（不带空格），如 want‿it
- 失爆：把不爆破的音用圆括号括起来，如 Don'(t) know
- 停顿：**只在原句没有标点、但确实需要换口气或把一个长句拆开的地方**写“空格 + / + 空格”（例如长主语之后、从句开始前）。逗号、句号、分号、冒号、问号、感叹号本身已经表示停顿，这些标点后面不要再写 /

只标真正值得提醒学生的：
- 意群按自然的停顿切，别把句子切得零零碎碎
- 标点已经表示的停顿不要重复标；需要标时才用 /
- 重读是这句话的重心，不要每个实词都加粗；弱读是语流里读得轻、短的词
- 连读、失爆只标真正要提醒的点；拿不准的宁可不标
- 没有要标的，就原样返回句子

【tips：一段学习建议】
只写真正有效、能帮到朗读或理解的知识点。有就写，没有就写空字符串 ""，绝不要为了凑数硬写。
- 必须是**一段文本**，用 "1. ... 2. ... 3. ..." 编号罗列，**每条单独一行**；最多 ${MAX_STUDY_TIPS} 条；整段不超过 ${MAX_STUDY_TIPS_CHARS} 个字符（含编号、标点和换行）。
- 只挑最有价值的 1–${MAX_STUDY_TIPS} 个点；短句 / 简单句可以 0 条或 1 条，长句也不要超过 ${MAX_STUDY_TIPS} 条。
- 每条只讲一个点，具体、简短、说人话；可讲容易读错的音 / 连读、真正影响理解的句型、容易误解的词或短语。
- 不要复述朗读标记（不要写“这里重读 / 这里停顿 / 这里连读”）；不要复述译文；不要写“多听多练”这类泛泛鼓励、背景百科或学习计划。
- 拿不准就不写，不要编音标或用法；不新增原文没有的信息。

硬性要求：
- reading 去掉符号后必须和原句的大小写、拼写、标点、词序逐字一致
- reading 里的 ** 和 ~~ 要成对、不能重叠；/ 只能用在两个意群之间
- 只输出 JSON，不要 Markdown 代码块，不要额外解释：{"reading":"标好的句子","tips":"1. ..."}；没有建议时 tips 为 ""`

function promptOf(envName: string, fallback: string): string {
  const file = process.env[envName]
  if (!file) return fallback
  const text = readFileSync(file, 'utf8').trim()
  if (!text) throw new Error(envName + ' 指向的提示词文件是空的：' + file)
  return text
}

const MAX_ATTEMPTS = 2

export interface StudyTipsResult {
  text: string
  errors: string[]
}

/**
 * 校验并归一一段学习建议：
 *   · 空串合法（没有值得讲的就留空）；
 *   · 非空必须是 `1. ... 2. ...` 连续编号，每条非空，最多 5 条，整段最多 120 字符；
 *   · 每条单独一行：`1. ...\n2. ...`；每条内部连续空白合并为单个空格。
 */
export function normalizeStudyTips(raw: unknown): StudyTipsResult {
  if (raw === undefined || raw === null) return { text: '', errors: [] }
  if (typeof raw !== 'string') return { text: '', errors: ['tips 必须是字符串'] }
  const source = raw.replace(/\r\n?/g, '\n').trim()
  if (source === '') return { text: '', errors: [] }

  const matches: Array<{ num: number; start: number; contentStart: number }> = []
  const re = /(?:^|\s)(\d+)\.(?:\s+|$)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(source)) !== null) {
    const start = match.index + (/\s/.test(match[0].charAt(0)) ? 1 : 0)
    matches.push({ num: Number(match[1]), start, contentStart: match.index + match[0].length })
  }
  if (matches.length === 0 || matches[0]!.start !== 0) {
    return { text: '', errors: ['tips 非空时必须用 "1. ..." 编号罗列'] }
  }

  const errors: string[] = []
  const items: string[] = []
  for (let i = 0; i < matches.length; i++) {
    const current = matches[i]!
    if (current.num !== i + 1) errors.push('tips 编号必须从 1 开始连续递增')
    const end = i + 1 < matches.length ? matches[i + 1]!.start : source.length
    const item = source.slice(current.contentStart, end).replace(/\s+/g, ' ').trim()
    if (item === '') errors.push('tips 第 ' + (i + 1) + ' 条为空')
    items.push(item)
  }
  if (matches.length > MAX_STUDY_TIPS) {
    errors.push('tips 最多 ' + MAX_STUDY_TIPS + ' 条（当前 ' + matches.length + ' 条）')
  }
  const canonical = items.map((item, i) => `${i + 1}. ${item}`).join('\n')
  const chars = Array.from(canonical).length
  if (chars > MAX_STUDY_TIPS_CHARS) {
    errors.push('tips 最多 ' + MAX_STUDY_TIPS_CHARS + ' 个字符（当前 ' + chars + ' 个）')
  }
  return errors.length > 0 ? { text: '', errors } : { text: canonical, errors: [] }
}

export interface StudyDraft {
  /** 只用于校验与写进 words 的中间读法草稿，**不进最终 JSON** */
  reading: string
  /** 一段编号学习建议（每条一行，最多 5 条，可为空串） */
  tips: string
}

/** 一次模型调用：读法 + 一段短建议；读法或建议不合规时带着错误反馈重试一次 */
export async function generateStudy(text: string): Promise<StudyDraft> {
  let feedback = ''
  let lastErrors: string[] = []
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const raw = await chatJson<{ reading?: unknown; tips?: unknown }>([
      { role: 'system', content: promptOf('JUPIN_STUDY_PROMPT_FILE', STUDY_SYSTEM) },
      { role: 'user', content: '原句：' + text + (feedback ? '\n\n' + feedback : '') },
    ])
    const reading = typeof raw.reading === 'string' ? raw.reading.trim() : ''
    const tips = normalizeStudyTips(raw.tips)
    lastErrors = [...validateReading(reading, text), ...tips.errors]
    if (lastErrors.length === 0) return { reading, tips: tips.text }
    feedback =
      '上一次输出没有通过校验：' + lastErrors.join('；') +
      '。请只返回改正后的 JSON：{"reading":"标好的句子","tips":"1. ..."}；每条建议单独一行，没有建议时 tips 为 ""。'
  }
  throw new Error('读法 / 建议两次都没有通过校验：' + lastErrors.join('；'))
}
