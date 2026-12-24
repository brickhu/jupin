/**
 * ⭐ 一段英文或中文（可多段）→ **1–N 条朗读单元**（纠错 / 翻译 + 译文 + **一个难度标签** + tips + tags）
 *    —— **流水线步骤 ③ + ⑤ 的实现**，也是管理台「批量入库」的第一步。
 *
 * ⚠️⚠️ **难度由模型直接给一个 CEFR 标签**（A1..C2，2026-12-08 用户定）：
 *    不再有"三个判据分 + 代码加权"那一层（`scores` 字段已删）。
 *    提示词里给的是**判断思路**（词汇 / 句法 / 长度 / 抽象度），不做算术。
 *
 * ⚠️ **学习建议是结构化知识点**（`tips: { schemaVersion, grammar, reading, lexis }`）；
 *    存量旧数组（`{ kind, text }[]`）只在读取侧兼容，不再由提示词生成。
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
  buildSpeechInstruction,
  normalizeEmphasis,
  normalizeLevel,
  filterKnownTags,
  emptyArticleKnowledge,
  normalizeArticleKnowledge,
  normalizeTags,
  splitAttribution,
  splitParagraphs,
  tagsPromptSection,
  unknownTagsOf,
} from '@jushuo/shared'
import type { ArticleLevel, ArticleTips, ArticleWordItem } from '@jushuo/shared'
import { buildWordInfo } from './word-info'
import { DICT_TOOL } from './ecdict'
import { chatJsonWithTools } from './llm'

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
  /** ⭐ 学习建议：新句是结构化知识点（grammar / reading / lexis）；旧形状数组仅兼容 */
  tips: ArticleTips
  /** ⭐ 是否拒收（没有任何共鸣标签 / 标签越界） */
  rejected: boolean
  /** 拒收原因（人话；未拒收时为空串） */
  rejectReason: string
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
**一段就是一条朗读单元：不要切分、不要合并。** 英文输入只修错不改写；中文输入则忠实翻译成自然、适合朗读的英文正文，不要增加原文没有的意思。中文输入的 translation 必须逐字保留用户给的中文原句，不要另译、不要润色。英文输入的 translation 要写成简洁、自然、有中文之美与共鸣感的中文，不要逐词直译；优先凝练、有画面或情绪落点的表达，保留原意，不擅自添加情节。每段都产出英文正文、中文译文、
**一个**难度档位（A1..C2）、**学习建议 tips**（句型 / 朗读 / 词汇短语）、标签。

【中心思想】⚠️⚠️ **产品策略级**，下面每一段都要服从它：
  「句拼」是**朗读**产品 —— 目标只有一个：**让用户产生「想张嘴念一遍」的冲动，
  并且知道怎么念才算有效。**
  ⇒ **学习建议（朗读技巧 + 语法理解）** = **how**：把挑战**框小** —— 真难的只有这几点，攻下来就顺了。
  ⇒ 落点都是同一个词：**口语**。
  ⚠️ 写完自查：**把「口语 / 张嘴」从学习建议里拿掉，它还剩下什么？**
     如果只剩下「这句难在哪」—— 那就是写错了，重写。

【第一件事：定正文】⚠️ 英文输入可能有排版错误，顺手修掉，但**只修错、不改写**：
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
  ③ **长度与停顿**：一口气念得下来吗？断句点多不多？（段号后面给了字符数，那是事实）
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

【tips · 句子知识点】一整句固定输出一个对象，schemaVersion 固定为 1，只含 grammar / reading / lexis 三块；字段名与枚举必须原样使用，不许自造字段，不许写成散文列表。

【tips.grammar · 句型拆解】
  · clauses：按分句列，每个分句一个对象；text 是该分句原文（逐字来自最终正文）；pattern 只能是 SV / SVO / SVC / SVOO / SVOC 之一；connector 写连接上一个分句的词（逐字来自正文，第一句或没有就 null）。
  · 先行定位 pattern，再写 parts：role 只能是 S / V / O / C / IO / DO / OC；text 是该成分在原文里的连续文字；keyword 是该成分里最值得抓住的词（必须是 text 的逐字子串）；note 必须说清「这一块在这句里是什么意思、做什么」，不能只报语法名字。祈使句/省略句缺哪个成分就不写那个 part，在 V.note 写明省略了什么（如「祈使句，主语 you 省略」），pattern 仍按原句能达到的主干类型定。
  · 有 connector 的分句，要在 V.note 开头说清 connector 在这句里的作用（如 when 在这里是「既然/考虑到」，不是「当……时」；but 是转折；because 是原因），再说时态或结构。
  · modifiers：可选，固定 role / text / modifies / note；role 只能是 ADV / ADJ / PREP / CLAUSE / OTHER；text 逐字来自本分句；modifies 写它修饰的原文词（逐字来自本分句）；note 说清修饰关系；没有就 []。
  · 只写这句真实存在的成分，别罗列语法书条目。

