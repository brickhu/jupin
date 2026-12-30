/**
 * ⭐ 内容元数据判定（2026-12-30 定）：难度 + 共鸣标签交给火山方舟 System One。
 *
 * 为什么：纠错 / 翻译 / 读法 / 建议需要生成文本，仍由聊天模型做；
 * 而“在给定候选里选一个”和“每个标签是 / 否”本质是结构化判断，System One 一次前向即可返回，
 * 不用让聊天模型输出一大段元数据，也不会越出难度硬区间。
 *
 * 请求形状（beta，必须带 `ark-beta-systemone-api: true`）：
 *   · `state`：最终英文正文 + 代码算出的难度硬特征；
 *   · `difficulty`：`choice`，criteria **只放硬区间内的 CEFR 档位**；区间只有一档时不问直接定；
 *   · `tag_0..tag_11`：每个共鸣标签一个 `score`（4 档贴合度），多选、按得分降序取；
 * 响应 `answers[id]` 按问题 ID 读取，不依赖返回顺序。
 *
 * ⚠️ System One 没有原生 multi-choice：多标签用 12 个独立 score 问题实现。
 *    ⚠️ 不直接用 noul：实测同一句多个标签都是 1.0，排序会退化成词表顺序；
 *       score 能给出细粒度贴合度，阈值设为第 3 档「符合」。
 * ⚠️ 调用失败、缺 key、返回缺失 / 越界都直接报错，**不静默回退聊天模型**。
 */

import {
  CEFR_LEVELS,
  MAX_RESONANCE_TAGS,
  TAG_VOCABULARY,
  filterKnownTags,
  normalizeLevel,
} from '@jushuo/shared'
import type { ArticleLevel } from '@jushuo/shared'

import {
  difficultyFactsText,
  difficultyInRange,
  type DifficultyFeatures,
} from './difficulty-guard'

export const DEFAULT_SYSTEM_ONE_ENDPOINT =
  'https://ark.cn-beijing.volces.com/api/v1/systemone'
export const DEFAULT_SYSTEM_ONE_MODEL = 'doubao-seed-2-1-lite-260915'
/** 标签贴合度达到「符合」档才收；再用 MAX_RESONANCE_TAGS 截断。 */
export const DEFAULT_TAG_THRESHOLD = 2
export const TAG_CRITERIA = [
  '不符合：核心内容不是这个标签，或明显属于「不包含」的情况',
  '沾边：有相关词或情绪，但这句话主要不是这个标签',
  '符合：这句话确实属于这个标签',
  '非常贴合：这句话的核心共鸣点就是这个标签',
] as const

const DIFFICULTY_OPTION_TEXT: Record<ArticleLevel, string> = {
  A1: '最简单：短句、基础日常词为主，几乎没有从句。',
  A2: '简单：基础词为主，短句或一层简单从句。',
  B1: '中等：常见词为主，带一层从句或明确的转折 / 因果。',
  B2: '中上：较难词或抽象表达，多层从句或较长结构。',
  C1: '难：学术 / 低频词较多，复杂句法或抽象修辞。',
  C2: '极难：文学生僻词密集，或高度复杂 / 古奥句法。',
}

export interface SystemOneEvaluation {
  difficulty: ArticleLevel
  tags: string[]
  /** 每个受控标签的“是”概率，按词表顺序（用于排查 / 日志，不落库） */
  tagScores: Record<string, number>
}

export interface SystemOneOptions {
  apiKey?: string
  endpoint?: string
  model?: string
  tagThreshold?: number
  fetchImpl?: typeof fetch
}

interface SystemOneAnswer {
  choice?: unknown
  probabilities?: unknown
  noul?: unknown
  score?: unknown
  confidence?: unknown
}

function difficultyQuestion(features: DifficultyFeatures): Record<string, unknown> | null {
  const allowed = CEFR_LEVELS.slice(features.minLevel, features.maxLevel + 1) as ArticleLevel[]
  if (allowed.length <= 1) return null
  const criteria: Record<string, string> = {}
  for (const label of allowed) criteria[label] = DIFFICULTY_OPTION_TEXT[label]
  return {
    type: 'choice',
    instructions:
      '判断这句英文的朗读难度（CEFR）。只能从给定选项里选一档；综合词汇、句法、长度、发音和抽象度，选最贴切的一档。',
    criteria,
  }
}

