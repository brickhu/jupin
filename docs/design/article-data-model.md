# 句子的数据结构：多语言骨架 + 音频资产（设计稿 v3）

> **角色**：设计稿（**尚未实施**）。2026-12-08 起草并按用户两轮答复修订到 v3 —— **结构已对齐，等动工**。
> **与谁是什么关系**：
> - 「现在到底什么行为」→ 代码与注释（[schema.ts](../../apps/server/src/db/schema.ts)、[types/api.ts](../../packages/shared/src/types/api.ts)）；
> - 「做没做」→ [plan.md](../../plan.md)（设计 = **B135**；实施 = B136–B141）；
> - 业务口径（双口音、念法、难度）→ [prd.md](../../prd.md) §8（实施时同步改：口音 → 发音角色、难度口径、分类页）。
> **范围**：只定**结构**，为未来语言留扩展位。**不实现**任何小语种的内容 / 评测 / TTS。
> ⚠️ 本稿描述**目标**，不是现状；落地按 §10 的分期走。

---

## 0. 为什么动结构

| 现象 | 证据 | 后果 |
|---|---|---|
| **一列死数据** | `articles.content`（json）没有任何读取方；历史行还留着 14/20 份旧 JSON | 同一事实两份 |
| **音频事实摊成 5 列** | `standard_audio_us/uk` + `standard_audio_ms_us/uk` + `timing` | 加一个发音角色就加列；timing 只存一份 ⇒ 第二个角色没有自己的时间戳 |
| **英语假设散落全链路** | 切词按空格、`wordCountOf` 只数 `[A-Za-z]`、难度是 CEFR 六档 + 三个判据分、词表是 IPA/音节/重音、连读、ISE 写死 `ent: 'en_vip'`、TTS 音色 us/uk、instruction 英文 | 加一门语言要改一整套行为 |

---

## 1. 目标模型（总览）

```
articles          一条句子：id · lang · text · translation · words · links
                  difficulty（标签）· category（固定枚举）· challenge · tips · instruction
article_audio     一个"句子 × TTS 音色"的音频文件一行（key / duration / timing）
VOICES（常量）     TTS 音色目录：音色 id → 语言 / 口音 / 展示名；用户偏好也指向它
```

### 1.1 `articles`（目标形状）

| 列 | 类型 | 源 / 派生 | 说明 |
|---|---|---|---|
| `id` | varchar(16) PK | — | `sha256(NFC(text.trim()))[:16]`。算法不变；**入库前**做 NFC 归一化 |
| `lang` | varchar(8) NOT NULL DEFAULT `'en'` | **源** | ISO 639-1（`en` / 将来 `ja`）。**入库后不可改** |
| `text` | text | 源 | 原文 |
| `translation` | text | 源 | 学习者母语译文（现阶段中文） |
| `words` | json | 源（结构化） | **带类型的 token 列表**（词 + 标点 + 对齐槽位，§4） |
| `links` | json | 源（结构化） | 连读；语言相关，非英语可为空 |
| `difficulty` | varchar(8) | 源（LLM 直出） | **档位标签**（`A1`..`C2`；日语将来 `N5`..`N1`），顺序由语言档案给（§6） |
| `category` | varchar(24) | **源** | 固定分类 id 之一（§7），不是自由标签 |
| `challenge` | varchar(64) | 源 | 挑战宣言（兼分享卡标题） |
| `tips` | json | **派生** | **学习建议**（朗读 / 语法 / …），替代原 `advice`（§5） |
| `instruction` | varchar(200) | 源 | 念法指令（喂 TTS 的风格描述，§8） |
| `theme` / `is_active` / `published_at` / `play_count` | | | 不变 |
| ~~`content`~~、~~`scores`~~、~~`tags`~~、~~`advice`~~ | | | 删除（分别见 §0 / §6 / §7 / §5） |
| ~~`standard_audio_us/uk`~~、~~`standard_audio_ms_us/uk`~~、~~`timing`~~ | | | 迁入 `article_audio`（§3） |

### 1.2 `article_audio`（新表）

| 列 | 类型 | 说明 |
|---|---|---|
| `article_id` | varchar(16) | 所属句子；**外键 ON DELETE CASCADE**（音频是派生物，不是历史证据） |
| `voice_id` | varchar(64) | **TTS 音色 id**（= 引擎音色名，如 `Betty_v3.1`；见 §3）。由 `VOICES` 目录校验 |
| `key` | varchar(512) | 对象存储 key。**规则不变**（`content/audio/<id>.mp3` / `.uk.mp3`）⇒ 不搬桶 |
| `duration_ms` | int NULL | 写入时量一次 |
| `timing` | json NULL | `{ items, frameMs, levels }` —— 逐词时间戳 + 响度包络 |
| `created_at` / `updated_at` | datetime | 审计 |

