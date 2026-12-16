# docs —— 调研、设计、实验与归档

> **项目入口在根目录 [AGENTS.md](../AGENTS.md)。**
> 业务与需求见 [prd.md](../prd.md) · 技术决策见 [spec.md](../spec.md) ·
> **任务与计划见 [plan.md](../plan.md)** · **现状见代码及其注释**。
> 本目录只放**调研、评估、实验、设计方案、运维 runbook 与历史归档**。

⚠️ **本目录里的文档都不承担「现状」和「任务状态」**：
它们记的是**当时的调研结论、方案、与走过的弯路**。
- 「现在到底什么行为」→ 代码注释；
- 「做没做、做到哪了」→ [plan.md](../plan.md)（唯一任务来源）；
- **文档本身的角色 / 是否现行 → 就是本文下面这几张表**（唯一来源）。
  归档文件顶部的 banner 只是防误读标记，不是第二份状态。

**分层规矩**：
- `design/` **只放尚未实施、或外部步骤未完成的设计**；已实施的产品规则收进 [prd.md](../prd.md)，设计过程归档。
- `experiments/` **只放未执行的实验**；执行完结论进 prd / plan，原文归档。
- `research/` 是**证据**，永远不承担「现状」。
- `archive/` 是**历史**，不参与 `pnpm check:docs`。
- 新增文档：开头写清「角色 + 日期 + 与谁是什么关系」，并登记进本文件。

---

## 目录

### research/ —— 调研与评估（证据，不是现状）

