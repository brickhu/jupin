# 句子的数据结构：多语言骨架 + 音频资产（设计稿）

> **角色**：设计稿（**尚未实施**）。2026-12-08 起草，用户要求「先设计一份数据结构，我们对齐后再动工」。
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
| **一列死数据** | `articles.content`（json）没有任何读取方（`loadArticleContent` 只读拆开的列），但历史行里还留着 14/20 份旧 JSON | 同一事实两份，改一处永远不知道另一处要不要跟 |
| **音频事实摊成 5 列** | `standard_audio_us/uk` + `standard_audio_ms_us/uk` + `timing`（[schema.ts](../../apps/server/src/db/schema.ts)） | 加口音 / 加语言 / 加"慢速示范"就是加列；而 `timing` 只存一份、默认美音 ⇒ 英音没有自己的时间戳（B118 的「按口音取时间戳」没有落点） |
| **英语假设散落全链路** | 切词按空格（[tokenize.ts](../../packages/shared/src/tokenize.ts)）、`wordCountOf` 只数 `[A-Za-z]`、难度是 CEFR、词表是 IPA/音节/重音、连读 `links`、ISE 写死 `ent: 'en_vip'`、TTS 音色 us/uk、instruction 要求英文 | 加一门语言不是加一列，是加一整套"随语言变"的行为 |

**目标**：让「语言」和「音频文件」成为**结构里的一等概念**，而不是继续往 `articles` 上堆列。

---

## 1. 目标模型总览

```
articles               一条句子（与语言无关的 id + 与语言相关的内容）
  └─ article_audio     一个可播文件一行（key / duration / timing 都挂它）
```

- **`articles` 保留"一条句子"的内容**（text / 译文 / 词表 / 判据分 / 两句给用户看的话 / 念法）；
- **`article_audio` 接管"音频及其派生物"**（时长、逐词时间戳、响度包络）；
- **`segments`（标点结构）不落库**，由语言档案在读取时派生（无第二份真相）；
- **`grammar`（语法块）** 落一列，属"派生内容"，可原地更新。

### 1.1 `articles`（目标形状）

| 列 | 类型 | 源 / 派生 | 说明 |
|---|---|---|---|
| `id` | varchar(16) PK | — | `sha256(NFC(text.trim()))[:16]`。**算法不变**；归一化只影响"看起来一样但编码不同"的文本（见 §2.3） |
| `lang` | varchar(8) NOT NULL DEFAULT `'en'` | **源** | ISO 639-1（`en` / 将来 `ja`）。**入库后不可改**：改语言 = 换内容 = 另一句 |
| `text` | text | 源 | 原文 |
| `translation` | text | 源 | 学习者母语的译文（现阶段中文） |
| `words` | json | 源（结构化） | 与**该 lang 的档案**切词一致；英语含 ipa/stress/syllables |
| `links` | json | 源（结构化） | 语言相关；非英语可为空数组 |
| `scores` | json | 源 | 三个判据分（口径见 [level.ts](../../packages/shared/src/level.ts)） |
| `difficulty` | int | 派生 | 0..N-1（N 与文案由 lang 档案定） |
| `tags` / `theme` | json | 派生 | 不变 |
| `challenge` / `advice` | varchar/text | 源 | 不变 |
| `instruction` | varchar(200) | 源 | 念法指令；**长度上限与书写语言由档案定**（英语 100 字符 / 英文） |
| `grammar` | json NULL | **派生** | 语法块（§5）；null = 这一句没有（= 不做这一块） |
| `is_active` / `published_at` / `play_count` | | | 不变 |
| ~~`content`~~ | | | **删除**（死列） |
| ~~`standard_audio_us/uk`~~、~~`standard_audio_ms_us/uk`~~、~~`timing`~~ | | | **迁入 `article_audio`**，旧列过渡一个版本后删 |

> ⚠️ `lang` **不重复到 `article_audio`**：音频行的语言由所属句子唯一决定（join 即可），复制一份就是第二份真相。

### 1.2 `article_audio`（新表）

