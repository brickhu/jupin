---
name: jupin
description: 句拼（jupin）的添句 skill：把英文/中文句子做成句库草稿，先给用户选候选，再生成音频、封面和预览，最后按用户选择推送为 local/dev/prod 的远程草稿。用户说「jupin」「句拼」「添加金句」时使用。
---

# jupin · 添加金句

做句库内容时只用本目录的 `scripts/`。引擎、运行配置、提示词和中间产物都在本目录：

- `scripts/engine/jupin.mjs`：完整句库生产引擎（已打包，独立运行）
- `scripts/assets/`、`scripts/runtime/`：图像、强制对齐等辅助资源
- `env/`：环境变量（LLM / TTS / 图库 / 管理接口）
- `prompts/reading.md`、`prompts/lesson.md`、`prompts/review.md`：英语老师的读法判断 / 讲解 / 审校提示词
- `.jupin/`（当前工作区根目录下）：草稿 / 预览 / `content/audio/` 音频缓存等全部临时生产资料（`JUPIN_DATA_DIR` 可覆盖）

> 下面所有 `.jupin/...` 路径都相对当前工作区根目录（git 顶层）。

## 输入

- 支持：一条或多条英文、一条或多条中文金句、英文句子网页或 RSS、金句图片。
- 网页、RSS、图片只抽确实存在的原文，不自己编。
- **每条英文正文硬上限 50 词**（标点不算词）。原文 ≤50 词：英文只修明显的拼写、空格或标点错误，不改写、不换词；原文 >50 词：prepare 优先从原文逐字摘录连续片段压到 ≤50 词，摘录做不到才改写（保留原意、语气与核心意象，目标是更有吸引力，不是机械缩写）。
- 中文只做忠实翻译，不扩写；用户的中文原句直接作为译文；翻出的英文正文同样必须 ≤50 词。
- 正文里词内连接符会自动规范：`gracefully—and` / `gracefully-and` 变 `gracefully and`；只有词典认得的合法 hyphen 复合词（如 `mother-in-law`）保留。不要把两个词用标点粘成一个 token。
- 句尾署名（如 `— Rumi`）写在同一条的段尾，系统会自动拆到 `author`，不要丢掉或留在正文里；改写版不是作者原话，推送前注意署名/来源表述。
- 一条金句即使原排版分多段，也要把各段合并成同一段（段内空格连接）再写入；只有不同金句之间才空一行。
- 把原文每条之间空一行写进一个文本文件，例如 `.jupin/inbox.txt`。

## 1. 出候选表

```bash
scripts/prepare.sh <输入文件> [draft.json]
```

- 只调用文本模型：纠错或翻译、难度、标签、词表。**不生成读法 / 讲解**（确认后才生成）。
- 不生成音频，也不写入任何环境。
- 终端会输出 `DRAFT=...` 和一张候选表（编号 / 原句 / 英文正文 / 作者 / 译文 / 难度 / 标签 / 备注）。
- 原文超过 50 词的候选会在备注列标明「已压缩：摘录」或「已压缩：改写」；摘录是原文连续逐字片段，改写不是作者原话。
- 难度标签由代码按词频 / 句法长度 / 发音硬特征算出允许区间，模型只能在区间内选，并校验引用证据；候选表仍显示最终一个 CEFR 标签。
- **把候选表原样给用户看，让用户选编号**；用户确认前不要生成草稿。
- 备注「远程已存在」或「不收」的编号不能选。
- 用户要改某条文案：用改好的原文重新跑 `prepare.sh`，不要手改 draft 里的 `text`。

## 2. 生成草稿

用户确认编号后：

```bash
scripts/build.sh <编号，如 1,3 或 all> [draft.json]
```

- 只为选中的句子生成：英语老师先定读法（可先用行内标记判断），代码解析进每个词的 `words[].stress`（1 重读 / -1 弱读 / 0 普通）、`words[].pauseAfter`（意群边界 / 停顿）、`words[].after`（词间连读 / 失爆等）；再基于它写 `study.pronunciation`、`study.grammar`、`study.lexis`；写完后由审校老师对照原句和词表音标逐条删/改无依据的内容（不新增）；然后才是两个音色的标准音、逐词时间、封面。全部保存在本目录 `.jupin/pending/<id>/record.json` 及同目录资源里。
- 知识点有就写，没有就空着（`pronunciation` 空串、`grammar` / `lexis` 空数组），不要为了凑结构硬编。
- 同时刷新 `.jupin/preview.html`（静态预览文件），把路径交给用户看。
- 缺 `PIXABAY_API_KEY` / `PEXELS_API_KEY`（封面）或 `QWEN_API_KEY` / `DASHSCOPE_API_KEY`（语音）时，直接告诉用户缺哪个，不要编造。

## 3. 修改草稿

用户说改什么，就改 `.jupin/pending/<id>/record.json` 对应字段，然后重出预览：

```bash
scripts/preview.sh
```

- 可以改：译文、难度、标签、作者、`study.pronunciation` / `study.grammar` / `study.lexis`、念法 `instruction`、封面、词表 `words`（包括读法字段 `stress` / `pauseAfter` / `after`；`ipa` 不动）。
- 正文 `text` 必须 ≤50 个英文词；超过会被 `build` 拦下，需重新 `prepare`（不要手改到超限）。
- 改正文 `text` 等于换一句（id 由正文哈希生成）：重新 `prepare.sh` + `build.sh`。
- 词表必须满足：`words[i].text` 与正文逐词一致，`syllables.join('') === text`，`links.length === words.length - 1`。
- 改念法或词表后，要重新生成对应标准音和时间戳，不能只改文字。

## 4. 推送

用户说「推送」时：

1. 确认要推送哪些编号（不说就是当前预览里的全部）。
2. **用交互式多选让用户选环境：`local`、`dev`、`prod`；不要用纯文本问。**
3. 用户选好后运行：

```bash
scripts/push.sh <编号> <环境，如 dev 或 local,dev,prod>
```

4. 推送结果一律是远程**草稿**（`isActive=false`）；最后提醒用户去 admin 的句库里上架。
5. 某个编号在所选环境都成功后，清理它的 `.jupin` 临时文件；有失败就保留，方便重试。
6. 报告每条在哪些环境成功、哪些环境失败以及失败原因。

## 注意

- 用户没确认候选表前，不 build、不生成音频。
- 不把推送当上架：远程只写草稿。
- 不编造网页或图片里没有的句子。
- 不改任何环境数据库；不自己起 webserver 或网页编辑器，预览只是静态 `.jupin/preview.html`。
