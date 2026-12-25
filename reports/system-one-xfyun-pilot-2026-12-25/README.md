# System One 直接替换讯飞评分 · 人工盲评 pilot

> 2026-12-25 · 对应 `plan.md` B442。
> **状态（2026-12-25 23:10）**：按用户定义，**主判据是排序一致性**（Spearman；绝对分不关心）。三维人评已收
> （标准 .72 vs .66、精准 .48 vs .36、流利 .84 vs .78）——System One 三项点估计略高，但差值 CI 跨 0，**方向有利、证据不足**。
> 已补 **标准 TTS 锚点**：两个引擎都能把标准音排在用户之上（System One AUC .97–.98；讯飞 .93–1.00），详见 [RESULTS-anchor.md](RESULTS-anchor.md)。
> Pearson 只作旁证。第一轮只有“整体印象分”的 [RESULTS.md](RESULTS.md) 只作 v1 记录。
>
> 任务不是内容有效性判定，也不是“母语近似度四维分”；只回答一件事：
> **同一段朗读，System One 与现行 v9 讯飞的三个维度分，谁更接近人评的同一维度？**

## 物料

| 文件 | 用途 |
|---|---|
| `manifest.json` | 24 条样本：submissionId / 原文 / 说话人 / 时长 / 经现行 v9 公式重算的讯飞分与分项；盲评页按 `index` 顺序展示 |
| `audio/<submissionId>.mp3` | 同一批 dev 真实录音（16 kHz 单声道 mp3，原样从云存储取回） |
| `blind-listen.html` | 盲听页：只显示编号、英文原文、播放器、1–10 整体评分；localStorage 自动保存，可导出 JSON |
| `rubric-v1.json` | System One 的 rubric 与 prompt 原文（四个 `score` 题：overall / accuracy / fluency / standard） |
| `run-system-one.mjs` | System One 跑分脚本；raw 响应在 `raw/system-one/`，汇总在 `system-one-runs.json` |
| `build-blind-page.mjs` | 从 manifest 重建盲评页（避免把分数/说话人带进页面） |
| `ratings/rater-1.json` | rater-1 的 24 条人工整体分（1–10） |
| `analyze-pilot.mjs` + `analysis.json` | 人评对照脚本与结果（Spearman / QWK / bootstrap / 同句对） |
| `RESULTS.md` | **pilot 结论与逐条明细** |
| `ratings/rater-1-dims.json` | rater-1 的三维人工分（标准度 / 精准度 / 流利度，1–10） |
| `analyze-dims-pilot.mjs` + `analysis-dims.json` | 三维对照脚本与结果（逐维 Spearman、差值 bootstrap、互相关） |
| `RESULTS-dimensions.md` | **三维 pilot 结论与逐条明细（当前主结果）** |
| `standard-anchor-manifest.json` + `standard-audio/` | 21 条句子标准音（Donna_v3.1）锚点及音频 |
| `system-one-v2-standard-runs.json` + `xfyun-standard-anchor-runs.json` | 两个引擎对标准音的评分 |
| `analyze-anchor.mjs` + `analysis-anchor.json` | 标准 TTS 锚点 AUC / 均值对照 |
| `RESULTS-anchor.md` | **标准 TTS 对比结果（锚点检查）** |
| `TEN-SENTENCE-TABLE.md` + `ten-sentence-scores.csv` | **用户要的 10 句表**：System One 给标准音 / 用户录音各打三维（1–10） |
| `rubric-v2.json` | 按用户定义的三维：`standard`（和母语者标准发音的差距）/ `accuracy`（每词发音精准）/ `fluency`（无结巴卡顿） |
| `raw/system-one-v2/` + `system-one-v2-runs.json` | System One 三维 v2 跑分（24 条 × 3 轮，72/72） |
| `blind-listen-3d.html` + `build-dims-page.mjs` | **三维人工盲评页**（每段三组 1–10 按钮；三个都点完才能下一段） |

## 样本怎么来的

- 从 dev 库当前仍有音频、engine=xfyun 的 **125 条**交卷里按分数分层挑 **24 条**（不是随机样本，pilot 只为定口径；不能当正式统计推断）。
- 5 位说话人：fei 9 / 张三 6 / 净净 5 / 卡浪 2 / 卡米街 2；原文 7–32 词，时长 3.7–20.2 s。
- 分层：xfyun v9 <70：4 条；70–79：6 条；80–89：10 条；90+：4 条（xfyun v9 范围 49.63–96.55）。
- 基线不是库里 `score` 原值：统一用当前 v9 公式作用在已存下的讯飞原句分 / 词均 / 完整度上（`manifest.json` 的 `xfyunV9`、`xfyunParts`）。
- 样本有重复原文：同一句来自不同人（After climbing… / Today is a good day… / Life consists…），这是故意的，用来看“同句不同人”能不能拉开。
- 没有标准音参照音频随请求发送：System One 只拿到英文原文 + 一段用户录音（和旧探针的“两段音频”不同）。

