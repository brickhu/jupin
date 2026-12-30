/** 标签的领域常量与规范化。 */

/** 一句最多带几个标签（防止一句写 50 个标签把卡片撑爆） */
export const MAX_ARTICLE_TAGS = 8

/** 单个标签最长几个字 —— 由内容校验用例守着（见 content-files.test.ts） */
export const MAX_ARTICLE_TAG_CHARS = 12

/**
 * 标签规范化：丢掉非字符串与空串、按原顺序去重、超过 MAX_ARTICLE_TAGS 截断。
 *
 * ⚠️ **保留原顺序**：作者写的第一个标签是最重要的那个，排序 UI 不该把它挪走。
 * ⚠️ 只 trim，不改写内容 —— 标签是人写的，程序别替它措辞。
 */
export function normalizeTags(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const raw of v) {
    if (typeof raw !== 'string') continue
    const tag = raw.trim()
    if (tag === '' || out.includes(tag)) continue
    out.push(tag)
    if (out.length >= MAX_ARTICLE_TAGS) break
  }
  return out
}


/* ------------------------------------------------------------------ */
/* ⭐ 共鸣标签的受控词表（内容侧唯一真相）                                */
/* ------------------------------------------------------------------ */

/**
 * 一句最多带几个**共鸣标签**。
 *
 * ⭐ 标签支持多选：一句可以同时属于多个分类（用户 2026-12-30 定）。
 *    分类判断走火山方舟 System One，每个受控标签问一次 4 档贴合度得分，按得分降序取最多 3 个。
 *    存量老数据可能更多，读取时仍用 `normalizeTags`。
 */
export const MAX_RESONANCE_TAGS = 3

export interface TagDef {
  /** 标签字面量（必须逐字一致，不允许同义词） */
  name: string
  /** 分类面板上的固定 emoji（接口直接返回，前端不自己维护一份） */
  emoji: string
  /** 读者在什么时刻会被击中 */
  moment: string
  /** 这句话在那时做了什么 */
  does: string
  /** 明确不包含什么（指向另一个标签），用来消歧 */
  excludes: string
}

/**
 * ⭐⭐ **共鸣词表**（2026-12-08 与用户定稿的 12 个）。
 *
 * ⚠️ 它不是「内容主题分类」：学科名（科学 / 商业 / 法律）**一律不许当标签**，
 *    因为它们回答不了「谁在什么时刻会觉得这说的是自己」。
 * ⚠️ 标签由 System One 从这张表里多选（最多 3 个）；一个都不符合 ⇒ 这句内容不收。
 */
export const TAG_VOCABULARY: readonly TagDef[] = [
  {
    name: '燃',
    emoji: '🔥',
    moment: '想放弃、需要行动',
    does: '推一把、给行动理由',
    excludes: '纯安慰（→治愈）',
  },
  {
    name: '通透',
    emoji: '🪞',
    moment: '自欺、想不通',
    does: '揭穿自欺，或给一个看世界的角度（人生 / 人性 / 取舍）',
    excludes: '事实机制（→认知）、可执行方法（→成长）、单纯疼痛（→扎心）',
  },
  {
    name: '成长',
    emoji: '🌱',
    moment: '卡住、想变好',
    does: '给方法 / 路径 / 视角',
    excludes: '纯安慰（→治愈）',
  },
  {
    name: '时间',
    emoji: '🕰️',
    moment: '焦虑流逝、来不及',
    does: '说时间、珍惜、此刻',
    excludes: '纯效率方法（→成长）',
  },
  {
    name: '爱',
    emoji: '💖',
    moment: '爱、失去、亲密关系',
    does: '说爱情 / 遗憾 / 亲密',
    excludes: '泛泛的人际道理（→通透）',
  },
  {
    name: '认知',
    emoji: '💡',
    moment: '想搞懂世界',
    does: '给改变理解方式的事实 / 机制 / 反直觉发现',
    excludes: '教程步骤（→成长）、人生价值判断（→通透）、新闻通报与信息堆砌（拒收）',
  },
  {
    name: '治愈',
    emoji: '🫶',
    moment: '累了、自责',
    does: '接纳、放下、安慰',
    excludes: '打鸡血（→燃）',
  },
  {
    name: '智慧',
    emoji: '🦉',
    moment: '想活得明白一点',
    does: '给一个看人生 / 人心的通透角度',
    excludes: '事实机制（→认知）、可执行方法（→成长）、单纯疼痛（→扎心）',
  },
  {
    name: '自由',
    emoji: '🕊️',
    moment: '被束缚、被定义',
    does: '做自己、挣脱、选择',
    excludes: '纯叛逆口号（→燃）',
  },
  {
    name: '幽默',
    emoji: '🤣',
    moment: '想会心一笑',
    does: '反讽、自嘲、荒诞',
    excludes: '单纯口语 / 段子结构',
  },
  {
    name: '扎心',
    emoji: '🎯',
    moment: '被戳中、难受',
    does: '直说痛苦 / 失败 / 真相，不安慰',
    excludes: '纯鼓励（→燃）',
  },
  {
    name: '孤独',
    emoji: '🎧',
    moment: '一个人、不被理解',
    does: '说出孤独、陪伴',
    excludes: '单纯讲独处的好处（→自由）',
  },
]

