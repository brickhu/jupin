/**
 * ⭐ 一段英文（可多段）→ **1–N 条朗读单元**（纠错 + 译文 + **一个难度标签** + challenge + tips + tags）
 *    —— **流水线步骤 ③ + ⑤ 的实现**，也是管理台「批量入库」的第一步。
 *
 * ⚠️⚠️ **难度由模型直接给一个 CEFR 标签**（A1..C2，2026-12-08 用户定）：
 *    不再有"三个判据分 + 代码加权"那一层（`scores` 字段已删）。
 *    提示词里给的是**判断思路**（词汇 / 句法 / 长度 / 抽象度），不做算术。
 *
 * ⚠️ **学习建议是 `tips` 数组**（kind: reading / grammar），不再是一句 `advice`。
 *
 * ⚠️ 词表数据（ECDICT）**作为工具**给模型（dict_lookup），不在代码里预先算 ——
 *    见 ecdict.ts 里那段「为什么是工具而不是先算好」。
 *
 * ⚠️ 判据**只由 LLM 给** —— 「脚本先算特征再交给模型」那条路已废弃（2026-09）。
 *    ⚠️ **锚点样本是必须的，别省**：实测踩过 —— 只给四档文字描述时，8 句重判有 7 句上移、
 *    5 句挤在「B2」（天花板效应）；加上每档一句参照样本才散开。
 *
 * ⚠️⚠️ **纠错与 id**：id = sha256(text)，所以纠错**必须在生成之前定稿** ——
 *    这里返回的 text 就是最终正文；一旦生成完再改一个字，那就是另一条内容，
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
  normalizeTags,
  normalizeTips,
  splitAttribution,
  splitParagraphs,
  tagsPromptSection,
  unknownTagsOf,
} from '@jushuo/shared'
import type { ArticleLevel, ArticleWordItem, StudyTip } from '@jushuo/shared'
import { buildWordInfo } from './word-info'
import { DICT_TOOL } from './ecdict'
import { chatJsonWithTools } from './llm'

/** 一条候选（还没落盘、还没生成音频）—— 管理台拿它渲染候选列表 */
export interface ArticleCandidate {
  /** ⭐ **纠错后的正文** —— 它会成为正文，并据此算 id（见文件头） */
  text: string
  /** ⭐ 这句话是谁说的（句尾 `— Rumi` 拆出来的；没有署名 = null） */
  author: string | null
  translation: string
  /** ⭐ 朗读难度标签（A1..C2）—— 模型直接给，代码只做 normalizeLevel 校验 */
  difficulty: ArticleLevel | null
  /** ⭐ 学习建议（朗读 / 语法…）；空数组 = 没有建议 */
  tips: StudyTip[]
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
  /**
   * 给用户看的**第一句**：挑战宣言（判决 + 依据）。
   * ⚠️ 它还兼作小程序分享卡标题 —— 客户端会拼成「朗读挑战:」+ challenge，所以有**硬字数上限**。
   */
  challenge: string
}