- **主键** `(article_id, voice_id)`；可选唯一索引 `key`。
- ⚠️ 不存 `lang`（由句子决定）；不做 `role`（标准/慢速）—— 真要做时再加行/列。

---

## 2. 语言骨架：`LanguageProfile`

```ts
export type LangTag = 'en'                       // 将来：'ja' | 'ko'（ISO 639-1）
export interface LangProfile {
  tag: LangTag
  label: string                                  // '英语'
  /** 难度刻度：标签有序；数据里只存标签，顺序/校验/文案都由这里给 */
  level: { scale: 'cefr' | 'jlpt'; labels: string[] }     // en: ['A1'..'C2']
  /** 切词：基础朗读单元（评分锚点）+ 带类型 token（§4） */
  tokenize(text: string): WordToken[]
  /** 逐词词表（英语 = ipa/stress/syllables；日语 = 假名/音调） */
  wordInfo(text: string, words: readonly string[]): ArticleWordItem[]
  /** 该语言可用的 TTS 音色（= article_audio.voice_id 的合法值） */
  voices: string[]                               // ['Betty_v3.1', 'Eric_v3.1']
  /** 固定分类（§7） */
  categories: string[]
  /** 念法指令的约束（长度 + 书写语言） */
  instruction: { max: number; language: string }
  /** 学习建议可用的 kinds（§5） */
  tips: { kinds: Array<'reading' | 'grammar'> }
  /** 评测入口：null = 这门语言暂不能评分（日语卡在这） */
  scoring: { engine: 'xfyun-ise'; ent: string } | null
}
export const LANG_PROFILES: Record<LangTag, LangProfile>
export function profileOf(lang: string): LangProfile      // 认不出 ⇒ 抛错，不回退 en
```

**硬规矩**：任何"随语言变"的行为都经过 profile；业务代码里不许出现 `if (lang === ...)`。

---

## 3. 音频：**直接用 TTS 音色信息**，timing 跟文件走

用户 2026-12-08 定：**不要虚构角色名，直接用 TTS 的音色信息**。

### 3.1 目录：音色 = 引擎音色 id

```ts
export interface VoiceInfo {
  id: string              // 'Betty_v3.1' —— 就是引擎音色名，存进 users / article_audio
  label: string           // 'Betty'（展示用）
  lang: LangTag           // 'en'
  accent: 'us' | 'uk' | null   // 角色的属性（**不是**选择键）
}
export const VOICES: VoiceInfo[]        // 代码内常量目录（版本化），不是表
export function voiceOf(id: string): VoiceInfo | null
export function defaultVoiceOf(lang: LangTag): VoiceInfo
```

- 现有两条：`Betty_v3.1`（美）、`Eric_v3.1`（英）；**旧列迁移**：us → `Betty_v3.1`、uk → `Eric_v3.1`。
- 用户偏好即 **`users.voice_id`**（取代"口音偏好"这个概念）；缺省 = `defaultVoiceOf(lang)`。
- ⚠️ 音色 id 是**引擎作用域**的：换 TTS 厂商 = 一套新 id（老行仍能读，用户偏好要迁移）。这是"直接用引擎音色"的代价，接受。
- 加一个音色 = 加一条常量 + 生成对应音频行；**零 schema 变更**。

### 3.2 接口不把多个音色摊开

`GET /api/article/{id}` 的 `audio` 仍是**单个** `{ full, kind, durationMs, timing }`：

- 服务端选行：**用户音色 → 该语言默认音色 → 任意一行**；
- `timing` 取**选中那一行**的值 ⇒「谁在念，就用谁的时间戳」是结构保证的；
- 端侧零改动；切口色后带 voice 重新拉详情（缓存 key 加 voice）。

### 3.3 写入

| 接口 | 写什么 |
|---|---|
| `POST /api/admin/articles/{id}/audio` | mp3 + `voice_id` → upsert 该行（key / duration）**并当场算包络**写进该行 |
| `POST /api/admin/articles/{id}/timing` | `voice_id` + `items` → 写进**该行** |
| `POST /api/admin/articles/{id}/envelope` | `voice_id` → 从该行 key 重新解码算包络（回填 / 修复） |