/** 词表里的全部字面量（顺序固定，提示词与 UI 都按它来） */
export const TAG_NAMES: readonly string[] = TAG_VOCABULARY.map((t) => t.name)

export function isKnownTag(v: unknown): boolean {
  return typeof v === 'string' && TAG_NAMES.includes(v.trim())
}

/**
 * 只保留词表内标签：去空 / 去重 / 保序（**不截断**）—— 给**展示**用：
 * 老句子的旧标签 + 新标签里，前端只显示 12 个里的那些。
 * ⚠️ 写入/生成用 `filterKnownTags`（会按 `MAX_RESONANCE_TAGS` 截断）。
 */
export function knownTagsOf(v: unknown): string[] {
  return normalizeTags(v).filter((t) => isKnownTag(t))
}

/**
 * 只保留词表内标签：去空 / 去重 / 保序 / 截到 `MAX_RESONANCE_TAGS`。
 * ⚠️ 与 `normalizeTags` 的区别：它会**丢掉词表外的字符串**（老标签不会混进新内容）。
 */
export function filterKnownTags(v: unknown): string[] {
  return normalizeTags(v)
    .filter((t) => isKnownTag(t))
    .slice(0, MAX_RESONANCE_TAGS)
}

/** 找出越界标签（用于报错 / 拒收；空数组 = 全部合法） */
export function unknownTagsOf(v: unknown): string[] {
  return normalizeTags(v).filter((t) => !isKnownTag(t))
}

/**
 * 提示词里的词表段 —— **由数据生成**，不手抄一份。
 * ⚠️ pipeline / 管理台 / 重新归类脚本共用这一份；改词表只改上面的数组。
 */
export function tagsPromptSection(): string {
  const lines = TAG_VOCABULARY.map(
    (t) => `- ${t.name}：读者在「${t.moment}」时用；它${t.does}。不包含：${t.excludes}。`,
  )
  return [
    '【标签词表】只能从下面 ' + TAG_VOCABULARY.length + ' 个里选，必须逐字一致；不许自造 / 翻译 / 组合 / 用近义词：',
    ...lines,
    '',
    '【选择规则】',
    '1. 先判断「读者在什么时刻被击中」，从词表里选真正符合的全部标签，最多 ' + MAX_RESONANCE_TAGS + ' 个；按贴合度从高到低排。',
    '2. 不许出现学科、体裁、难度、发音、语法、长度这类标签（它们不是共鸣点）。',
    '3. 如果这句话只是信息、练习或泛泛而谈，没有情绪 / 立场 / 认知落点 ⇒',
    '   tags 为空、reject=true，reason 写「没有共鸣点」；**不许挑边界最松的凑数**。',
  ].join('\n')
}