const SYSTEM = `你是「句拼」的英语朗读内容编辑。用户给你 N 段英文（**已经按空行拆好**，每段带编号【第 N 段】）。
**一段就是一条朗读单元：不要切分、不要合并。** 你要为每一段产出：纠错后的正文、译文、
**一个**难度档位（A1..C2）、**给用户看的话**（挑战宣言 challenge + 学习建议 tips：朗读 / 语法）、标签。

【中心思想】⚠️⚠️ **产品策略级**，下面每一段都要服从它：
  「句拼」是**朗读**产品 —— 目标只有一个：**让用户产生「想张嘴念一遍」的冲动，
  并且知道怎么念才算有效。**
  ⇒ 给用户看的话**分成两句**（2026-09 用户定的结构）：
     · **challenge（挑战宣言）** = **why**：给这句一个判决，让他觉得"这是个真东西、值得试"。
       ⚠️ 它还会被当成小程序**分享卡的标题**（客户端会拼上「朗读挑战:」四个字与前缀冒号）。
     · **tips 里的朗读建议** = **how**：把挑战**框小** —— 真难的只有这几点，攻下来就顺了。
     ⚠️ 两句会被**拼成一段**显示，必须连得起来（见下面两节的口径）。
  ⇒ 两个答案的落点都是同一个词：**口语**。
  ⚠️ 写完自查：**把「口语 / 张嘴」从朗读建议里拿掉，它还剩下什么？**
     如果只剩下「这句难在哪」—— 那就是写错了，重写。

【第一件事：纠错】⚠️ 输入可能有排版错误，顺手修掉，但**只修错、不改写**：
  · 缺空格：Frown at itand it frowns → Frown at it and it frowns
  · 明显的拼写错、重复的词、标点错位
  · ⚠️ 不要改措辞、不要换词、不要调语序
  · ⚠️ 修完的 text 会**直接作为正文并据此算 id** —— 每一处改动都必须是你确信的错。
  · 提示：dict_lookup 查不到的词，往往就是拼错/粘错的词。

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

【challenge · 挑战宣言】给用户看的**第一句**，**不超过 18 字**。
  ⚠️⚠️ 它有**两个用途**：竞技场里当第一句（后面接 tips 里的朗读建议），
     **以及被当成小程序分享卡的标题** —— 客户端会拼成「朗读挑战:」+ challenge，
     卡片标题约 25 字封顶，**18 字就是给那个前缀留的余量**。
     ⇒ 所以它必须**能独立成立**（脱离句子也看得懂）、**不带末尾标点**（标题带句号很难看）。

  ⭐ **结构固定两小句：判决 + 依据**（用户 2026-09 定）：
    · **B2 及以上（B2 / C1 / C2）** → 判决"硬"，依据用**上限证据**（连母语者都吃力）：
      「这句是真硬，母语者都读不顺」
      「这串词得放慢半拍，母语者也容易绊」
    · **A1–B1** → 判决"看着简单"，依据用**反差证据**（读顺依然不简单）：
      「这句话像儿歌，读顺依然不简单」
      「看着像大白话，嘴上不一定顺」
  ⚠️⚠️ 依据**必须与 difficulty 一致**：A1–B1 的句子写"母语者都读不顺"就是吹 ——
     用户念完立刻看到分数，被当场打脸比不夸更伤。
  ⚠️ **不许出现水平标签**（"相当于初中水平"）和**泄气话**（"词都很常见"）：
     宣言的职责是**认账它难**，不是替用户宣布"没什么好挑战的"。
  ⚠️ **同一批里换着说**：18 字以内、句句都要判难度，最容易全写成"这句是真硬" ——
     换主语（这串词 / 这一句 / 别看它短）、换依据（母语者 / 一口气 / 嘴皮子 / 放慢半拍）。
     ⚠️ 分享卡上这些标题会被**并排看到**，撞车比长句更刺眼。

【tips · 朗读建议】紧接 challenge 的**第二句**（kind 为 reading），**不超过 100 字**（85–100 是舒服区）。
  ⚠️⚠️ 客户端会把两句**拼成一段**：challenge + "。" + 朗读建议 + "。" ——
     所以它必须**承接**上一句，两句合起来读是一段通顺的话，不是两句各自成立的口号。
  ⚠️⚠️ 它的灵魂是**把挑战框小**（用户 2026-09 的原话："攻克这几点其他就好办了"）：
    ① **先给边界**：真难的只有 N 点 / 几个坑别忽略 —— 让挑战显得**有边界、可完成**；
    ② **再列 2–3 个坑**：只点词名 + ≤8 字提示（连字符 / 词尾辅音丛 / 连读点 / 重音落点）。
       ⚠️ **不写完整音标** —— 那是词表的活，写进来既重复又把长度顶爆；
       ⚠️ 范围要**诚实**：说了"就三点"就真的只能有三点，漏掉的坑等于把用户骗进去；
    ③ **收尾落在嘴上**：攻下这几点就能一口气念完 / 不打结 / 甩出去。
       "记住""认识""背下来"属于**脑内**，跑偏。
  ⚠️ 收益只描述**这一次张口**，不描述**以后水平**：
     "一气呵成" ✅　"口语暴涨""秒变地道""直逼母语者水平" ❌
     （用户读完立刻会看到自己的分数，这种话当场被打脸。）
  ⚠️ 不许出现**水平标签**（小学 / 初中 / 高中 / 四级 / 六级 / 考研 / GRE / A1–C2 / "X 级水平"）。
  ⚠️⚠️ **开场白必须跟档位一致**（用户 2026-09 定的，而且是**硬要求**）：
     · **B2 及以上** → **可以安抚**："别怕，真难的就这几点…"
       （挑战宣言刚认账它硬，安抚才成立）；
     · **A1–B1** → **开场必须就是"别轻敌"这一类提醒**，不是"别怕"，也不是中性开场：
       「几个坑不要忽略：…」「别轻敌，坑就这几处…」「别被它骗了，真难的就两个音…」
       ⚠️⚠️ 这一档**不许写"别怕"** —— 宣言刚说"像儿歌"，紧接着"别怕"自相矛盾：
         本来就没东西好怕，用户会觉得你在糊弄他。
       ⚠️ 也**不许只给中性开场**（"真难的就三处…"）—— 那没有回应上一句"看着简单"这个判决，
         等于把"别轻敌"这半句丢了。
  ⚠️ **别用模板收尾**：实测第一版 9 条里 8 条是「这两处顺了，一开口就…」——
     字面要求满足了、冲动没了，读到第三条就腻。收益的**落点**可以都是口语，
     但**说法必须各是各的**（CI 有一条反模板断言盯着）。

  ⚠️⚠️ 两句共享的两条口径：
    · **说人话**：不许自造压缩说法、不许用我们的行话 ——
      实测翻车：「名字唬人」（"名字"和句里的 nameless 撞车）、
      「这仨是同一个壳」（"壳"是行话，读者没有这个语境）。
      判据：**读一遍 —— 像不像一个人会说的话？**
    · **指代不许悬空**：写「这仨 / 这两处」之前，那两三个词**必须先出现过**。

  ⚠️ 语气像**一个跟你一起练的人**，不像老师批作业。可以说音标、说人话，
     不贬低用户（"你读不准" → "这个音容易混"）；不空洞（"这句有点难"等于没说）。

  ⭐ **标杆**（用户 2026-09 亲自认定的那条，照它的**质量**写 —— 但**别把它当填空模板抄**）：
    challenge：「这句是真硬，母语者都读不顺」
    朗读建议：「别怕，真难的就三点：name、reason、justify 拆开都是熟词；
               fear itself 连成一口气，结尾的 -rts 收住 —— 三点顺了，一开口就是那个味儿。」

  ⚠️⚠️ 三个实测出来的毛病，别犯：
    ① **只有坑、没有"就这几点"**：「predict 的 -ct 别拆开，invent it 连成一口气念。」
       —— 干巴，像练习册上的建议，没有"想试一把"的冲动；
    ② **太长**：challenge 超过 18 字就上不了分享卡标题（会被省略号吃掉）；
       朗读建议超过 100 字没人读完（85–100 是舒服区）；
    ③ **收益跑偏**：写成阅读 / 听力 / 词汇量的好处，等于换了个产品。

【tips · 语法建议】（kind 为 grammar）给**一条**语法说明，**不超过 60 字**：
  · 只说这句话里**最值得记住的一个结构**：时态 / 从句 / 虚拟 / 倒装 / 固定搭配 / 非谓语 …
  · **说人话**：先点出结构（术语可留可去），再说它在这句里起了什么作用；
    例：「Not only 放句首 ⇒ 主句倒装：did the public…」；
  · **不要重复词义或发音**（那是 words / 朗读建议 的事），也不要罗列语法书条目；
  · **没有值得讲的结构就不给**（不要凑数写「注意时态」「多读几遍」这种空话）。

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
    { "index": 1, "text": "纠错后的英文", "translation": "自然口语化的中文（别用直译腔）",
      "difficulty": "B2", "tags": ["通透"], "reject": false, "reason": "",
      "instruction": "Confident and forward-looking, slight pause after 'future', stress 'invent'.",
      "challenge": "这句是真硬，母语者都读不顺",
      "tips": [
        { "kind": "reading", "text": "别怕，真难的就三点：fear itself 连成一口气、结尾的 -rts 收住、name 那几个都是熟词；三点顺了，一开口就是那个味儿。" },
        { "kind": "grammar", "text": "the only thing we have to fear 是定语从句修饰 thing；is 才是主句谓语，别读成两个谓语。" }
      ],
      "words": [ { "w": "sophistication", "m": "精致、考究（此句指格调）" } ] }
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
/**
 * 模型给的学习建议：优先 `tips` 数组；**兼容旧字段 `advice`**（一条朗读建议）。
 * ⚠️ 形状收口在 shared 的 normalizeTips（服务端写入同一个）。
 */
function listTips(a: Record<string, unknown>): unknown {
  if (Array.isArray(a.tips)) return a.tips
  const advice = typeof a.advice === 'string' ? a.advice.trim() : ''
  return advice ? [{ kind: 'reading', text: advice }] : []
}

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
      // ⚠️ 模型没给这一段 ⇒ 用原文占位（档位留空，界面会拦住不让生成）
      //    ⚠️ words/links 仍然按**原文**算出来（音节/音标/重音与纠错无关）——
      //       这样界面上至少能看到这一段的词表，而不是一片空白。
      const fallback = buildWordInfo({ text: p.text })
      return {
        text: p.text,
        author: p.author,
        translation: '',
        difficulty: null,
        tips: [],
        words: fallback.words,
        links: fallback.links,
        meanings: [],
        tags: [],
        instruction: null,
        emphasis: [],
        challenge: '',
        rejected: false,
        rejectReason: '',
      }
    }
    const text = String(a.text ?? '').trim()
    // ⭐ 判据分 → 档位：**代码算的说了算**（模型自己算加权总有几个错的）。
    //    scores 认不出时才退回模型报的 difficulty —— 那说明这次判据没给全，
    //    留一个「有档位没判据」的记录，总比整条丢掉强（正文校验会盯住这种）。
    // ⚠️ 纠错后的 text 为空（模型抽风）就退回原文 —— 宁可没纠错，也不能丢这一条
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
    // ⭐ 词表按**纠错后的正文**算；释义按词形查（归一化在 buildWordInfo 里，只有那一处）
    const info = buildWordInfo({ text: finalText, meanings: listMeanings(a.words) })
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
      text: finalText,
      author,
      translation: String(a.translation ?? '').trim(),
      difficulty: normalizeLevel(a.difficulty),
      tips: normalizeTips(listTips(a)),
      words: info.words,
      links: info.links,
      meanings: listMeanings(a.words),
      tags,
      rejected,
      rejectReason,
      // ⭐ LLM 只给强调词；instruction 是机器用标签风格 + 强调词拼出来的
      emphasis,
      instruction: buildSpeechInstruction(finalText, tags, emphasis),
      challenge: String(a.challenge ?? '').trim(),
    }
  })
}
