# 参与模型改造评估（Submission 永久留痕 / Participation 持成绩单与统计）

> 状态：**评估稿，未实施**。用户口径（2026-12-03，第二版）：
> ① **最佳战绩的成绩单原封不动保留**（分数 / 四项 / 讯飞四维 / 逐词 / 时长 / 音频）；
> ② **submission 永久保留**，含讯飞返回的**原始报文**；confirm 后只删「非最佳」的语音文件；
> ③ **未确认的 submission 永久保留** —— 前端的三态（未参与 / 已参与 / 战绩待确认）需要它；
> ④ 最佳成绩单与「历史测试表现」是两个概念：历史表现只需要**统计**（分数序列 / 易错词），
>    不需要把每一次的完整成绩单再做一份。

---

## 1. 与第一版评估的差异（上一版作废的点）

| 上一版 | 现在 |
|---|---|
| confirm 后删 submission 行 | ❌ 不删：**永久保留**（含 engine_raw） |
| 未确认 submission 7 天回收 | ❌ **永久保留**（三态里的「待确认」） |
| 删 `best_submission_id` | ✅ 保留（音频指针；行永久存在，指针不会悬空） |
| 删 `pending_submission_id` | ✅ 派生查询（该用户该句最新一条未确认的 scored） |
| 只留最佳音频 | ✅ 仍成立：**非最佳录音在 confirm 时删除文件、行内的 audio_key 置空** |

---

## 2. 目标模型

### 2.1 Submission = 一次评测（永久留痕，音频按规则清理）

```
POST /api/user/submissions
  status: scoring → scored | failed
  engine_raw: 讯飞原始返回（全量）
  audio_key: 存在直到 confirm；confirm 后：
      · 被采纳（成为最佳）→ 保留
      · 未采纳             → 删除文件 + audio_key 置空
      · 未确认             → 永久保留（待确认态可回放）
  confirmed_at: 确认时刻（null = 待确认）
```

- 行永不删除；`engine_raw` 留作审计 / 重算依据。
- 排行榜不使用 submission（用 participation.bestScore）。

### 2.2 Participation = 用户在某句上的参与（成绩单 + 统计）

```
GET /api/user/participation/{articleId}
{
  best: {                         // ⭐ 原封不动的最佳成绩单（快照，读时不跨表）
    score, parts, dimensions, wordScores, durationMs, at,
    submissionId,                 // 播放用（音频在该 submission 上）
    audio: { url, durationMs }
  },
  pending: {                      // 待确认（派生：最新一条未确认 scored）
    submissionId, score, parts, dimensions, wordScores, durationMs,
    audio: { url, durationMs }, at
  } | null,
  stats: {
    attempts,                     // 确认过的次数
    scores: [{ v, at, adopted }], // 历史得分序列（学习报告曲线）
    weakWords: [{ word, errors, lastAt }]   // 易错词 Top 50
  },
  rank, participantCount, cookies, words, links, firstAt, lastAt
}
```

- `best` 是**快照**：写死在 participation 上，不随 submission 表变化。
- `stats` 在每次 confirm 时增量更新（来源仍是 submission 行，可随时重建）。

### 2.3 音频生命周期

| 时刻 | 动作 |
|---|---|
| 提交 | 写存储 + submission.audio_key |
| 判失败（failed） | 删文件 + audio_key 置空（行保留） |
| confirm：成为最佳 | **保留**文件，participation.best 指向它 |
| confirm：未超最佳 | **删文件** + audio_key 置空（行保留） |
| 未确认 | **永久保留**（待确认可回放） |
| 新提交顶掉旧待确认 | 旧待确认的音频删掉、`confirmed_at` 保持 null 但标记 superseded（见开放问题） |

---

## 3. 数据模型

### 3.1 `submissions`（永久）

现有列保留，新增：

| 列 | 说明 |
|---|---|
| `engine_raw` JSON | 讯飞原始返回（原样落库；体积约 2–10KB/条） |
| `confirmed_at` datetime | 确认时刻；null = 待确认 |

已有：score / parts / dimensions / word_scores / text / audio_key / audio_url / audio_duration_ms / schedule_date / created_at。
`audio_key` 可空（确认后非最佳的行置空）。

### 3.2 `participations`（持久）

新增：

