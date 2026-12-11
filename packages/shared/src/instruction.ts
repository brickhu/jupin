/**
 * 标准音的**表达指令**（instruction）—— 「这句话该怎么念」。
 *
 * ⚠️ 它是一句**自然语言**，不是受控枚举（2026-12 用户定，见 prd §8.1）：
 *    每句的情绪/节奏差异太大，固定档位要么太粗、要么长成一张没人维护的词表。
 *
 * ⚠️ 但"自由"只留给**内容**，形状仍然锁死在四个判据上（其余一律认作非法）：
 *    ① **≤ 100 字符**、一句话、不分段；
 *    ② 只描述**情绪 / 语速 / 停顿与重音**；
 *    ③ **不写口音、语种、音色** —— 口音由音色决定（英音 Eric / 美音 Donna，见 prd §8.2），
 *       写进指令就是让音色和指令打架；
 *    ④ **不写人设 / 背景故事 / 表演腔** —— 用户要照着它练发音，系统还要拿它的词级时间轴对齐。
 *
 * ⚠️ 认不出 / 为空 / 超长 / 撞了黑名单 ⇒ **null（= 不加指令，中性朗读）**，
 *    绝不补一个默认值：编出来的情绪比没有情绪更糟（同 normalizeLevel 的口径）。
 *
 * ⚠️ 它**不进公开 API**：用户听到就行，不需要知道我们给这句写了什么提示。
 */

/**
 * ⭐ 标准音统一共情指令（用户 2026-12-11 定）。
 *
 * 新句入库与「重新生成标准音」都用它；它只喂 TTS，不进文案、不下发客户端。
 * ⚠️ 不走 LLM 自由发挥：全库听感要一致，且这条已验证能提高 Qwen HTTP 的情感表现。
 */
export const EMPATHY_INSTRUCTION = '用共情、体贴、自然的语气朗读，像在安慰一个很累的朋友'

/** 上限：一句话说完（含空格与引号）。实测 LLM 通常落在 80–95。 */
export const INSTRUCTION_MAX = 100

/**
 * 黑名单 —— **只是安全网**，主约束在提示词里（见 article-meta 的 SYSTEM）。
 *
 * ⚠️ 为什么要代码兜一层：提示词是建议，模型偶尔仍会写 "with an American accent" 或
 *    "as a Victorian gentleman"；一旦落库，两个口音版本就会互相打架（同一句里既要求美音
 *    又指定英音音色），而且**没有任何报错**。
 * ⚠️ 词表刻意只收**明确越界**的词，宁可漏（少拦一个）也不要误伤
 *    （比如 "English" 在 "read it in plain English" 这种正常句里也算合法描述）。
 */
const BANNED: RegExp[] = [
  /\b(american|british|australian|irish|scottish|canadian)\b/i,
  /\baccent\b/i,
  /\b(voice|timbre|male|female|man|woman|boy|girl)\b/i,
  /\b(chinese|mandarin|cantonese|japanese|korean)\b/i,
  // 人设 / 表演腔：明显是在"演一个角色"，不是"朗读这句话"
  /\b(you are|act as|play the role|character|persona|victorian|shakespeare)\b/i,
  /\b(scream|shout|cry|sobbing|whisper|hysterical|maniacal)\b/i,
]

/**
 * 收口成一条合法指令。
 *
 * @returns 合法就给**原句**（已 trim / 压空白）；不合法给 **null**。
 */
export function normalizeInstruction(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.replace(/\s+/g, ' ').trim()
  if (s === '') return null
  if (s.length > INSTRUCTION_MAX) return null
  if (BANNED.some((re) => re.test(s))) return null
  return s
}

/** 为什么这条指令不合法（给管理台/日志一句人话）；合法就返回 null */
export function instructionProblem(v: unknown): string | null {
  if (typeof v !== 'string' || v.trim() === '') return '指令为空'
  const s = v.replace(/\s+/g, ' ').trim()
  if (s.length > INSTRUCTION_MAX) return `指令太长（${s.length} > ${INSTRUCTION_MAX} 字符）`
  const hit = BANNED.find((re) => re.test(s))
  if (hit) {
    return `指令里不能写口音/语种/音色/人设（命中了 ${String(hit)}）；` +
      '口音由音色决定，人设与表演腔会把朗读带偏'
  }
  return null
}