| 文件 | 内容 | 关键结论 |
|---|---|---|
| [engine-comparison.md](research/engine-comparison.md) | 评分引擎横评（讯飞 / 腾讯云 / 驰声 / Azure / 云知声 / 开源） | ⭐ 选讯飞 ISE |
| [ise-probe-report.md](research/ise-probe-report.md) | **讯飞 ISE 实测报告**（探针实验） | ⚠️ 零中间结果 · ⭐ 分制由 ise_unite 决定 |
| [zhiling-plugin-study.md](research/zhiling-plugin-study.md) | **微信「智聆」语音评测插件调研**（两个插件的真实 API · 计费 · 录音所有权） | ❌ 不可用：**插件拥有录音器，与端侧架构冲突** · 单价 2–3× |
| [speech-eval-vendor-comparison.md](research/speech-eval-vendor-comparison.md) | **口语评测云服务选型对比**（讯飞 / 腾讯云 / Azure 中国区 / 有道 / 驰声 / 云知声 / 百度） | ⭐ 讯飞仍最便宜 · ⭐ **有道是唯一可自助开通的备胎** · ⚠️ Azure 中国区**支持**发音评估但 ~13× · ❌ 百度该产品疑已下线 |
| [azure-pronunciation-assessment.md](research/azure-pronunciation-assessment.md) | Azure Speech 发音评估专题（能力 / 定价 / 中国区可用性 / 小程序接入） | ⭐ 中国区（世纪互联）**支持发音评估** ¥3/小时 + ¥3.05/功能/小时 · ⚠️ **Prosody 仅 en-US** · ⚠️ 域名无法进小程序白名单，必须中转 |
| [vendor-ondevice-landscape.md](research/vendor-ondevice-landscape.md) | 其余厂商 + 端侧离线开源方案（GOP / WXWebAssembly / createInferenceSession） | ⚠️ 端侧句级 r≈0.6、音素级 PCC 0.25–0.6，**只配做即时反馈，不进排名** |
| [on-device-capability.md](research/on-device-capability.md) | 端侧能力评估（iOS 原生 / 小程序 / 开源模型） | 小程序必需能力全都能做 |
| [content-production-research.md](research/content-production-research.md) | 内容生产调研（fish-audio 时间戳 / ECDICT / 难度定级 / 技巧生成） | fish-audio 原生支持词级时间戳 |
| [platform-decision.md](research/platform-decision.md) | 平台选型论证（小程序 vs 原生客户端） | ⭐ 做小程序 |
| [miniprogram-api-constraints.md](research/miniprogram-api-constraints.md) | **微信小程序 API 硬约束（官方文档核实）** | ⚠️ frameSize 单位 KB 且须整数 · sampleRate PC 不支持 · Worker 最大并发 1 |
| [cloud-hosting-constraints.md](research/cloud-hosting-constraints.md) | **微信云托管约束**（部署方案） | ⭐ CallContainer 免域名免备案 · ⚠️ **音频必须走对象存储直传**（请求体有大小限制） |
| [styling-decision.md](research/styling-decision.md) | 样式方案选型（StyleX / Tailwind / UnoCSS） | ⭐ 选 UnoCSS + preset-weapp —— **WXML 调不了 JS，CSS-in-JS 全部出局** · ⚠️ 变体分隔符必须是 `__` |
| [rewarded-ad-channel.md](research/rewarded-ad-channel.md) | **看视频广告换能量**（激励视频选型 / 流量主门槛 / 服务端验证 / 单位经济与保本线） | ⚠️ 准入：流量主要累计 UV ≥ 1000 + 备案认证 · ⚠️ 文中「日限 2–3 次、只在余额不足时给入口」**未被采纳**；现行口径见 [prd §7.7](../prd.md)（1 点/次、能量页固定入口、不自设日限） |
| [duolingo-energy.md](research/duolingo-energy.md) | **多邻国能量/生命机制调研**（2026 现行：移动 Energy / 网页 Hearts；25 点/日、每题 1 点、订阅无限） | 调研证据（2026-10-23）；对句拼的建议是「**练习本地免费、检测收费** + 同句复检/攻克单次判据」，**未落 prd** |
| [product-redesign-eval-2026-10.md](research/product-redesign-eval-2026-10.md) | **产品重定义评估**（攻克单句状态 / 场景句库与勋章 / 周期报告 / 「其它不变」边界） | 有条件通过：先统一「攻克」语义并校准 N，再做周期报告 A/B，最后用 8–12 句专题试点；**30/50 句受内容供给与榜单密度制约，暂缓** |
| [xr-frame-probe.md](research/xr-frame-probe.md) | **XR-FRAME cookie 小样试跑**（官方 3D/XR 框架，Nightly；测试代码已删） | Nightly 跑通；内置椭球 + 20 颗球豆 + keyframe 自转；轮廓/材质不及现版 Three，未迁生产 |
| [skyline-evaluation.md](research/skyline-evaluation.md) | **Skyline 渲染引擎评估**（官方文档核实） | ⭐ 现在不切、但按它的 WXSS 子集写 · ⚠️ **不开 AB 实验线上仍走 WebView** · ⚠️ 不支持 `*`/属性选择器/inline 布局/sticky/多层 shadow |
| [douyin-platform-research.md](research/douyin-platform-research.md) | **抖音平台调研**（能力 / 支付 / 类目 / 收费形态 / 迁移成本，官方文档核实 + ❓待核实清单） | ⭐ 技术可行（2–4 人月）· ⭐ **iOS 可付但要攒资格**（钻石兑换：工具行业、上架 ≥90 天、信用分 ≥80）· ⭐ **1 钻 = ¥0.1**、平台技术服务费 **1%** · ⚠️ 担保支付已下线，走通用交易系统 · ❓ **"娱乐工具-测评"暂未开放**，类目归属是头号阻塞项 |
| [douyin-rewarded-ad.md](research/douyin-rewarded-ad.md) | **抖音小程序流量主（激励广告）收益调研**（准入 / 广告类型 / 结算 / 收益水位 / 与微信对照） | ⭐ 门槛远低于微信：企业主体**已上线即可申请**（个人主体 DAU ≥ 50）· ⭐ 自然月结算、每月 10 日前出结算单、**有 OpenAPI 可查收入** · ❓ **eCPM 与官方分成比例均无公开数据**，须上线后自行反推 · 能量定价逻辑可直接复用微信侧结论 |
| [ise-response-fields.md](research/ise-response-fields.md) | 讯飞 ISE 返回字段清单（实测 XML 逐节点） | 现行依据：引擎适配层的字段口径 |
| [scoring-standard.md](research/scoring-standard.md) | 打分标准（校准后）：参照系与权重推导 | 现行依据：五维 / 总分口径的来源 |
| [youdao-nativeness-probe.md](research/youdao-nativeness-probe.md) | **有道结果里有没有「母语感」？**（SpeechOcean762 400 条 + 人评 prosodic） | ⚠️ 有中等总体质量信号（ρ≈.61、AUC≈.80），**不是独立韵律维度**；显式 tone/stress 字段本次全空；`speed + 停顿` 有增量（CV R² .36→.45） |
| [tencent-soe-vs-youdao.md](research/tencent-soe-vs-youdao.md) | **腾讯新版口语评测 vs 有道 HTTP iseapi**（文档 + 同 400 条 A/B） | ⚠️ 单个指标没胜过现行：`PronFluency` ρ .603 vs 有道总分 .613，默认 `SuggestedScore` 只有 .488；组合预测人工韵律有增量（CV R² .365→.486）；400 条 `Stress` 全 false；积分不会解决偏高 |
| [standard-audio-similarity-probe.md](research/standard-audio-similarity-probe.md) | **和 TTS 标准音的发音近似度**（5 条 dev 录音；MFCC-DTW） | ⚠️ 能出分但**很依赖参考音色**（US/UK 参考下排名会变）；只含音素谱形，不含流利/语调；不能直接进总分 |
| [ark-native-similarity-probe.md](research/ark-native-similarity-probe.md) | **火山方舟判官：标准音 vs 用户音的四维母语近似度**（节奏/韵律/停顿/口音） | ❌ 不能替代自研：5 人均分 47–54，重跑波动最大 18.8，自比仅 67–73，与自研排序不相关 |
| [recorder-output-formats.md](research/recorder-output-formats.md) | 录音 API：**文件 ≠ 帧**（格式可不同、只有文件会上传） | 现行依据：服务端 `normalizeAudio` 的设计来源 |
| [icon-evaluation.md](research/icon-evaluation.md) | 图标方案选型（CSS mask + Iconify） | 现行决策（文中旧成长值/解冻卡示例已在 2026-10 修正） |
| [ondevice-kws-spike.md](research/ondevice-kws-spike.md) | 逐词实时标注的 KWS 可行性 spike | ⚠️ **未采纳**：实时逐词跟随已整体下线，仅留证据 |
| [录音上传第三方合规调研](微信小程序-录音上传第三方-合规调研.md) | 录音 + 上传第三方服务的合规依据（授权 / 类目 / 隐私） | 现行参考：录音授权、类目资质与隐私口径的官方原文 |

