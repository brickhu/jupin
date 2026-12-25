# System One vs 讯飞 v9 · 人工盲评 pilot 结果

> ⚠️ 2026-12-25 22:20 用户指出：只收“整体印象分”太粗，要求按 **标准度 / 精准度 / 流利度** 三维分别评。
> 本文是 v1 的整体分结果，只作过程记录；三维对照见之后补的 `RESULTS-dimensions.md`（待三维人评）。
> System One 三维 rubric 已按用户定义重写（`rubric-v2.json`，已跑 24×3）；等 `blind-listen-3d.html` 的人评。

> 2026-12-25 · **n=24 · 1 位评审（rater-1，1–10 整体分）· System One 每条 3 轮取均值**
> 数字来自 `analyze-pilot.mjs` / `analysis.json`；原始人工分在 `ratings/rater-1.json`。
>
> **结论：在当前 rubric 下，没有出现“System One 比讯飞 v9 更接近人的整体评分”的证据。**
> 按“至少要打赢讯飞”的替换门槛，这一轮没过；**不建议据此扩到 200–300 条，更不建议替换线上讯飞。**

## 1. 主要结果

人工平均 6.79（4–9）；讯飞 v9 平均 79.3 / 100；System One `overall` 平均 4.81 档（0–9 档位期望，即 1–10 约 5.81）。

| 分数 | 与人工整体分的 Spearman | bootstrap 95% | Pearson | QWK（1–10 取整） |
|---|---:|---|---:|---:|
| 讯飞 v9 | **0.519** | 0.10–0.80 | 0.532 | 0.35 |
| System One `overall` | **0.474** | 0.11–0.75 | 0.441 | 0.26 |
| System One `accuracy` | 0.487 | 0.11–0.76 | 0.410 | — |
| System One `fluency` | **0.672** | 0.35–0.87 | 0.568 | — |
| System One `standard` | 0.217 | −0.21–0.57 | 0.314 | — |
| System One 三维按 55/40/5 加权 | 0.489 | 0.08–0.78 | 0.457 | — |

- `overall` − 讯飞 的 Spearman 差 = **−0.045**，逐题 bootstrap 95% CI **−0.38 ~ +0.34**；63% 的重采样里 System One 不比讯飞高。样本太小，不能说“更差”，但**没有任何“更好”的证据**。
- System One 的 `fluency` 维度是唯一看着更强的：0.672 vs 讯飞 0.519。但这是**看到人评后的单维探索**；它和“人工整体分”也不是同一个构念，差值 CI 跨 0（−0.15 ~ +0.54），不能当通过依据。
- **对同句不同人，System One 的区分度更弱**（人工分差异很大，它几乎打平）：

| 同一句 | 人工 | 讯飞 v9 | System One overall（1–10） |
|---|---:|---:|---:|
| Today is a good day to try. | 9 vs 6 | 96.5 vs 90.0 | **6.70 vs 6.70** |
| After climbing a great hill… | 8 vs 4 | 76.7 vs 70.5 | **5.76 vs 5.66** |
| Life consists not in holding good cards… | 8 vs 7 | 83.1 vs 83.2 | 5.71 vs 5.90（反序） |

## 2. 量尺与稳定性

- 量尺：讯飞平均比人评（×10）**高 11.4 分**；System One overall 换算成 1–10 后比人评**低约 1.0 分**。System One 的绝对水平离人更近，但这是**校准**，不是排序能力；两者都还不能直接当“真人分”。
- 重复性：同一段音频跑 3 轮，System One `overall` 平均极差 **0.21 档**（0–9），最大 0.52 档。这个稳定性比 12-16 那次 ±18 分好很多。
- 分维度均值（0–9 档）：accuracy 5.17 / fluency 4.78 / standard 3.47。`standard` 被压得很低，且和人工整体分的相关只有 0.217 —— 这个维度要么问了人没在意的构念，要么锚点写坏了。
- QWK 是把人工分取整、把讯飞除以 10、把 System One overall+1 取整后再分档算的；n=24 只有这一位评审，QWK 只能当描述值，不据此下结论。

## 3. 这份结果能说明什么、不能说明什么

能说明的：

1. **这套 prompt / rubric 不值得直接扩样。** 它在“更像人”的判据上没有打赢讯飞。
2. 它的**同音频重测稳定性**这次是好的；不是之前四维相似度那种“一重跑就漂”。
3. 它和讯飞的排序相近（Spearman 0.72），说明不是乱打；只是**没有增量**。

不能说明的：

