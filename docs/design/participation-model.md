# 参与模型改造评估（Submission 临时化 / Participation 持久化）

> 状态：**评估稿，未实施**。用户口径（2026-12-03）：
> ① 一次提交 = 一条 submission（语音 + 讯飞全量返回）；
> ② 用户参与 = 一条 participation，在**确认**之后才写入/更新；
> ③ 确认后 submission 应立即清除，作废录音从对象存储删除；
> ④ participation 要能撑起未来的学习报告：尝试次数、历史得分数组、易错词、最佳那条的音频 URL。

---

## 1. 现在的问题（为什么必须改）

| # | 问题 | 后果 |
|---|---|---|
| 1 | submission 永久保留（scored 后不删） | 对象存储持续增长（每人每句几十条），且每条都带完整讯飞 JSON |
| 2 | participation 是「从 submissions 现算的派生索引」 | 最佳战绩、逐词、音频、次数分散在两张表，客户端要拼 3~4 个接口（本轮 pb 的混乱就是这么来的） |
| 3 | 字段名各有一套（parts / scoreParts / durationMs / bestDurationMs / wordScores / bestWordScores） | 改一处必漂；单条记录与列表记录曾出现「时长恒 0」 |
| 4 | 音频地址三个来源（参与记录 audio.url / /api/challenge/{sid}/audio / /media/recording/{id}） | 客户端要猜；记录里的 url 常为 null |
| 5 | 「待确认」不是一个资源，只是 pendingSubmissionId + 再查 status | 面板要两次请求；补问时容易与旧状态打架 |
| 6 | 未确认的 submission 永不回收 | 放弃确认的录音会永久占存储 |

---

## 2. 目标模型

### 2.1 Submission = **一次评测任务（临时）**

```
POST /api/user/submissions   ← 上传语音后创建
  status: scoring → scored | failed
  内容：讯飞全量返回（raw）
  生命周期：直到用户 confirm；confirm 之后**整行删除**（音频按规则保留/删除）
```

- 只服务「这一把」：提交、轮询、出分、确认。
- **不**参与排行榜、**不**参与学习报告（那两项归 participation）。
- 失败（failed）或超过保留期（如 7 天）未确认：删音频 + 删行。

### 2.2 Participation = **用户在某句上的参与（持久）**

```
GET /api/user/participation/{articleId}
{
  best: {
    score, parts, wordScores, dimensions, at,
    audio: { url, durationMs }        // 最佳那条（唯一保留的录音）
  },
  pending: { submissionId, score, parts, wordScores, audio } | null,
  scores: [ { score, at, adopted } ],  // 历史得分（确认过的每一次）
  attempts,                             // = scores.length
  weakWords: [ { word, errors, lastAt } ],
  rank, participantCount,
  cookies, words, links, firstAt, lastAt
}
```

- `pending` 是**派生**（查该用户该句未确认的 scored submission），不落列。
- 学习报告直接读这一条：分数历史、易错词、最佳录音。

### 2.3 音频生命周期

| 时刻 | 动作 |
|---|---|
| 提交 | 语音写入对象存储，submission 记 audioKey |
| 判失败 | 立即删音频 + 删行（或保留 24h 供重试） |
| 确认（未超最佳） | 删该 submission 音频 + 删行 |
| 确认（成为最佳） | 音频**转归 participation**（复制/改归属为 `participation.bestAudioKey`，旧最佳音频删除），删 submission 行 |
| 未确认超期 | 清扫任务删音频 + 删行 |

> ⚠️ 安全：confirm 之后不再存在「按 submissionId 取任意录音」的公开入口（当前 `/api/challenge/{sid}/audio` 可枚举），隐私面收窄。

---

## 3. 数据模型

### 3.1 `submissions`（临时）

保留现有列，新增/调整：

| 列 | 说明 |
|---|---|
| `engine_raw` JSON | 讯飞全量返回（审计 / 重算用；confirm 后随行删除） |
| `audio_key` / `audio_duration_ms` | 已有 |
| `status` | scoring / scored / failed |
| `created_at` | 已有 |
| 索引 | `(user_id, article_id, status)` 取 pending；`(status, created_at)` 供清扫 |

### 3.2 `participations`（持久）新增列

| 列 | 类型 | 用途 |
|---|---|---|
| `scores` | JSON `[{v, at, adopted}]` | 历史得分数组（图表/学习报告）；封顶如 200 条（超出合并为聚合值） |
| `weak_words` | JSON `[{word, errors, lastAt}]` | 易错词（按错次降序，封顶 50） |
| `best_parts` | JSON | 最佳那条的四项 |
| `best_word_scores` | JSON | 最佳那条的逐词（pb 上色用） |
| `best_audio_key` / `best_audio_url` / `best_audio_duration_ms` | 列 | 最佳录音（唯一保留） |
| `best_at` | datetime | 最佳成绩达成时间 |

