# 句子的数据结构：多语言骨架 + 音频资产（设计稿 v2）

> **角色**：设计稿（**尚未实施**）。2026-12-08 起草，同日按用户对 8 个问题的答复修订为 v2。
> **与谁是什么关系**：
> - 「现在到底什么行为」→ 代码与注释（[schema.ts](../../apps/server/src/db/schema.ts)、[types/api.ts](../../packages/shared/src/types/api.ts)）；
> - 「做没做」→ [plan.md](../../plan.md)（本设计对应 **B135**）；
> - 业务口径（双口音、念法、难度）→ [prd.md](../../prd.md) §8。
> **范围**：只定**结构**，为未来语言留扩展位。**不实现**任何小语种的内容 / 评测 / TTS。
> ⚠️ 本稿是**讨论对象**，不是现状；对齐后才会落成迁移与代码。

---

## 0. 为什么现在要动结构

三处硬伤（都有实证）：

| 现象 | 证据 | 后果 |
|---|---|---|
| **一列死数据** | `articles.content`（json）没有任何读取方（`loadArticleContent` 只读拆开的列），历史行里还留着 14/20 份旧 JSON | 同一事实两份 |
| **音频事实摊成 5 列** | `standard_audio_us/uk` + `standard_audio_ms_us/uk` + `timing` | 加角色/语言就加列；`timing` 只存一份 ⇒ 第二个发音角色没有自己的时间戳 |
| **英语假设散落全链路** | 切词按空格、`wordCountOf` 只数 `[A-Za-z]`、难度是 CEFR 六档、词表是 IPA/音节/重音、连读 `links`、ISE 写死 `ent: 'en_vip'`、TTS 音色 us/uk、instruction 英文 | 加一门语言要改一整套行为 |

**目标**：让「语言」「发音角色（音色）」「学习建议」成为结构里的一等概念。

---

## 1. 目标模型（总览）

```
articles          一条句子：id · lang · text · translation · words · links
                  difficulty（标签）· category · challenge · tips · instruction
article_audio     一个"句子 × 发音角色"的音频文件一行（key / duration / timing）
voices（常量目录）发音角色 → 口音 / TTS 引擎音色；用户偏好也指向它
```

### 1.1 `articles`（目标形状）

| 列 | 类型 | 源 / 派生 | 说明 |
|---|---|---|---|
| `id` | varchar(16) PK | — | `sha256(NFC(text.trim()))[:16]`。算法不变，**入库前**做 NFC 归一化 |
| `lang` | varchar(8) NOT NULL DEFAULT `'en'` | **源** | ISO 639-1（`en` / 将来 `ja`）。**入库后不可改** |
| `text` | text | 源 | 原文 |
| `translation` | text | 源 | 学习者母语译文（现阶段中文） |
| `words` | json | 源（结构化） | **带类型的 token 列表**（词 + 标点，见 §4） |
| `links` | json | 源（结构化） | 连读；语言相关，非英语可为空 |
| `difficulty` | varchar(8) | 源（LLM 直出） | **档位标签**（`A1`..`C2`；日语将来 `N5`..`N1`），顺序由语言档案给（§6） |
| `category` | varchar(24) | **源** | **固定分类**之一（§7），不是自由标签 |
| `challenge` | varchar(64) | 源 | 挑战宣言（兼分享卡标题） |
| `tips` | json | **派生** | **学习建议**（朗读 / 语法 / …），替代原 `advice`（§5） |
| `instruction` | varchar(200) | 源 | 念法指令（喂 TTS 的一句风格描述，§8） |
| `theme` / `is_active` / `published_at` / `play_count` | | | 不变 |
| ~~`content`~~ | | | **删除**（死列） |
| ~~`scores`~~ | | | **删除**（难度不再由三个判据分算，§6） |
| ~~`tags`~~ | | | **由 `category` 取代**（固定枚举，§7） |
| ~~`advice`~~ | | | **并入 `tips`**（§5） |
| ~~`standard_audio_us/uk`~~、~~`standard_audio_ms_us/uk`~~、~~`timing`~~ | | | 迁入 `article_audio` |