【tips.reading · 朗读拆解】
  · chunks：按**意义完整的停顿单位**切，不是按语法成分硬拆，也不是为凑条数硬切。优先切在分句边界（逗号、分号、when / because / but / so 等连词前）和长句的大意群之间；**禁止在助动词/do + 实义动词（don't judge、haven't walked）、动词 + 宾语/表语、介词 + 宾语、限定词/物主代词/形容词 + 名词、to + 动词 的中间切**。短句一口气读完就 1 块；一般 1–3 块，长难句最多 5 块；每块都是原文连续片段，按空格拼回等于最终 text。块边界就是停顿，块与块之间不能写跨块的 weak / sound；块数由句子决定，不要为了多给知识点切碎。
  · 每块固定字段：text / meaning / stress / weak / sound。
  · meaning：一句人话说明这一块的意思或作用（不是抄整句译文，也不要只写语法名）。例：「when 引出前提：你还没走过他的路」「动词和宾语：不要评判别人的过去」。
  · stress：本块里真正的句重音/对比重音落在哪个词上（逐字来自块内），通常 1–2 个实词；不选 the / of / to 这类功能词；不要把整块实词都标重读；可 []。
  · weak：只标本块里**通常弱读**的功能词，固定 text / say；text 逐字来自块内，say 写实际弱读的读音（如 to /tə/、and /ən/、you /jə/、of /əv/）；实词、需要强调的词、正常读法（如 their /ðer/）不要当弱读硬写；不能和 stress 是同一个词；拿不准就不写，可 []。
  · sound：只标**同一块内相邻两个词之间**真实存在、值得练的音变；整句合计最多 2 条，没有就 []。**只是「相邻词连着不停顿」不算音变，不要写。** type 与成立条件必须照下面，不准把辅音碰辅音硬叫连读：
      - link：前词以**辅音音素**结尾，后词以**元音音素**开头，才是连读（如 take‿it /k/+/ɪ/、far‿away /r/+/ə/）。辅音 + 辅音（如 someone's /z/ + past /p/、walked /t/ + their /ð/）不是 link；n + you 也不是 link。
      - unreleased：前词以 /p b t d k g/ 结尾，后词以辅音开头，该爆破音通常只挡不爆破（如 Don't‿judge 的 /t/、good‿night 的 /d/）；note 要说明「只闭嘴/挡舌，不爆破，但不要额外停一拍」，且必须写对该词尾实际音素（walked 词尾是 /t/，不是 /d/）。
      - assimilation：只有明确的同化才写（如 t/d + you → /tʃ/ /dʒ/；n + p/b/m → /m/）；一般的相邻词不写。
      - flap：只有美音中两个元音之间的 t/d 变成轻闪音才写（如 get‿it）；其他口音不写。
      - elision：只有某个音确实省掉不读才写（如 next‿day 的 t）；只是读得快不写。
      - between 必须是本块内相邻两个原词 [左词, 右词]；同一词界最多一条；say 必须写**实际怎么念**（可用音标或按实际发音的简化拼读，如 take‿it → /teɪkɪt/ 或 "ta-kit"；不能只把原词用连字符拼起来，如 when-you、someone's-past、walked-their 不算读法）；note 用一句人话说明哪个音碰哪个音、怎么过渡。
      - 拿不准的音素、词尾读音或音变全部不写，宁缺毋滥。