- 不能说“System One 本身不行”。只有 24 条、1 位评审、一个手工写的 rubric；CI 很宽，换一版问题写法结果可能变。
- 不能做评审间一致性：只有 rater-1 一人。也没有第二人验证“4 分 vs 9 分”到底是模型错还是人评波动。
- 不能当产品级结论：样本是从 125 条 dev 录音里按讯飞分**分层挑的**，不是随机样本；且大多旧版本讯飞分是用现行 v9 公式重算的。

## 4. 建议的下一步（不花钱在扩样上）

1. **先别扩到 200–300 条**：在当前 rubric 下扩，只是把“没打赢”测得更精确。
2. 最便宜的两个动作（二选一或都做）：
   - **再找 1–2 位评审给同一 24 条打分**（不换音频、不能再给人看机器分）：看人评一致性；若 rater-1 只是噪声大，后面所有比较都不可信。
   - **改一版 rubric 再测**：最值得试的是“单一整体题、不要把 accuracy / fluency / standard 拆四维给它”（或只用它的 fluency 范式），因为这两条已经看到信号；同一 24 条只能当 dev，改完再跑如果仍不能超过讯飞，就停。
3. 只有出现“在一版冻住的 rubric 上明显超过讯飞”之后，才值得用**新抽的** 200–300 条、2–3 位新评审做正式 holdout。

## 5. 逐条明细

人工 1–10；讯飞 0–100；System One 的四个分都换算到 1–10（`overall` 原值 0–9 档位期望 +1）。

| # | 人工 | 讯飞 v9 | SO overall | SO acc | SO fluency | SO standard | 原文（截断） |
|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 7 | 83.2 | 5.90 | 6.03 | 5.98 | 4.79 | Life consists not in holding good cards but … |
| 2 | 8 | 89.6 | 5.87 | 6.34 | 5.68 | 4.40 | A man is not old until his regrets take plac… |
| 3 | 6 | 49.6 | 4.60 | 5.75 | 4.92 | 3.31 | Keep it private, until you know it's permane… |
| 4 | 8 | 76.7 | 5.76 | 6.03 | 5.96 | 4.65 | After climbing a great hill, one only finds … |
| 5 | 8 | 80.3 | 6.22 | 6.33 | 6.24 | 4.67 | Listen with your heart, you will understand. |
| 6 | 7 | 76.1 | 5.66 | 6.10 | 5.69 | 4.65 | It is better to be hated for what you are th… |
| 7 | 6 | 57.6 | 4.92 | 5.70 | 5.19 | 4.04 | Selfies are a lot sadder when you think of t… |
| 8 | 7 | 73.5 | 5.55 | 6.35 | 5.59 | 4.25 | Figure out what you like. Try to become the … |
| 9 | 6 | 82.2 | 5.97 | 6.17 | 5.64 | 4.70 | Stillness is where creativity and solutions … |
| 10 | 6 | 90.0 | 6.70 | 7.04 | 7.01 | 5.18 | Today is a good day to try. |
| 11 | 6 | 79.5 | 5.33 | 6.09 | 5.08 | 4.44 | A little consideration, a little thought for… |
| 12 | 5 | 87.7 | 5.37 | 5.78 | 5.32 | 2.43 | Do something today that your future self wil… |
| 13 | 6 | 62.4 | 5.21 | 5.69 | 5.58 | 4.60 | Sometimes, if you stand on the rail of a bri… |
| 14 | 7 | 89.9 | 6.30 | 6.38 | 6.06 | 5.04 | The best way to predict the future is to inv… |
| 15 | 7 | 77.1 | 5.93 | 6.21 | 6.13 | 4.90 | If you only read the books that everyone els… |
| 16 | 9 | 91.8 | 5.96 | 6.28 | 6.12 | 4.82 | Don't count the days, make the days count. |
| 17 | 9 | 94.1 | 6.52 | 6.59 | 6.57 | 4.62 | You can't buy happiness with money, because … |
| 18 | 6 | 80.8 | 6.48 | 6.42 | 6.04 | 5.01 | Success is not final, failure is not fatal: … |
| 19 | 6 | 81.9 | 5.55 | 5.92 | 5.48 | 4.23 | You have to believe in yourself. That's the … |
| 20 | 5 | 67.3 | 5.76 | 6.15 | 5.43 | 4.78 | Instead of wondering when your next vacation… |
| 21 | 9 | 96.5 | 6.70 | 6.50 | 6.48 | 4.76 | Today is a good day to try. |
| 22 | 4 | 70.5 | 5.66 | 5.98 | 5.25 | 4.23 | After climbing a great hill, one only finds … |
| 23 | 8 | 83.1 | 5.71 | 6.14 | 5.71 | 3.86 | Life consists not in holding good cards but … |
| 24 | 7 | 81.0 | 5.85 | 6.06 | 5.52 | 4.93 | A person who never made a mistake never trie… |