| 列 | 类型 | 说明 |
|---|---|---|
| `article_id` | varchar(16) | 所属句子；**外键 ON DELETE CASCADE**（音频是内容的派生物，不是历史证据 —— 与 `participations` 刻意无外键的口径不同） |
| `variant` | varchar(16) | **语言内的变体 id**：`us` / `uk` / `default`。由语言档案定义合法值（英语 = us/uk；日语 = default） |
| `voice` | varchar(64) NULL | 音色 id（**来源记录**，不是查找键）：换音色后仍能说清桶里这条是谁念的 |
| `key` | varchar(512) | 对象存储 key。**规则不变**：`content/audio/<id>.mp3`（us）/ `<id>.uk.mp3`（uk）⇒ **这次不搬桶、不改现有文件** |
| `duration_ms` | int NULL | 写入时量一次（与现在同口径） |
| `timing` | json NULL | `{ items, frameMs, levels }` —— 逐词时间戳 + 响度包络（[article-timing](../../apps/server/src/services/article-timing.ts) 整段搬过来） |
| `created_at` / `updated_at` | datetime | 审计 |

- **主键**：`(article_id, variant)`（前缀已覆盖"按句子查"）。
- **可选唯一索引**：`key`（便于按对象找行 / 排查"桶里有、库里没"）。
- **不设 `role`（standard/slow）**：真要做"慢速示范"时再加列/加行 —— 现在留空位而不建假设。
- **不搬对象存储**：`key` 的规则与现在一致，迁移**只动库**。

> ⭐ 这条表就是「timing 跟着语音文件走」的落地：端侧拿到哪个 variant 的音频，就取**同一行**的 timing。

---

## 2. 语言骨架：`LanguageProfile`

### 2.1 一个接口，六个槽位

```ts
export type LangTag = 'en' // 将来：'ja' | 'ko' …

export interface LangProfile {
  tag: LangTag
  label: string                    // '英语'（设置页 / 标签）
  /** 难度刻度：数据里只存 0..labels.length-1，文案由这里给 */
  level: { scale: 'cefr' | 'jlpt'; labels: string[] }
  /** ⭐ 切词：一次给两个视图（§4） */
  tokenize(text: string): { words: string[]; segments: ArticleSegment[] }
  /** 逐词词表（英语 = ipa/stress/syllables；日语 = 假名/音调，形状由语言定） */
  wordInfo(text: string, words: readonly string[]): ArticleWordItem[]
  /** 可播变体（口音 / 单音色）—— `article_audio.variant` 的合法值来源 */
  variants: Array<{ id: string; label: string; voice: string }>
  /** 念法指令的约束（长度 + 书写语言） */
  instruction: { max: number; language: string }
  /** 语法块：null = 这门语言先不做（槽位留着） */
  grammar: { schema: unknown; prompt: string } | null
  /** 评测入口：null = 这门语言暂不能评分（日语就卡在这） */
  scoring: { engine: 'xfyun-ise'; ent: string } | null
}
```

### 2.2 注册表 + 一条硬规矩

```ts
export const LANG_PROFILES: Record<LangTag, LangProfile> = { en: enProfile }
export function profileOf(lang: string): LangProfile  // 认不出 ⇒ 抛错（不静默回退 en）
```

- **规矩**：任何"随语言变"的行为**只能**经过 profile；业务代码里不许出现 `if (lang === 'ja')`。
- 现在只有 `en`，其余语言**不实现**，但每条链路都从 profile 取 → 以后加 `ja` 只加一个 profile。
- ⚠️ `profileOf` 认不出**抛错**而不是回退 `en`：回退会让日语内容按英语切词/配音，且**没有任何报错**。

### 2.3 id 与语言

- `id = sha256(text)[:16]` **不变**（语言无关，"改文案 = 新句"的契约也保住了）。
- ⚠️ 入库前对 text 做 **NFC 归一化后再算 id**：日文的半角/全角、组合浊点会生成两条"看起来一样"的句子。
  - 只影响**入库时**，存量英文 id 不动（英文几乎不含可组合字符）。
  - ⚠️ 风险登记：理论上同一个字符串可以是两种语言的内容（`"OK"`）；不为此改 id 算法，接受这个理论冲突。

### 2.4 端侧不重新实现切词

现在是客户端也 import `plainWordsOf` 做"条数是否相等"的判断。加语言后，**切词只可能在服务端/共享包**：

- `ArticleDetail` 已经带 `words`，端侧只该用 `words.length` 做对齐判断；
- 非英语的切词器**不进小程序包**（体积 + 多一份实现）；
- ⇒ 端侧逐步改为：**只消费服务端下发的 `words` / `segments` / `wordCount`**，不再自己切。

---

## 3. 音频与 B118 的接口形态

### 3.1 接口**不把两种口音摊开**