---

## 4. 词与标点：**标点是特殊类型的 token**，并带对齐槽位

不引入 `segments`。`words` 里每个元素带 `kind` 与 `alignIndex`：

```ts
export interface ArticleWordItem {
  kind: 'word' | 'punct'
  text: string
  /**
   * 这个 token 属于哪个"基础朗读单元"（0 基）。
   * ⚠️ 基础朗读单元 = plainWordsOf(text) 的下标 —— 评分引擎、饼干乘数、逐词时间戳都以它为准。
   * 一个基础单元可能包含 1 个 word + N 个 punct（如 "days," → word "days" + punct ","）。
   */
  alignIndex: number
  // 仅 kind='word' 有：stress / ipa / syllables / meaning …
}
```

示例（`Don't count the days, make the days count.`）：

| token | kind | alignIndex | 说明 |
|---|---|---|---|
| `Don't` | word | 0 | |
| `count` | word | 1 | |
| `the` | word | 2 | |
| `days` | word | 3 | |
| `,` | **punct** | 3 | 与 `days` 同一单元 |
| `make` | word | 4 | |
| … | | | |
| `count` | word | 7 | |
| `.` | **punct** | 7 | |

### 4.1 不变量（CI 挡）

1. **对齐槽位 = 基础朗读单元**：`distinct alignIndex 数 === plainWordsOf(text).length`；
2. **逐词时间戳不动**：`timing.items.length === distinct alignIndex 数`（标点**不占**时间戳，迁移时 timing 完全不用改）；
3. **能还原原文**：唯一实现 `textOfTokens(words)`（同 alignIndex 的 token 直接拼接；换单元才加空格）还原出 `text`；
4. **每个单元最多一个 word token**：纯标点单元（如单独成词的 `—`）只有 punct token，仍占一个 alignIndex 与一个 timing 槽位。

> ⚠️⚠️ 第 3 条是本轮最容易踩的坑：现在 `participations.words` 快照靠
> `words.map(w => w.text).join(' ')` 还原原句（AGENTS 明写）。标点独立成 token 后**不再成立** ⇒
> 一律改用 `textOfTokens()`；旧快照没有 `kind`/`alignIndex` ⇒ 按旧规则解释（`participations.wordsShape`，见 §10）。

### 4.2 切词与迁移

- `plainWordsOf(text)`（基础单元，含标点）**保持不变** —— 评分引擎对齐的锚点；
- `profile.tokenize(text)` 在它之上做**确定性拆分**：每个基础单元最多拆成 `word` + 若干 `punct`；
- 用户定：**老内容也在数据结构上拆**（一次性脚本重写 `words` 与 `wordsShape`；timing 不变）。

---

## 5. 学习建议 `tips`：grammar 与 advice 合并

```ts
export interface StudyTip {
  kind: 'reading' | 'grammar'      // 后续可扩：vocab / listening…
  title: string | null
  text: string
}
// articles.tips: StudyTip[]   （空数组 = 这一句没有建议）
```

- 取代原 `advice`（一句朗读建议）—— **一个 key，多种建议**；
- 「语法建议」就是 `kind: 'grammar'` 的条目，不单独开 `grammar` 列；
- 派生内容、可原地更新；只在详情下发（折叠块），不进卡片、不参与评分；
- 与现有「两句话」同一批 LLM 调用离线生成；不在播放时现算；
- 若将来语法需要可交互结构（分句高亮/改错），给 `StudyTip` 加**可选** `data` —— 现在不预支。

---

## 6. 难度：LLM **直接定档**（A1–C2），删掉三个判据分

- **删** `articles.scores` 与 `difficultyFromScores`；`difficulty` 存**档位标签**（`A1`..`C2`）；
- 生成时给 LLM 一个**判断思路**（写进提示词）：
  1. **词汇**：日常高频还是低频/学术/古语？
  2. **句法**：单句还是多层从句？有没有倒装/省略/插入语？
  3. **长度与停顿**：一口气念得下来吗？断句点多不多？
  4. **抽象度/修辞**：直白陈述，还是隐喻/反讽/文学腔？
  ⇒ 综合给一个档位；同批要**相对一致**（同批里最难的句子决定上限，不许一半 A1 一半 C2 抖动）。
