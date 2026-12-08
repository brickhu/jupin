# 句子的数据结构：多语言骨架 + 音频资产（设计稿 v4 · 减法版）

> **角色**：设计稿（**尚未实施**）。2026-12-08 起草，按用户三轮反馈收紧到 v4 —— **已对齐，等动工**。
> **与谁是什么关系**：现状看代码（[schema.ts](../../apps/server/src/db/schema.ts)、[types/api.ts](../../packages/shared/src/types/api.ts)）；
> 任务看 [plan.md](../../plan.md)（设计 B135 已完成；实施 B136–B139）；业务口径见 [prd.md](../../prd.md) §8（实施时同步改）。
> **原则**：**做减法** —— 目标是"用结构换删除"，不是加结构。凡"为将来预支"的东西一律延后。

---

## 0. 为什么动结构（三条硬伤）

| 现象 | 证据 | 换掉之后 |
|---|---|---|
| 死列 `articles.content`（无读取方，历史 14/20 行还留着旧 JSON） | `loadArticleContent` 只读拆开的列 | 删列 |
| 音频事实摊成 **5 列**（us/uk 的 key + 时长 + 一份全局 timing） | [schema.ts](../../apps/server/src/db/schema.ts) | 收成 **1 个 JSON 列 `audios`**，timing 跟文件走 |
| 难度靠"三个判据分"算 + 自由 tags | `difficultyFromScores`、LLM 自由出 tags | 删 `scores`；难度由 LLM 直定；tags 受控词表 |

---

## 1. 目标模型

```
articles   一条句子（17 列）：
  id · lang · text · translation · words · links
  difficulty(标签) · tags(受控多值) · challenge · tips · instruction
  theme · is_active · published_at · play_count · created_at
  audios: [{ voice, key, durationMs, timing }]       ← 替代 5 列
```

### 1.1 `articles` 字段

| 列 | 类型 | 源/派生 | 说明 |
|---|---|---|---|
| `id` | varchar(16) PK | — | `sha256(text.trim())[:16]`。**算法不变**；NFC 归一化**延后**（加非拉丁语言前必须补） |
| `lang` | varchar(8) NOT NULL DEFAULT `'en'` | **源** | ISO 639-1（`en` / 将来 `ja`）。入库后不可改 |
| `text` / `translation` | text | 源 | 原文 / 学习者母语译文 |
| `words` | json | 源（结构化） | 带类型的 token 列表（词 + 标点，§4） |
| `links` | json | 源 | 连读标注；语言相关，非英语可为空 |
| `difficulty` | varchar(8) | 源（LLM 直出） | 档位**标签**（`A1`..`C2`），顺序/校验由语言档案给（§6） |
| `tags` | json | **源** | **受控多值**（§7）：每句 1..N 个，取自词表；第一个是主标签 |
| `challenge` | varchar(64) | 源 | 挑战宣言（兼分享卡标题） |
| `tips` | json | 派生 | 学习建议（§5），替代 `advice` |
| `instruction` | varchar(200) | 源 | 念法指令（§8）；**先保留，待听感测试后再定去留** |
| `theme` / `is_active` / `published_at` / `play_count` / `created_at` | | | 不变 |
| ~~`content`~~、~~`scores`~~、~~`advice`~~ | | | 删（死列 / 由难度标签与 `tips` 取代） |
| ~~`standard_audio_us`~~、~~`standard_audio_uk`~~、~~`standard_audio_ms_us`~~、~~`standard_audio_ms_uk`~~、~~`timing`~~ | | | 删，迁入 `audios` |

### 1.2 `audios`（JSON 列，默认 `[]`）

```ts
export interface ArticleAudio {
  voice: string                 // TTS 音色 id（= 引擎音色名，如 'Betty_v3.1'）
  key: string                   // 对象存储 key：content/audio/<id>.mp3 / <id>.uk.mp3（规则不变，不搬桶）
  durationMs: number | null     // 写入时量一次
  timing: { items: { startMs: number; endMs: number }[]; frameMs?: number; levels?: number[] } | null
}
// articles.audios: ArticleAudio[]
```

- 同一句内 `voice` 唯一；数组顺序无意义；空数组 = 没有标准音。
- ⚠️ 为什么是 JSON 列而不是新表：它天然是**同类集合**（和 `words` / `links` 一样），读详情本来就只读一行；
  写入只有管理台（单线程）。**将来真需要"按音色查全库"再升表** —— 现在不预支。

---

## 2. 语言骨架（瘦身到 5 项）

```ts
export type LangTag = 'en'                     // 将来：'ja' | 'ko'（ISO 639-1）
export interface LangProfile {
  tag: LangTag
  level: { scale: 'cefr' | 'jlpt'; labels: string[] }   // 数据里只存标签
  tokenize(text: string): WordToken[]                   // §4（基础单元 + 标点 token）
  wordInfo(text: string, words: readonly string[]): ArticleWordItem[]
  voices: string[]                                      // 该语言可用的 TTS 音色 id
}
export const LANG_PROFILES: Record<LangTag, LangProfile> = { en: enProfile }
export function profileOf(lang: string): LangProfile    // 认不出 ⇒ 抛错，不回退 en
```

