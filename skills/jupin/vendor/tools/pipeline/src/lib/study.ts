/**
 * ⭐ 句子知识点 v2 的生成（2026-12-26 定）：读法 → 讲解，先后不能反。
 *
 *   ① `buildReading(text)` —— 英语老师先定“怎么读”：意群、停顿、重读、弱读、连读、失爆，
 *      用行内标记写在原句上。**这只是中间草稿**：落盘前代码用 `readingWordMarks` 把它拆进
 *      `words[].stress / pauseAfter / after`，不另存 reading 字符串。
 *   ② `buildLesson(text, reading)` —— 读法冻结之后，再以老师身份写 pronunciation（只讲 how）、
 *      grammar（五大句型知识点）、lexis（重点词与短语知识点）。
 *
 * ⚠️ 有就写，没有不要硬编：pronunciation 可以是空串，grammar / lexis 可以是空数组。
 * ⚠️ 两个阶段互相独立调用；读法不通过校验绝不往下走，更不回退成旧的音素规则。
 */

import { readFileSync } from 'node:fs'

import {
  STUDY_SCHEMA_VERSION,
  validateArticleStudy,
  validateReading,
  type ArticleStudy,
} from '@jushuo/shared'

import { chatJson } from './llm'

/**
 * 第一步的提示词：英语老师的角色与目标 + 只做读法判断。
 * skill 打包版的同文文件在 prompts/reading.md（由 JUPIN_READING_PROMPT_FILE 指过来）。
 */
export const STUDY_READING_SYSTEM = `你是一位教中国学习者朗读的英语老师。你的目标是帮学生建立正确的发音、读出自然的节奏。

现在只做“怎么读”这一步：给一句英文，在句子上直接用下面这套通行的行内符号标出读法。不要讲语法，也不要讲词义。

可用符号只有这几种：
- 重读：把重读的词用 ** 包起来，如 **word**
- 弱读：把弱读的词用 ~~ 包起来，如 ~~word~~
- 连读：在两个词之间写 ‿（不带空格），如 want‿it
- 失爆：把不爆破的音用圆括号括起来，如 Don'(t) know
- 停顿：在停顿处写“空格 + / + 空格”，如 past, / when

只标真正值得提醒学生的：
- 意群按自然的停顿切，别把句子切得零零碎碎
- 重读是这句话的重心，不要每个实词都加粗；弱读是语流里读得轻、短的词
- 连读、失爆只标真正要提醒的点；拿不准的宁可不标
- 没有要标的，就原样返回句子

硬性要求：
- 除了上述符号，原句的大小写、拼写、标点和词序一个字都不能改；去掉符号后必须和原句完全一样
- ** 和 ~~ 要成对、不能重叠；/ 只能用在两个意群之间
- 只输出 JSON：{"reading":"标好的句子"}`

/**
 * 第二步的提示词：老师收到原句 + 已定读法，写三类讲解。
 * skill 打包版的同文文件在 prompts/lesson.md（由 JUPIN_LESSON_PROMPT_FILE 指过来）。
 */