### 1.2 `article_audio`（新表）

| 列 | 类型 | 说明 |
|---|---|---|
| `article_id` | varchar(16) | 所属句子；**外键 ON DELETE CASCADE**（音频是内容的派生物，不是历史证据） |
| `voice_id` | varchar(32) | **发音角色 id**（`alice` / `bob`；见 §3）。由 `voices` 目录校验 |
| `key` | varchar(512) | 对象存储 key。**规则不变**（`content/audio/<id>.mp3` / `.uk.mp3`）⇒ 不搬桶 |
| `duration_ms` | int NULL | 写入时量一次 |
| `timing` | json NULL | `{ items, frameMs, levels }` —— 逐词时间戳 + 响度包络 |
| `created_at` / `updated_at` | datetime | 审计 |

- **主键**：`(article_id, voice_id)` —— 一行 = 一个可播文件。
- **可选唯一索引**：`key`。
- ⚠️ **不存 `lang`**：语言由所属句子决定，复制一份就是第二份真相。
- ⚠️ **不做 `role`（标准/慢速）**：真要做时再加列/行，现在不预支假设。

---

## 2. 语言骨架：`LanguageProfile`

```ts
export type LangTag = 'en'                      // 将来：'ja' | 'ko'（ISO 639-1）
export interface LangProfile {
  tag: LangTag
  label: string                                 // '英语'
  /** 难度刻度：标签有序；数据里只存标签，顺序/校验都由这里给 */
  level: { scale: 'cefr' | 'jlpt'; labels: string[] }   // en: ['A1'..'C2']
  /** 切词：基础朗读单元（含标点）+ 带类型的展示 token（§4） */
  tokenize(text: string): WordToken[]
  /** 逐词词表（英语 = ipa/stress/syllables；日语 = 假名/音调） */
  wordInfo(text: string, words: readonly string[]): ArticleWordItem[]
  /** 该语言可用的发音角色（= `article_audio.voice_id` 的合法值） */
  voices: string[]                              // ['alice', 'bob']
  /** 固定分类（§7）；每种语言可以有自己的清单 */
  categories: string[]
  /** 念法指令的约束（长度 + 书写语言） */
  instruction: { max: number; language: string }
  /** 学习建议可用的 kinds（§5）；先只有 reading / grammar */
  tips: { kinds: Array<'reading' | 'grammar'> }
  /** 评测入口：null = 这门语言暂不能评分（日语卡在这） */
  scoring: { engine: 'xfyun-ise'; ent: string } | null
}
export const LANG_PROFILES: Record<LangTag, LangProfile>
export function profileOf(lang: string): LangProfile   // 认不出 ⇒ 抛错，不回退 en
```

**硬规矩**：任何"随语言变"的行为都经过 profile，业务里不许出现 `if (lang === ...)`。

---

## 3. 音频：**发音角色（音色）**是身份，timing 跟文件走

### 3.1 目录：角色 → 引擎音色

用户 2026-12-08 定的口径：**用户选的本质是"发音角色"**（例如 Alice 是美音、Bob 是英音），口音只是角色的属性。

```ts
export interface Voice {
  id: string            // 'alice' —— 存进 users / article_audio
  label: string         // 'Alice'（界面展示）
  lang: LangTag         // 'en'
  accent: 'us' | 'uk' | null   // 角色属性（不是主键）
  engine: 'qwen' | 'fish'
  engineVoice: string   // 'Betty_v3.1' / 'Eric_v3.1' —— 只在这一层出现
}
export const VOICES: Voice[]              // 代码内常量目录（版本化），不是表
export function voiceOf(id: string): Voice | null
export function defaultVoiceOf(lang: LangTag): Voice
```

- 加一个角色 = 加一条常量 + 生成对应音频行；**零 schema 变更**。
- `users.voice_id`（B118 改造）：存 `alice`/`bob`；缺省 = `defaultVoiceOf(lang)`。
- ⚠️ 引擎音色名（`Betty_v3.1`）**只出现在目录里**，业务代码不许直接写。

