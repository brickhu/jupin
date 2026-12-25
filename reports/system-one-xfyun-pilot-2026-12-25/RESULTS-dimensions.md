# System One vs 讯飞 v9 · 三维度人工盲评结果

> 2026-12-25 · **n=24 · rater-1 · 每段三维 1–10：标准度 / 精准度 / 流利度**
> 人评：`ratings/rater-1-dims.json`；System One：`rubric-v2.json` 的 24 条 × 3 轮均值（72/72 成功）；
> 讯飞：`manifest.xfyunParts` 的 `standard_score` / `accuracy_score` / `fluency_score`。
> 计算：`analyze-dims-pilot.mjs` → `analysis-dims.json`。
>
> **判据（用户 2026-12-25 定）：只看「人觉得这条更好，机器是不是也把它排得更高」的排序一致性；绝对分不关心。**
> 因此主指标是 **Spearman 秩相关**。按主指标：System One 三项点估计都高于讯飞对应维度，但差值 95% CI 都跨 0 → 方向有利，还不能说已分出胜负。
> Pearson 数值线性相关只是旁证（它反过来是讯飞三项都高），不作为判据。精准度两边都弱。
> 上一轮“overall 没打赢”的结论**只针对 v1 整体印象分**；本轮已按用户的三维定义重测。

## 1. 逐维对照

人评 1–10；System One 是 0–9 的档位期望（+1 才是 1–10）；讯飞 0–100。

| 维度 | 人评均值 | System One | 讯飞 | 与人工的 Spearman（System One） | 与人工的 Spearman（讯飞） | 差（SO − 讯飞）bootstrap 95% |
|---|---:|---:|---:|---:|---:|---|
| 标准度 `standard` | 6.88 | 3.87 → 4.87 | 73.1 | **0.718**（0.43–0.88） | **0.660**（0.28–0.90） | +0.057（−0.29 ~ +0.46） |
| 精准度 `accuracy` | 6.71 | 5.04 → 6.04 | 83.4 | **0.481**（0.04–0.82） | **0.359**（−0.08–0.73） | +0.122（−0.19 ~ +0.47） |
| 流利度 `fluency` | 7.21 | 4.40 → 5.40 | 89.0 | **0.837**（0.68–0.92） | **0.776**（0.49–0.91） | +0.061（−0.15 ~ +0.29） |

补充：精准度用讯飞 `wordMean` 对，人评 Spearman 也只有 0.362（与 `accuracy_score` 0.359 基本一样）。

⚠️ 另一个口径——**Pearson 线性相关**（仍在 `analysis-dims.json`）——方向相反，讯飞三个都更高：

| 维度 | Pearson（System One） | Pearson（讯飞） | 差（SO − 讯飞）bootstrap 95% |
|---|---:|---:|---|
| 标准度 | 0.643 | 0.751 | −0.108（−0.37 ~ +0.37） |
| 精准度 | 0.362 | 0.401 | −0.039（−0.27 ~ +0.27） |
| 流利度 | 0.749 | 0.834 | −0.085（−0.21 ~ +0.09） |

也就是说：**换一种“相关”的算法，赢家就换一个**。两个口径的差值 CI 都跨 0，n=24 + 单评审 → 按用户指定的排序判据只能说“点估计占优，但还没到定论”。Pearson 不是用户要的判据，只留着提醒别把结果说过头。

- Spearman 下 System One 的秩相关三项都更高；但差值 CI 全部跨 0（bootstrap p≤0 分别是 0.42 / 0.23 / 0.26）。
- 最亮的是**流利度**：两边都强（0.84 vs 0.78）。
- 最弱的是**精准度**：两边都不好（0.48 vs 0.36），说明“每个单词的发音都精准”这件事，两把尺都还没量准。
- 三维等权平均：System One 0.803 vs 讯飞 0.739（仅描述，不是新的主指标）。

## 2. 三维真的分开了吗

人工三维之间的秩相关：标准–精准 0.572、标准–流利 0.745、精准–流利 0.396 —— 有相关，但不是同一个分。

| 三维互相关 | 标准–精准 | 标准–流利 | 精准–流利 |
|---|---:|---:|---:|
| 人评 | 0.57 | 0.74 | 0.40 |
| System One v2 | 0.82 | 0.78 | 0.86 |
| 讯飞 | 0.87 | 0.85 | 0.75 |

两个引擎的三维互相关都比人更高：**系统自己“混维”比人更明显**（尤其 System One 的精准–流利 0.86）。
所以“三维都略高”的三个数不能当三个独立证据相加；它们共享一个整体印象（halo）。

重测稳定性（同音频 3 轮，0–9 档位极差）：standard 平均 0.28（最大 0.60）、accuracy 0.34（0.98）、fluency 0.33（1.13）。
比之前的 overall 那次（0.21）略松，但仍没有出现“重跑就翻天”的情况。

## 3. 绝对量尺仍然不能用