- **只收今天真的会随语言变的三件事**（切词 / 词表 / 刻度）**+ 音色清单**；念法约束、评测入口、建议 kinds 先留在代码常量里，等第二门语言出现再收。
- 硬规矩：业务代码里不许出现 `if (lang === ...)`。

---

## 3. 音频：直接用 TTS 音色，timing 跟文件走

```ts
export interface VoiceInfo { id: string; label: string; lang: LangTag; accent: 'us' | 'uk' | null }
export const VOICES: VoiceInfo[] = [
  { id: 'Betty_v3.1', label: 'Betty', lang: 'en', accent: 'us' },
  { id: 'Eric_v3.1',  label: 'Eric',  lang: 'en', accent: 'uk' },
]
```

- 音色 id **就是引擎音色名**（用户定：不造角色名）；用户偏好将来存 `users.voice_id`。
- `GET /api/article/{id}` 的 `audio` 仍是**单个** `{ full, kind, durationMs, timing }`：
  服务端从 `audios` 里选**用户音色 → 该语言默认音色 → 任意一条**，`timing` 取**同一条**。
  ⇒「谁在念，就用谁的时间戳」，端侧零改动。
- 写入（管理台）：传 mp3 + `voice` → 写/替换 `audios` 里那一条（key / duration / timing.levels 当场算）；
  对齐数据（`items`）单独按 `voice` 写；包络可按 `voice` 重算（回填 / 修复）。
- 迁移回填：`standard_audio_us` → `Betty_v3.1`，`standard_audio_uk` → `Eric_v3.1`；
  原来的全局 `timing` 归到**实际拥有它的那条**（有 us 归 us，否则归 uk）。

---

## 4. 词与标点：标点是特殊 token，**时间戳跟 token 一一对应**

```ts
export interface ArticleWordItem {
  kind: 'word' | 'punct'          // 缺省（老数据）= 'word'，标点仍粘在词尾
  text: string
  // 仅 kind='word'：stress / ipa / syllables / meaning …
}
```

- **不引入 `segments`、不引入 `alignIndex`**：`timing.items` 与 **`words` 一一对应**（和今天同一条不变量）；
  标点 token 的 item 是**零长度**（`startMs === endMs`，取前一个词的结束时刻）——它不发音、不可点、不参与高亮。
- 三条不变量（CI 挡）：
  1. `timing.items.length === words.length`；
  2. `textOfTokens(words) === text` —— **唯一还原实现**（`word` 之间空一格、`punct` 紧贴前一个 token）；
  3. 评分引擎的逐词分只对 `kind='word'` 的 token（`spokenWords = words.filter(kind='word')`，其条数 = 引擎词数）。
- ⚠️ `participations.words` 快照同样受影响：**不加任何列**，用一次性脚本把老快照也迁移成新形状（旧形 = 标点粘词尾，仍可渲染）。
- `participations.lang` **延后**：英语阶段没有第二种语言；加第二门语言时再加列、老行回填 `en`。
- `plainWordsOf(text)`（基础朗读单元，含标点）**保持不变** —— 评分对齐与饼干乘数的锚点。

---

## 5. `tips`：grammar 与 advice 合并

```ts
export interface StudyTip { kind: 'reading' | 'grammar'; text: string }
// articles.tips: StudyTip[]（空数组 = 没有建议）
```

- 取代 `advice`；「语法建议」就是 `kind: 'grammar'` 的条目，不单独开列；
- 派生内容、可原地更新；只在详情下发（折叠块），不进卡片、不参与评分；
- 同一批 LLM 调用离线生成，不在播放时现算。

---

## 6. 难度：LLM 直接定档（A1–C2）

- **删** `articles.scores` 与 `difficultyFromScores`；`difficulty` 存**档位标签**，接口也发标签；
- 提示词给 LLM **判断思路**：① 词汇（高频/低频/学术）② 句法（单句/多从句/倒装）③ 长度与停顿
  ④ 抽象度与修辞 ⇒ 综合给一档；**同批相对一致**（最难的句子决定上限，不许一半 A1 一半 C2）；
- 顺序/校验/文案由 `profile.level` 给；排序筛选用 `ORDER BY FIELD(difficulty, 'A1',…)` / `IN (…)`，不加第二列。

---

## 7. `tags`：**保留多值**，词表在内容侧（用户定）

- 数据结构**不改名、不换单值**：`articles.tags` 仍是 JSON 数组，一句 1..N 个，第一个是主标签；
- 改变的是**产生方式**：LLM 只能从一份**受控词表**里选；**选了词表外的一律不收**（内容不进库）；
- 词表的**定义后续单独定**（用户 2026-12-08：「tags 枚举是大模型提示词里的事」）；
  - 建议最终只存**一处**（内容侧常量），提示词由它渲染；服务端是否兜底校验二选一（兜底更稳，但要多一份常量）；
