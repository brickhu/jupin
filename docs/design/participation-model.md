# 参与模型改造评估（Submission 留痕 / Participation 只存指针与聚合）

> 状态：**评估稿，未实施**。用户口径（2026-12-03，第三版）：
> ① **submission 全量保留**；录音可删；**不存模型原始报文** —— 落库的是我们**自己标准**的成绩单
>    （未来的模型通过适配层接入，不改变存储形状）；
> ② **participation 不存序列历史**（分数曲线、维度趋势等），需要时按 id 查 submissions 现算；
> ③ **易错词 = 词汇积分表**：同一个词每次的得分累加 ÷ 次数 = 平均表现；
> ④ **错误分布 = 累加计数**（如 /θ/ 读错一次 +1）；
> ⑤ 语速/时长趋势、练习节奏不存；
> ⑥ 记录**参与更新那一刻的排名**，用它和当前排名算「距上次参与的名次变化」。

---

## 1. 目标模型

### 1.1 Submission = 一次评测（永久留痕）

- 永久保留行；**只存我们标准化的成绩单**，不存引擎原始报文；
- 引擎接入走适配层（`engines/`），未来换模型只改适配层；
- 音频：提交时保留；confirm 成为最佳 → 保留；confirm 未超最佳 → 删文件、`audio_key=null`；未确认 → 保留；
- 新增 `confirmed_at`（null = 待确认）。

存储字段（= 我们的标准成绩单）：

```
submissionId, userId, articleId, participationId, status(scoring|scored|failed),
score, parts{语调/咬字/发音/流利/完整},
wordScores[{word, score, dp, startMs, endMs, badPhones[]}],
text, durationMs, audio{key,duration}, scheduleDate, createdAt, confirmedAt
```

> ⚠️ 引擎的 accuracy/fluency/standard/integrity 四维**不再落库**（那是引擎口径，不是我们的标准；展示已改用我们的 parts）。

### 1.2 Participation = 参与行（指针 + 聚合，不存序列）

```
id, userId, articleId,
words, links,   // 句子快照
attempts,       // 已确认次数
bestScore,      // 排行榜排序用的冗余列
bestSubmissionId,   // 最佳成绩单（原封不动，读 submissions）
pendingSubmissionId,// 待确认（提交时写、confirm 时清）
wordStats,      // JSON: { word: { sum, count } }  → 读时 avg = sum / count
errorStats,     // JSON: { phone: count }            → 例：{ "θ": 7, "s": 3 }
lastRank,       // confirm 那一刻的名次
lastRankCount,  // 那一刻的参与人数（比例才有意义）
cookies, firstAt, lastAt
```

- **不存**：分数序列、维度趋势、时长趋势、练习节奏 —— 全部从 submissions 现算；
- **不存** best_card 副本：`bestSubmissionId` 指向的行永久存在，读时 join 即可（行不会消失）。
- 排名变化：`lastRank`（上次确认时） vs 当前排名 → 「名次前进/后退 N」。

### 1.3 三态（由同一行 + 指针表达）

| 状态 | 判据 |
|---|---|
| 未参与 | 没有 participation 行 |
| 战绩待确认 | 有行 且 `pendingSubmissionId != null` |
| 已参与 | 有行 且 `bestSubmissionId != null` |

---

## 2. 统计口径（按报告需求定义）

| 报告区块 | 计算方式 | 存储 |
|---|---|---|
| 练习次数 | `attempts` | participation |
| 最高分 / 平均分 / 最近一次 / 首次提升 | 查该参与下已确认 submissions 的 score | 现算 |
| 分数曲线 | submissions（at + score） | 现算 |
| 维度趋势 | submissions.parts | 现算 |
| **易错词** | 每个词的历史平均分 = `sum/count`（词级成绩累加表） | participation.wordStats |
| **错误分布** | 音素读错累加：`{ "θ": 7, "s": 3 }` | participation.errorStats |
| 名次变化 | `lastRank` vs 当前 rank | participation |
| 最佳成绩单 | bestSubmissionId → submissions | join |

> wordStats 的来源：每次 confirm 时把这一把的 `wordScores` 累加进 `wordStats`：`sum += score, count += 1`。
> errorStats 的来源：每次 confirm 时把 `badPhones`（或 dp 判定出的错音）逐个 `+1`。

---

## 3. 接口改造清单

### 3.1 保留 / 调整

| 接口 | 变化 |
|---|---|
| `POST /api/user/submissions` | 不变（返回 submissionId + status） |
| `GET /api/user/submissions/{sid}` | 不变（轮询在飞的那把） |
| `POST /api/user/submissions/{sid}/confirm` | 返回确认后的 participation 视图；同时累加 wordStats / errorStats、写 lastRank |
| `GET /api/user/participation/{articleId}` | **完整视图**：best（join bestSubmissionId）/ pending（join pendingSubmissionId）/ wordStats 平均值 / errorStats / lastRank / rank / attempts |
| `GET /api/user/participations` | 列表摘要（best 分、次数、lastRank） |
| `GET /api/participation/{id}`（公开） | 同上（不含 pending） |
| `GET /api/user/participation/{articleId}/submissions` | **保留**（读过的句子 / 学习报告明细） |

### 3.2 新增

- `GET /api/user/participation/{articleId}/report` —— 学习报告聚合：分数曲线、维度趋势、易错词（按平均分排序）、错误分布、名次变化。一次返回（内部查 submissions）。

### 3.3 调整音频入口

- `/api/challenge/{sid}/audio`（公开）→ 改为鉴权 + 归属校验：`GET /api/user/submissions/{sid}/audio`；
- `/media/recording/{id}` 仅本地联调，不进文档。

---

## 4. 迁移步骤

1. **加列**：submissions 加 `confirmed_at`；participations 加 `word_stats` / `error_stats` / `last_rank` / `last_rank_count`；保留 `pending_submission_id`（已有则复用）。
2. **回填聚合**：从现有 submissions 算 word_stats / error_stats / last_rank（只读）。
3. **confirm 双写**：确认时累加聚合 + 写 lastRank + 置 confirmedAt。
4. **端侧切读**：pb / 面板切换读 participation（best/pending 内嵌）。
5. **音频清理（单独发布）**：已确认非最佳的行删文件、`audio_key=null`（dry-run 统计体积）。
6. **删冗余列**：`best_card` 不新增；确认旧的 `score_parts` / dimensions 等重复列可下线。

---

## 5. 影响与风险

| 面 | 影响 |
|---|---|
| 排行榜 / 连战 / 饼干 / 能量 | 不变 |
| pb / 待确认面板 | 各 1 次请求，音频内嵌，不再调 status |
| 学习报告 | 走 `/report`，数据来自 submissions + 聚合 |
| 存储 | 数据库：submissions 永久（仅我们标准字段，无 raw）；对象存储：只留最佳 + 未确认 |
| 引擎替换 | 适配层归一化；存储形状不变 |

开放问题：

1. **wordStats 的键**：按词形（text）还是按 lemma（run/running 是否合并）？建议按词形。
2. **errorStats 的键**：按音素（/θ/）还是按词？建议按音素（用户口径是「th 发不准 +1」）。
3. **lastRank 与 participantCount 是否需要历史**：只留最近一次（够算名次变化），还是要每次确认的快照？（默认只留最近一次）
4. **新提交顶掉旧待确认**：旧那条音频删除、行保留并标 superseded？