### 3.2 接口不把多个角色摊开

`GET /api/article/{id}` 的 `audio` 仍是**单个** `{ full, kind, durationMs, timing }`：

- 服务端选行：**用户角色 → 该语言默认角色 → 任意一行**（缺了才回退）；
- `timing` 取**选中那一行**的值 ⇒「谁在念，就用谁的时间戳」是结构保证的；
- 端侧零改动；B118 切口色后需要**带 voice 重新拉详情**（缓存 key 加 voice）。

### 3.3 写入

| 接口 | 写什么 |
|---|---|
| `POST /api/admin/articles/{id}/audio` | mp3 + `voice_id` → upsert 该行（key / duration / voice 来源）**并当场算包络**写进该行 `timing.levels` |
| `POST /api/admin/articles/{id}/timing` | `voice_id` + `items` → 写进**该行**（对齐只在合成那一刻有） |
| `POST /api/admin/articles/{id}/envelope` | `voice_id` → 从该行的 key 重新解码算包络（回填 / 修复） |

---

## 4. 词与标点：**标点是特殊类型的 token**（用户 2026-12-08 定）

不再引入 `segments` 这一层。`words` 数组里每个元素带 `kind`：

```ts
export interface ArticleWordItem {
  kind: 'word' | 'punct'              // 缺省（老数据）= 'word'，标点仍粘在词尾
  text: string
  // 仅 kind='word' 有：stress / ipa / syllables / meaning …
}
```

### 4.1 三条不变量（CI 挡）

设 `spoken = words.filter(t => t.kind === 'word')`：

1. **朗读单元数不变**：`spoken.length === plainWordsOf(text).length`（评分引擎、饼干乘数、逐词时间戳都按它算）；
2. **能还原原文**：用唯一实现 `textOfTokens(words)`（词之间空一格、`punct` 紧贴前一个 token）还原出 `text`；
3. **逐词时间戳只对朗读单元**：`timing.items.length === spoken.length`，客户端按 `spoken` 下标上色；`punct` 不参与高亮、不可点发音、没有音标/音节。

> ⚠️⚠️ 第 2 条是本轮**最容易踩的坑**：现在 `participations.words` 快照靠 `words.map(w => w.text).join(' ')` 还原原句（AGENTS 里明写）。标点独立成 token 后这条**不再成立**。
> ⇒ 一律改用 `textOfTokens()`；旧快照没有 `kind` ⇒ 按旧规则解释（见 §10 的 `wordsShape`）。

### 4.2 切词与迁移

- `plainWordsOf(text)`（基础朗读单元，含标点）**保持不变** —— 它是评分引擎对齐的锚点；
- `profile.tokenize(text)` 在它之上做**确定性的标点拆分**：每个基础 token 最多拆成 `word` + 若干 `punct`；
- 新内容直接写 `kind`；老内容（`kind` 缺省）客户端按老规则渲染，另有一次性脚本可拆分（§10）。

---

## 5. 学习建议 `tips`：grammar 与 advice 合并（用户定）

```ts
export interface StudyTip {
  kind: 'reading' | 'grammar'      // 后续可扩（vocab / listening…）
  title: string | null             // 可空
  text: string
}
// articles.tips: StudyTip[]   （空数组 = 这一句没有建议）
```

- 取代原来的 `advice`（一句朗读建议）—— **一个 key，多种建议**；
- 「语法建议」就是 `kind: 'grammar'` 的条目，**不再单独开 `grammar` 列**；
- 派生内容，可原地更新；只在详情下发（折叠块），**不进卡片、不参与评分**；
- 生成时机：与现有「两句话」同一批 LLM 调用（离线入库），不在播放时现算；
- ⚠️ 若将来语法需要可交互结构（分句高亮/改错），给 `StudyTip` 加**可选** `data` 字段 —— 现在不预支。

---

## 6. 难度：LLM **直接定档**（A1–C2），删掉三个判据分（用户定）