- 顺序/校验/文案由 `profile.level` 给（英语 CEFR；日语将来 JLPT），数据只存标签；
- 排序/筛选按 profile 顺序：SQL 用 `ORDER BY FIELD(difficulty, 'A1',…)` / `IN (…)`，不引入第二列；
- ⚠️ 契约变化：`difficulty` 从 `0..5` 整数变成**标签字符串**，端侧渲染、`?difficulty=` 查询参数、管理台一起改；
- 建议里的"难在哪"不再来自三个分（`challenge` 仍由 LLM 写一句人话）。

---

## 7. 分类：**固定枚举，几十个，职场共鸣为主**

用户定：分类固定、可以几十个、覆盖主流格言/鸡汤、重点是**和大多数职场人共鸣**；不符合分类的句子**宁可不做**。

- `articles.category` = **一个**固定 id（不是多标签）；集合在代码里（`profile.categories`），**不在 DB**；
- 英语首版（**35 项，按主题分组**；id 永久稳定，label 可改）：

  | 组 | 分类（id · 中文） |
  |---|---|
  | **自我与心态** | `self_worth` 自我价值 · `confidence` 自信 · `resilience` 韧性 · `calm` 平静 · `optimism` 乐观 · `humility` 谦逊 · `authenticity` 真实 · `discipline` 自律 |
  | **行动与成长** | `action` 行动 · `courage` 勇气 · `perseverance` 坚持 · `focus` 专注 · `learning` 学习 · `practice` 练习 · `change` 改变 · `patience` 耐心 |
  | **工作与职业** | `career` 职业 · `teamwork` 团队 · `leadership` 领导力 · `ambition` 野心 · `excellence` 卓越 · `failure` 失败 · `success` 成功 · `balance` 平衡 |
  | **时间与人生** | `time` 时间 · `opportunity` 机会 · `purpose` 意义 · `happiness` 幸福 · `letting_go` 放下 · `gratitude` 感恩 |
  | **关系与沟通** | `relationship` 关系 · `empathy` 共情 · `kindness` 善良 · `boundaries` 边界 · `trust` 信任 |

- **治理规则**：
  · id **只增不改**；下架一个分类 = 标 `deprecated`（旧内容仍可显示），**不删**；
  · 增分类 = 改代码 + 复审存量内容（谁都不许从管理台自由加字）；
  · 目标：**每个分类都要有真句子**（空分类在页面上不显示）；供给不足的分类首版先不上线。
- 入库：LLM 从清单里**选一个**；选不出 ⇒ 这条不进库（或人工指定）；
- 接口：`GET /api/articles?category=career`（取代 `?tags=`）；`GET /api/tags` → **`GET /api/categories`**（分组 + 计数，排序由 profile 给，空分类不返回）；标签页 → **分类页**（按组展示）。

---

## 8. `instruction`（念法）是什么、有什么用

**一句"这次怎么念"的风格描述，只喂 TTS，用户看不到。**

- 例：`Firm and matter-of-fact, pause after 'disagree', stress the 'growth' vs 'control' contrast.`
- 作用：同文本 + 同音色，**不给指令就是平读**；给指令能控制**情绪 / 语速 / 停顿 / 重音** ——
  用户模仿的就是这个示范，所以它决定「听感与可模仿性」；
- 约束（[instruction.ts](../../packages/shared/src/instruction.ts)）：≤100 字符、一句、只写三件事，
  **不写口音/语种/人设/表演腔**（口音是**音色**的属性，写进指令会和音色打架）；不合法 = null（中性朗读）；
- 它**不是**逐词发音规则、不进公开 API；**改了它就必须重生成该句音频**；
- 与多语言：书写语言与长度上限由 `profile.instruction` 给（英语 = 英文 / 100）。

---

## 9. 接口契约变化（一次性清单）

| 接口 | 变化 |
|---|---|
| `GET /api/article/{id}` | `difficulty` → **标签字符串**；`tags` → `category`；`advice` → **`tips`**；**+** `lang`；`audio` 形状不变 |
| `GET /api/articles` / `latest` / `today` | 卡片：`difficulty` 字符串、`category`、**+** `lang`；`audio` 不变 |
| `GET /api/articles` 查询 | `tags` → **`category`**；`difficulty` 取值改标签（`A1,C1`） |
| `GET /api/tags` | → **`GET /api/categories`**（分组 + 计数） |
| `POST/PUT /api/admin/articles/{id}` | 创建必填 `lang`（缺省 `en` 兼容）；**拒绝**改 `lang`；删 `scores`；`difficulty` 传标签；`tags` → `category`；`advice` → `tips` |
| 音频三条管理接口 | `accent: 'us'｜'uk'` → **`voice_id`**（`accent` 保留一个版本作别名） |
| `participations` | **+** `lang`、**+** `wordsShape` |

