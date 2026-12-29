import {
  DEFAULT_LANG,
  normalizeInstruction,
  normalizeLang,
  normalizeLevel,
  normalizeAuthor,
  normalizeTags,
  normalizeArticleTips,
  deriveLinks,
  readingForLinks,
  plainWordsOf,
  type ArticleContent,
  type ArticleLevel,
  type ArticleTips,
  type ArticleWordItem,
  type LangTag,
} from '@jushuo/shared'

import { db } from '../db'
import { articles } from '../db/schema'
import { eq } from 'drizzle-orm'

/**
 * ⭐⭐ **"内容 → articles 各列"的映射与写入** —— 全站唯一一处。
 *
 * ⚠️⚠️ 为什么必须收成一处（`domain-write-guard` 拦过，它是对的）：
 *    写入方有**三个**（管理接口 / 部署灌库 / 测试数据），而"哪几个字段一起写、
 *    难度怎么校验、tags 要不要保序"这些规矩只能有一份。
 *
 * ⚠️ 三条硬规矩写在这里：
 *    ① 难度是**标签**（A1..C2），由 LLM 直出，写入层只做 `normalizeLevel` 校验；
 *       不再由"三个判据分"算（那套 2026-12-08 已删）。
 *    ② `lang` 入库后**不可改**（语言一变，切词/词表/刻度/音色全要换）。
 *    ③ `id` **不在列里重复存**（行主键就是它）。
 */

export interface ArticleContentColumns {
  text: string
  /** ⭐ 这句话是谁说的；null = 没有署名 */
  author: string | null
  translation: string
  /** ⭐ 语言（ISO 639-1；只在新行上生效，已有行不可改） */
  lang: LangTag
  words: ArticleWordItem[]
  links: string[]
  challenge: string | null
  /** ⭐ 学习建议：新句是结构化知识点；老句可能是旧数组；空数组 = 没有建议 */
  tips: ArticleTips
  /** ⭐ 念法指令（只喂 TTS；可空 = 不加指令） */
  instruction: string | null
  tags: string[]
  /** ⭐ 难度标签（A1..C2）；认不出 = null（**绝不补默认档位**） */
  difficulty: ArticleLevel | null
}

/** 把内容形状（或表单字段）**规范化**成各列的值 —— 纯函数，好测 */
export function contentColumnsOf(c: {
  text: string
  author?: unknown
  translation?: string
  lang?: unknown
  words?: unknown
  links?: unknown
  difficulty?: unknown
  challenge?: string | null
  tips?: unknown
  instruction?: unknown
  tags?: unknown
}): ArticleContentColumns {
  const words = (Array.isArray(c.words) ? c.words : []) as ArticleWordItem[]
  const tips = normalizeArticleTips(c.tips)
  let links = (Array.isArray(c.links) ? c.links : []) as string[]
  // ⭐ 新三字段建议不再带结构化音变 → 新句 links 全空；旧结构化 reading 仍按块内 sound 派生；
  //    更老的数组 tips 走旧 links。
  const linkReading = readingForLinks(tips)
  if (linkReading && words.length > 0) links = deriveLinks(linkReading, words)
  return {
    text: c.text.trim(),
    author: normalizeAuthor(c.author),
    translation: (c.translation ?? '').trim(),
    lang: normalizeLang(c.lang) ?? DEFAULT_LANG,
    words,
    links,
    challenge: (c.challenge ?? '')?.toString().trim() || null,
    tips,
    // ⚠️ 空/超长/撞黑名单就是 null（= 不加指令），绝不补默认值
    instruction: normalizeInstruction(c.instruction),
    tags: normalizeTags(c.tags),
    // ⚠️ 难度只做**校验**（接受标签 / 旧数字），认不出就是 null —— 绝不补默认档位
    difficulty: normalizeLevel(c.difficulty),
  }
}

/** 从 `ArticleContent`（内容文件的形状）取列 */
export function columnsFromArticleContent(c: ArticleContent): ArticleContentColumns {
  return contentColumnsOf({
    text: c.text,
    author: c.author ?? null,
    translation: c.translation,
    lang: c.lang,
    words: c.words,
    links: c.links,
    difficulty: c.difficulty,
    challenge: c.challenge ?? null,
    tips: c.tips,
    instruction: c.instruction ?? null,
    tags: c.tags,
  })
}

/**
 * ⭐ 只更新词表（内容回填 / 运维脚本用）。
 *    仍归本文件写 `articles.words`；词条数必须与正文的 `plainWordsOf` 一致，
 *    绝不改正文 / tips / 发布状态。
 */
export async function updateArticleWords(id: string, words: ArticleWordItem[]): Promise<boolean> {
  const [row] = await db
    .select({ text: articles.text })
    .from(articles)
    .where(eq(articles.id, id))
    .limit(1)
  if (!row) return false
  if (words.length !== plainWordsOf(row.text ?? '').length) {
    throw new Error('词表条数 ' + words.length + ' 与正文 token 数对不上')
  }
  await db.update(articles).set({ words }).where(eq(articles.id, id))
  return true
}

