/**
 * ⭐ 一段英文或中文（可多段）→ **1–N 条朗读单元**（超 50 词先摘录/改写，再纠错 / 翻译 + 译文 + 强调词）
 *    —— **流水线步骤 ③ + ⑤ 的实现**，也是管理台「批量入库」的第一步。
 *
 * ⚠️⚠️ **难度与共鸣标签由 System One 判定**（2026-12-30 定）：
 *    代码用 ECDICT 词频/Oxford/考试 tag + CMU 发音 + 句法长度算难度硬特征和允许区间；
 *    再把最终正文与硬特征交给 `system-one.ts`：难度在区间内做 choice，标签对 12 个受控词
 *    各做一个 4 档贴合度 score 并多选（最多 3 个，按得分降序）。聊天模型不再输出
 *    difficulty / difficultyBasis / tags / reject / reason；System One 调用失败直接报错。
 *    ⚠️ 不把硬特征/判据分写回数据（scores 已删）；不能退回「取 ECDICT 最高 tag 直接定档」。
 *
 * ⚠️ **知识点不在这里生成**：正文确认之后，才由 `study.ts` 一次调用生成
 *    （reading 读法 + 一段编号学习建议）。候选阶段的 `tips` 留空串；否则「确认之后才生成」会破。
 *    ⚠️ 不再让模型生成逐词中文释义：`words[].meaning` 留空，点词按需查服务端词典。
 *
 * ⚠️ 词表数据（ECDICT）随 skill 打包（`.cache/ecdict.json`）：难度硬特征直接读它；
 *    dict_lookup 仍是给模型纠错/查词的工具。
 *    ⚠️ **锚点样本是必须的，别省**：实测踩过 —— 只给四档文字描述时，8 句重判有 7 句上移、
 *    5 句挤在「B2」（天花板效应）；加上每档一句参照样本才散开。
 *
 * ⚠️⚠️ **英文纠错 / 中文翻译与 id**：id = sha256(text)，所以正文**必须在生成之前定稿** ——
 *    这里返回的 text 就是最终英文正文；一旦生成完再改一个字，那就是另一条内容，
 *    音频与库行全部作废（所以管理台把候选列表给人工确认/手改）。
 *
 * ⚠️ 返回值一律过 shared 的 normalize* —— 模型给的是「建议」，能不能收下由我们说了算，
 *    认不出就是 null / []，**绝不补默认档位**（编出来的档位比没有档位更糟）。
 */

import {
  MAX_ARTICLE_WORDS,
  buildSpeechInstruction,
  normalizeEmphasis,
  plainWordsOf,
  readingForLinks,
  splitAttribution,
  splitParagraphs,
} from '@jushuo/shared'
import type { ArticleLevel, ArticleTips, ArticleWordItem } from '@jushuo/shared'
import { analyzeDifficulty } from './difficulty-guard'
import { normalizeInlineDashes } from './text-normalize'
import { evaluateArticleMeta } from './system-one'
import { buildWordInfo } from './word-info'
import { DICT_TOOL } from './ecdict'
import { chatJson, chatJsonWithTools } from './llm'

/** 一条候选（还没落盘、还没生成音频）—— 管理台拿它渲染候选列表 */
export interface ArticleCandidate {
  /** 中文输入时保留用户原句供翻译审核；英文输入为 null。 */
  sourceText: string | null
  /** ⭐ **纠错后的正文** —— 它会成为正文，并据此算 id（见文件头） */
  text: string
  /** ⭐ 这句话是谁说的（句尾 `— Rumi` 拆出来的；没有署名 = null） */
  author: string | null
  translation: string
  /** ⭐ 朗读难度标签（A1..C2）—— System One 在硬特征允许区间内选，代码再校验 */
  difficulty: ArticleLevel | null
  /** ⚠️ 候选阶段不生成（空串）；确认后由 study.ts 生成单段编号建议并写进 articles.tips */
  tips: ArticleTips
  /** ⭐ 是否拒收（System One 判定没有任何共鸣标签） */
  rejected: boolean
  /** 拒收原因（人话；未拒收时为空串） */
  rejectReason: string
  /** 原文超过 50 词时的压缩方式：摘录 / 改写；未压缩为 null */
  condenseMode?: 'excerpt' | 'rewrite' | null
  /**
   * ⭐ 词表（朗读页逐词显示与点按要的全部数据）—— 见 types/content.ts 的 ArticleWordItem。
   * ⚠️ 与 links 一起由 `buildWordInfo` 产出（音节 / 音标 / 句重音 / 技巧 / 句中释义）。
   */
  words: ArticleWordItem[]
  /** ⭐ 词间连读标注（长度 = words.length - 1；空串 = 不连） */
  links: string[]
  tags: string[]
  /**
   * ⭐ 这句该怎么念 —— **机器用「标签风格 + 强调词」拼装**的英文 instruction。
   *
   * ⚠️ LLM 不再自由写整段指令：它只挑下面 `emphasis` 里的 0–2 个原文强调词。
   * ⚠️ 它决定合成出来的声音（情绪 / 语速 / 停顿），不改文案、不展示给用户；
   *    运营可在 admin 里微调，改完要重生成这句的标准音。
   */
  instruction: string | null
  /**
   * ⭐ LLM 从这句话里挑出的 0–2 个强调词/短语（必须逐字来自正文）。
   * 机器把它们拼成 instruction 的「停一下并重读」句子。
   */
  emphasis: string[]
}