---

## 10. 迁移分期

| 期 | 内容 | 数据 | 回滚 |
|---|---|---|---|
| **P0 卫生 + 语言骨架**（B136） | 删 `articles.content`；加 `lang`；引入 `LANG_PROFILES`（只有 en），切词/词表/难度文案/音色/评测入口收到 profile 后面 | 加列 + 删死列 | 删列不可逆（仓库内已确认无读取方） |
| **P1 音频资产 + 音色**（B137） | 建 `article_audio`；`VOICES` 目录；回填 us→`Betty_v3.1`、uk→`Eric_v3.1`（timing 只回填有 timing 的那份）；双写一版后切读；三条管理接口改 `voice_id` | 建表 + 回填 | 旧列双写，可回退 |
| **P2 难度直定**（B138） | 删 `scores`；`difficulty` 迁标签（`0..5` → `A1..C2`）；提示词加判断思路；管理台改单选；端侧渲染 + 查询参数 | 数据映射 | 标签可逆映射回数字 |
| **P3 固定分类**（B139） | 删 `tags`，加 `category`；清单入 profile；提示词改为"从清单选一个"；`?tags=` → `?category=`；`/api/categories`；分类页；存量逐条 LLM 归类 + 你复核 | 现有 34 句归类 | 保留 `tags` 备份直到确认 |
| **P4 词/标点 + 学习建议**（B140） | `words` 加 `kind`/`alignIndex`；`textOfTokens()` 唯一还原实现；**存量数据也重切**；`advice` → `tips`；`participations` 加 `lang`/`wordsShape` | 一次性重写 `words`（timing 不动） | `wordsShape` 区分新旧，旧形仍可渲染 |
| **P5 音色偏好**（B141，取代 B118 的口音口径） | `users.voice_id`；服务端按音色选行；详情缓存 key 带 voice | 加列 | 去掉选择逻辑即回默认音色 |
| **未来：日语** | 加 `ja` profile（切词/词表/刻度/音色/分类/建议/评测） | **零 schema 变更** | — |

⚠️ `wordsShape`：旧快照的标点粘在词尾、还原规则不同；`1 = 旧形 / 2 = 新形`，新写入 = 2。
⚠️ P1 只回填有 `timing` 的那份（历史只有美音有时间戳）；英音时间戳靠管理台重生成 / 缓存回填补。

---

## 11. 决策记录（2026-12-08 用户拍板）

| # | 决定 |
|---|---|
| 1 | `lang` 用 **ISO 639-1**（`en` / 将来 `ja`），不写地区 |
| 2 | 难度**删掉三个判据分**，LLM 按四条思路**直接定 A1–C2**；数据存标签、接口也是标签 |
| 3 | 音频身份 = **TTS 音色**本身（不造角色名），用户选的是"发音角色"= 音色 |
| 4 | **不要 `segments`**：标点做成 `words` 里 `kind='punct'` 的特殊 token（带 `alignIndex`） |
| 5 | `grammar` 与 `advice` **合并成 `tips`**（一个 key，多种 kind） |
| 6 | `participations` **加 `lang`** |
| 7 | P0 **删 `articles.content`** |
| 8 | P1 **只回填**有 timing 的那份；其余后补 |
| 9 | 分类**固定枚举、几十个**，以职场共鸣为准；不符分类的内容不做 |
| 10 | 存量分类归 **LLM 做**（你复核不符的）；存量标点在**数据结构上拆** |

**动工前只剩一件事**：§7 的 35 个分类清单你过一眼（可按内容供给先裁到 25–30 个上线）。

---

## 12. 明确不做（护栏）

- ❌ 不实现任何非英语的内容 / 评测 / TTS；日语**没有评测入口**（ISE 为英文）前不做；
- ❌ 不改 `id` 算法（只在入库时加 NFC 归一化）；
- ❌ 不改"基础朗读单元"的定义（`plainWordsOf` 仍是评分/对齐/发钱的锚）；
- ❌ 不搬对象存储（`key` 规则与目录布局不变，迁移只动库）；
- ❌ 不在读路径上做 LLM 调用 / 重算派生内容；
- ❌ 不为未定需求预支列（慢速版、逐词发音评分等）。
