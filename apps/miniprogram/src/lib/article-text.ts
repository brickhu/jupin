/**
 * 句子展示文本的拼装 —— 译文与作者署名。
 *
 * ⭐ `author`（`articles.author`）可能为空（不知道 / 原句没有署名）：
 *    - 没有署名 ⇒ 译文原样返回，不补任何符号；
 *    - 有署名但没译文 ⇒ 不显示署名（没有可以挂在上面的译文）；
 *    - 两者都有 ⇒ 在译文尾部追加 ` — name`。
 *
 * ⚠️ 这里只管**展示文本**：数据库里 `text` / `translation` 不拼作者，
 *    `articleId` 也不参与。展示处统一走这个函数，免得有的页面多一个空格、有的漏破折号。
 */

/** 译文与署名之间的分隔符（前后各一个空格）。 */
export const AUTHOR_SEPARATOR = ' — '

/** 译文 + 尾部作者署名（任一段缺失时的规则见文件头注释） */
export function translationWithAuthor(
  translation: string | null | undefined,
  author: string | null | undefined,
): string {
  const text = String(translation ?? '').trim()
  const name = String(author ?? '').trim()
  if (!text || !name) return text
  return text + AUTHOR_SEPARATOR + name
}