const SYSTEM = `你是「句拼」的英语朗读内容编辑。用户给你 N 段英文或中文（**已经按空行拆好**，每段带编号【第 N 段】）。
**一段就是一条朗读单元：不要切分、不要合并。** 每段最终英文 text 必须不超过 ${MAX_ARTICLE_WORDS} 个英文词（用空格分词，标点不算词）。英文输入（这里收到的英文已压到 ≤${MAX_ARTICLE_WORDS} 词）只修错不改写；中文输入则忠实翻译成自然、适合朗读的英文正文，不要增加原文没有的意思，同时英文正文也必须 ≤${MAX_ARTICLE_WORDS} 词。中文输入的 translation 必须逐字保留用户给的中文原句，不要另译、不要润色。英文输入的 translation 要写成简洁、自然、有中文之美与共鸣感的中文，不要逐词直译；优先凝练、有画面或情绪落点的表达，保留原意，不擅自添加情节。每段都产出英文正文、中文译文、
0–2 个强调词。

【第一件事：定正文】⚠️ 英文输入可能有排版错误，顺手修掉，但**只修错、不改写**（超长原文已在前面按「优先摘录、其次改写」压到 ≤${MAX_ARTICLE_WORDS} 词；若你写出的英文超过 ${MAX_ARTICLE_WORDS} 词，必须继续精简到上限内，不能把超限文本交回来）：
  · 缺空格：Frown at itand it frowns → Frown at it and it frowns
  · 明显的拼写错、重复的词、标点错位
  · ⚠️ 英文输入不要改措辞、不要换词、不要调语序；中文输入忠实转成自然、适合朗读的英文，不要改动原意
  · ⚠️ 英文修完的 text / 中文翻译出的英文正文都会**直接作为正文并据此算 id** —— 英文每一处改动都必须是你确信的错。
  · 提示：dict_lookup 查不到的词，往往就是拼错/粘错的词。

【英文输入的中文译文】必须同时满足：
  1. **先提炼句意，再用中文重写**，不可照着英文语序逐词映射；
  2. **简洁优先**：能删的虚词和解释都删掉，尽量一句短句说透，不重复英文已表达的结构；
  3. **留住中文的美与共鸣**：措辞自然、有节奏、有余韵，必要时保留原句意象 / 转折 / 力量感，让中文读者一眼能感受到情绪；
  4. 不为追求文采而增添原文没有的事实、意象或承诺；不堆成语、不写翻译腔、不加解释。
  ✅ “The only thing we have to fear is fear itself.” → “我们唯一该怕的，只有恐惧本身。”
  ❌ “我们所必须要恐惧的唯一事物就是恐惧本身。”（逐词直译，冗长生硬）
⚠️ 中文输入的 translation 必须原样等于输入中文，不改字、不缩写、不二次翻译。

【强调词】给每一段挑 0–2 个 **emphasis**（强调词）：
  · 只能从**你输出的 text**里逐字复制，可以是单词或短语；不要改词形、不要加引号或序号；
  · 挑出最值得重读、停顿的 1–2 个，不要选 the / of / you 这类功能词；宁缺毋滥，没有就 []；
  · 不写语气、语速、人设或演绎风格 —— 这些由机器按标签模板统一生成。
⚠️ 机器只收逐字来自原文的强调词；找不到合法的就只保留风格底稿。

【输出】只输出 JSON，不要任何解释。
⚠️ articles 的**条数必须等于输入段数**，每条带 index（第几段，从 1 开始）。
⚠️ **不要写 difficulty / difficultyBasis / tags / reject / reason / words / instruction 等其他字段**（多写的会被丢掉；难度、标签与朗读指令由代码另行判定 / 拼装）。
{
  "articles": [
    { "index": 1, "text": "The only thing we have to fear is fear itself.", "translation": "我们唯一该怕的，只有恐惧本身。",
      "emphasis": ["fear itself"] }
  ]
}`

