/**
 * ⭐ 一段英文或中文（可多段）→ **1–N 条朗读单元**（超 50 词先摘录/改写，再纠错 / 翻译 + 译文 + **一个难度标签** + tags）
 *    —— **流水线步骤 ③ + ⑤ 的实现**，也是管理台「批量入库」的第一步。
 *
 * ⚠️⚠️ **难度由模型直接给一个 CEFR 标签**（A1..C2，2026-12-08 用户定）：
 *    不再有"三个判据分 + 代码加权"那一层（`scores` 字段已删）。
 *    提示词里给的是**判断思路**（词汇 / 句法 / 长度 / 抽象度），不做算术。
 *
 * ⚠️ **知识点不在这里生成**：正文确认之后，才由 `study.ts` 三步生成
 *    （定 reading 读法 → 写 pronunciation / grammar / lexis → 审校）。候选阶段的
 *    `tips` 留空串；否则「确认之后才生成」会破。
 *
 * ⚠️ 词表数据（ECDICT）**作为工具**给模型（dict_lookup），不在代码里预先算 ——
 *    见 ecdict.ts 里那段「为什么是工具而不是先算好」。
 *
 * ⚠️ 判据**只由 LLM 给** —— 「脚本先算特征再交给模型」那条路已废弃（2026-09）。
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
  normalizeLevel,
  filterKnownTags,
  normalizeTags,
  plainWordsOf,
  readingForLinks,
  splitAttribution,
  splitParagraphs,
  tagsPromptSection,
  unknownTagsOf,
} from '@jushuo/shared'
import type { ArticleLevel, ArticleTips, ArticleWordItem } from '@jushuo/shared'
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
  /** ⭐ 朗读难度标签（A1..C2）—— 模型直接给，代码只做 normalizeLevel 校验 */
  difficulty: ArticleLevel | null
  /** ⚠️ 候选阶段不生成（空串）；确认后由 study.ts 生成并写进 articles.tips v2 */
  tips: ArticleTips
  /** ⭐ 是否拒收（没有任何共鸣标签 / 标签越界） */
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
  /**
   * ⭐ LLM 给的**句中释义原始表**（`[{w, m}]`，按词形给的）。
   *
   * ⚠️⚠️ 为什么单独带出去：词表的音节/音标/连读都是**由正文算出来的**，而正文在入库前
   *    还可能在界面上被人手改 —— 所以入库那一步必须**按最终正文重算**，不能直接用
   *    这里算好的 words（改了正文就会与词表错位）。释义是唯一需要 LLM 的部分，
   *    因此只有它需要原样带过去。
   */
  meanings: Array<{ w: string; m: string }>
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
**一个**难度档位（A1..C2）、标签。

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

【第二件事：定难度】直接给**一个 CEFR 标签**：A1 / A2 / B1 / B2 / C1 / C2。
⚠️ 不要再给"三个分"（scores 字段已取消）—— 只给标签。

判断时按四条想（只用来定档，不要写进 JSON）：
  ① **词汇**：日常高频 / 大学四级 / 六级·考研 / 学术低频 / 文学古语；
  ② **句法**：单句 / 并列 / 多层从句 / 倒装、省略、插入语；
  ③ **长度与停顿**：一口气念得下来吗？断句点多不多？（段号后面给了字符数和词数，那是事实）
  ④ **抽象度与修辞**：直白陈述 / 隐喻反讽 / 文学腔。
  ⇒ 综合给一个标签；同批要**相对一致**（这批里最难的句子决定上限，别一半 A1 一半 C2 抖）。

参考锚点（判完回头比一眼，别当模板套）：
  A1  "I like coffee." / "Don't count the days, make the days count."
  A2  "The best way to predict the future is to invent it."
  B1  日常词 + 一层从句（reliable sources / critical thinking 这种）
  B2  六级·考研词成串，或两层以上从句
  C1  学术/低频词（assumption / subconscious / intervene）+ 复杂句法
  C2  文学/古语/生僻词密集，或莎剧式句法（现代英语极少到这一档）

⚠️ 两个容易看走眼的方向：
  · **词简单但极难念**（绕口令）：朗读难度可以到 B2/C1，别只看词；
  · **长词多但念起来顺**：别凭长相冲到 C2。

${tagsPromptSection()}

【句中释义】⚠️ 另外给每个**实词**一句**在这个句子里**的中文释义（用 words 字段交回来）：
  · **跳过功能词**（the / of / and / it / is / to / a …）—— 它们不需要释义；
  · 只写这个词**在这句里的那个意思**，**别罗列词典义项**（用户点词是想知道"这里是什么意思"）；
  · 6–14 个字，说人话，不要「释义：」这种前缀；
  · 同一个词在一段里出现两次只写一条（按词形给，不按位置）。

【强调词】给每一段挑 0–2 个 **emphasis**（强调词）：
  · 只能从**你输出的 text**里逐字复制，可以是单词或短语；不要改词形、不要加引号或序号；
  · 挑出最值得重读、停顿的 1–2 个，不要选 the / of / you 这类功能词；宁缺毋滥，没有就 []；
  · 不写语气、语速、人设或演绎风格 —— 这些由机器按标签模板统一生成。
⚠️ 机器只收逐字来自原文的强调词；找不到合法的就只保留风格底稿。