System One 三个维度均值换算到 1–10 后：standard 4.87 / accuracy 6.04 / fluency 5.40；人评是 6.88 / 6.71 / 7.21。
讯飞是 73.1 / 83.4 / 89.0 —— 高得多。**两者的绝对分都不等于人评的尺子**；这份 pilot 只配看秩相关，不能拿原始分直接展示给用户。
（标准度上 System One 压得最狠：人评 6.9，它只给 4.9。）

## 4. 结论与下一步

1. 三维拆开后，没有看到哪家稳定胜出：Spearman 下 System One 三项略高，Pearson 下讯飞三项略高，两个方向都不显著。
2. 这是 n=24、单评审、同一批已经参与 v2 设计的样本；按排序判据是“方向有利、证据不足”，**不能据此换线上**。
3. 要继续查清，就只能做一次**正式扩样**：用新抽的 200–300 条（同一句/同说话人不能渗进 dev）、2–3 位新评审、每维 1–10，重做三张对照表。
   dev 目前带音频的讯飞交卷只有 125 条（其中现版本 v9 仅 14 条），扩到 200–300 需要另采录音或换数据源。
4. 扩样前要先解决量尺：System One 的 `standard` 均值只有 3.9/9，且三维互相关过高；否则很可能只是“另一个整体印象”。

## 5. 逐条明细（人评三维 / System One 三维 1–10）

| # | 人评 标/准/流 | SO 标/准/流 | 讯飞 标/准/流 | 原文 |
|---:|---|---|---|---|
| 1 | 6/8/7 | 4.7/6.2/5.3 | 74/87/95 | Life consists not in holding good cards but in playing those you hold well. |
| 2 | 8/7/8 | 4.7/6.2/5.3 | 88/96/92 | A man is not old until his regrets take place of his dreams. |
| 3 | 3/5/4 | 4.5/5/4.7 | 35/57/69 | Keep it private, until you know it's permanent. |
| 4 | 8/7/8 | 5/6.2/5.7 | 68/64/90 | After climbing a great hill, one only finds that there are many more hills to climb. |
| 5 | 7/8/8 | 4.8/6.3/6.1 | 73/87/90 | Listen with your heart, you will understand. |
| 6 | 7/7/6 | 4.6/5.6/4.9 | 69/75/87 | It is better to be hated for what you are than to be loved for what you are not. |
| 7 | 6/5/5 | 4.5/4.7/4.9 | 48/59/71 | Selfies are a lot sadder when you think of them as Alone-ies. |
| 8 | 6/7/7 | 4.7/6/5.1 | 63/85/87 | Figure out what you like. Try to become the best in the world of it. |
| 9 | 6/5/8 | 5/6/5.7 | 73/88/95 | Stillness is where creativity and solutions are found. |
| 10 | 7/5/9 | 5.6/7.5/6.6 | 85/98/96 | Today is a good day to try. |
| 11 | 7/7/5 | 4.7/5.8/4.6 | 74/87/86 | A little consideration, a little thought for others, makes all the difference. |
| 12 | 5/6/7 | 4.3/5.7/4.7 | 83/97/92 | Do something today that your future self will thank you for. |
| 13 | 6/6/6 | 4.4/5/4.7 | 56/77/75 | Sometimes, if you stand on the rail of a bridge and lean over to watch the river slipping slowly away beneath you, you will suddenly know everything there is to be known. |
| 14 | 8/8/8 | 5/6.7/5.8 | 85/90/96 | The best way to predict the future is to invent it. |
| 15 | 7/8/8 | 4.9/6.1/5.4 | 78/83/96 | If you only read the books that everyone else is reading, you can only think what everyone else is thinking. |
| 16 | 9/9/9 | 5/6.2/6 | 89/95/95 | Don't count the days, make the days count. |
| 17 | 8/9/8 | 5.4/6.5/6.2 | 94/88/97 | You can't buy happiness with money, because you don't have money. |
| 18 | 8/5/8 | 5.4/6.4/5.5 | 74/87/90 | Success is not final, failure is not fatal: it is the courage to continue that counts. |
| 19 | 7/7/7 | 5/5.8/4.6 | 74/86/92 | You have to believe in yourself. That's the secret of success. |
| 20 | 6/5/6 | 4.8/5.9/4.9 | 60/74/77 | Instead of wondering when your next vacation is, you ought to set up a life you don't need to escape from. |
| 21 | 9/8/9 | 5.8/7.7/7.2 | 95/97/99 | Today is a good day to try. |
| 22 | 6/6/5 | 4.4/5.6/4.9 | 70/71/84 | After climbing a great hill, one only finds that there are many more hills to climb. |
| 23 | 8/7/9 | 4.9/5.8/5.4 | 76/88/92 | Life consists not in holding good cards but in playing those you hold well. |
| 24 | 7/6/8 | 4.8/6.1/5.3 | 72/85/93 | A person who never made a mistake never tried anything new. |

> 上表的 System One 三维是把 0–9 档位期望 +1 后的 1–10；原值见 `analysis-dims.json`。讯飞是原始 0–100。