### design/ —— 设计稿（**只放尚未实施、或外部步骤未完成的设计**）

| 文件 | 内容 | 状态 |
|---|---|---|
| [payment-and-purchase.md](design/payment-and-purchase.md) | **购买与支付**（能量包商品 / 虚拟支付 / 发货推送 / 对账退款 / 开通清单） | **代码已实现**（含 `pages/me/energy`）；外部开通 / 退款 / iOS 简称待确认。价格档位以 [prd §7.7](../prd.md) 为准 |
| [article-data-model.md](design/article-data-model.md) | **句子的数据结构 v4（减法版）**（`lang` + 五槽 `LangProfile` / `audios` JSON 列（timing 跟音色走）/ 标点作为特殊 token（无 alignIndex）/ 难度直定 A–C / **tags 保留多值 + 内容侧受控词表** / `tips` 合并 advice+grammar / 3 期迁移） | **已对齐**（plan B135 ✅）；由 **B136–B139** 实施 |
| [speaking-assessment.md](design/speaking-assessment.md) | **口语评测标准 v2**（四维重构 / 韵律自算 pitch / 权重标定 / 成绩单四层 / 决策模型边界） | **设计稿，未实施**；取代 [research/scoring-standard.md](research/scoring-standard.md) 的权重提案 |
| [growth-and-energy.md](design/growth-and-energy.md) | 重定向桩 —— 成长体系与能量（历史设计） | **已归档** → [archive/design/growth-and-energy.md](archive/design/growth-and-energy.md) |
| [reward-system.md](design/reward-system.md) | 重定向桩 —— 奖励 / 解冻卡（历史设计） | **已归档** → [archive/design/reward-system.md](archive/design/reward-system.md) |
| [reading/SPEC.md](design/reading/SPEC.md) | 重定向桩 —— 已删除的 `pages/reading` 施工规格 | **已归档** → [archive/design/reading/SPEC.md](archive/design/reading/SPEC.md) |