【输出】只输出 JSON，不要任何解释。
⚠️ articles 的**条数必须等于输入段数**，每条带 index（第几段，从 1 开始）。
⚠️ **不要写 scores（已取消）、不要写其他字段**（多写的会被丢掉）。
⚠️ 每一条都必须带「reject」（true/false）与「reason」（拒收时写人话原因，否则空串）。
{
  "articles": [
    { "index": 1, "text": "The only thing we have to fear is fear itself.", "translation": "我们唯一该怕的，只有恐惧本身。",
      "difficulty": "B2", "tags": ["通透"], "reject": false, "reason": "",
      "instruction": "Calm and solemn, slight pause before 'fear itself', stress 'only'.",
      "words": [ { "w": "fear", "m": "害怕（此处作名词）" } ] }
  ]
}`

/**
 * ⭐ **代码拆段 →（超 50 词英文先摘录/改写）→ LLM 纠错 + 定级**。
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
/** 原样收下模型给的 `[{w, m}]`（只清洗空白与非空），给下游「按最终正文重算词表」用 */
function listMeanings(raw: unknown): Array<{ w: string; m: string }> {
  if (!Array.isArray(raw)) return []
  const out: Array<{ w: string; m: string }> = []
  for (const item of raw) {
    const o = (item ?? {}) as Record<string, unknown>
    const w = String(o.w ?? '').trim()
    const m = String(o.m ?? '').trim()
    if (w !== '' && m !== '') out.push({ w, m })
  }
  return out
}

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
  const parts = paragraphs.map((p) => splitAttribution(p))
  const condensed = await condenseLongEnglish(parts)
  const working = parts.map((p, i) => ({ ...p, text: condensed.get(i)?.text ?? p.text }))

  // 带上段号再交给模型 —— 回来的 index 是「对回哪一段」的唯一依据
  /**
   * ⚠️ 段号后只附**字符数**（`text.length`，可数的事实）—— **不附档位**。
   *    三个判据（词汇 / 发音 / 长度）**全部由模型判**；长度这一维把字符数喂进去、
   *    由模型照提示词里的表落 L1–L6。代码只做加权算术（`difficultyFromScores`），
   *    **不替模型定任何一维的档**。
   */
  const numbered = working
    .map((p, i) => {
      const n = p.text.length
      const words = plainWordsOf(p.text).length
      const meta = /[\u3400-\u9fff]/.test(p.text)
        ? '长度 ' + n + ' 字符'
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
        meanings: [],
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
    // ⭐ 判据分 → 档位：**代码算的说了算**（模型自己算加权总有几个错的）。
    //    scores 认不出时才退回模型报的 difficulty —— 那说明这次判据没给全，
    //    留一个「有档位没判据」的记录，总比整条丢掉强（正文校验会盯住这种）。
    // ⚠️ 生成后的 text 为空（模型抽风）就退回输入 —— 宁可缺英文，也不能丢这一条
    const corrected = text === '' ? part.text : text
    /** 模型若又把署名写回正文，这里同样拆出来（作者优先用送 LLM 前解析到的） */
    const final = splitAttribution(corrected)
    const finalText = final.text || corrected
    const finalWords = plainWordsOf(finalText).length
    if (finalWords > MAX_ARTICLE_WORDS) {
      throw new Error(
        '第 ' + (i + 1) + ' 段超过 ' + MAX_ARTICLE_WORDS + ' 词上限（' + finalWords + ' 词）',
      )
    }
    const author = p.author ?? final.author
    /**
     * ⭐ 词表按**纠错之后**的正文算 —— 它必须和最终写进 JSON 的 text 是同一个字符串，
     *    否则下标会和评分引擎的逐词分数错位（"点这个词、看那个词的诊断"）。
     * ⚠️ 句中释义按**词形**对齐（不是按下标）：模型数下标一定会数错，
     *    而同一个词在句子里出现两次意思也一样。
     */
    // ⭐ 词表按**纠错后的正文**算；释义按词形查（归一化在 buildWordInfo 里，只有那一处）
    const info = buildWordInfo({
      text: finalText,
      meanings: listMeanings(a.words),
      // ⚠️ 候选阶段还没有读法（确认后才生成）——给空 chunks，links 先全空，避免旧规则乱标
      reading: readingForLinks(''),
    })
    /**
     * ⭐ 标签只认共鸣词表：越界一律丢；一个都不剩（或模型自己说 reject）⇒ 拒收。
     *    ⚠️ 拒收不是错误：这句内容不符合我们的标准，不该花钱生成音频、更不该入库。
     */
    const rawTags = normalizeTags(a.tags)
    const tags = filterKnownTags(rawTags)
    const unknown = unknownTagsOf(rawTags)
    const rejected = a.reject === true || tags.length === 0
    const rejectReason = rejected
      ? String(a.reason ?? '').trim() ||
        (unknown.length > 0 ? '标签越界：' + unknown.join(' / ') : '没有共鸣点')
      : ''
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
      difficulty: normalizeLevel(a.difficulty),
      tips: '',
      words: info.words,
      links: info.links,
      meanings: listMeanings(a.words),
      tags,
      rejected,
      rejectReason,
      // ⭐ LLM 只给强调词；instruction 是机器用标签风格 + 强调词拼出来的
      emphasis,
      instruction: buildSpeechInstruction(finalText, tags, emphasis),
    }
  }))
}
