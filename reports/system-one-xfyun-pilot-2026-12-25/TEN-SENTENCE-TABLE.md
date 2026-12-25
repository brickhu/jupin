# System One：标准音 vs 用户录音（10 句对照）

> 分数 = System One 的 1–10 分（rubric-v2，3 次取均值）。**每格三个数字依次是：标准度 / 精准度 / 流利度**；越高越好。

> 标准音 = 该句自带的 **Donna_v3.1 TTS** 标准音；用户录音 = dev 真人录音（你之前盲评过的）。同一句、同一套题、同一个模型。

> 顺序：按你之前给的三维人评总分从高到低。

| # | 句子 | 标准音：标准度 / 精准度 / 流利度 | 用户录音：标准度 / 精准度 / 流利度 | 标准音 − 用户（标 / 准 / 流） |
|---:|---|---|---|---|
| 1 | Don't count the days, make the days count. | 7.4 / 8.6 / 7.9 | 5.0 / 6.2 / 6.0 | +2.3 / +2.4 / +1.9 |
| 2 | Today is a good day to try. | 7.6 / 8.5 / 6.4 | 5.8 / 7.7 / 7.2 | +1.8 / +0.8 / -0.8 |
| 3 | You can't buy happiness with money, because you don't have money. | 7.3 / 8.1 / 7.3 | 5.4 / 6.5 / 6.2 | +1.9 / +1.6 / +1.1 |
| 4 | The best way to predict the future is to invent it. | 6.9 / 9.0 / 8.9 | 5.0 / 6.7 / 5.8 | +1.9 / +2.2 / +3.1 |
| 5 | Listen with your heart, you will understand. | 8.1 / 8.6 / 8.1 | 4.8 / 6.3 / 6.1 | +3.3 / +2.3 / +2.0 |
| 6 | A man is not old until his regrets take place of his dreams. | 5.3 / 7.3 / 5.8 | 4.7 / 6.2 / 5.3 | +0.6 / +1.0 / +0.5 |
| 7 | After climbing a great hill, one only finds that there are many more hills to climb. | 6.1 / 8.4 / 7.6 | 5.0 / 6.2 / 5.7 | +1.1 / +2.1 / +2.0 |
| 8 | Stillness is where creativity and solutions are found. | 6.5 / 7.8 / 7.5 | 5.0 / 6.0 / 5.7 | +1.5 / +1.8 / +1.8 |
| 9 | Selfies are a lot sadder when you think of them as Alone-ies. | 8.6 / 8.1 / 8.1 | 4.5 / 4.7 / 4.9 | +4.1 / +3.4 / +3.2 |
| 10 | Keep it private, until you know it's permanent. | 7.6 / 8.1 / 7.6 | 4.5 / 5.0 / 4.7 | +3.0 / +3.1 / +2.9 |

**10 条里 29/30 个维度分是标准音更高**。唯一例外：*Today is a good day to try.* 这一条，用户录音的流利度 7.2 > 标准音 6.4。

10 条平均：标准音 7.1 / 8.2 / 7.5；用户录音 5.0 / 6.2 / 5.8。

原始数据：`manifest.json`、`system-one-v2-runs.json`、`system-one-v2-standard-runs.json`；标准音在 `standard-audio/`，用户录音在 `audio/`。