export const STUDY_LESSON_SYSTEM = `你是一位教中国学习者朗读的英语老师。你的目标是帮学生：
1. 建立正确的发音，把句子读得自然；
2. 真正看懂这句话的语法结构；
3. 理解并会用句中的重点词汇和短语。
你的学生是想练口语的普通学习者，不是语言学专业学生。用具体、好懂的话讲；术语用到了就解释；没把握的不要编。

你会收到一句英文原句，以及已经定好的读法（用 **重读**、~~弱读~~、‿连读、(t) 失爆、/ 停顿 标在原句上）。
读法是既定事实：讲解必须和它一致，不能改它，也不能另定一套读法。

只输出一个 JSON 对象，包含三个字段：

"pronunciation"：给学生的朗读技巧（字符串，用 1. 2. 3. 编号；可以空字符串）。
  · 只写“具体怎么读”：嘴怎么动、舌位、母语者实际听起来像什么。
  · 已经把哪里停顿、重读、弱读、连读、失爆标出来了，不要把标记再翻译成文字（例如“past 后面的 / 表示停顿”“judge 重读”这种不要写）；写不出新东西就不写。
  · 有要讲的，要讲具体怎么做；没有就 ""。

"grammar"：语法知识点数组（没有就 []）。
  · 按分句拆成几条：每条 {"text":"主句","pattern":"SVO","quote":"原文的连续片段","note":"老师口吻的讲解"}
  · text 是这一条的短标题，如“主句”“when 从句”
  · pattern 只能是 SV、SVO、SVC、SVOO、SVOC 之一
  · quote 必须是原句里逐字存在的连续片段
  · note 讲清这个分句的结构；时态、指代、省略等讲在对应的 note 里
  · 有就写，没有不要硬编

"lexis"：重点词汇和短语的数组（没有就 []）。
  · 每条 {"kind":"word"|"phrase","text":"要讲的词或短语","quote":"原句里逐字的对应片段","note":"..."}
  · note 要讲清它在这句里的意思，以及常用搭配或用法，不要只抄词典
  · 只挑真的值得讲的重点，不要把每个词都列上；有就写，没有不要硬编

只输出 JSON，不要 Markdown 代码块，不要额外解释。`

function promptOf(envName: string, fallback: string): string {
  const file = process.env[envName]
  if (!file) return fallback
  const text = readFileSync(file, 'utf8').trim()
  if (!text) throw new Error(envName + ' 指向的提示词文件是空的：' + file)
  return text
}

const MAX_ATTEMPTS = 2

/** 第一次 LLM 调用：只定读法，返回带行内标记的原句 */
export async function buildReading(text: string): Promise<string> {
  let feedback = ''
  let lastErrors: string[] = []
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const raw = await chatJson<{ reading?: unknown }>([
      { role: 'system', content: promptOf('JUPIN_READING_PROMPT_FILE', STUDY_READING_SYSTEM) },
      { role: 'user', content: feedback ? text + '\n\n' + feedback : text },
    ])
    const reading = typeof raw.reading === 'string' ? raw.reading.trim() : ''
    lastErrors = validateReading(reading, text)
    if (lastErrors.length === 0) return reading
    feedback = '上一次输出没有通过校验：' + lastErrors.join('；') + '。请只返回改正后的 JSON：{"reading":"..."}'
  }
  throw new Error('读法标注两次都没有通过校验：' + lastErrors.join('；'))
}

/** 第二次 LLM 调用：基于冻结的 reading 写朗读技巧 / 语法 / 词汇短语 */
export async function buildLesson(text: string, reading: string): Promise<ArticleStudy> {
  let feedback = ''
  let lastErrors: string[] = []
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const user =
      '原句：' + text + '\n已确定的读法：' + reading + (feedback ? '\n\n' + feedback : '')
    const raw = await chatJson<Record<string, unknown>>([
      { role: 'system', content: promptOf('JUPIN_LESSON_PROMPT_FILE', STUDY_LESSON_SYSTEM) },
      { role: 'user', content: user },
    ])
    const candidate = {
      schemaVersion: STUDY_SCHEMA_VERSION,
      pronunciation: raw.pronunciation,
      grammar: raw.grammar,
      lexis: raw.lexis,
    }
    lastErrors = validateArticleStudy(candidate, text)
    if (lastErrors.length === 0) return candidate as unknown as ArticleStudy
    feedback =
      '上一次输出没有通过校验：' + lastErrors.join('；') + '。请只返回改正后的 JSON：' +
      '{"pronunciation":"...","grammar":[...],"lexis":[...]}'
  }
  throw new Error('知识点讲解两次都没有通过校验：' + lastErrors.join('；'))
}

export interface StudyDraft {
  /** 只用于校验与写进 words 的中间读法草稿，**不进最终 JSON** */
  reading: string
  /** 最终讲解三块（读法已在 words 上） */
  study: ArticleStudy
}

/** 两步一起跑：先读法，冻结后写讲解；返回读法草稿供调用方解析进 words */
export async function generateStudy(text: string): Promise<StudyDraft> {
  const reading = await buildReading(text)
  const study = await buildLesson(text, reading)
  return { reading, study }
}