- 因此 **`GET /api/articles?tags=`、`GET /api/tags`、标签页、`/api/categories` 全部不变/不需要** —— 这是 v4 砍掉的一整块。

---

## 8. `instruction`（念法）：**先保留，待测试后再定去留**

- 它是一句"这次怎么念"的风格描述，只喂 TTS，用户看不到；控制情绪/语速/停顿/重音；
- 约束：≤100 字符、一句、不写口音/语种/人设；不合法 = 中性朗读；改了要重生成音频；
- 用户 2026-12-08：听感上区别不大 ⇒ **先保留**，之后做一次对比测试（有/无 instruction 的同一句）再决定是否砍掉整列。

---

## 9. 接口契约变化（比 v3 少一半）

| 接口 | 变化 |
|---|---|
| `GET /api/article/{id}` | `difficulty` → **标签字符串**；`advice` → **`tips`**；**+** `lang`；其余不变（`tags`、`audio` 形状都不变） |
| `GET /api/articles` / `latest` / `today` | 卡片：`difficulty` 字符串、**+** `lang`；`tags` 不变 |
| `GET /api/articles` 查询 | `difficulty` 取值改标签（`A1,C1`）；`tags` 不变 |
| `GET /api/tags` / 标签页 | **不变** |
| `POST/PUT /api/admin/articles/{id}` | 创建必填 `lang`（缺省 `en` 兼容）；拒绝改 `lang`；删 `scores`；`difficulty` 传标签；`advice` → `tips`；tags 仍收数组（受控词表由内容流水线保证） |
| 音频三条管理接口 | `accent` → **`voice`**（`accent` 保留一版别名） |
| `participations` | **不变**（`lang` 延后；快照用脚本迁移） |

---

## 10. 迁移（3 期 + 未来）

| 期 | 任务 | 内容 | 数据 |
|---|---|---|---|
| **A 内容字段（一次部署）** | B136 | 加 `lang` + `audios`（回填后删 5 列）；删 `content` / `scores` / `advice`（并入 `tips`）；`difficulty` 0..5 → 标签；管理台 / 端侧同步 | 迁移 A |
| **B 词与标点 + 快照** | B137 | `words` 加 `kind`；`timing` 按 token 重算（标点零长度）；`textOfTokens()`；**快照也迁移**（不加列） | 迁移 B（可分批） |
| **C 音色偏好** | B138 | `users.voice_id`；服务端按音色选 `audios` 条目；详情缓存 key 带 voice | 迁移 C |
| 未来：第二语言 | — | 加一条 `LangProfile`（切词/词表/刻度/音色）+ NFC 入库归一化；**零 schema 变更** | — |
| 内容侧：受控 tags 词表 | B139 | 词表 + 提示词 + 越界拒收（**不动 schema / 接口**） | 存量 34 句重新归类 |

- 回滚：A 的删列不可逆（先备份 `audios` 回填结果）；B/C 都是增量或可逆映射。
- 期数从 6 减到 3（用户选"少一次部署"）：P0 卫生、P2 难度、P3 分类语义全部并入 A。

---

## 11. 决策记录（2026-12-08）

| # | 决定 |
|---|---|
| 1 | `lang` = ISO 639-1（`en` / 将来 `ja`） |
| 2 | 难度删三个判据分，LLM 直定 A1–C2，数据与接口都用标签 |
| 3 | 音色 = TTS 引擎音色（`Betty_v3.1` / `Eric_v3.1`），用户选的是发音角色 |
| 4 | 不要 `segments`；标点是 `words` 里 `kind='punct'` 的特殊 token |
| 5 | `grammar` 与 `advice` 合并成 `tips` |
| 6 | **`tags` 保留多值**；词表在内容侧、后续单独定；越界不收 |
| 7 | 音频存 **`audios` JSON 列**（不建新表） |
| 8 | 删死列 `content`；**NFC 归一化延后**（加非拉丁语言前补） |
| 9 | `participations` 本轮**不加列**（快照脚本迁移；`lang` 延后） |
| 10 | `instruction` 先保留，之后做听感对比测试再定 |
| 11 | 迁移合并成 3 期（少部署） |

---

## 12. 护栏（明确不做）

- ❌ 不实现任何非英语内容 / 评测 / TTS；评测是真正门槛（ISE 英文专用）；
- ❌ 不改 `id` 算法（NFC 延后，但**加第二门语言前必须补**）；
- ❌ 不改"基础朗读单元"（`plainWordsOf` 仍是评分/对齐/发钱的锚）；
- ❌ 不搬对象存储（key 规则与目录布局不变，迁移只动库）；
- ❌ 不在读路径做 LLM / 重算派生；
- ❌ 不为未定需求预支：慢速版、逐词发音评分、`participations` 新列、`alignIndex`、`wordsShape`。