`GET /api/article/{id}` 的 `audio` **保持单数**（`{ full, kind, durationMs, timing }`）：

- 服务端按"谁会播它"选行：**有口音偏好就按偏好，没有就 us → uk 回退**；
- `timing` 取**选中那一行**的值 —— 于是"英音用英音的时间戳"是结构保证的，不靠约定；
- 端侧**零改动**（只是拿到的 `audio` 换了一条）；等 B118 做设置项时，端侧只需在切口音后**带 accent 重新拉详情**（缓存 key 加 accent，B118 已列）。

### 3.2 写入

| 谁 | 写什么 |
|---|---|
| `POST /api/admin/articles/{id}/audio` | 传 mp3 + `variant` → upsert `article_audio` 行（key/duration/voice）**并当场算包络**写进 `timing.levels`（不再"只有会被播放的那条才算"） |
| `POST /api/admin/articles/{id}/timing` | 传 `variant` + `items` → 写进**该行**（对齐数据只在合成那一刻有） |
| `POST /api/admin/articles/{id}/envelope` | 传 `variant` → 从该行的 key 重新解码算包络（回填 / 修复） |

⚠️ 现在的 `audioAccentOf`（猜"哪条会被播放"）与 `standardAudioOf` 里的"us 优先"都收敛成**一个选择函数**，只在读的时候用。

---

## 4. 词与标点：双视图

现状（**不改**）：`words[]` 是评分引擎、逐词上色、点词播放、饼干乘数共用的契约 —— 标点属于前一个词（`"days,"` 是一个 token）。

新增（**派生、不落库**）：`ArticleSegment`：

```ts
export interface ArticleSegment {
  kind: 'word' | 'punct' | 'clause'
  text: string
  /** 对应的 words 下标；punct / clause 没有 */
  word?: number
}
```

- 由 `profile.tokenize(text)` 在**读取时**派生（纯函数，无第二份真相）；
- 标点、破折号、分句各自成节点 ⇒ 端侧能做"标点不粘在词上"的排版、能单独点它；
- **停顿不用新数据**：`timing.items` 的 `next.startMs - prev.endMs` 就是真实停顿，配标点即可做"这里停 300ms"的提示；
- ⚠️ 绝不动 `plainWordsOf` 的规则：改了它，ISE 逐词分、`participations.words` 快照、点词播放的下标会**整体错位且静默**。

---

## 5. 语法块 `grammar`（派生内容）

```ts
// 英语的形状（示例；形状由 lang profile 定）
interface GrammarBlockEn {
  pattern: string                 // '主句 + 让步状语从句'
  clauses: Array<{ text: string; role: string; note: string }>
  points: Array<{ title: string; detail: string }>
}
```

- `articles.grammar`（json，可空）：LLM 生成，**可原地更新**（与译文 / 建议同级的派生内容）；
- 只在 `GET /api/article/{id}` 下发（详情页折叠块），**不进卡片**、**不参与评分与难度**；
- 生成时机：与现在出 `advice` 的同一批 LLM 调用（离线入库），**不在播放时现算**；
- ⚠️ 形状**按语言定**，别硬套一种；档位（`grammar` 槽位可空）由 profile 决定 —— 日语先不做也没问题。

---

## 6. 难度与评测的口子

- `difficulty` 仍是 **0..N-1 的整数**（可排序、可按档筛），`scale`（CEFR / JLPT）与文案由 **profile** 给；
  - 端侧需要文案 → 从 shared 的 `LEVEL_LABEL` 改成 `levelLabelsOf(lang)`（**不加接口字段**）；
  - ⚠️ 现在 DB 里只有 0–5 的数字，语义靠 CEFR 约定；加语言时**数字含义随 lang 变** —— 这是刻意的：同一列在不同 lang 下代表不同刻度，文案/校验都走 profile。
- **评测**：`scoring` 槽位。英语 = 讯飞 ISE `ent: 'en_vip'`；**日语没有现成链路**（我们这条写死英文）——
  没有评测入口的语言 = 只能"听 / 跟读"，不能打分上榜。**这是做日语的真正门槛，先于 schema。**

---

## 7. 迁移分期（每期都可独立回滚）