- **删** `articles.scores` 与 `difficultyFromScores`；`difficulty` 存**档位标签**（`A1`..`C2`）；
- 生成时给 LLM 一个**判断思路**（写进提示词）：
  1. **词汇**：是否日常高频？有没有低频/学术/古语词？
  2. **句法**：单句还是多层从句？有没有倒装/省略/插入语？
  3. **长度与停顿**：一口气念得下来吗？断句点多不多？
  4. **抽象度/修辞**：直白陈述，还是隐喻/反讽/文学腔？
  ⇒ 综合给一个档位；同批内容要**相对一致**（同一批里最难的那句决定上限，不许一半 A1 一半 C2 抖动）。
- 档位标签的**顺序/校验/文案**全由 `profile.level` 给（英语 CEFR；日语将来 JLPT），数据里只存标签。
- 排序与筛选：按 profile 的顺序在 SQL 侧用 `ORDER BY FIELD(difficulty, 'A1',…,'C2')` / `IN (…)`，不引入第二列。
- ⚠️ 契约变化：`difficulty` 从 `0..5` 整数变成**标签字符串**；客户端按 profile 文案渲染，不再有 `LEVEL_LABEL[0..5]`。

---

## 7. 分类**固定**（用户定：不符合分类的句子宁愿不做）

- 取消 LLM 自由出标签；`articles.category` 是**一个固定枚举**，由 `profile.categories` 定义；
- 英语首版清单（**待你确认/增删**）：

  | id | 中文 |
  |---|---|
  | `growth` | 成长 |
  | `courage` | 勇气 |
  | `perseverance` | 坚持 |
  | `mindset` | 心态 |
  | `action` | 行动 |
  | `time` | 时间 |
  | `self` | 自我 |
  | `relationship` | 关系 |

- 入库时：LLM 从清单里**选一个**（选不出 ⇒ 这条内容不做，或人工指定）；管理台可改；
- 派生的是"这句属于哪一类"这件事，但**分类集合本身是常量**（在 profile 里，不在 DB）；
- 接口：`GET /api/articles?category=growth`（取代 `?tags=`）；标签页变成**分类页**（固定 8 项、顺序固定、空分类不显示）。

---

## 8. `instruction`（念法）到底干嘛的

**它是一句"这次怎么念"的风格描述，只喂 TTS，用户看不到。**

- 例：`Firm and matter-of-fact, pause after 'disagree', stress the 'growth' vs 'control' contrast.`
- 作用：同一段文字 + 同一个音色，**不加指令会念得很平**；加指令能控制**情绪 / 语速 / 停顿 / 重音**——
  用户模仿的就是这个示范，所以它影响「听感与可模仿性」；
- 约束（[instruction.ts](../../packages/shared/src/instruction.ts)）：≤100 字符、一句、只写三件事，
  **不写口音/语种/人设/表演腔**（口音是**角色**的属性，写进指令会和音色打架）；不合法 = null（中性朗读）；
- 它**不是**逐词发音规则、不进公开 API；**改了它就要重生成该句标准音**（否则音频还是老念法）；
- 与多语言的关系：书写语言与长度上限由 `profile.instruction` 给（英语 = 英文/100）。

---

## 9. 接口契约变化（一次性清单）

| 接口 | 变化 |
|---|---|
| `GET /api/article/{id}` | `difficulty` 变**标签字符串**；`tags` → `category`（单个）；`advice` → **`tips`**；**+** `lang`；`audio` 形状不变（内部来自选中角色那一行） |
| `GET /api/articles` / `latest` / `today` | 卡片：`difficulty` 字符串、`tags` → `category`、**+** `lang`；`audio` 不变 |
| `GET /api/articles` 查询参数 | `tags` → **`category`**；`difficulty` 取值改为标签（`A1,C1`） |
| `GET /api/tags` | 改为 **`GET /api/categories`**（固定清单 + 各有多少句）；排序按 profile 顺序 |
| `POST/PUT /api/admin/articles/{id}` | 创建必填 `lang`（缺省 `en` 兼容）；**拒绝**改 `lang`；`scores` 删除；`difficulty` 传标签；`tags` → `category`；`advice` → `tips` |
| 音频三条管理接口 | `accent: 'us'｜'uk'` → **`voice_id`**（`accent` 可保留一个版本作为别名） |
| `participations` | **+** `lang`、**+** `wordsShape`（见 §10） |