## 跑分状态

- 模型 `doubao-seed-2-1-lite-260915`，`POST /api/v1/systemone`（beta header）；rubric-v1；同一请求里 4 个 `score` 题互不混维。
- 24 条 × 3 轮 = **72/72 成功**。均延迟 777 ms（本地并发 4）；usage：105,597 输入 tokens / 0 输出 tokens（文本 97% 上下，音频约 46 tok/次）。
- 原始响应逐条在 `raw/system-one/<submissionId>.run{1,2,3}.json`，汇总（分数 / 置信 / 分档概率 / usage / 延迟）在 `system-one-runs.json`。
- **已跑**：rater-1 的 24 条人工整体分 + 对照结果见 [RESULTS.md](RESULTS.md)；评审间一致性还差人（只有 1 位评审）。

## 未看人评前的 sanity check（已由 RESULTS.md 取代，留作过程记录）

按 10 档（0–9 档位期望）看 `overall`：

- 24 条均值 4.81、标准差 0.51、范围 3.60–5.70 —— 能用，但**量尺明显压缩，整体偏低**。
- 同一音频 3 轮，`overall` 平均极差 0.21 档、最大 0.52 档 —— 比 12-16 那次 ±18 分稳定得多。
- 与 xfyun v9 的 Pearson 0.797 / Spearman 0.722 —— 同向，但这只说明“像讯飞”，**不说明“像人”**。
- 分维度均值：accuracy 5.17、fluency 4.78、standard 3.47（范围 1.43–4.18）。standard 明显被压得更低 —— rubric 锚点大概率要调。

## 盲评怎么用（下一步）

1. 用**真正的浏览器**打开这个页面（不要在聊天窗口里的 HTML 预览中点按钮，它可能不执行脚本）：
   推荐先在本目录跑 `python3 -m http.server 8787 --bind 127.0.0.1`，然后浏览器打开 `http://127.0.0.1:8787/blind-listen.html`；
   或者从 Finder 里对 `blind-listen.html` 右键 → 打开方式 → Chrome/Safari（`file://` 下页面本地存储可能被禁，页面会在页面内提示并且仍可内存评分，但刷新会丢分）。
   输入评审代号，例如 `rater-1`；按 1–10 给每段“整体读得怎么样”打分。24 段约 5 分钟。
2. 打完点“下载结果 JSON”，把文件放到本目录 `ratings/rater-1.json`；2–3 位评审各打一份，页面/本地存储互不共享（评审代号区分）。
3. 评完再算人评一致性、与两家分数的 Spearman / 分组一致率 / 评分离散度。**在看到人评之前不调 prompt**。

⚠️ 盲评页只放原文/音频/编号；不要打开 `manifest.json` 或 `system-one-runs.json` 后打分（会把名字与机器分带进判断）。

> 2026-12-25 修：`blind-listen.html` 的按钮在 Safari / 预览 iframe 里可能因为 `localStorage` 抛 SecurityError 而无反应。
> 现在所有存储访问都包在 try/catch 里并退回内存；若环境禁了本地存储，页面会提示“刷新会丢分”。用本地 HTTP 服务打开最稳。

### 三维版（2026-12-25 22:20 起）

上一轮只收“整体印象分”，被用户指出太粗；三维人评已收（rater-1，结果见 `RESULTS-dimensions.md`）。如需第二评审，用同一页面换一个评审代号：
`http://127.0.0.1:8787/blind-listen-3d.html`（同一个本地服务）。

- 每段录音分别打 **标准度 / 精准度 / 流利度** 三个 1–10 分（定义如页面顶部）；
- 三个维度独立，口音不要扣精准度，读错词不要扣流利度；
- 三个都选完才能点“下一段”（24 段 × 3 维）；localStorage 自动保存；最后下载 `ratings-dims-<rater>.json` 放到 `ratings/`。
- 新页面的 localStorage key 与旧整体分页分开，不会覆盖 rater-1 的旧结果。

## 读这份 pilot 的限制

- `standard` 的中文概念与讯飞 `standard_score` 未必同义；这轮只拿整体 `overall` 作为可替换性判据，分维度只做探索。
- 24 条、5 个说话人、每条 3 轮，只够定口径和看方向；要下“换不换”的结论，要另一批 200–300 条随机 / 分层样本、与人评一致性达标（见 plan B442）。
- 录音都来自 dev 的提前留存：只有 125 条 xfyun 有音频，其中当前 v9 仅 14 条；为让 pilot 有梯度，其余旧版本用同口径公式重算（原始引擎输出仍是讯飞）。正式评测必须重新抽新样本并核对分数版本。
- 之前多次失败的“四维相似度 / 绝对 0–100 / TTS 锚点”没有拿来当本文依据；唯一可继承的教训是：**别把 TTS 当人、别把讯飞分当人的真值。**