/**
 * ⭐⭐ **句子不可修改** —— 用户 2026-09 定的产品原则，这是它的机器判据。
 *
 * ⚠️⚠️ `articleId = sha256(text) 前 16 位`（见 shared/article-id.ts）⇒
 *    **改文案就是另一句**（新 id、新统计、新历史）。所以"原地改正文"这件事
 *    在产品上根本不成立，不是"不允许"，而是**没有意义**。
 *
 * ⚠️ 为什么必须落在写入层（而不是靠 admin 路由那条 id 校验顺带挡住）：
 *    · 那条校验只对**规范 id**（16 位十六进制）生效 —— 注释里特意留了
 *      "历史脏 id 的老行还能改"，于是非规范 id 的行可以原地换正文；
 *    · 而这里是**所有内容列的唯一写入函数**（admin 走它；将来别的调用方也走它）。
 *      ⇒ 判据写在唯一入口，才不会有第二条绕过它的路。
 *
 * ⚠️ 只禁**正文**：译文 / 判据分 / 标签 / 挑战语 / 建议 / 标准音都允许原地更新 ——
 *    它们是正文的派生或附属，改它们不等于换句子。
 */
export class ArticleLangImmutableError extends Error {
  constructor(readonly articleId: string) {
    super('语言不可修改：换语言等于另一条内容。请新建一条，不要把这一条改语言。')
    this.name = 'ArticleLangImmutableError'
  }
}

export class ArticleTextImmutableError extends Error {
  constructor(readonly articleId: string) {
    super(
      '句子不可修改：改文案就是另一句（句子 id = 正文的哈希）。' +
        '请按新文案**新建**一条，再把旧的那条下架或删除。',
    )
    this.name = 'ArticleTextImmutableError'
  }
}

/** 纯函数版判据 —— 单独抽出来是为了能不起库直接单测 */
export function assertTextUnchanged(articleId: string, existingText: string, nextText: string): void {
  /**
   * ⚠️ 按 **trim 后**比较：`articleId = sha256(text.trim())`（见 shared/article-id.ts）
   *    ⇒ 句子的身份本来就是"去掉首尾空白的那段文字"。
   *    不 trim 的话，某条历史行尾部带一个空格，运营只改译文也会被误判成"改了正文"。
   * ⚠️ 内部空白差异**仍然算改**（hash 会变）—— 那是真的不同的句子。
   */
  if ((existingText ?? '').trim() !== (nextText ?? '').trim()) {
    throw new ArticleTextImmutableError(articleId)
  }
}

/**
 * 写入一条句子的内容列（更新已有行；不存在则建行）。
 *
 * @param isActive 新建时的上线状态。⚠️ 缺省 **false（草稿）**：
 *                 生成出来的东西要先过运营的眼，不能一存就在首页出现。
 * @throws ArticleTextImmutableError 更新已有行时想改正文（见上）
 */
export async function saveArticleContent(
  id: string,
  cols: ArticleContentColumns,
  opts: { isActive?: boolean } = {},
): Promise<{ created: boolean }> {
  const [existing] = await db
    .select({ id: articles.id, text: articles.text, lang: articles.lang })
    .from(articles)
    .where(eq(articles.id, id))
    .limit(1)

  if (existing) {
    /**
     * ⭐⭐ **正文不可变**（句子身份 = 正文哈希）—— 见 assertTextUnchanged 的说明。
     * ⚠️ 放在最前面：宁可在写之前就拒掉，也不要"先写了别的列再抛"。
     */
    assertTextUnchanged(id, existing.text ?? '', cols.text ?? '')

    /**
     * ⚠️ **语言不可改**：语言一变，切词 / 词表 / 难度刻度 / 音色 / 时间轴全要换，
     *    等于另一条内容。要换语言 = 新建一条，把旧的彻底作废。
     */
    if (cols.lang !== existing.lang) {
      throw new ArticleLangImmutableError(id)
    }

    /** 更新时**不写 lang**（上面刚拒绝过不同值；相同值写不写都一样，索性不写） */
    const { lang: _lang, ...rest } = cols

    /**
     * ⚠️⚠️ 更新时 `is_active` **只在调用方明确给了才写** —— 2026-09 真实踩到的坑：
     *
     *    这里原来写的是「更新时**不碰** is_active（改译文不该顺手把它上线）」——
     *    本意是对的，但**实现把它无条件丢掉了**，而管理台的「发布 / 下架」
     *    **正是通过这个接口传 `isActive`** ⇒ 接口回 200、库里那一列纹丝不动，**静默失效**。
     *
     *    ⇒ 正确语义：`isActive === undefined` 才不碰（改译文不会顺手改发布状态）；
     *      **显式给了就照写**（那正是「发布 / 下架」这个动作本身）。
     */
    await db
      .update(articles)
      .set(opts.isActive === undefined ? rest : { ...rest, isActive: opts.isActive })
      .where(eq(articles.id, id))
    return { created: false }
  }

  await db.insert(articles).values({ id, ...cols, isActive: opts.isActive ?? false })
  return { created: true }
}