/**
 * ⭐ **代码拆段 →（超 50 词英文先摘录/改写）→ LLM 纠错 / 翻译 → System One 定难度 + 标签**。
 *    · 超限英文先调一次 `chatJson` 做压缩（逐字摘录优先，摘录做不到才改写）；
 *    · 再调带 dict_lookup 的主模型做纠错/翻译/定级；
 *    · 最终英文正文由代码硬校验 ≤ `MAX_ARTICLE_WORDS`，超限直接报错，不静默放行。
 *
 * ⚠️⚠️ **拆分不在这里**：由 shared 的 splitParagraphs 按空行**确定性地**做 ——
 *    段数 = 条数，所以 TTS 要跑几次也是可预期的。这个函数**永远返回 paragraphs.length 条**，
 *    模型漏了哪一段就用原文占位（档位 null），界面会标出来让人重试或手填，**绝不静默丢段**。
 *
 * ⚠️ **词汇维度的数据靠工具拿，不在代码里预先算**：模型觉得哪个词拿不准就 dict_lookup 一下。
 *    ECDICT 的字段不完整也不好直接当结论（高级词表也收基础词、屈折形常常没填），
 *    所以工具只给**原始字段**，权衡留给模型 —— 这就是 tool-call 的意义（见 ecdict.ts）。
 */
/**
 * 超过英文词数硬上限的原文：优先逐字摘录，找不到合格摘录才改写。
 * 代码只管长度与摘录校验；风格 / 语义由提示词和人工候选表共同把关。
 */
const CONDENSE_SYSTEM = `你是「句拼」的英语朗读内容编辑。用户给你若干段英文原文，每段都超过 ${MAX_ARTICLE_WORDS} 个英文词。
请为每一段产出一条不超过 ${MAX_ARTICLE_WORDS} 个英文词的最终正文：**优先摘录原文，只有摘录做不到时才改写**。

规则：
1. **摘录优先**：从原文中选取一段**连续的**、最有力量的句子或分句，删掉前后次要部分，得到一条 ≤${MAX_ARTICLE_WORDS} 词、可以独立理解、有吸引力的金句。
   · 摘录必须**逐字来自原文**：只能删，不能改词、加词、换词、调换语序；
   · 不要用省略号，不要拼接不连续的片段，不要加引号或作者署名；
   · 摘录可以取原文的中间句，不要求从段首开始。
2. **改写其次**：只有找不到合格摘录时才改写。
   · 保留原意、立场、语气与核心意象；不新增原文没有的事实、例子或观点；
   · 目标是更有吸引力，不是机械缩写：更凝练、有节奏、有记忆点（更准确有力的动词、清晰的对比或排比、结尾有余味）；不要写成泛泛的鸡汤、提纲或摘要。
3. 最终 text 必须是英文，且用空格分词后不超过 ${MAX_ARTICLE_WORDS} 个词（标点不算词）。
4. mode 只能是 "excerpt" 或 "rewrite"；选 "excerpt" 时 text 必须确实逐字摘自原文。
5. 只输出 JSON，不要解释；每段一条，条数必须等于输入段数：
{"items":[{"index":1,"mode":"excerpt","text":"..."}]}`

export interface CondenseModeResult {
  text: string
  mode: 'excerpt' | 'rewrite'
}

export function isOverWordLimit(text: string): boolean {
  return plainWordsOf(text).length > MAX_ARTICLE_WORDS
}

/** 逐字摘录校验：只做空白归一与弯直引号归一；标点/词序不同都算改写。 */
export function isVerbatimExcerpt(original: string, excerpt: string): boolean {
  const norm = (s: string) =>
    s
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
  const o = norm(original)
  const e = norm(excerpt)
  return e !== '' && o.includes(e)
}