### experiments/ —— 待执行的实验

| 文件 | 内容 | 状态 |
|---|---|---|
| [validation-experiment.md](experiments/validation-experiment.md) | **合并验证实验** — 回答 **P1–P4** 四个产品问题 | ⏳ **待做，动手前的必经步骤**；T1–T6 已完成并归档 |

### probes/ —— 探针脚本

| 文件 | 用途 |
|---|---|
| [probe-ise-stream.cjs](probes/probe-ise-stream.cjs) | 验证讯飞 ISE 流式行为的探针。改音频路径与文本即可验证任何假设 |

### ops/ —— 运维 runbook（平台事实与操作，不是产品规则）

| 文件 | 内容 | 角色 |
|---|---|---|
| [deploy.md](ops/deploy.md) | **部署与云托管**：发布通道 / 真机前置 / 平台坑 / 计费 / 迁移 / 三环境 / Secrets | AGENTS.md「部署」一节的展开；业务口径仍看 prd / 代码 |

### archive/ —— 已归档（历史，不参与文档检查）

⚠️ **以下全部是历史文档，已被推翻或已被取代，仅作参考。**
每份文件开头都有 banner（日期 + 替代文档）。

| 文件 | 原位置 | 归档原因 |
|---|---|---|
| [design/growth-and-energy.md](archive/design/growth-and-energy.md) | design/ | 三维成长值 / 等级徽章整体废除；能量部分已被 prd §7.7 取代 |
| [design/reward-system.md](archive/design/reward-system.md) | design/ | 解冻卡整体作废（改为花能量补签） |
| [design/reading/SPEC.md](archive/design/reading/SPEC.md) | design/reading/ | `pages/reading` 已整体删除；Figma 配置只留 AGENTS.md |
| [experiments/validation-experiment-2026-09.md](archive/experiments/validation-experiment-2026-09.md) | experiments/ | 旧版（4 产品 + 6 技术）；现行版只保留 P1–P4 |
| [experiments/device-selftest-runbook.md](archive/experiments/device-selftest-runbook.md) | experiments/ | T1–T6 已完成（2026-09-15 真机验证） |
| [experiments/dtw-alignment-feasibility.md](archive/experiments/dtw-alignment-feasibility.md) | experiments/ | DTW / MFCC 方案已整体下线，结论不采纳 |
| [experiments/submit-loop-verification.md](archive/experiments/submit-loop-verification.md) | experiments/ | 一次性验证记录；端点与流程已多次变更 |
| [product.md](archive/product.md) · [mvp-spec.md](archive/mvp-spec.md) · [scoring-system.md](archive/scoring-system.md) | 根 | v1 的 D/Q/E/P 积分体系、能力分曲线已被推翻 |
| [tech-stack.md](archive/tech-stack.md) · [architecture.md](archive/architecture.md) | 根 | SolidJS + Azure 技术栈已推翻 |
| [deploy-aliyun.md](archive/deploy-aliyun.md) | 根 | 部署方案已改为微信云托管 |
| [growth.md](archive/growth.md) | 根 | 增长策略待重做 |
| [ise-integration-plan.md](archive/ise-integration-plan.md) | 根 | 当年 ISE 对接记录（部分经验仍有参考价值） |
| [v2-product-spec.md](archive/v2-product-spec.md) | 根 | 已拆分为 prd.md + spec.md |

---

## 本目录的写作原则

1. **结论前置** —— 每篇开头先给结论，再给证据
2. **标注核实状态** —— 区分「官方文档写的」/「实测的」/「推断的」
3. **记录错误与修正** —— 走过的弯路要写明，避免重蹈
4. **可复现** —— 实验要给出脚本和步骤
5. ⭐ **不复述代码** —— 字段、常量、阈值、表结构指向代码；
   **任务状态一律不写在这里**，写进 [plan.md](../plan.md)。
   同一事实出现在第二个地方就是 bug 的种子（**重复即错误**）。