删除/废弃列：

- `best_submission_id`（改由 participation 自己持有音频；不再指向临时行）
- `pending_submission_id`（改为派生查询）

> ⚠️ `best_submission_id` 现在被客户端当「播放抓手」用 —— 新模型下客户端直接读 `best.audio.url`，不再需要它。

---

## 4. 接口改造清单

### 4.1 保留（形状不变或微调）

| 接口 | 变化 |
|---|---|
| `GET /api/article/{id}`、`/api/article/{id}/participations`、`/api/articles*`、`/api/tags`、`/api/stats/*` | 不变 |
| `POST /api/user/submissions` | 不变（返回 submissionId + status） |
| `GET /api/user/submissions/{sid}` | 只给「正在打分 / 刚出分未确认」用 |
| `POST /api/user/submissions/{sid}/confirm` | **返回确认后的 participation 视图**（少一次请求） |
| `GET /api/user/participation/{articleId}` | **扩展**为 2.2 的完整视图（best / pending / scores / weakWords） |
| `GET /api/user/participations` | 列表项改为 participation 摘要（含 best 分、best.audio） |
| `GET /api/participation/{id}`（公开） | 同上视图（不含 pending） |

### 4.2 新增

| 接口 | 用途 |
|---|---|
| `GET /api/user/participation/{articleId}/report` | 学习报告（分数曲线 / 易错词 / 练习次数）—— 可先由 2.2 直接满足，看需要再拆 |
| （内部）清扫任务 | 删超期未确认 submission + 音频 |

### 4.3 废弃 / 删除

| 接口 | 理由 | 替代 |
|---|---|---|
| `GET /api/user/participation/{articleId}/submissions` | 「逐次提交列表」= 临时行，confirm 后不存在 | `participation.scores[]`（含每分与时间） |
| `GET /api/challenge/{sid}`（状态查询） | 与 participation.pending 重复 | `participation.pending` |
| `GET /api/challenge/{sid}/audio`（公开按 sid 取音） | 枚举风险 + confirm 后无行 | `best.audio.url`（参与记录内嵌） |
| `GET /media/recording/{id}`（本地联调路由） | 同上，收敛到参与记录 | 内部使用，不对外文档 |

> ⚠️ 端侧「读过的句子」页现在按 submission 逐条展示并逐词上色；新模型 confirm 后逐词的**历史**不再保留 ⇒ 该页改为 participation 摘要（最佳那条逐词 + 分数历史），需要产品确认。

---

## 5. 迁移步骤

1. **加列 + 回填**：participations 加新列；一次性脚本从现有 submissions 回填 `scores / weak_words / best_*`（只读旧数据，不删）。
2. **双写期**：confirm 时同时写新列（旧路径保持可读）。
3. **端侧切读**：pb / 面板 / 读过的句子 / 学习报告改读新视图。
4. **停写旧列 / 删列**：删 `best_submission_id`、`pending_submission_id`。
5. **清理历史**：按 2.3 删非最佳音频与 submission 行（⚠️ 不可逆，先备份表）。
6. **下线废弃接口**：contract guard 与 openapi 同步删除。

每步都能独立发布；第 5 步单独发一次（高风险，先 dry-run 统计）。

---

## 6. 影响面

| 面 | 影响 |
|---|---|
| 排行榜 | 不变（仍按 participation.bestScore 排序） |
| 连战/饼干/能量 | 不变（结算在 confirm 时已发生） |
| 我的挑战 / 读过的句子 | 数据源改为 participation 摘要；**逐次逐词历史消失**（需确认是否接受） |
| pb / 待确认面板 | 各 1 次请求；音频地址内嵌；去掉 status/audio 调用 |
| 存储 | 显著下降（只保留每人每句 1 条最佳录音） |
| 审计 | 讯飞 raw 随 submission 删除 ⇒ 若需长期审计，需单独落 `engine_audit`（可选，默认不做） |

## 7. 风险与开放问题

1. **逐次历史丢弃**：学习报告只需分数与易错词；如果产品还想要「每次的逐词红绿」，就得单独存轻量逐词（体积大）。默认不存。
2. **confirm 后无法重算分数**：口径变了（如本轮重标定）不能再重算历史。需要在 docs 写明；如要重算，保留 `scores` 足够，逐词重算不行。
3. **并发**：confirm 与清扫必须用同一事务/锁；清扫要跳过 scoring 中的行。
4. **幂等**：confirm 二次调用应返回同一 participation 视图，不重复计数。
5. **公开参与页**（分享）：best.audio.url 应带时效签名或走短链，不能裸开存储路径。
