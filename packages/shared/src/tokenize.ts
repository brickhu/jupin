/**
 * ⭐ **切词规则的唯一实现** —— 全仓库只允许这一处。
 *
 * 规则：按空白切、丢掉空段。**不做**去标点 / 小写 / 词形还原 ——
 * 它不是自然语言分词，是「一个朗读单元里第 i 个 token 是谁」。
 *
 * ⚠️⚠️ 为什么必须只有一处：这个下标同时被**四个角色**使用 ——
 *    · 内容流水线的词级切片与时间戳（tools/pipeline）
 *    · 服务端拼逐词音频路径（routes/articles.ts）
 *    · 客户端点词播放（页面上第 i 个词 ↔ 第 i 个音频/区间）
 *    · 端侧逐词上色（alignWordScores）
 *    只要有一处用了别的规则（比如顺手去掉标点），**下标就会整体错位** ——
 *    点第 3 个词听到第 4 个词，而界面上完全看不出（都是正常发音，只是不对应）。
 *    而且客户端只在「条数相等」时才启用点词播放（见 reading.ts 的 wordTimes），
 *    规则一漂就**静默**退化成切片播放 —— 更难发现。
 *
 * ⚠️ 标点**属于它前面的词**（"days," 是一个 token，不是 "days"）。
 */
export function plainWordsOf(text: string): string[] {
  return String(text ?? '').split(/\s+/).filter(Boolean)
}

/** 一个 `plainWordsOf` token 的展示拆分（前标点 / 词 / 后标点） */
export interface WordPunctuationParts {
  lead: string
  word: string
  trail: string
}

/**
 * ⭐ 把一个 `plainWordsOf` token 拆成「前标点 / 词 / 后标点」——**只给展示用**。
 *
 * ⚠️ 这不改变 token 下标，也不改变 `plainWordsOf` / `words` 的含标点契约：
 *    对齐、点词、评分下标仍按整 token 算。只把标点从**词块背景**里分出去
 *    （标点不铺背景、50% 透明度）。
 * ⚠️ 只剥词首 / 词尾标点；词内撇号（Don't / I’m）与连字符留在词里。
 *    纯标点 token（— / ...）整段进 lead，word 为空。
 */
export function splitWordPunctuation(token: string): WordPunctuationParts {
  const text = String(token ?? '')
  const m = /^([^A-Za-z0-9']*)([\s\S]*?)([^A-Za-z0-9']*)$/.exec(text)
  if (!m) return { lead: '', word: text, trail: '' }
  return { lead: m[1] ?? '', word: m[2] ?? '', trail: m[3] ?? '' }
}

/** 一个带可选 lead/trail 的词块输入（页面 / 组件、分享卡都吃这一份） */
export interface WordBlockSource {
  lead?: string
  word?: string
  trail?: string
}

/**
 * ⭐ **词块展示拆分的唯一入口**（sentence 组件与分享卡 Canvas 共用）。
 *    · 传 token 字符串：直接拆词首 / 词尾标点；
 *    · 传已有 lead / word / trail 的 part：把 word 里的首尾标点并进来（幂等）。
 *    （sentence 组件收到的 word 可能带标点，也可能已经拆好 —— 两种都归到同一结果。）
 * ⚠️ 只做展示拆分；不改 plainWordsOf / words 的含标点 token 契约与评分下标。
 */
export function splitWordBlock(part: string | WordBlockSource): WordPunctuationParts {
  if (typeof part === 'string') return splitWordPunctuation(part)
  const core = splitWordPunctuation(String(part.word ?? ''))
  return {
    lead: String(part.lead ?? '') + core.lead,
    word: core.word,
    trail: core.trail + String(part.trail ?? ''),
  }
}

/**
 * ⭐ 前端兜底：一个词块里若还粘着**词内破折号/连字符**（gracefully—and / gracefully-and），
 *    展示层拆成多个词块。它只用于展示 / 点词查词，不改变 plainWordsOf 与词下标。
 *    ⚠️ 调用方必须让这些子块共用原来的 token index（时长 / 评分 / 朗读推进仍按原 token）。
 *    正常内容应由内容生产层先把这种连接符规范成空格；这里只兜历史坏数据。
 */
export function splitWordBlocks(part: string | WordBlockSource): WordPunctuationParts[] {
  const base = splitWordBlock(part)
  if (!base.word || !/[—–-]/.test(base.word)) return [base]
  const chunks = base.word.split(/[—–-]+/).filter(Boolean)
  if (chunks.length <= 1) return [base]
  return chunks.map((word, i) => ({
    lead: i === 0 ? base.lead : '',
    word,
    trail: i === chunks.length - 1 ? base.trail : '',
  }))
}

/**
 * ⭐ **正文有多少个单词** —— 评分里「参考词数」的兜底（`scoring.ts`：没有词表快照时用它）。
 * ⚠️ 2026-12-27 起**不再参与饼干金额**（用户：饼干按句子难度等级，不按单词数）。
 *
 * ⚠️ 必须复用 `plainWordsOf`：那是切词规则的唯一定义。另写一套"按空格 split"
 *    现在看起来一样，下次有人改切词就会让**朗读对齐**与**参考词数**数出不同的词数。
 * ⚠️ 只数**含字母**的 token：`—` / `2024` / `...` 不算单词。
 */
export function wordCountOf(text: string): number {
  let n = 0
  for (const w of plainWordsOf(text)) if (/[A-Za-z]/.test(w)) n++
  return n
}