| 列 | 类型 | 说明 |
|---|---|---|
| `best_card` | JSON | **最佳成绩单快照**：score/parts/dimensions/wordScores/durationMs/at/submissionId |
| `stats_scores` | JSON `[{v, at, adopted}]` | 历史得分序列（学习报告） |
| `stats_weak` | JSON `[{word, errors, lastAt}]` | 易错词（Top 50） |

保留：`best_score`、`best_submission_id`（音频指针）、`attempts`、`cookies`、`words`、`links`、`first_at`、`last_at`。
删除：`pending_submission_id`（改为派生：`SELECT … WHERE user=? AND article=? AND status='scored' AND confirmed_at IS NULL ORDER BY created_at DESC LIMIT 1`）。

> ⚠️ 现在 `score_parts / audio_key / audio_url / audio_duration_ms / best_submission_id` 这些列可以继续存在（best_card 是快照），也可以收敛 —— 建议保留列、以 `best_card` 为唯一读取口径，最后再删重复列。

---

## 4. 接口改造清单

### 4.1 保留

- `POST /api/user/submissions`、`GET /api/user/submissions/{sid}`（轮询）
- `POST /api/user/submissions/{sid}/confirm` → **返回确认后的 participation 视图**
- `GET /api/user/participation/{articleId}` → 2.2 的完整视图（best / pending / stats）
- `GET /api/user/participations`（列表用 best + stats 摘要）
- `GET /api/participation/{id}`（公开参与页；不含 pending）
- `GET /api/user/participation/{articleId}/submissions`（**保留**：行永久存在，「读过的句子」逐次列表仍可用）

### 4.2 调整

| 接口 | 变化 |
|---|---|
| `GET /api/challenge/{sid}`（状态） | 保留（轮询在建行后立即用）；待确认展示改为走 participation.pending |
| `GET /api/challenge/{sid}/audio` | **改为鉴权 + 归属校验**（`/api/user/submissions/{sid}/audio`），不再公开按 id 取音 |
| `/media/recording/{id}` | 仅供本地联调，不进文档 |

### 4.3 新增

- （可选）`GET /api/user/participation/{articleId}/report` —— 学习报告专用聚合（分数曲线 + 易错词 + 次数）。数据已经在参与视图里，先不加。

---

## 5. 迁移步骤

1. **加列**：submissions 加 `engine_raw` / `confirmed_at`；participations 加 `best_card` / `stats_scores` / `stats_weak`。
2. **回填**：从现有 submissions 计算 best_card、stats_scores、stats_weak（只读，不删）。
3. **confirm 双写**：确认时写新列 + 置 `confirmed_at`。
4. **端侧切读**：pb / 面板 / 读过的句子 / 学习报告改读新视图。
5. **音频清理（单独发布）**：对已确认且非最佳的 submission 删文件、`audio_key=null`（可 dry-run 统计体积）。
6. **删除旧列**：`pending_submission_id` 与重复的快照列（最后一步，确认端侧不再读）。

每步可独立发布；第 5 步不可逆，先备份 + dry-run。

---

## 6. 影响面

| 面 | 影响 |
|---|---|
| 排行榜 / 连战 / 饼干 / 能量 | 不变 |
| pb / 待确认面板 | 各 1 次请求；音频地址内嵌；不再调 status（用 pending 字段） |
| 读过的句子 | 数据源不变（submissions 永久），逐次逐词照旧 |
| 学习报告 | 有 `stats.scores` / `stats.weakWords`，无需逐次成绩单 |
| 存储 | 音频：只保留「最佳 + 未确认」；数据库：submissions 永久增长（engine_raw 2–10KB/条） |
| 安全 | 音频接口改为鉴权 + 归属，去掉公开枚举面 |

## 7. 开放问题（需要拍板）

1. **新提交顶掉旧待确认**：旧待确认那条怎么处理？
   - A. 标记 `superseded`，音频删除、行保留（推荐：行留痕，音频不重复）；
   - B. 永久保留音频（存储会随反复放弃而增长）；
   - C. 直接删除旧行（破坏“永久留痕”口径）。
2. **`engine_raw` 长期体积**：永久保留，接受增长（估算：日活 × 次数 × 5KB）。要不要给「超过 1 年的行」只留 `engine_raw` 压缩版/摘要？
3. **`best_card` 与 submissions 的重复**：写快照是为了读时一表返回；如果以后要“重算历史最佳”，以哪边为准？建议：**submissions 为真相，best_card 是缓存**（可重建）。
4. **stats 的精度**：`weakWords` 记错次与最近时间够不够？是否还要「每次的错词集合」（体积大，默认不要）。