function cleanCondensedText(raw: unknown): string {
  let text = String(raw ?? '').trim()
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith('“') && text.endsWith('”'))
  ) {
    text = text.slice(1, -1).trim()
  }
  return text
}

async function condenseLongEnglish(
  parts: Array<{ text: string }>,
): Promise<Map<number, CondenseModeResult>> {
  const targets = parts
    .map((p, index) => ({ index, text: p.text, words: plainWordsOf(p.text).length }))
    .filter((p) => p.words > MAX_ARTICLE_WORDS && !/[\u3400-\u9fff]/.test(p.text))
  const done = new Map<number, CondenseModeResult>()
  /** 第一次返回超限/缺段时再给模型一次机会；仍失败就抛错，绝不把超限正文放出去 */
  let pending = targets
  for (let attempt = 0; attempt < 2 && pending.length > 0; attempt++) {
    const numbered = pending
      .map((p, i) => '【第 ' + (i + 1) + ' 段】（原文 ' + p.words + ' 词）' + p.text)
      .join('\n\n')
    const raw = await chatJson<{ items?: unknown }>([
      { role: 'system', content: CONDENSE_SYSTEM },
      { role: 'user', content: numbered },
    ])
    const list = Array.isArray(raw.items) ? raw.items : []
    const byIndex = new Map<number, Record<string, unknown>>()
    for (const item of list) {
      const a = (item ?? {}) as Record<string, unknown>
      const n = Number(a.index)
      if (Number.isInteger(n) && n >= 1 && n <= pending.length) byIndex.set(n, a)
    }
    const next: typeof pending = []
    for (let j = 0; j < pending.length; j++) {
      const p = pending[j]!
      const a = byIndex.get(j + 1)
      const text = cleanCondensedText(a?.text)
      if (!a || text === '' || plainWordsOf(text).length > MAX_ARTICLE_WORDS) {
        next.push(p)
        continue
      }
      const claimed = a.mode === 'excerpt' ? 'excerpt' : 'rewrite'
      /** 声称摘录但不是原文连续子串 ⇒ 不能标成摘录 */
      const mode = claimed === 'excerpt' && isVerbatimExcerpt(p.text, text) ? 'excerpt' : 'rewrite'
      done.set(p.index, { text, mode })
    }
    pending = next
  }
  if (pending.length > 0) {
    throw new Error(
      '原文超过 ' + MAX_ARTICLE_WORDS + ' 词，自动压缩失败（第 ' +
        pending.map((p) => p.index + 1).join('、') + ' 段仍超过上限）',
    )
  }
  return done
}