【tips.lexis · 词汇与短语】
  · 只挑真正卡住理解 / 复述的词、短语或可套用结构；0–4 条，宁缺毋滥。不是逐词词表：不要照抄每个词，也不要重复 words 字段（words 另给逐词音标与释义）。
  · 每条固定 kind / text / inSentence / meaning / usage / pattern：kind 只能是 word / phrase；text 是展示词形或短语；inSentence 必须在最终正文逐字出现；meaning 写这个词 / 短语在这句里的意思；usage 写搭配、用法或易错点；pattern 写可套用的结构，没有就 null。

  ⚠️⚠️ 知识点文案要求：
    · **说人话**：不造压缩说法、不用行话；读完像不像一个跟你一起练的人会说的话？
    · **指代不许悬空**：写「这 / 那」之前，对象必须先出现过。
    · **每条独立成立**：不依赖别的条目，也不依赖别的字段。
    · **不写空话**：「注意连读」「多读几遍」「这句有点难」一律不写；不确定的发音不写。
    · 不贬低用户（"你读不准" → "这个音容易混"）。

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
      "tips": {
        "schemaVersion": 1,
        "grammar": {
          "clauses": [
            {
              "text": "The only thing we have to fear is fear itself.",
              "pattern": "SVC",
              "connector": null,
              "parts": [
                { "role": "S", "text": "The only thing we have to fear", "keyword": "thing", "note": "主语核心是 thing；we have to fear 是省略了 that 的定语从句，修饰 thing。" },
                { "role": "V", "text": "is", "keyword": "is", "note": "系动词，连接主语和表语。" },
                { "role": "C", "text": "fear itself", "keyword": "fear", "note": "表语，说明主语是什么；itself 用来强调 fear 本身。" }
              ],
              "modifiers": []
            }
          ]
        },
        "reading": {
          "chunks": [
            { "text": "The only thing", "meaning": "主语中心：唯一的东西", "stress": ["only", "thing"], "weak": [{ "text": "The", "say": "/ði/" }], "sound": [] },
            { "text": "we have to fear", "meaning": "修饰 thing 的定语从句：我们得害怕的", "stress": ["fear"], "weak": [{ "text": "to", "say": "/tə/" }], "sound": [] },
            { "text": "is fear itself.", "meaning": "系表结构：恐惧本身；句尾收住", "stress": ["fear", "itself"], "weak": [], "sound": [{ "type": "link", "between": ["fear", "itself"], "say": "fear-ritself", "note": "fear 的 /r/ 直接拼上 itself 开头的 /ɪ/" }] }
          ]
        },
        "lexis": [
          { "kind": "word", "text": "fear", "inSentence": "fear", "meaning": "害怕（此处作名词）", "usage": "fear 既可作名词也可作动词；这里的 fear itself 指「恐惧本身」，不是动词。", "pattern": null }
        ]
      },
      "words": [ { "w": "fear", "m": "害怕（此处作名词）" } ] }
  ]
}`


/**
 * ⭐ **代码拆段 → LLM 纠错 + 定级**（一次调用覆盖 N 段，带 dict_lookup 工具）。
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

  // 带上段号再交给模型 —— 回来的 index 是「对回哪一段」的唯一依据
  /**
   * ⚠️ 段号后只附**字符数**（`text.length`，可数的事实）—— **不附档位**。
   *    三个判据（词汇 / 发音 / 长度）**全部由模型判**；长度这一维把字符数喂进去、
   *    由模型照提示词里的表落 L1–L6。代码只做加权算术（`difficultyFromScores`），
   *    **不替模型定任何一维的档**。
   */
  const numbered = parts
    .map((p, i) => {
      const n = p.text.length
      return '【第 ' + (i + 1) + ' 段】（长度 ' + n + ' 字符）' + p.text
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

  return parts.map((p, i) => {
    const a = byIndex.get(i + 1)
    if (!a) {
      // ⚠️ 模型没给这一段 ⇒ 用输入占位（档位留空，界面会拦住不让生成）
      //    ⚠️ words/links 仍按占位正文计算（音节/音标/重音与内容润色无关）——
      //       这样界面上至少能看到这一段的词表，而不是一片空白。
      const empty = emptyArticleKnowledge()
      const fallback = buildWordInfo({ text: p.text, reading: empty.reading })
      const sourceText = p.text === p.text.replace(/[\u3400-\u9fff]/g, '') ? null : p.text
      return {
        sourceText,
        text: p.text,
        author: p.author,
        translation: sourceText ?? '',
        difficulty: null,
        tips: empty,
        words: fallback.words,
        links: fallback.links,
        meanings: [],
        tags: [],
        instruction: null,
        emphasis: [],
        rejected: false,
        rejectReason: '',
      }
    }
    const sourceText = p.text === p.text.replace(/[\u3400-\u9fff]/g, '') ? null : p.text
    const text = String(a.text ?? '').trim()
    // ⭐ 判据分 → 档位：**代码算的说了算**（模型自己算加权总有几个错的）。
    //    scores 认不出时才退回模型报的 difficulty —— 那说明这次判据没给全，
    //    留一个「有档位没判据」的记录，总比整条丢掉强（正文校验会盯住这种）。
    // ⚠️ 生成后的 text 为空（模型抽风）就退回输入 —— 宁可缺英文，也不能丢这一条
    const corrected = text === '' ? p.text : text
    /** 模型若又把署名写回正文，这里同样拆出来（作者优先用送 LLM 前解析到的） */
    const final = splitAttribution(corrected)
    const finalText = final.text || corrected
    const author = p.author ?? final.author
    /**
     * ⭐ 词表按**纠错之后**的正文算 —— 它必须和最终写进 JSON 的 text 是同一个字符串，
     *    否则下标会和评分引擎的逐词分数错位（"点这个词、看那个词的诊断"）。
     * ⚠️ 句中释义按**词形**对齐（不是按下标）：模型数下标一定会数错，
     *    而同一个词在句子里出现两次意思也一样。
     */
    /**
     * ⚠️ 新生成句只认结构化 tips（schemaVersion:1 对象）；模型若偷偷退回旧的
     *    `[{kind,text}]` 数组，结构收口会得到空知识点、校验阶段会被拦下，不会悄悄写成旧形状。
     */
    const tips = normalizeArticleKnowledge(a.tips)
    // ⭐ 词表按**纠错后的正文**算；释义按词形查（归一化在 buildWordInfo 里，只有那一处）
    const info = buildWordInfo({
      text: finalText,
      meanings: listMeanings(a.words),
      reading: tips.reading,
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
    return {
      sourceText,
      text: finalText,
      author,
      // 中文输入的原句就是这条内容的权威中文译文；不允许模型二次翻译/改写。
      translation: sourceText ?? String(a.translation ?? '').trim(),
      difficulty: normalizeLevel(a.difficulty),
      tips,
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
  })
}