---

## 10. 迁移分期

| 期 | 内容 | 数据 | 回滚 |
|---|---|---|---|
| **P0 卫生 + 语言骨架** | 删 `articles.content`；加 `lang`；引入 `LANG_PROFILES`（只有 en），切词/词表/难度文案/音色/评测入口收到 profile 后面 | 加列 + 删死列 | 删列不可逆（仓库内已确认无读取方） |
| **P1 音频资产 + 发音角色** | 建 `article_audio`；`VOICES` 目录（`alice`=Betty/us、`bob`=Eric/uk）；回填 us→alice、uk→bob（timing 只回填有 `timing` 的那份）；双写一个版本后切读；三条管理接口改 `voice_id` | 建表 + 回填 | 旧列仍双写，可回退 |
| **P2 难度** | 删 `scores`；`difficulty` 迁到标签（`0..5` → `A1..C2`）；提示词加"判断思路"；管理台改单选 | 数据映射 | 标签可逆映射回数字 |
| **P3 固定的分类** | 删 `tags`，加 `category`；提示词从固定清单选；`?tags=` → `?category=`；标签页 → 分类页 | 现有 34 句逐条归类（LLM + 人工复核） | 需保留 `tags` 备份直到确认 |
| **P4 词/标点 + 学习建议** | `words` 加 `kind`（新内容拆分标点）；`textOfTokens()` 唯一还原实现；`advice` → `tips`；`participations` 加 `lang`/`wordsShape`；老内容可跑拆分脚本 | 增量 + 可选脚本 | 增量字段，老代码忽略 |
| **P5 角色偏好（B118 改造）** | `users.voice_id`（原 `accent` 口径作废）；服务端按角色选行；详情缓存 key 带 voice | 加列 | 去掉选择逻辑即回默认角色 |
| **未来：日语** | 加 `ja` profile（切词/词表/刻度/角色/分类/建议/评测） | **零 schema 变更** | — |

⚠️ P4 的 `wordsShape`：`participations.words` 是快照，**旧快照的标点粘在词尾**（还原规则不同）。
用 `wordsShape`（1 = 旧、2 = 新）标明解释规则；新写入 = 2。没有它就永远分不清两种形状。

---

## 11. 还需要你确认的（剩下的不多了）

1. **分类清单**：上表 8 项对吗？要增删/换名吗（鸡汤短句的调性）？
2. **角色命名**：`alice`（美）/ `bob`（英）直接用吗？是否要中文展示名（如「Alice · 美音」）？
3. **难度标签进接口**：`difficulty` 从数字变标签（`"B1"`）会让端侧/查询参数一起改 —— 可以接受吗？（我的建议：接受，否则"直接定 A1–C2"只落地一半）
4. **旧内容归类**：现有 34 句按新分类**逐条人工确认**，还是先让 LLM 归类、你只复核不符的？
5. **老内容的标点拆分**：现在就脚本拆（P4 一起做），还是只保证新内容拆分、老内容维持"标点粘词尾"？

---

## 12. 明确不做（护栏）

- ❌ 不实现任何非英语的内容 / 评测 / TTS（本轮只定结构）；日语**没有评测入口**（ISE 英文专用）前不做；
- ❌ 不改 `id` 算法（只在入库时加 NFC 归一化）；
- ❌ 不改"基础朗读单元"的定义（`plainWordsOf` 仍是评分/对齐/发钱的锚）；
- ❌ 不搬对象存储（`key` 规则与目录布局保持不变，迁移只动库）；
- ❌ 不在读路径上做 LLM 调用 / 重算派生内容；
- ❌ 不为未定的需求预支列（慢速版、逐词发音评分等）。