export async function gradeArticles(input: string): Promise<ArticleCandidate[]> {
  const paragraphs = splitParagraphs(input)
  if (paragraphs.length === 0) return []
  /**
   * ⭐ 句尾署名先由**代码**拆出去（`— Rumi` / `-- Sanober Khan` / `— by …`）：
   *    · 作者进独立的 `author` 字段，正文只剩句子本身，`articleId = sha256(text)` 不再把署名算进去；
   *    · 必须在 LLM 之前做 —— 让模型只看正文、不去"纠错"或重写人名。
   *    没匹配上就是 `author: null`，绝不猜。
   */
  const parts = paragraphs
    .map((p) => splitAttribution(p))
    .map((p) => ({ ...p, text: normalizeInlineDashes(p.text) }))
  const condensed = await condenseLongEnglish(parts)
  const working = parts.map((p, i) => ({ ...p, text: condensed.get(i)?.text ?? p.text }))
  // 带上段号再交给模型 —— 回来的 index 是「对回哪一段」的唯一依据
  const numbered = working
    .map((p, i) => {
      const n = p.text.length
      const words = plainWordsOf(p.text).length
      const meta = /[\u3400-\u9fff]/.test(p.text)
        ? '长度 ' + n + ' 字符；中文输入'
        : '长度 ' + n + ' 字符 / ' + words + ' 词'
      return '【第 ' + (i + 1) + ' 段】（' + meta + '）' + p.text
    })
    .join('\n\n')
  const raw = await chatJsonWithTools<{ articles?: unknown }>(
    [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: numbered },
    ],
    [DICT_TOOL],
  )
  const list = Array.isArray(raw.articles) ? raw.articles : []
  const byIndex = new Map<number, Record<string, unknown>>()
  for (const item of list) {
    const a = (item ?? {}) as Record<string, unknown>
    const idx = Number(a.index)
    if (Number.isInteger(idx) && idx >= 1 && idx <= parts.length) byIndex.set(idx, a)
  }

  return Promise.all(parts.map(async (p, i) => {
    const part = working[i]!
    const condensedItem = condensed.get(i)
    const a = byIndex.get(i + 1)
    if (!a) {
      // ⚠️ 模型没给这一段 ⇒ 用输入占位（档位留空，界面会拦住不让生成）
      //    ⚠️ words/links 仍按占位正文计算（音节/音标/重音与内容润色无关）——
      //       这样界面上至少能看到这一段的词表，而不是一片空白。
      const fallback = buildWordInfo({ text: part.text, reading: readingForLinks('') })
      const sourceText = p.text === p.text.replace(/[\u3400-\u9fff]/g, '') ? null : p.text
      return {
        sourceText,
        text: part.text,
        author: p.author,
        translation: sourceText ?? '',
        difficulty: null,
        tips: '',
        words: fallback.words,
        links: fallback.links,
        tags: [],
        instruction: null,
        emphasis: [],
        rejected: false,
        rejectReason: '',
        condenseMode: condensedItem?.mode ?? null,
      }
    }
    const sourceText = p.text === p.text.replace(/[\u3400-\u9fff]/g, '') ? null : p.text
    const text = String(a.text ?? '').trim()
    // ⚠️ 生成后的 text 为空（模型抽风）就退回输入 —— 宁可缺英文，也不能丢这一条
    const corrected = text === '' ? part.text : text
    /** 模型若又把署名写回正文，这里同样拆出来（作者优先用送 LLM 前解析到的） */
    const final = splitAttribution(corrected)
    let finalText = final.text || corrected
    finalText = normalizeInlineDashes(finalText)
    const finalWords = plainWordsOf(finalText).length
    if (finalWords > MAX_ARTICLE_WORDS) {
      throw new Error(
        '第 ' + (i + 1) + ' 段超过 ' + MAX_ARTICLE_WORDS + ' 词上限（' + finalWords + ' 词）',
      )
    }
    const author = p.author ?? final.author
    /**
     * ⭐ 难度与标签交给 System One：代码先算硬特征与允许区间，再让它选难度 / 多选标签。
     *    调用失败或难度越界直接报错；没有任何标签 ⇒ 拒收。
     */
    const features = analyzeDifficulty(finalText)
    const evaluation = await evaluateArticleMeta(finalText, features)
    const difficulty = evaluation.difficulty
    const tags = evaluation.tags
    const rejected = tags.length === 0
    const rejectReason = rejected ? '没有合适的共鸣标签' : ''
    /**
     * ⭐ 词表按**纠错之后**的正文算 —— 它必须和最终写进 JSON 的 text 是同一个字符串，
     *    否则下标会和评分引擎的逐词分数错位（"点这个词、看那个词的诊断"）。
     * ⚠️ 不再生成逐词中文释义：`words[].meaning` 留空，点词按需查词典。
     */
    const info = buildWordInfo({
      text: finalText,
      // ⚠️ 候选阶段还没有读法（确认后才生成）——给空 chunks，links 先全空，避免旧规则乱标
      reading: readingForLinks(''),
    })
    const emphasis = normalizeEmphasis(finalText, a.emphasis)
    let condenseMode = condensedItem?.mode ?? null
    if (condenseMode === 'excerpt' && !isVerbatimExcerpt(p.text, finalText)) {
      condenseMode = 'rewrite'
    }
    return {
      sourceText,
      text: finalText,
      author,
      condenseMode,
      // 中文输入的原句就是这条内容的权威中文译文；不允许模型二次翻译/改写。
      translation: sourceText ?? String(a.translation ?? '').trim(),
      difficulty,
      tips: '',
      words: info.words,
      links: info.links,
      tags,
      rejected,
      rejectReason,
      // ⭐ LLM 只给强调词；instruction 是机器用标签风格 + 强调词拼出来的
      emphasis,
      instruction: buildSpeechInstruction(finalText, tags, emphasis),
    }
  }))
}