| 期 | 内容 | 数据迁移 | 回滚 |
|---|---|---|---|
| **P0 卫生** | 删 `articles.content`；加 `articles.lang`（默认 `en`）；引入 `LANG_PROFILES`（只有 en），把切词/词表/指令上限/难度文案/音色/评测入口收到 profile 后面 | `0088`: `ALTER TABLE articles ADD lang … ; ALTER TABLE articles DROP COLUMN content` | 加回列即可（content 无读取方）；代码行为等价 |
| **P1 音频资产** | 建 `article_audio`；**双写**（新写入同时写旧列）；读数切到表；API 形状不变 | `0089`: 建表 + `INSERT…SELECT` 回填（us / uk 两行，`timing` 按现有语义只回填 us 行） | 旧列仍被双写 ⇒ 回退代码即恢复；旧列在 P1 稳定后再删（`0090`） |
| **P2 结构增量** | `segments`（读取时派生）；`grammar` 列 + 管理台字段；`/timing`、`/envelope`、`/audio` 带 `variant`；`participations.lang` 快照列 | `0091`: 加 `grammar`、`participations.lang` | 都是增量字段，老代码忽略即可 |
| **P3 口音偏好（B118）** | 服务端按 `users.accent` 选行；端侧详情缓存 key 带 accent | 无 | 去掉选择逻辑 = 回到 us 优先 |
| **未来：日语** | 加一个 profile（切词/词表/刻度/音色/语法），**零 schema 变更** | 无 | — |

> ⚠️ P0 的删列是**唯一不可逆**的一步 —— 落之前再确认一次「没有外部脚本读它」（现在仓库内确认没有）。
> ⚠️ P1 的回填只给「us 行」写 `timing`：历史双口音句子的英音本来就没有时间戳（这正是 B118 上线前要补的活，属于 P2/管理台重生成，不是迁移能变出来的）。

---

## 8. 接口契约变化（all at once 清单）

| 接口 | 变化 |
|---|---|
| `GET /api/article/{id}` | **+** `lang`、`segments`、`grammar`；`audio` 形状**不变**（内部来自选中 variant 的行） |
| `GET /api/articles` / `latest` / `today` | 卡片 **+** `lang`（端侧按语言选文案/字体）；其余不变 |
| `POST/PUT /api/admin/articles/{id}` | 创建时 **必填** `lang`（缺省 `en` 兼容）；更新时**拒绝**改 `lang`；**+** `grammar` |
| `POST /api/admin/articles/{id}/audio` | `accent` → **`variant`**（`accent` 保留一个版本作为别名） |
| `POST /api/admin/articles/{id}/timing` | **+** `variant`（必填） |
| `POST /api/admin/articles/{id}/envelope` | **+** `variant`（必填） |
| `participations` 行 | **+** `lang`：快照的 `words` 形状随语言而变，没这个字段就**无法解释**外语快照（下架/换版之后还读得到） |

---

## 9. 需要你拍板（按影响排序）

1. **`lang` 取值**：`en` / `ja`（ISO 639-1，推荐）还是 `en-US` 这种全标签？（口音/variant 已经单独表达，语言层没必要带地区）
2. **难度口径**：继续"0..5 整数 + profile 给文案"（推荐，接口零变化），还是改成 `{ scale, level }`？
3. **`article_audio.variant`**：就用 `us` / `uk` / `default` 这种**自由字符串 + profile 校验**（推荐），还是要 DB 层枚举？
4. **`segments` 现在就下发**（推荐，纯增量、老客户端忽略）还是等客户端真要做标点排版时再加？
5. **`grammar`** 这轮只留"列 + profile 槽位"（推荐，内容生成另开任务），还是连生成一起做？
6. **`participations.lang`** 同意加吗？（不加的话，外语句子的参与快照将来无法正确渲染）
7. **P0 就删 `articles.content`** 可以吗？（不可逆，但仓库内确认无读取方）
8. **P1 的回填**只补 us 行的 timing；英音时间戳后续靠"管理台重生成 / 缓存回填"补 —— 接受吗？

---

## 10. 明确不做（护栏）

- ❌ 不实现任何非英语的内容、评测、TTS（本轮只定结构）；
- ❌ 不改 `id` 算法（只在**入库时**加 NFC 归一化）；
- ❌ 不动 `words` 契约（标点仍属于前一个词；`segments` 是**新增视图**）；
- ❌ 不搬对象存储（`key` 规则与目录布局保持不变，迁移只动库）；
- ❌ 不在读路径上做 LLM 调用 / 重算派生内容；
- ❌ 不新增"第二套逐词结构"（任何逐词信息都挂在 `words` 或 `article_audio.timing` 上）。