function questionsOf(features: DifficultyFeatures): Record<string, unknown> {
  const questions: Record<string, unknown> = {}
  const dq = difficultyQuestion(features)
  if (dq) questions.difficulty = dq
  TAG_VOCABULARY.forEach((tag, i) => {
    questions['tag_' + i] = {
      type: 'score',
      instructions:
        `判断这句话属于「${tag.name}」共鸣标签的程度。` +
        `定义：读者会在「${tag.moment}」时被这句话击中；这句话${tag.does}。` +
        `不包含：${tag.excludes}。` +
        '只按这个标签的定义判断，不要因为句子积极、有道理或泛泛相关就普遍给高分。',
      criteria: TAG_CRITERIA,
    }
  })
  return questions
}

function parseAnswers(raw: unknown): Record<string, SystemOneAnswer> {
  const answers = (raw as { answers?: unknown } | null)?.answers
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    throw new Error('System One 响应缺少 answers')
  }
  return answers as Record<string, SystemOneAnswer>
}

export async function evaluateArticleMeta(
  text: string,
  features: DifficultyFeatures,
  options: SystemOneOptions = {},
): Promise<SystemOneEvaluation> {
  const apiKey = options.apiKey ?? process.env.ARK_API_KEY ?? ''
  if (!apiKey.trim()) throw new Error('缺少 ARK_API_KEY —— 难度 / 标签判定需要火山方舟 System One')
  const endpoint =
    options.endpoint ??
    process.env.ARK_SYSTEMONE_ENDPOINT ??
    process.env.ARK_ENDPOINT ??
    DEFAULT_SYSTEM_ONE_ENDPOINT
  const model =
    options.model ?? process.env.ARK_MODEL ?? DEFAULT_SYSTEM_ONE_MODEL
  const threshold = options.tagThreshold ?? DEFAULT_TAG_THRESHOLD
  const doFetch = options.fetchImpl ?? fetch

  const allowed = CEFR_LEVELS.slice(features.minLevel, features.maxLevel + 1) as ArticleLevel[]
  if (allowed.length === 0) throw new Error('System One 难度区间不合法')

  const body = {
    model,
    state: [
      {
        type: 'text',
        text:
          '待判断的英文金句：\n' +
          text +
          '\n\n代码硬特征（仅作难度参考）：\n' +
          difficultyFactsText(features),
      },
    ],
    questions: questionsOf(features),
  }

  let res: Response
  try {
    res = await doFetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
        // ⚠️ System One 还是 beta，这个头是必选的
        'ark-beta-systemone-api': 'true',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
  } catch (err) {
    throw new Error('System One 请求失败：' + (err instanceof Error ? err.message : String(err)))
  }
  const rawBody = await res.text()
  if (!res.ok) {
    throw new Error('System One HTTP ' + res.status + '：' + rawBody.slice(0, 300))
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    throw new Error('System One 响应不是合法 JSON：' + rawBody.slice(0, 200))
  }
  const answers = parseAnswers(parsed)

  let difficulty: ArticleLevel
  if (allowed.length === 1) {
    difficulty = allowed[0]!
  } else {
    const chosen = normalizeLevel(answers.difficulty?.choice)
    if (!chosen || !difficultyInRange(chosen, features)) {
      throw new Error('System One 难度结果不在允许区间内：' + String(answers.difficulty?.choice ?? ''))
    }
    difficulty = chosen
  }

  const tagScores: Record<string, number> = {}
  const scored: Array<{ name: string; score: number }> = []
  TAG_VOCABULARY.forEach((tag, i) => {
    const score = answers['tag_' + i]?.score
    if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 3) {
      throw new Error('System One 标签结果不完整：缺少 tag_' + i + ' 的 score')
    }
    tagScores[tag.name] = score
    if (score >= threshold) scored.push({ name: tag.name, score })
  })
  scored.sort((a, b) => b.score - a.score)
  const tags = filterKnownTags(scored.slice(0, MAX_RESONANCE_TAGS).map((x) => x.name))

  return { difficulty, tags, tagScores }
}
