# 句拼 · 计划（PLAN）

> **这是唯一的目标与任务来源。**
> 业务与需求看 [prd.md](prd.md) · 现状与规则看**代码及其注释** · 工程索引看 [AGENTS.md](AGENTS.md) · 技术选型看 [spec.md](spec.md)。
>
> **规矩**
> 1. **任务只能写在这里。** 其它文件里的「待办 / 待确认 / 待定 / 测试清单」都是**写作当时的快照**；
>    不一致就是文档 bug，改掉其中一个。
> 2. **安排一条任务就记一笔**：一行一个 checkbox，带 ID（A 需你拍板 / B 工程 / C 上线），
>    并写清**做完的标志**。
> 3. **状态用 checkbox 表达**：`- [ ]` 未完成 · `- [x]` 已完成。
>    ⭐ `[x]` **只由 `pnpm plan:status --write` 从 git 派生**（提交信息带 `plan <ID>`），
>    **人不手写、不手改** —— 所以它不是「手写的完成清单」，而是 git 的投影。
>    天生没有 commit 的完成项（真机实验 / 外部配置 / 决定）写成普通列表项，
>    放在下面的**「已完成 · 无 commit」**里。
> 4. 「在做 / 待办 / 已废弃」由**所在小节**表达，不再额外写状态字段。
> 5. 每一步都走 [AGENTS.md](AGENTS.md) 的**「统一开发流程」**：
>    先落任务 → 再对齐 prd → 再写代码 + 注释 → 提交时闭环。
> 6. **记账用 `git commit`，发布才 `git push`。** push 到 `dev` / `main` 会触发 CI **真的部署**
>    （见 AGENTS.md 部署一节），所以别为了「让 plan 状态生效」去推送。
>    ⭐ **AI 的操作权限到 commit 为止 —— push 由人决定。**
>    `plan:status` 读本地 git，但会把「已推送 / 仅本地」分开标。
>
> 元规则是 **重复即错误**：同一事实出现在第二个地方，即使当下一致，也已经是 bug 的种子。

---

## 在做

- [ ] **B583** **首页推荐改为配额制：时段偏好 + 加权随机 + 会话快照 + 匿名本地最近浏览降权**
  （用户 2027-01-02：直接改成配额制；随机可按时间段匹配，早上多推「燃」、夜间多推「治愈」；未注册用户允许客户端带本地最近浏览 id 降权）
  · 服务端 `services/playlist.ts`：每 10 条按槽位配额抽取 —— 未看新句 4 / 已看未读回收 2 / 参与过复习 2 / 探索 1 / 时段偏好 1（某池不够时由其它池按序补齐）；槽位内按 `体验分 + T × Gumbel(seed, uid, articleId)` 无放回抽取，同 seed 可复现、不同 seed 首屏可变。体验分含参与人数（对数压缩）+ 运营加成、难度/完播/主标签偏好/关注/新鲜度/到期/被超越 − 曝光疲劳（`lastSeenAt`、`impressions`）。
  · 时段偏好按北京时间：05:00–10:59 偏「燃」，18:00–04:59 偏「治愈」；时段标签同时进体验分与每批 1 个时段槽；分类筛选仍是硬过滤。
  · 匿名 `seenIds`（≤50，逗号分隔）只对 `userId=0` 生效，按「已看过 + 最近曝光疲劳」处理，不写 `article_views`。
  · 会话稳定性：新增 `playlist_sessions` 表，首屏把整轮有序 id 落库（24h），后续翻页按快照切片；曝光/参与只影响下一轮。cursor 写入 seed；缺省 seed 由服务端随机生成，不再按当天日期。
  **做完的标志**：prd §7.1 / §7.1c 对齐；配额、时段、匿名、随机与快照单测通过；接口 schema 与客户端 `fetchPlaylist` 参数对齐；typecheck / test / build / check:docs 通过；commit 带 `plan B583`。

- [ ] **B342** **句子详情页按 Figma 重做布局，词表默认收起**
  · 参考 Figma `1553:5788` 调整句子详情页的内容层级与排版；词表默认收起，点击标题区域展开 / 收起，保留原词、音标与重音信息。
  **做完的标志**：详情页布局完成；词表初始为收起状态且可反复展开 / 收起；现有内容、统计与分享行为不回归；相关测试通过。

- [ ] **B269** **admin 句库列表按发布状态筛选并批量上架**
  · 句库列表增加发布状态筛选，能筛出未发布句子；支持当前筛选结果多选 / 全选，并一键上架。
  · 上架前清楚展示影响条数并二次确认；操作遵守既有发布校验与状态流转，失败项可识别且不会误报成功。
  **做完的标志**：可筛选未发布句子，对当前加载的最多 200 条结果多选 / 全选批量上架；列表状态即时更新；后端/前端测试与 `pnpm check` 通过。

- [ ] **B267** **admin 新生成句的标准音演绎管线：标签风格模板 + LLM 强调词 → 机器拼 instruction**
  · LLM 只输出 0–2 个逐字来自正文的 `emphasis`；标签按 12 个共鸣词归 6 种演绎风格（+ neutral 回退），机器层拼成「风格底稿 + `Take a short pause before "X" and stress it.` + `Pause noticeably before "Y" and put strong emphasis on those words.`」；`instruction` 上限 200 字符，admin 的旧指令与旧标准音不回溯替换。
  · Qwen 语速用独立 `input.rate` 而不是指令里的 slowly；新短模板实测默认 1.0 约 9 秒（中性 8.2），1.35 会降到约 6.8 秒并把强调冲淡，因此不强制调高。
  **做完的标志**：admin 新生成句返回 `emphasis` + 机器拼装的英文 `instruction`；新标准音两个音色都按新模板生成；旧音频不动；shared/pipeline typecheck 与测试通过。
- [ ] **B217** **flashies 全屏组件接完整的流程**（待做）
  · 转场验收（HUD 随镜头、背景 tween、最后一步透明+done）；把 trophy / flame 也转成 glTF 或 XR 几何；
  · 用 `<flashies>` 取代旧 `flow-modal` 的 3D flow（或逐页灰度）；补齐 step/按钮/中断/定时契约与真机验证。
  · 2026-12-16 业务接入 + 旧方案清退：index / vocab-review 的 `<flow-modal>` 已换为常驻 `<flashies>`（fixed z300，全屏 XR）；
  · 2026-12-16 奖杯/火焰 XR 资产：从已删的 Three 奖杯几何（Lathe 杯体/底座、Torus 双耳、Extrude 星）烘成 trophy.glb（400KB，bbox 归一化到宽约550）；
    火焰用旧 fire.svg 外焰/内芯/高光路径生成 3D 挤出层（正反双面都有内焰、FOV 内高度约616），flame.glb 401KB；
    flashies 的 iconModels 按 steps[i].scene 映射 cookie/trophy/flame（3 个预挂槽位各自 model）。临时三步 demo 实拍 cookie→trophy→flame hold 正常（2/3、3/3 步骤条）。主包 1850KB（<2MB 限），sub107KB。
    ⚠️ 图标自己的入场/循环/离场动画（火焰点亮/闪烁/熄灭等）还没做；当前只有旋转 loop + 最终 alpha fade。
  · 2026-12-16 实拍发现首屏右侧露出下一颗火焰（预挂图标全可见）→ 加 `iconShown[3]`：
    首屏/定格只显示当前 icon；点确认切换时临时显示当前+下一颗；到了下一屏 `ui-in` 前立刻收回旧图标。
    实拍 hold1 `[true,false,false]`（无火焰边角）、hold2 `[false,true,false]`；切换过程保留视觉连续性。
  · 2026-12-16 修复「切换时整块背景收缩」：相机确实在同一个3D世界里沿弧线移动，但背景光渐变层挂在 HUD 前（随相机走），
    运镜中段把 FOV 45→57→45 会把它投影面积缩小→出现一圈纯 clearColor 收缩。去掉所有 FOV 变化，全程 BASE_FOV=45（实测 hold/transit/mid/hold2 都是45）。
    flashies 补回 confirm / interrupt 事件与 pageLifetimes.hide，两页 flowVisible/flowSteps → flashiesShow/flashiesSteps；两份页面 json 注册 flashies。
    步骤纯逻辑移入 `components/flashies/flashies-steps.ts`（不再依赖 canvas-stage）；所有引用更新。
    删除 components/flow-modal、components/canvas-stage、components/scene3d-stage、pages/scene3d 子包与其 preloadRule；Three.js 三模型/three-bundle 全删；
    cookie.glb + flashies 的 pill/shadow/bglight 资源移到 components/flashies/assets；ui-kit 删掉旧 flow-modal + Canvas/3D 静态预览示范，只留 flashies 试用。
    测试从764→688（旧模块测试随文件删除），全部通过；typecheck/build/check:docs 通过。trophy/flame 的 XR 模型与图标自带动画仍为后续细节。
  · 2026-12-16 最新纵深序列布局（用户拍板）：ICON_CENTERS = (0,.745,0) → (0.9,.95,-5.5) → (1.8,.65,-11.0)（纵深为主 + X/Y 错位），
    X/Y/Z 都在递增/起伏/变深；每个图标 home = 前方4.2（target 同步取 center-(0,.745,0)，否则 Y 高的奖杯会被上裁、阴影脱节）；
    通用相机：开场 air=home+(-6.2,+2.4,+2.8) → home0 二次贝塞尔（ctrl=mid+(1.5,.8,0)，380ms）；
    切换 home_i→home_{i+1} 二次贝塞尔（ctrl=mid+(.9,.5,0)，纵深推进带弧线，360ms，target 同步 lerp）；
    收尾 home→target+(7.2,3.2,8.2)（ctrl=mid+(1.1,.8,0)，420ms）；全程 FOV=45，不缩放背景；图标只 alpha 淡出；
    UI fade 180ms；iconShown 首屏/定格只当前，切换临时当前+下一颗，到 ui-in 前收回旧图标。iconModel 按 scene 映射。
    实拍三步：hold1 cookie、hold2 奖杯、hold3 火焰全部水平居中；第二屏 targetY 修复后构图正常。图标自身入场/循环/离场动画仍未做（后续细节）。
    用户反馈「没有Z轴推进」后又把纵深拉大：Z=0/-5.5/-11，相机 Z=4.2→-1.3→-6.8（每步推进5.5，X只移.9），
    实测 transit 采样 z 4.2→3.88→0.93→-1.29→hold -1.3，单调向前；X/Y 只做小幅弧线（贝塞尔控制点 mid+(.9,.5,0)）。
    用户再明确「第一个最前，第二个更远，镜头侧视角从近到远」→ 改成纯 Z 纵队（X/Y 相同，Z=0/-5.5/-11）；
    机位在右前侧约34°（HOME_SIDE_X=2.3、HOME_FRONT_Z=3.4），每屏同一构图；相机 Z 3.4→-2.1→-7.6 沿队列从近到远推进，
    X 保持2.3 + 贝塞尔弧线小摆（ctrl=mid+(.9,.5,0)）；实拍第二屏相机 (2.3,0,-2.1)，title/步骤正常，画面无裁切。
    用户再问「从近到远错位站立」→ 恢复 X/Y 错位但保留强 Z 步距：第2站 (0.9,.95,-5.5)、第3站 (1.8,.65,-11)；
    相机 home 仍是图标 + (2.3, -ICON_Y, 3.4)（右前侧34°侧视）；实拍第二屏 cam (3.2,0.2,-2.1)，title「位列第3」正常。
    相机轨道再按错位图标做左右交错：切换 p.index 偶数段贝塞尔横向摆 -1.6、奇数段 +1.6（同时 Y +0.5），
    第1段 x 2.3→1.94→2.41→3.2（先左后右），第2段 x 3.2→3.99→4.47→4.1（先右后左）；Z 仍 3.4→-2.1→-7.6 纵深推进。
    仍看不到左右交错 → 真正把侧视角机位按屏交替：home0 右前 x2.3、home1 左前 x-1.4、home2 右前 x4.1。
    实测 seg1 x 2.3→1.24→-0.55→-1.33→-1.4（明显跨到左侧），seg2 -1.4→-.33→2.17→3.76→4.1（跨到右侧）；
    Z 同时 3.4→-2.1→-7.6 推进。不是再挪一点点控制点了，是整段机位左右跨中线交替。
  · 2026-12-16 音效归图标自己的入场动画：新增 SCENE_ENTER_SOUNDS（cookie 220ms cookie-land.wav；trophy 0ms trophy.wav；flame 0ms match.wav），
    beginIconSound 在首次图标出场 / 切换开始下一图标出场时重置并起该 scene 的 cue 时钟，tickIconSound 每帧按 at 触发且仅一次；不是相机时间轴回调。
    实测：cookie 开始时 fired=[false] → 220ms 后 [true]；点确认切到奖杯即 soundStep=1、fired=[true]（0ms cue）。隐藏/下一次开始会重置。
  · 2026-12-16 火焰复刻参考图：flame.glb 加 5 根圆角木柴围在 XZ 地面（y-292，r92），火焰外/内/高光层加大倒角成蓬松立体；
    **火焰 self animation**：startFlameAnim 在火焰出场时把 u_emissiveFactor 归零 + u_baseColorFactor alpha=0（玻璃未亮）；420ms 内 lit=easeInOut 透明→打亮；
    hold 时按 sin 调发光（灯光闪烁）；最后 leave 时 u_emissiveFactor 随进度归零（熄灯）+ 既有 alpha 淡出。入口实测 alpha 0→.19→.98→1，
    emissive hold 采样 .08→.11 有 flicker。flame.glb 293KB（减 tessellation），主包约1744KB。
  · 2026-12-16 火焰参考：用户给 Spline 公开页 (Bonfire - Particles)；headless Chrome 加载到 __app，getAllObjects 得 28 对象
    （2 个 Particle Emitter、6 Capsule 木柴、4 Cylinder、Directional Light 等），页面内嵌 splinecode 22298B 已取；Spline 专属格式不能直接入 XR。
    按页面的 particle 思路试做：flame.glb 改成 Lathe 体积火舌(3层)+胶囊木柴(总326K?)；另加 flashies-spark.png 的 xr-particle 只在 flame slot（按 iconModels）发射。
    ⚠️ 实拍：体积版比挤出板圆润，但火舌/木柴/粒子层仍没达到参考图，xr-particle 参数可能未正确生效——此轮仍不算复刻完成，待重做。
  · 2026-12-15 运镜加速 + 空间感：ENTER 760→380ms、TRANSIT 780→480ms、离场 780→380ms、UI fade 220→180ms；
    入场改斜角高位俯冲（a 偏移 -0.62→0、y 2.4→0 平方收束、FOV 58→45）；转场抬高 y=1.55·sin(πe) + 横向 S 摆 + FOV 45→57→45；
    离场 y=1.9·sin(πe)+侧摆、FOV45→55；HUD 跟位升级为 3D（按 cam 全向量缩到 HUD_DIST，并按俯仰角 tilt），保证背景光层随镜头铺满。
    实拍确认 hold 画面正常：开场到 hold 598ms、离场 418ms；FOV/UV 正常。
  · 2026-12-15 续：按反馈把文字组顶边改为「中线下 1 行标题字高」（实测画布 54.7%，约 62px≈标题字高）；
    XR Text 的 `_updateRenderData` 写死 fontFamily=Arial → 重写该内部方法，仅把 QueryGlyphs 的 family 换成 app.wxss 的
    `-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif`（同一 Typesetting/FillRenderData）；标题仍三份错位叠粗。
    新增背景受光渐变：flashies-bglight.png（白色径向/纵向渐变）+ 透明 plane（renderQueue 400，在图标前绘制），
    `writeBackground` 设置 u_baseColorFactor alpha 与 clearColor 同步；混合 alpha 通道固定 dst（blendSrcAlpha 0 / blendDstAlpha 1），
    避免把带 alpha canvas 的整体 alpha 拉低而透出页面。
  · 2026-12-15 布局 v3：图标按“容器”定位——整个图标区在中线上方，容器底边=画布高度 45%（实测底边 45.06%，视觉中心约 28.2%）；文字组顶边下移到 65%（组中心约 70%）、容器仍 75% 居中折行；
    标题加粗（xr-text 无 font-weight → 三份 ±0.025 错位文本叠字）；按钮底边=底部 5% + safe-area-inset-bottom（实拍 1196px / 安全区 1261px 内），
    阴影改 renderQueue=500 修掉 -1 溢出成 uint max 盖在饼干上的问题并随图标下移；同时修出安全区数据从 wx.getWindowInfo 动态计算。
  · 2026-12-15 布局 v2（用户给的画面规格）：图标中心到中心上移 30%（xr-gltf y=1.04，宽约 60–70% 画布）；
    标题+描述组中心约画布 60%（标题 y=-1.46 / 描述 y=-2.75），组间=描述一行字高，描述 55% 混色透明，文本容器 6.8 单位≈75% 画布、超宽折行居中；
    左上 `✓ 1 / N` 步骤指示器；按钮 75% 宽（6.9 单位）、底边 95% 画布（中心 y=-8.35），保留主题反色和「确认信息后继续」；
    加柔边接触阴影（flashies-shadow.png + 低 renderQueue 的 alpha 平面）+ 主光 cast-shadow + 补光，UI 均用 alphaMode:BLEND；
    **UI 时序**：入场运镜结束 → ui-in（220ms 共用 uiAlpha 淡入）→ hold；点确认离场运镜开始 → 同帧 sdk 淡出 → 运镜结束才换下一步文案并再淡入。
    已在 Nightly 实测单屏 + 临时 cookieTrophy 两步：`1 / 2 → 2 / 2`、淡出后再淡入、按钮不再按点击瞬间消失。
  · 2026-12-15 续：按用户反馈补最后一步「物体自身半透明消失」（glTF material u_baseColorFactor alpha，同帧镜头远离、背景回透明）；
    下一轮重开把 alpha 与 OPAQUE 恢复。按钮改成旧 flow-modal 同款胶囊：给 glTF 圆角薄板（flashies-pill.glb）、
    theme.fg 作底 / theme.bg 作字、104rpx 高、56rpx 左右边距、下方「确认信息后继续」；实拍像素和旧版对齐
    （按钮 x 47–561、top 1113）。隐藏后再开保持不透明、文字正常。
  · 2026-12-15 已修：flashies 改常驻挂载后，show=false 仍把饼干和 HUD 画在页面上一直转 →
    加 `contentVisible=false` 隐藏 cookieRoot + HUD，并在隐藏 / done 时 clearColor 回透明；未完成转场验收。
  · 同日续修：`flashies-hud` 少了 `id`，onTick 的 getElementById 一直是 null（镜头换场后 HUD 不跟位）→ 补 id；
    xr-text 不能以空串起步（后续赋值不刷新 glyph）→ 不可见用空格占位、隐藏时清成空格。
    已在 Nightly 实拍：隐藏后无残留；从隐藏再点开，真实 glTF + xr-text 标题/正文 + 按钮正常。
    已用页面方法（临时 cookieTrophy 两步）实测：入场/点击/转场到紫色「位列第3」/按钮重新出现均通过；HUD 居中朝镜头。
    ⚠️ 转场验证发现 Transform.rotation 编程值是弧度（WXML 属性才是角度写法），已改回弧度；内容文字加 horz-align=center。

- [ ] **B170** **金句分享卡：自绘分享菜单 + 首页 / 详情页共用一套函数**
  （用户 2026-12-14：① 截屏拦截不做了；② 点分享按钮弹两项「转发金句给好友 / 生成金句分享卡」；
  ③ 卡片参考战绩卡，但不含用户信息与分数，小程序码指向当前句；④ 两页共享同一套逻辑和函数）
  · **入口**：`components/quote-share`（分享按钮 + 自绘 `bottom-sheet`）。⚠️ 不用
    `wx.showActionSheet`：原生菜单项只能是文字，承载不了转发所需的 `open-type="share"` 按钮；
    「转发」那一行本身就是 share button，点一次直接进微信转发面板；
  · **卡片**：`lib/share-quote.ts`（纯模型）+ `drawQuoteCard`（画在 `share-card-canvas.ts` 同一套几何下）：
    640×1160、2× 导出、封面 15% 铺底、原文 JupinSerif 折行降字号、译文 50%、
    底部两行品牌文案（`句拼 JUPIN` 26px / `英文金句，跟读上榜` 20px，行间距 12px）+ 右下小程序码；
    去掉头像 / 昵称 / 声波 / 分数 / 逐词下划线；
  · **码**：新增 `GET /api/article/{id}/wxacode`（公开，path = `pages/index/index?articleId=<id>`），
    复用 `services/wxacode.ts` 的缓存与透明底码；
  · **文件**：`lib/share-card-files.ts` 轮转（最多 2 张、24h 清理、in-use 保护）；
  · **两页共用**：`lib/share-quote-run.ts` 的 `shareQuoteCard(...)`，两页只负责传数据。
  **做完的标志**：两页点分享都出菜单；转发一步进面板；生成的卡能被系统面板保存 / 发好友 / 朋友圈；
  `pnpm typecheck / test / build / check:docs` 绿；真机验证过。
  · **进度（2026-12-14）**：代码已落地 —— `quote-share` 菜单（页面根节点）、`shareQuoteCard`、
  `drawQuoteCard`、通用导出 `canvas-card-export`、文件轮转 `share-card-files`、
  `GET /api/article/{id}/wxacode`；`typecheck / test（694 + 324 + 308）/ build / check:docs` 绿。
  **待真机验证**：转发一步进面板、出卡后系统面板的保存 / 朋友圈、以及 `USER_DATA_PATH` 兜底路径。
  · **真机报「暂时不能生成」（2026-12-14）**：dev 云还是 16:37 的构建（早于路由提交 17:39），
    `GET /api/article/<id>/wxacode` 回 text/plain 404；客户端拿不到信封 ⇒ 弹「请求失败」。
    **不是卡片逻辑的问题**；已给「请求失败」也补上「请先部署 dev 后端」的提示。待部署后复验。
- [ ] **B147** **分享改为直接调 wx.showShareImageMenu（不再自绘弹层）+ 语音默认不公开 + 真机出码排查**
  （用户 2026-12-09：①「wx.showShareImageMenu 如果是现成的就直接用，不用出弹层」；
  ②「开放默认不能公开！！！用户选择才公开」；③ 真机提示小程序码没生成）
  · **pb 分享按钮 → 原生 ActionSheet（分享最佳战绩 / 分享最佳战绩及语音 / 取消）→
    离屏画布（`wx.createOffscreenCanvas`）生成 640×1080、无圆角卡片 → 写成本地 JPEG →
    `wx.showShareImageMenu`**：系统面板自带 保存 / 发送给朋友 / 分享至朋友圈 / 收藏，
    **页面里不放 canvas、不再自绘分享面板**；小程序码改成 `is_hyaline:true` 透明底 PNG；
    卡片背景用 theme 纯色、正文全部 theme 文字色（不做逐词高亮）；
  · **URL 收简**：`?participation=<id>` / `?participation=<id>&audio=true`，**去掉 autoplay**；
    带 participation 就弹浮层且不自动播；`audio=true` 才下发 audio；
  · **录音默认不公开**：默认分享链接 `?participation=<id>` 不带 audio；
    `audio=true` 的链接才下发 `audio`；
    `GET /api/challenge/{sid}/audio` 只有本人能取，别人 403 `VOICE_PRIVATE`；
  · **ActionSheet 选择**「分享最佳战绩 / 分享最佳战绩及语音 / 取消」；带语音时卡片声波正常、
    回流弹层显示声波；不带语音时卡片声波静音、弹层没有声波按钮；
  · 真机失败根因：dev 云还是 2026-12-08 的版本，`/api/participation/{id}/wxacode` 不存在
    （本地 curl dev openapi 已确认）；错误提示改为带服务端原因的 modal，部署后真机复测。
  **做完的标志**：pb 点分享直接起微信面板；默认分享无语音；`pnpm typecheck / test / build /
  check:docs` 绿；dev 部署后真机出码。
  · **进度（2026-12-09）**：dev 已部署 `jupin-062`；dev `/api/participation/{id}/wxacode` 回 200，
    默认公开详情 `audio:null`，`?audio=true` 才下发；客户端已落地 ActionSheet + 离屏画布 +
    640×1080 无圆角（边距 / 头像 / 字号 / 二维码按 320×541 稿 2 倍落像素，
    左下文案+箭头与右下二维码垂直居中）+ 透明底小程序码 + URL 收简（无 autoplay）；
    回流浮层按钮改系统 surface + 全圆角，带语音的分享在浮层出现时自动播放；
    待真机复测。

- [ ] **B148** **没有头像的用户统一用 id 生成 DiceBear `bears` 头像**
  （用户 2026-12-09：头像规则乱七八糟，一会默认图、一会底色+首字；用 userId 作为 seed）
  · 唯一规则：有真实头像 ⇒ 换址显示；没有 / 换址失败 ⇒ DiceBear bears，seed = userId；
  · `<image>` 与分享卡离屏画布都取 `/11.x/bears/png`（canvas 不能解 SVG）；
  · 覆盖导航栏 / 用户面板 / 个人主页 / 榜单 / 播放器头像栈 / 分享卡 / 回流弹层；删掉默认占位图。
  · ⚠️ 上线前要把 `https://api.dicebear.com` 配进 downloadFile 合法域名。
  **做完的标志**：同一用户在上述所有入口是同一张头像；`pnpm typecheck / test / build / check:docs` 绿。
  · **进度（2026-12-09）**：`lib/hash-avatar.ts` + `lib/avatar.ts` 已落地；默认占位图与
    原来的默认头像生成脚本已删；待真机确认 DiceBear 域名 / 分享卡 PNG 能加载。

- [ ] **B149** **包体积：生产压缩 + 图标子集 + 页面分包**
  （用户 2026-12-09：代码包 1000k，要求继续优化；并记住图标子集 / 分包，不要再搞回大包）
  · 生产构建 `minify: !WATCH`（watch 保留可读产物）；删除未引用的 `share-home.jpg`；
  · 图标：从 `tools/iconfont/build.mjs` 的 ICONS 删掉 14 个未使用图标，并把导航火焰收进
    `local:fire`（来自 `.icons.json`），重跑生成（36 个 / 49.8KB，原 49 个 / 62.5KB）；
    `icons-wxss.test.ts` 加 ≤40 个 / ≤55KB 预算 + 禁止手写 SVG 守卫；
  · 分包：`pages/me/*`、`pages/profile`、`pages/leaderboard`、`pages/check-result`、
    `pages/tag`、`pages/ui-kit` 移入 `app.json` 的 `subpackages`，主包只留首页 / 句子详情 / 加入；
  · 守卫：`app-config.test.ts` 校验 pages+subpackages 路径唯一且源码存在；
    `pages-exist.test.ts` 把分包路径也算进页面事实来源；AGENTS.md 写入图标/分包/压缩硬规则。
  **做完的标志**：发布构建主包 ≤ 1MB、图标 ≤ 40 个 / 55KB；构建 + 测试 + 文档检查绿；
  微信开发者工具分包能正常编译（真机/模拟器点开分包页不白屏）。
  · **进度（2026-12-09）**：主包 **0.80MB**、分包 **0.16MB**、总计 **0.96MB**；
    图标 **36 个 / 49.8KB**；构建 + 531 测试 + check:docs 绿；待开发者工具确认分包。

- [ ] **B151** **F0 / Prosody 原型（先测试，不接生产）**
  （用户 2026-12-10：先实现 F0 模块，用真实录音测试语调对比是否可用）
  · `shared/audio/f0.ts`：YIN 基频提取（60–400Hz，50ms 帧 / 10ms  hop，中值滤波）；
  · `shared/audio/prosody.ts`：音高范围 / 句末走向 / DTW 曲线相似度 → 0–100；
  · `scripts/score-prosody.ts`：用户录音 vs 标准音，输出三个子分；
  · 首测：标准音自比 100；dev `fdfbd…` 净净 89.7 / fei 82.9 / 卡浪 95.1。
  **做完的标志**：F0 单测通过；真实录音能稳定输出 Prosody；再用人工听感标定系数。
  · **待办**：范围/句末/曲线系数还要用更多人工评分校准；未接总分。

---

## 待办

> **后端盘点改造执行顺序（2026-12-29 用户定）**：依次进行 B488 → B489 → B490 → B491 → B492 → B493 → B494 → B495 → B496 → B497 → B498 → B499 → B500 → B501 → B502 → B503；前一项完成并提交后再开始下一项。A24–A26 的定稿见「已完成 · 无 commit」。

### B. 工程

- [ ] **C22** **生产环境补 `DASHSCOPE_API_KEY` 并重新部署**
  · 2026-12-30 已确认 prod 云环境 env 缺该键；本地 `.env.prod` 已补，但需把 key 同步到生产云环境并重新部署（`pnpm deploy:prod` 或控制台配置后重建版本）。
  **做完的标志**：生产 `/health` 的 `contentAsr.configured=true`；生产提交检测恢复；dev 云端已有该键。

### A. 需要你拍板（产品 / 外部）

- [ ] **B95** ~~页面逐步收敛（三处 AI 锐评）~~ —— **已作废（2026-11）**：
  AI 锐评整体下线（`submissions.ai_comment` / `ai_tag` 两列已删），三处展示一并消失，
  "收敛到两处"不再有意义。
- [ ] **A1** **点赞 / 评论**：`likes`、`reviews` 两张表 + `submissions.like_count` 全仓库没有一处读写 —— 建议：**删**（能量线都砍了，点赞既无入口也无出口）
- [ ] **A19** **付费点重做**：能量商品下线后卖什么 —— 建议「免广告重试」（月卡 / 次数包），
  下线期间先不放任何付费入口。**做完的标志**：定了形态与价格档位，或明确"本期不做付费"。
- [ ] **A20** **补签价格**：prd §7.8 现在写的是 **20 🍪/天**（等差 20/40/60）。
  饼干日收入 12–20 ⇒ 补 1 天 ≈ 一天多的收入。**做完的标志**：你确认这个数，或给一个新数。
- [ ] **A21** ~~能量线相关的老决定~~ —— **随能量退场作废**（2026-11）：A5（充值档位）/ A6（解冻卡）/
  A8（退款后能量）/ A9（能量流水折行）/ A11（能量文案）都不再做。
  ⚠️ **A2–A4 保留**：主体类型 / 沙箱 / 支付资质 —— 免广告包若要做，仍然要过这三关。
- [ ] **A2** 小程序**主体类型**：个人 / 个体户 / 企业 —— 做完的标志：定了走哪条虚拟支付开通流程（依据 payment-and-purchase.md §10 / §11.4）
- [ ] **A3** 开通前自查：**对公提现账户**、支付管理员、**小程序简称**（iOS 必需）—— 做完的标志：逐项确认（payment-and-purchase.md §11.1）
- [ ] **A4** 支付**沙箱**什么时候开 —— 建议：动手第一步就开（签名的坑只能在沙箱里试出来）
- [ ] **A5** 充值**档位具体数字** —— 建议：架构先支持任意整数倍，数字后定（payment-and-purchase.md §2.2）
- [ ] **A6** 解冻卡：到期提醒？**持有上限**？单次补签最多几天？—— 建议：只在卡面显示到期日、不做推送；有上限（12）；补签不额外限制（reward-system.md §10）
- [ ] **A7** 存量成长值**是否回溯** —— 建议：不回溯，从 0 开始（growth-and-energy.md §6）
- [ ] **A8** **退款后能量怎么处理** —— 建议：扣回，允许扣成负数（payment-and-purchase.md §6.3）
- [ ] **A9** 流水页要不要把 hold/release 折成一行 —— 建议：折成一行「挑战 −2」
- [ ] **A10** **成长值 3 → 1**：自我超越 / 坚持不懈 / 人中翘楚 合成一个；首页「荣誉榜」三块 TOP10、结果页三张成长值卡、我的主页三行、`users` 两个成长列与 `submissions` 增量快照一并砍 —— 建议：**砍**（同一次提交被拆成三次「进步」，用户要理解四次）
- [ ] **A11** **能量撤出每屏文案**：朗读页每一屏的「消耗 2，剩余 3」小字（`syncEnergyNote` 的产物）+ 用户面板那行「⚡ 能量 N 点 · ❄️ 解冻卡 M 张」—— 建议：**砍文案、机制不动**（余额不够要另留一条提示）
- [ ] **A12** **删「征服 / 攻克」这一层**：`services/conquest.ts` 的命名、接口里的 `conqueredCount`、注释里整套「攻克」措辞统一叫「朗读金句」—— 建议：**删**（与「朗读金句」是同一个数、同一个口径）
- [ ] **A13** **解冻卡简化**：去掉「发放 → 领取 → 有效期 → 使用」四段生命周期、连战记录页「领取 N 张」按钮，以及 `reward_rules` / `reward_grants` 两层发放流水；方向二选一：**A 断了就断** / **B 断档自动补签一次** —— 待你选
- [ ] **A14** **今日推荐的 5 条规则收进内部**：不再把「定档 / 同档同句 / 未读优先 / 整档挑最久 / 兜底换档」原文当卡片文案（`reason`），卡片只留一句人话 —— 建议：**收进内部**
  ⚠️ 2026-09-28 已按用户指示执行（**比原建议更彻底**：连那行小字一起删，不是换句人话）——
  落地见 B34 那一笔 commit；本条 checkbox 等 B34 的 `plan B34` 提交把它一起带过
- [ ] **A15** **「我在哪一档」界面只留一个数**：不再同时表达「我的档位 / 这一句的档位 / 是否兜底换档」（内部 `myLevel` / `level` / `degraded` 可留）—— 建议：**只留一个**（现状是界面一个都没显示，所以这条是「决定怎么显示」）
- [ ] **A16** **挑战宣言 / 朗读建议**（`challenge` / `advice`）：接口已返回、客户端从没渲染；**A 补上 / B 砍掉，待你拍板** —— ⚠️ 不是「没人要」：你早先明说要，当时的要求是「挑战宣言当作分享卡标题」+「金句页把两句拼成一段」；分享卡标题现在走客户端的 `buildShareTitle`，没用 `challenge` —— **2026-12-18 用户定：challenge 不再生成（B298），库里留空、旧值不动；朗读建议 tips 继续生成。**
- [ ] **A17** **主题 tags 的展示**：只有「我的收藏」每一行一行小字，没有任何按标签的筛选入口 —— 建议：**砍展示、留数据**（将来做筛选要用）
- [ ] **A18** **AI 诊断放到哪一层** ⭐ **2026-10-15 定了：先做「单句层」**
  ⇒ 结论三条，实现分别落在 **B82**（结构化事实 + 累计薄弱词汇写进 `participations`）与
  **B83**（确认时更新总结）：① **写进 `participations`**，并且**明确破例**接受它不再是
  "整表重建前后一模一样"的可重建派生表（重建退化成"只补缺失行、不动已有状态"）；
  ② **连续性靠结构化事实**，不把原始历史塞给 LLM —— 先把 (人×句) 的 submissions 聚合成
  错音频次 / 逐词短板 / 五维趋势，再让 LLM 说人话；③ **不新增 LLM 客户端**：
  复用 **`services/llm.ts`**（已有 `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL`，
  且已经做到"失败静默降级返回 null，不拖垮主流程"）。
  ⚠️ **「用户级系统性短板」（跨句，"你最近三句都在 /θ/ 上栽"）仍未定**，本条的其余部分继续挂着。

  原描述（背景，保留）：现在的 `submissions.ai_comment` / `ai_advice` 只针对**单次**结果现在 `submissions.ai_comment` / `ai_advice` 只针对**单次**讯飞结果，历史不参与、不连续。方向是提到 `participations` 层级（人 × 句子），再往上做**用户级系统性短板**（跨句，「你最近三句都在 /θ/ 上栽」）—— ⚠️ 但 `participations` 是**重算式派生表**（契约写在 schema.ts：整表重建前后必须一模一样），而 AI 建议不可复现，**不能直接写进去**（重建会抹掉它，或被迫在重建时跳过它而破坏契约）⇒ 需另开一张建议表，或明确破例。**连续性也不该靠把原始历史塞给 LLM**：先把 (人×句) 的 submissions 聚合成结构化事实（错音频次 / 逐词短板 / 五维趋势），再让 LLM 说人话 —— 待你选**做哪一层**（单句 / 个人 / 都要）

### B. 工程

- [ ] **B342** **删除已无引用的 `bottom-sheet` 组件及其 `sheet-drag` 桥**（用户 2026-12-19：「删掉 bottom-sheet，没用了」）
  · 删除 `components/bottom-sheet/`（ts / wxml / json / wxss）与 `bottom-sheet.test.ts`；删除只被它使用的 `lib/sheet-drag.ts` + 测试；从 `no-new-wxss` / `panel-tokens` 的引用里清掉 bottom-sheet；同步 PRD 与 half-screen 注释（不再写「旧文件保留」）。
  **做完的标志**：`bottom-sheet` 目录、测试与 `sheet-drag` 桥已删除，源码无注册 / 依赖引用；typecheck / build / 全量 test 通过。

- [ ] **B339** **half-screen-dialog 面板外补齐 border + shadow（对齐旧 bottom-sheet）**（用户 2026-12-19：「参考现在的 bottom-sheet，其实面板外面是有 border + shadow 的」）
  · 面板根保留 `rounded-lg shadow-lg`，补 `border-surface border-2 border-solid`（与旧 bottom-sheet 的面板外描边一致）；更新测试与 PRD；typecheck / build / 全量 test 通过。

- [ ] **B338** **half-screen 面板圆角统一为 `rounded-lg`**（用户 2026-12-19：「面板圆角用 radius-lg」）
  · 面板根 `rounded-t-xl` → `rounded-lg`（四角统一 32rpx）；更新测试与 PRD；typecheck / build / 全量 test 通过。

- [ ] **B337** **用户面板头像行顶部边距 0；分类面板搜索框顶部边距 8px**（用户 2026-12-19）
  · `user-sheet` 首行去掉 `pt-[20rpx]`（顶部 padding 0）；`category-sheet` 根容器 `pt-xs`（8rpx）改为 `pt-[8px]`。
  · 补布局守门测试、更新 PRD；typecheck / build / 全量 test 通过。

- [ ] **B336** **half-screen 抓手拖动反馈改为透明度 + 全屏收起按钮，抓手行 36px**（用户 2026-12-19：「往下拉动透明度加重：page-on 20%→40%；往上拉动降低：20%→0%；全屏状态下指示条透明度 0，左侧显示 24×24 全圆角 glass 灰底收起按钮（left-sm（16rpx）），中间图标 12×12；grapper 整体高度 36px；一旦向下拖动，收起按钮消失、灰色指示器显示」）
  · 去掉抓手条拖动时变长 / 圆角增大的效果：条高固定 4px、圆角 2px、颜色 page-on；以 page-on 20% 为基线，向上拖动跟随位移减淡到 0%，向下拖动加强到 40%，松手回到 20%。
  · 全屏（large 无 height，或 large + height 已 expanded）静止时灰条 opacity 0；抓手行左侧（left-sm（16rpx））的 24×24 全圆角 glass 灰色收起按钮以 100% 透明度显示，中间是 12×12 图标（使用 .icons.json 的 `<Dropdown>`，发布名 `local:dropdown`）。收起按钮与灰条是两个独立元素，收起按钮显示 / 消失带 220ms 的透明度过渡动画；全屏下一旦向下拖动，收起按钮消失、灰条按拖动透明度显示；松手回弹后灰条保持显示并回到 20% 基线（不切回收起按钮 / 0%），直到下一次向上拖动才按 20% → 0% 变化并切回收起按钮。
  · 抓手行整体高度 24px → 36px；更新测试、PRD 与 UIKit 说明；typecheck / build / 全量 test 通过。

- [ ] **B335** **把目前用 `bottom-sheet` 封装的四个组件统一迁到 `half-screen-dialog`**（用户 2026-12-19：「将目前用 bottom-sheet 封装的组件，统一换成新的 half-screen 来封装」；`quote-share` 已归 B341 改用 `action-sheet`）
  · 迁 `user-sheet` / `category-sheet` / `word-sheet` / `word-score-sheet`：JSON 注册与模板外壳换成 half-screen-dialog，删旧 `bottom-sheet` 引用与 word-sheet 的 `sheet-drag` 手写桥。
  · 保留各组件既有对外 show / close / 业务事件；half-screen 的 show 观察者补回旧 bottom-sheet 的 overlayPause 登记（浮层打开暂停原声）。
  · 迁移时处理差异化外壳：长内容组件（word / word-score）改用 half-screen 自带 scroll-view 与 titlebar 槽；word-sheet 直接 large（不设 height）；word-score-sheet 用 large + height 78vh 两段式；user-sheet 用 grabber + fit-content（不设 height）；category-sheet 用 grabber + large（不设 height，默认全屏可用高度）；index 传的 safeBottom padding 由 half-screen 统一安全区接管后移除。
  **做完的标志**：小程序里没有以 `<bottom-sheet>` 为外壳的组件调用（bottom-sheet 文件本身由 B342 删除）；四个组件测试改到 half-screen 契约；全量 test / typecheck / build 通过。

- [ ] **B334** **新增半屏弹窗 `half-screen-dialog`（独立于 bottom-sheet）并在 ui-kit 验收**（用户 2026-12-19：「bottom-sheet 组件不够优雅和多场景下的需求，参考 WeUI 半屏组件，提供类似的 5 种样式；先别替换 bottom-sheet，先复刻一个半屏组件，放到 uikit 中测试」）
  · 用户 2026-12-19 定稿简化接口：统一由组件 `setData({ show:false })` 再触发 `close`。两类窗口：无 grabber 的 titlebar 半屏默认 `fit-content`（内容撑高、max-height:75vh），`fixed` + `height` 指定固定高；grabber 窗口有两种模式：`fit-content`（max-height:75vh、不允许上滑）与 `large`（默认屏幕高度减手机状态条高；设置 `height` 即两段式，初始 height、上滑一律展开到全屏）。无 grabber 的 large 回退 `fit-content`。
  · grabber 默认关，支持 56px 下拉关闭；⚠️ grabber=true 决定抓手显示与 title 失效。旧 `expandable` / `expandHeight` 已删除：两段式由 large + hasStepHeight(height) 判定（拖拽中 height 跟手、底边仍贴底），已展开时下拉先收回。⚠️ grabber 单击：从半屏 step 展开的全屏只收回到半屏；一步打开的半屏或全屏直接隐藏（拖动超过 4px 的 tap 吞掉）。
  · 删除 desc/tips/subtitle/actions/footer-extra 等；标题条默认左侧 title、右侧关闭按钮；title 为空时整条不显示，`titlebar` 插槽可覆盖（传插槽则 title 失效）。⚠️ 用户追加：grabber 生效（large 或 fixed+grabber）时默认标题条隐藏、title 失效，要标题只能传 `titlebar` 插槽。只保留 titlebar/content/footer 槽位（content 命名槽 + 默认槽）。⚠️ 关闭钮：ghost 点击区至少 24×24px，图标 16×16px，默认无文字。
  · 底部安全区统一落在面板，顶部按状态条高度适配；⚠️ 面板根 catchtouchmove=onDragMove + bindtouchstart 接拖动并挡住底页穿透；可拖动区覆盖整个面板所有不可点击区，scroll-view 内先滚内容、到顶/到底才交接给面板（以 scrollTop+scrollHeight+测得高度判断）。content 插槽拉通全宽、不统一预留左右边距（使用方自己加）。新建组件，不改写既有 bottom-sheet 调用；ui-kit 首页暴露三种模式、抓手关闭、上滑展开、titlebar 插槽示例。
  **做完的标志**：新模式 / 抓手 / 自关闭 / titlebar / 安全区契约有测试；ui-kit 可逐一打开各组合；小程序 build、相关 tests 与 typecheck 通过。（bottom-sheet 组件的业务调用迁移见 B335）

- [ ] **B269** **句库生成管线收口：一个入口、一套真相、失败可续跑**（2026-12-17 用户定；先由 B268 止血）
  · 入口：把 admin/server.ts 的 runIngest 抽成 tools/pipeline 的 generateDraft()（LLM → 词表 → 两音色 TTS → 上传 → timing → 草稿）；admin 只调它并显示进度；删掉或明确废弃 pipeline/steps 里不再是真实流程的 stubs。
  · 真相：正文在 articles 表，content/audio 是本机音频产物；admin README 与代码注释里的 content/articles JSON / 旧 fish 流程统一改掉；对齐器从 fishaudio.ts 独立成纯模块，fish 合成只留在明确标记的旧工具里。
  · 可续跑：只有「正文 + 两音色音频 + 两音色 timing」齐了才算 done；缺什么补什么，批量跳过不能只看库里有没有正文；上传 / timing 失败不得当成功；发布前检查完整性。
  · 守门：真实引擎返回的对齐夹具（含 Unicode 横线 / 数字 / 标点）+ 状态转换测试；不调用付费引擎。
  **做完的标志**：生成新句只走一个入口；部分失败的原样重跑能补齐且不重复扣费；同一条句子的完整 / 缺失状态可由测试判定；README 不再有两套真相口径。

- [ ] **B218** ~~评分引擎切腾讯新版 SOE~~（2026-12-16 用户改回讯飞；由 **B226** 取代，不实施）
  · `apps/server/src/engines/` 下新增 `tencent.ts`：WSS `wss://soe.cloud.tencent.com/soe/api/<appid>`，沿用已实测签名参数；
    `server_engine_type=16k_en`、`eval_mode=1`、`rec_mode=1`；握手 code=0 后发 16k PCM → `{"type":"end"}` → 等 `final=1`。
  · 映射到 `ScoreResult`：句级 `PronAccuracy` / `PronFluency×100` / `PronCompletion`；`Words[]` 的词分、词时间、`MatchTag`；
    `PhoneInfos[]` 的 `Phone`、`PronAccuracy`、`Stress/DetectedStress`；原 JSON 进 `engineRaw`。
    **词速由词级时间戳算**（`Words.length` / 首词 begin 到末词 end 的分钟数），腾讯句级没有 `speed` 字段。
  · `ENGINE=tencent`；`TENCENT_SOE_APP_ID/SECRET_ID/SECRET_KEY` 进环境与 `deploy-cloud` 透传（不提交密钥）。
    ⚠️ 有道 `engines/youdao.ts` 仍被词典/词典音频用，**别删**；只从评分入口退场。
  **做完的标志**：local/dev 用腾讯跑通 5 条 top5 和标准音；数值与已跑的离线结果一致；保留 raw 可回放；`pnpm check` 绿。

- [ ] **B219** ~~总分 v3：新四维 + 词汇熟悉度~~（由 **B226** 取代，不实施）
  · `SCORE_WEIGHTS` 按确认后的 **0.30 / 0.30 / 0.20 / 0.20**；`ScoreDimensions` 改为 `accuracy / fluency / vocabulary / nativeSimilarity`，
    结果页四个环同步改「精准度 / 流利度 / 词汇熟悉度 / 母语近似度」；完整度不再进环（是门槛，见 B221）。
  · `词汇熟悉度 = 0.8×单词平均分 + 0.2×速度分`；`速度分 = min(100, 词/分 ÷ 2)`（200 词/分=100）。
    **删掉** `(词速/标准音速 − 1)` 的 0.x 附加分和乘以完整度的旧算法；词均/速度分/词速都落进 `scoreParts` 便于解释。
  · 评分布要带版本（如 `scoreParts.version='v3'`）；老成绩保留旧版数值、不回溯、排行榜不重排。
  **做完的标志**：单测钉死四个权重和 `词汇熟悉度` 边界（200 词/分=100、封顶 100）；5 位用户 + 两条 TTS 的复核表与离线脚本同值（舍入内）；
    `prd` / OpenAPI / 结果页标签已同步；`pnpm check` 绿。

- [ ] **B220** ~~母语近似度生产化（节奏 / 重读 / 弱读）~~（由 **B226** 的 pitch 项取代，不实施）
  · 把 [标准音实验](docs/research/standard-audio-similarity-probe.md) 的口径迁入服务端：标准音和用户音都用 Tencent 词/音素时间戳；
    节奏 = 音素/词/音节的相对时长 + 停顿；重读 = F0、能量、音节时长的模式相关；弱读 = 功能词 shortening / 弱元音 / 弱 F0；
    `nativeSimilarity = (节奏 + 重读 + 弱读)/3`。
  · 标准音特征每条句子只算一次（按当前默认标准音缓存；别每次用户评测再调一次 TTS/评测）；用户现场只算一次。
    F0 转相对自己的半音、能量相对自己的均值、时长归一成占比——**不要再拿原始音色相似度**。
  · 运行时选型（TS/独立分析）以“结果与实验脚本同值”为准；缺标准音特征/超时不能给 0 分成绩。
  **做完的标志**：5 位用户和 Abby/Betty 的节奏/重读/弱读三项及母语近似度与实验值一致（舍入内）；标准音特征缓存命中；耗时与失败路径有记录。

- [ ] **B221** ~~完整性门槛：`PronCompletion < 100%` 一律不出分~~（由 **B226** 的讯飞完整度规则取代，不实施）
  · 用腾讯 `PronCompletion`（+ 漏词 `MatchTag`）在打分前拦；命中 `INCOMPLETE_READING`，不产生 `score`、不写 `scored`、不进最佳战绩/排行；
    旧的 `checkValidity`（<80% 且 绿词<50%）和完整度乘数一起退役。
  · 服务端返回结构化 code，客户端直接弹「朗读不完整」并要求重录（不是普通 500，也不是出 0 分）；不完整本次无成绩单。
  · 沿用现有能量语义（引擎已调用并返回 ⇒ 按现行规则扣/不扣）；如要改扣费另拍板。确认 `PronCompletion` 全对时是否恰为 `1`，别把浮点误差当漏读。
  **做完的标志**：读少词的 fixture 被判 `INCOMPLETE_READING`、无成绩；读全的 5 条照常出分；客户端按要求提示；测试/类型检查绿。

- [ ] **B222** **夹杂其它语言：硬打回**
  · 先用腾讯 `Words[].MatchTag` / `Word`（新增词、错读、脚本）在**已知中英混读样本**上做判定；正常重口音、低词分、读错不能直接当混语。
    腾讯单独不够时，再用服务端额外的语言识别/ASR 信号；⚠️ 不拿“acc 低”当混语证据。错误码 `MIXED_LANGUAGE`，不出分。
  · 测试集要含：正常 5 条、重口音、中文插入词；真阳性 + 假阳性计数都留痕。
  **做完的标志**：中英混读样例 100% 打回；正常 5 条不误伤；客户端显示明确原因。

- [ ] **B223** **客户端录音初审（时长 + 波形质量）**
  · 用户确认“波形差异大”就是沿用现有 `precheck` 的三件套：录音时长、静音占比、峰值；**不做与标准音的波形/包络对比**。
    扩现有 `player-controller.ts` 的 `precheck`：录音太短/没读完（现阈值：<1.5s、<标准音×0.6）、静音占比过高、峰值过低
    （现有阈值 25% / 0.005）阈值用 5 条真录音 + 合成短/空/噪样本校准，纯函数可单测。
  · 在**上传前**直接弹窗打回（不发音频、不扣能量、不调腾讯）；服务端仍保留权威校验，客户端不替代服务端门槛。
  **做完的标志**：短录/静音/过轻/低覆盖样例被本地拦截并显示人话；5 条正常录音不被误伤；`pnpm check` 绿。

- [ ] **B224** **音素级弱点统计 + 大模型生成发音评估**
  · 从腾讯 `PhoneInfos` 聚合：每个词最低分音素、整句最弱 N 个音素（带 `Phone`、分数、所属词、是否漏读/错读）；**统计是结构化的、可复算**。
  · 新增 server 端 LLM 客户端（env 复用 `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL`；当前 server 没有 `services/llm.ts`），
    只把上述事实喂给 LLM，产出 1–3 条「你的弱点是 X，下一遍注意 Y」；标注为 **AI 评估**，不是腾讯原文；LLM 失败静默降级为模板或不显示，不阻塞出分。
  · 先做单次层；历史累计（跨句弱音素）后续再做。不要把 AI 文案写进 `participations` 的重算字段。
  **做完的标志**：5 条样例可看到基于真实低分音素的建议且能追溯到证据；LLM 不可用时仍出分；不出现无证据的“音色/口音”评价。

- [ ] **B225** **新评分回归与上线闸门**
  · 用 400 条带人工 `prosodic` 的样本 + 5 条本地 top5 + 标准音/TTS 参照回归；把「新旧分差」「完整度打回率」「混语误杀」「API 延迟」列出来。
  · 采用 env 开关灰度（`ENGINE=tencent`），保留旧记录/回滚路径；不要一次性改写到无法解释排名。
  **做完的标志**：回归表有结论；dev 5 条按新权重正确出分；已知限制写进结果与文档；用户确认后才推 prod。

- [ ] **B226** **评分 v4：讯飞 50/25/25 + 细节扣减 + 完整度修复**（2026-12-16 用户定）
  · 基础分：`0.50×韵律(standard) + 0.25×准确(accuracy) + 0.25×流利(fluency)`。
  · 扣减：`0.02×(100−词均) + 0.01×(100−音节均) + 0.01×(100−pitch 相似度) + (100−完整度)`；四项都是 0–100 的缺口，数据缺失不按 0 分扣。
  · `词均` = 讯飞词 `total_score` 的算术平均；`音节均` = 讯飞 `syll_score` 的算术平均；
    `pitch 相似度` = 本地 F0 语调相似度（`f0Track` + `compareProsody`，用户音 vs 同句默认标准音）——不调讯飞；扣分率 1%。
  · 完整度：讯飞原始 `integrity < 85` ⇒ `INCOMPLETE_READING` 不出分；`> 99` ⇒ 按 100；
    `85–99` ⇒ 对 0 时长 omission 用 System One 复核（整句音频 + 原文 + 第几个词；choice：读了/漏读）。
    复核“读了” ⇒ 撤销该 omission，并从词均、音节均分母里剔除该词及其音节；修复后完整度重算。
  · 新 `scoreParts` 保留 `standard/accuracy/fluency/wordMean/syllableMean/pitch/completeness`，旧成绩不回溯。
  · 结果页只展示 **韵律 / 精准 / 流利** 三项；词均、音节均、pitch、完整度只作后台算分维度，不显示。旧成绩没有 `standard` 就显示「—」。
  · 2026-12-16 confirm 页新布局：`score-bar`（标签/彩条/分数）+ `score-panel`（三条张到 pct、右侧逐位滚轮总分从 00.0 起）；底部改分隔线 + 前高→本次 + 圆形确认。条用 CSS width transition，总分用逐位 translateY transition，不逐帧 setData。
  **做完的标志**：纯函数单测 + 修复器单测；两句 9 人 + Abby/Betty 数值与离线表一致（舍入内）；旧记录仍可渲染；`pnpm check` 绿。

- [ ] **B154** **句子封面（cover）：本地生产 → 静态存储 → 展示背景**
  · `articles.cover` JSON（我们的 key / 尺寸 / 主色 / 作者 / 来源页 / license）；
  · 本地脚本按句义出检索词 → Pixabay/Pexels 搜索 → 下载 full+thumb → 上传静态存储 → 写 cover；
  · 管理台可预览/换图；无图回退主题色；前端背景 + 遮罩 + 署名；
  **做完的标志**：至少 3 句有本地存储封面且前端可见；存量可批量回填。
  **进度（2026-12-10）**：字段 / 接口 / 本地工具 / 前端背景已落（`6f8de69`）；
  local 3 句、dev 3 句已抓真实封面：**分类定气氛、句子定内容**：主标签映射固定 mood，LLM 只出 subject；不模糊；封面随句子预加载并本地缓存 30 天；1280 宽 / 缩略图 640；
  local 20 / dev 34 句已全部有封面；管理台预览 + 手工换封面已接；管理台入库后自动补封面已接。

- [ ] **B137** **B：词与标点 token 化 + 快照迁移（不加列）**
  （设计稿 v4 §4）
  · `words` 加 `kind: 'word' | 'punct'`；**不加 alignIndex**：`timing.items` 与 token 一一对应，标点零长度；
  · `textOfTokens()` 成为**唯一**还原原文的实现（`words.map(join(' '))` 作废）；
  · **存量也重切**：一次性脚本重写全库 `words` 与 `audios[].timing`（标点补零长度项）；
  · `participations.words` 快照**一并脚本迁移**（旧形 = 标点粘词尾）；不加 `lang` / `wordsShape` 列；
  · 评分映射只认 `kind='word'` 的 token（条数 = 引擎词数）。
  **做完的标志**：全库 `textOfTokens(words) === text`；`items.length === words.length`；
  旧快照渲染正常；评分不受影响。

- [ ] **B138** **C：音色偏好（取代 B118 的口音口径）**
  （设计稿 v4 §3）
  · `users.voice_id`（默认 = 该语言默认音色）+ 设置页；`/api/user/me` 下发；
  · 服务端从 `audios` 选**用户音色 → 默认音色 → 任意一条**，`timing` 取同一条；
  · 端侧详情缓存 key 带 voice（切口色后重新拉）；
  **做完的标志**：切音色后列表 / 朗读页 / 原声逐词时间轴全部换过去；切回来立刻回退；评分不受影响。

- [ ] **B142** **念法 `instruction` 听感对比测试**（用户 2026-12-08：先保留，之后单独测再决定砍不砍）
  · 同一句生成两版：带 instruction（现有能力）× 中性朗读；真机盲听比较"示范感/可模仿性"；
  · 结论二选一：**保留**（现状）或 **砍掉整列**（删 `articles.instruction`、提示词、TTS style 参数）；
  **做完的标志**：你听完给出保留/砍掉的结论；若砍，另开一条删列任务。

- [ ] **B112** **内容生产线去掉句尾作者署名**（`… else.—Margaret Mead`）
  · `shared/stripAttribution`（确定性：句末 + 破折号/波浪号 + 大写开头 1–5 词，去掉后至少剩 3 词）；
  · admin 批量新增在 LLM 纠错之后、算 `articleId` 之前调用；
  · ⚠️ 存量句子要改只能"新建 + 下架"（正文不可原地改，id = hash(text)）。
  **旗标**：粘贴带署名的句子 → 候选列表里没有署名；`pnpm test` 绿。

- [ ] **B111** **能量改为百分比 + 本地粗筛弹窗 + 看广告恢复**（prd §5.1 / §7.2 / §7.7）
  · 能量 0–100：每天补到 100，**每次提交静默扣 20**（无确认面板）；不足 20 ⇒ 429；
  · 端侧 429 ⇒ 系统弹窗「能量消耗完了」→ 激励视频 → 服务端补到 100 → toast「能量已恢复」；
  · 提交前的本地粗筛改**系统弹窗「不合格」**（时长 + 波形质量：净说话占比 / 峰值）。
  **旗标**：提交前不再有能量确认；不合格会弹窗且不提交；429 能走通广告恢复；`pnpm check` 绿。
  **进度（2026-11-29）**：服务端常量 / 广告补满 / 429 文案、端侧粗筛弹窗 / 静默扣费 / 广告恢复
  —— 已落地并通过构建与单测；⚠️ 饼干兑换与补签仍按"点数"语义（3 点/天、40🍪=1），未随百分比重标。

- [ ] **B108** ⚠️ **暂缓（用户 2026-11-28：「先不动能量逻辑，能量那套可以先保留」）** ——
  先做页面（B109），规则等页面稳定后再动。以下为口径草稿，**当前代码不按它执行**。
  **规则改造：能量退场 → 每日新句额度 + 重试券**（prd §5.1 / §7.3 / §7.7 / §7.8）
  · **删**：提交受理里的 `holdChallengeEnergy` / `ENERGY_EXHAUSTED` / `energyState` 两阶段；
    能量服务（每日补足 / 余额 / 流水）、能量页、`energy-tips`、充值能量商品、饼干换能量、补签花能量；
  · **加**：新句判定（这一句上还没有 `submissions.status='scored'` 的提交）+ **每天 10 句**额度
    （第 11 句回 `NEW_QUOTA_EXHAUSTED`，旧句不受限）；
    重试券 `POST /api/user/retry-ticket`（一次性 · 30 分钟 · `reason=ad_unavailable` 也发）；
    **广告在重试的"提交"那一下播（新句不播）**，提交时校验券（`RETRY_TICKET_REQUIRED`）；
    引擎拒绝照扣券、网络失败退回券（端侧缓存，重点 ✓ 不再看广告）；
  · 补签改花饼干：20 / 40 / 60 🍪（1 / 2 / 3 天，等差）。
  **旗标**：`/api/user/submissions` 的响应与错误码里不再出现 energy；第 11 句新句被拒且文案可行动；
  无券的第二次提交回 403；`pnpm check` 绿。

- [ ] **B109** **单页滑屏 + 六态整页化**（prd §7.1 / §7.2）
  · 首页改成**一屏一句**的竖向 feed（swiper 竖向 / `scroll-view` 吸附 —— 按真机性能二选一）；
    只渲染近邻 3 屏、预取下一页、**滑走必须停音频 + 录音会话 + 结果轮询**；
  · 参与态从"卡片内胶囊 + 弹层"改成**整页**：idle / recording / recorded / submitting / result / joined；
  · 结果浮层按新稿排（波形+时长 / 分数 / 逐词 / 五维 / 确认 / 邀请）；
  · 确认后底部横条（分数 · 名次 · 圆钮）+ 顶部一行连战（额度那一截等 B108）；
  · 状态卡 / 最新上线 / 荣誉榜三块从首页下线。
  **进度（2026-11-28）**：单页 feed、六态壳、整页 recording / recorded / submitting、
  结果浮层沿用、底部横条、能量面板沿用 —— 已落地并通过构建与单测。
  **还差**：榜单浮层（B110）、状态卡 / 连战提醒归位、真机视觉核对（间距 / 字号 / 安全区）。
  **旗标**：真机上竖滑不闪、不串音；录音三态占满整页；确认后横条出现；滑走再滑回，未确认的结果还在。

- [ ] **B110** **榜单改成浮层，`pages/arena` 下线**（prd §7.4 / §7.9）
  · 榜单（前 20 + 参与概要 + 我的名次）做成浮层，从 §7.2 的 joined 横条点开；
  · 收藏入口挂进浮层；`app.json` / `route.ts` / `nav.ts` / 测试里的 `pages/arena` 引用一并清掉。
  **旗标**：全仓库搜不到 `pages/arena`；浮层能看榜、看我的名次、点收藏；`pnpm check` 绿。

- [ ] **B1** **清掉旧额度时代的残留**：`MyStats` / `isMember`（types/api.ts:617）、`nextFreeAt`（miniprogram app.ts:15）、`QuotaExhaustedError`（types/api.ts:875）—— 门禁早已是能量（`ENERGY_EXHAUSTED`），这些是死字段
- [ ] **B2** 客户端还在处理已退役的 `QUOTA_EXHAUSTED`（reading.ts / lib/api/client.ts）—— 改成 `ENERGY_EXHAUSTED`，否则额度用完时用户看不到可行动提示
- [ ] **B3** `join.test.ts` 里的假响应字段（isMember / dailyLimit / usedToday / freezeCount）—— 同 B1
- [ ] **B4** ⚠️ **已被 2026-10 的改版推翻，别再照原样做**：原内容是「把 `streak.ts` 的 `freeze*`
  统一成 `unfreeze*`」，而**解冻卡整个要删、概念改名成「补签」**（见 B2 批次 / prd §7.8）
  ⇒ 统一到 `unfreeze*` 等于统一到一个**即将消失**的名字。
  ⇒ 这条并进 **B47（删卡）+ B50（改名）**：`streak.ts` 里跟卡有关的部分随 B47 删掉，
  剩下的补签逻辑在 B50 里一次改到「补签 / makeUp」这套命名上。**本条不再单独做。**
- [ ] **B5** 核对 growth-and-energy.md §11 的冲突清单（A/B/C 三组）是否逐条落地 —— 该文档自标「已实施」，但清单本身没勾；已确认徽章 / 额度 / 门禁三组已改
  ⚠️ **但要先等 B46/B47**：那份文档就是**成长值 + 能量 + 解冻卡**的规格书，
  三块里两块要被删掉 ⇒ 现在核对完，改版一落地就白核一遍。**排在 B2 批次之后。**
- [ ] **B6** **支付链路**（等 A2/A3/A4 定了再开工）：goods / payments 表、虚拟支付、发货推送验签、pages/me/energy 充值、对账与退款（payment-and-purchase.md）
- [ ] **B24** **删掉全局排期**：`GET /api/schedules`（含 `/:date`）整条 + `services/schedules.ts` 的轮转 + `services/schedule-date.ts` + `schedules` 表 + `submissions.schedule_date`（连同死索引）+ `participations.last_schedule_date` + 内容管理台排期 + 金句页 `?date=` 入口（只留 `?article=`）—— **保留**每用户 24 小时窗口（`users.today_article_id` / `today_assigned_at`、`GET /api/user/today`、窗口内固定不换、按窗口起始日取模）—— 做完的标志：全仓库搜不到 `/api/schedules` / `schedule_date` / `?date=`，且首页与 24h 窗口行为不变
- [ ] **B25** **「最新上线」搬到 `GET /api/articles/latest`**：公开接口，按 `articles.published_at` 倒序取 6，复用 `services/schedule-shape.ts` 的 `pickLatestArticles`（已有单测）—— 做完的标志：首页「最新上线」由新接口供数，`/api/schedules` 不再是它的来源。⚠️ 公开接口拿不到调用者的「今日那一句」，`pickLatestArticles` 的「剔除今日」要么由客户端过滤、要么取消 —— 先定这一条再动手
- [ ] **B33** **多登录方式的身份层**（等真要接第二种登录时做，现在只留结论）：`users.openid` 现在是 `notNull().unique()` ⇒ **一个用户只能绑一种微信凭据**；而同一个人的不同入口（小程序 / 公众号 / APP 三个 appid）openid 不同、`unionid` 相同 ⇒ 会**被建成两个账号，成绩与连战对半分**。要做的是：① 新表 `user_identities(user_id, kind('wechat_mini'|'phone'|'apple'…), external_id, unionid?, created_at, unique(kind, external_id))`，`users` 不再持有 openid；② `middleware` 从"取 openid"改成"按 (kind, external_id) 查 identities → user_id，没有就建"；③ 解析顺序先 `unionid` 再 openid（同一人合并）；④ 迁移与回填（现有 openid → identities 一行）。⚠️ 现在**先不做**，因为它要动表结构与迁移，而目前只有微信小程序一种入口

- [ ] **B38** **把结果屏那颗播放钮也换成 recording-player**：`pages/challenge` 的 `onPlayAudio` 是同一套逻辑的第三份，但它有两处真实差异 —— ① 结果包里有 `audioRef` 可缓存（不必每次问服务端）；② 它的 loading **一路亮到真的能出声**（先亮 stop 再卡住会被读成"按了停止却没停"）。要做得给组件加"可传入地址、跳过取音"与"loading 到出声"两个能力，再删掉那份实现 —— 做完的标志：全仓库只剩 recording-player 一处 `fetchSubmissionAudio` + `ensureLocalAudio` + `playAudioUrl` 的组合。
- [ ] **C9** **审计里需要产品/运维拍板才动的项**（本轮**故意没做**，逐条附理由）：`/api/auth/session` 零调用但**是当前唯一的部署验证探针**（别删）；`POST /api/user/unfreeze` 界面没有入口（接上还是砍）；`ArticleDetail.challenge`/`.advice` 与 `SubmitResponse.dimensions` 服务端给了但端侧从不读；三张零引用表 `subscriptions`/`likes`/`reviews` 与六个零读列（`memberUntil`/`likeCount`/`prepayId`/`refund*`/`startsAt`）—— **不可逆且 refund 系是未实现的 roadmap 位**；`paths-ignore` 可能跳过与后端 lockfile 相关的改动；`MYSQL_*`/`TOKEN_SECRET` 的 **GitHub Secrets 与本地 .env 两份真相**（本地改对了、CI 会覆盖回去）；CI 那条路**仍然产不出版本**（要查得先 `gh auth login`）。
- [ ] **C10** **本地开发镜像是"残留档案"，不是当前代码的镜像**：`docker-compose` 挂的是源码 + `Dockerfile.development` 用 `tsx` 直跑，而 `apps/server/dist/index.mjs` 是 **9/21 的旧构建产物**（连 `attemptId` 都没有）却没被清理 ⇒ 我按它判断"本地容器跑的是旧代码"，**结论下反了**（本地确实跑新源码）。⇒ 要做的：① `docker-compose` 或 entrypoint 里打印一次"当前生效的提交 / 是否 tsx 直跑"，让判断有据可依；② 把 `apps/server/dist` 加进 `.gitignore` 或让 dev 容器启动时重建一次，别让一个从不被执行的产物误导人（`AGENTS.md` 里那条"判断运行时代码要看行为、不要看产物"也补一句）。
- [ ] **B26** **界面名词改名批次**（只改用户可见字）：金句页标题「朗读竞技场」→「金句」；结果页按钮「看竞技场」→「看金句」；「参与场次」→「朗读金句」（列表页标题 + 用户面板菜单）；「初级场 / 中级场 / 高级场 / 专家场」→「初级 / 中级 / 高级 / 专家难度」；收藏页空态与个人主页对比文案里的「竞技场」→「金句」—— 做完的标志：界面上搜不到「竞技场 / 场次 / 场」，且没有一处混用「金句」与「句子」
- [ ] **B45** **清掉实时波形留下的一整条死链**（B44 把波形从界面上拿掉之后，它的数据源没有任何消费者了）。
  **已经删掉的**（B44 一并做了）：朗读页的画布、`prepareWaveCanvas` / `handleFrame` / `drawSamples` /
  `drawBaseline` / `framesAreSamples`、`WAVE_*` 常量与字段、`speech-session` 的 `onFrame`。
  **还没删的（本条）**：
  · `lib/audio/frame-decode.ts`（133 行，**零引用**）；
  · `lib/audio/recorder.ts` 的帧管道 —— `onFrame` / `acceptFrame` / `m.onFrameRecorded(...)` /
    `frameSizeKb`（`RECORD_SPEC.frames` 也已经零引用）；
  · `RECORD_SPEC.frames` / `frameSizeKb`（`@jushuo/shared`，删之前要连带改那段 mp3-vs-aac 的说明）。
  ⚠️⚠️ **为什么单独一条、不顺手做**：`recorder.ts` **没有测试文件** —— 它是我现在唯一没有测试网的核心模块，
  而录音是整条链路的地基。在同一个已经很长的改动里大切除，出错只会在**真机**上暴露。
  ⇒ **做完的标志**：删干净（`grep` 无残留）+ **真机验一次「按住 → 松手 → 提交」全通**。
  ⚠️ 保留 `docs/research/recorder-output-formats.md`：代码删了，但那份"文件 ≠ 帧、devtools 给 WebM"的
  调查结论**仍然有用**（服务端 `normalizeAudio` 的整个设计就是为它写的）。

- [ ] **B65** **真机验证新的参与流程**〔无 commit —— 只有人能在手机上跑〕
  ⚠️ 为什么单列一条：B60/B63 的代码都能用机器验（构建 / 测试 / typecheck / grep），
  但**它们真正的验收标准在真机上** —— 开发者工具**拿不到麦克风**，
  而录音是这产品的地基（历史上这块的错误**只有真机能暴露**）。
  ⇒ 逐条走一遍，任何一条不对就回来说，不要"看起来没问题"就过：
  ① 首页今日卡点麦 → **全屏面板弹出且立刻在录**（红点 + 计时在动 + **波形真的在跳**）；
  ② 读完**静音自停**（⚠️ 这是最常失效的一条：安卓低增益机型曾经读完不停）；
  ③ 面板关掉 ⇒ 参与区变 `recoded`（`↺ / ▶时长 / ✓`）；
  ④ 点 `✓` ⇒ 能量面板（够：`⚡-N` + 取消/确认；不够：`去补能量`）；
  ⑤ 确认 ⇒ `checking` → 出分 ⇒ `scored`（⚠️ **离开页面再回来，它还得在那儿**）；
  ⑥ 面板两态都对（超越=绿 `更新战绩` / 没超越=橙 `保留战绩`，**两态都要有逐词高亮**）；
  ⑦ 点确认 ⇒ 回 `retry` 且卡片上战绩**立刻**变成新分；
  ⑧ 点词发音（lg 卡）出声 —— ⚠️ 平台侧要先加「微信同声传译」插件，否则会提示插件没生效。

- [ ] **B73** **把仓库既有的"改动史"注释改成"现在的规则"**（候选，等你拍板要不要做）
  ⚠️ 本条**不是因为出错**，是把 2026-10-15 那条新纪律（见 AGENTS.md
  「注释与文档写「现在是什么」，不写「我的改动史」」）**回溯到历史文件**。
  **现状**：`services/` 里还有 7 处第一人称自述（**不是本次会话写的**，是更早的作者留下的）：
  `cookies.ts` × 2 · `participations.ts` × 2 · `goods.ts` · `standard-audio-meta.ts` · `audio-key.test.ts`。
  **判断**：其中几处其实是**陷阱 + 证据**（"不能用 affectedRows 判，实测恒 0"那种）——
  按新纪律那类**要留**，只需把"我第一版…"的框子去掉（留下规则与判据）。
  ⇒ **做完的标志**：那几处读起来是"规则 + 为什么"，读不出"某个人的弯路"；
  ⚠️ 语义一个字都不许改，只改叙述方式。

- [ ] **B85** **清空全部用户的历史数据**（用户 2026-10-15 定：「所有用户的数据都清除，所有环境都清除」）
  ⚠️ **复用现成的** `tools/wipe-history.mjs`（别新写一个 —— 它已经把"哪些是派生字段"想清楚了）。
  ⚠️⚠️ **那个脚本本来是坏的**：`UPDATE users` 里还在重置**已经删掉的三维成长值列** `growth_*`
  ⇒ `Unknown column` ⇒ **整个事务回滚**（最坏的一种失败：**看起来跑了、其实什么都没清**）。已修。
  **清**（本机实测）：`submissions` 69 · `participations` 9 · `likes` 0 · `reviews` 0 ·
  `reward_grants` 13 · `energy_ledger` 96；并把 `users` 上**由提交推出来的**列归零：
  `streak_days / streak_best / last_read_date / cookies / energy / energy_date / invalid_*`。
  **保留**：账号与昵称头像（98 个，不删）· `favorites` · `payments` 支付流水 · `reward_rules` · `articles`。
  状态：**本机 ✅ 已清**（复核全 0）；
  ⚠️ **dev / prod 要用户自己跑**（云库要在控制台临时开外网地址，脚本自己会拦）：
  `node tools/wipe-history.mjs dev --yes` · `node tools/wipe-history.mjs prod --yes`
  ⚠️ 这两条是**不可逆**的，且我（agent）的权限到 commit 为止。

- [ ] **B88** **端侧遇到"这条成绩单在服务端已经没了"要能自愈**（清库时暴露出来）
  **现象**：`participate-flow` 的 `pollOnce` 用一个 `catch {}` 把**404（记录不存在）**与
  "网络抖一下"当成同一件事 ⇒ 它会一直重试到 `POLL_MAX` 然后停下，
  端侧就**永远停在 `checking` / `scored`**，而那个 `submissionId` 在服务端早就不存在了
  （卡片上会一直挂着一个**幽灵成绩单**）。清库（B85）之后必然踩到。
  **判据**：要能分开"**这条没了**"与"**这次没问到**" —— 前者**必须清掉端侧缓存并回到上一态**，
  后者才该接着试。
  ⚠️ 现在 `ApiError` 上**没有 HTTP 状态码**（只有 `code` / `payload`），所以要先把状态带出来，
  或者用"连续 N 次都失败"作为兜底判据（网络抖动会自己好，记录没了不会）。
  做完的标志：手动删掉服务器上那条 submission 之后，端侧刷新能自己回到「可以重录」；
  并有一条守门（404 与网络错误走**不同**分支）。
- [ ] **B57** **把所有按钮统一到 `ui-button`**（用户 2026-10 定：「接下来所有按钮都统一用这个组件」）
  ⚠️ **现状**：`ui-button` 已是唯一实现（四个维度 + 两个对外变量 `--btn-bg`/`--btn-fg`），
  但页面里还散着一批**手抄的按钮**。最典型的是「重试」—— 同一串
  `mt-3 text-center py-[22rpx] rounded-full bg-accent text-white text-28rpx`
  **在 9 个页面各抄了一遍**（tags / participations / challenges / index×2 / arena / browse / challenge / participation）。
  ⚠️ **三类不能迁**（先记下来，别当成漏做）：
  ① `<button open-type="share">` / `open-type="chooseAvatar"` —— 微信平台机制，**必须**是原生 `<button>`
     （`profile-form` 头像 · `profile`/`arena`/`challenge` 分享，共 4 处）；
  ② **蒙层 / 面板 / 卡片整体点击**（`eval-dialog`、`user-sheet`、`arena-card`、`collection` 的 `catchtap="noop"`）——
     那是"可点区域"不是按钮；
  ③ 纯图标入口（`nav-bar` 返回、`tags` 清搜索）—— 尺寸与命中区都不同，要单独判断。
  ⇒ **做完的标志**：① 上面那 9 处重复消失（`grep` 不到那串类名）；② 各页面 `bindtap` → `bind:press` 且行为不变；
  ③ `pnpm --filter @jushuo/miniprogram build` + `test` 绿；④ 真机过一遍受影响页面（空态/错误态的「重试」最容易看出来）。


- [ ] **B60** **前端：`recorder` 全屏录音面板（组件）**（prd §7.2，2026-10 定）
  ⭐ 它是**独立组件** `components/recorder/`：首页与详情页**共用**（同 `btn-record` 的理由）。
  录音管线（`createSpeechSession` / 静音自停 / 帧解码 / **canvas 波形**）**整体从 `pages/reading` 搬进它**。
  ⚠️ canvas 由持有它的节点查询 ⇒ 前提是**画波形的代码一起搬进来**（迁整条管线，不迁节点）。
    迁的是**整条管线**，不是 canvas 节点，所以没有跨组件交接的问题。
  ⚠️ 必须沿用既有硬经验：静音自停两条件（`vad.ts`）+ 30 秒硬上限；开录前**停掉三路声音**；
    **实时波形**（没解码帧只留中线，不摆假波形）；定稿窗口内按钮 disabled；连点不出两段；缓存恢复要标注。
  ⭐ 打开即录；结束两条路（手动 `■` / 读完自动结束）⇒ 关面板、宿主切 `recoded`。
  ⇒ **做完的标志**：真机走通「点麦 → 录 → 自动停 → 关面板 → recoded」。


### B2. 饼干 / 补签 / 提醒（2026-10 定，口径见 prd §7.6–7.8.1）

> ⚠️⚠️ **改了 schema 之后必须重跑迁移**（2026-10 踩过）：
>    开发容器只在**启动时**跑一次迁移（`docker-entrypoint.dev.sh`：迁移 → 种子 → `tsx watch`）。
>    而 `tsx watch` 会**热重载代码** ⇒ 于是出现最迷惑的一种状态：
>    **新代码 + 旧库表** ⇒ 所有用户接口 500（`Unknown column 'cookies' in 'field list'`），
>    而日志里看不出是"没迁移"，只会看到一串 500。
>    ⇒ 加/删列之后跑一次：`docker exec jushuo-api pnpm --filter @jushuo/server db:migrate`
>    （⚠️ 在**容器里**跑，不在宿主机 —— 这是 entrypoint 自己定的规矩：
>     只有一条路径，免得 `localhost:5544` 与 `db:3306` 两份配置打架。
>     也可以直接 `docker compose restart api`，它会重新走一遍迁移。）
>
> **实施顺序**：先删后建。**B46 / B47 / B53 是纯减法，可以立刻做**，而且做完之后
> 后面那些改名的范围会小很多（尤其 B50 —— 解冻卡删掉之前，`unfreeze` 有 216 处）。
> B48 是其余任务的基础（数据模型）；B50 依赖 B47；B51 依赖 B48。

### B3. 看广告补能量（2026-10-07 定；广告位已建）

> 与 B2 同类：又一条**不花钱补能量**的路。调研（接入条件 / 单位经济 / 官方红线原文）见
> [docs/research/rewarded-ad-channel.md](docs/research/rewarded-ad-channel.md)。

### B4. 文档治理 + jobs / jeff 分工（2026-10-18 定）

> **分工（用户 2026-10-18 定）**：产品文档（`prd.md` · `docs/design` · `docs/experiments` · `docs/README.md`）
> 由 **jobs** 管理与验收；工程文档（`AGENTS.md` / `plan.md` / `spec.md`）由 **lead** 写；
> **jeff** 负责工程架构与 coding。流程：老板拍板 → jobs 改 prd → lead 落 plan → jeff 实现 →
> jobs 验收「代码与文档是否一致」。⚠️ 任务只进本文件；文档只回答「是什么 / 为什么」。

- [ ] **B103** **被采纳那份同源（JP4，待拍板）**：同分再挑战时 `adopted`（≥ 前高）与 `bestSubmissionId`
  （同分取先到）可能指向不同份 ⇒ 档案出现「录音/明细是新的、批语还是旧的」。
  方案 A：加 `participations.adopted_submission_id`（迁移 0072）+ 回填；方案 B：改成严格 `>`。
  **做完的标志**：同分再挑战后档案的明细/录音/批语同源；榜单同分顺序不变；`rebuildParticipations` 兼容。

- [ ] **B104** **文档治理收尾（JP6，暂缓）**：删 3 个重定向桩（growth / reward / reading-SPEC）+
  `tools/check-docs.mjs` 的 DOCS 列表移除两条 + `docs/README.md` 表格更新 + AGENTS/plan 引用改 `docs/archive/`。
  ⚠️ **暂缓理由**：桩里没有事实、不会腐烂；删它要同步改 4 处引用，等文档稳定后一次做。

- [ ] **B106** **AGENTS.md / spec.md 事实性重写（lead）**：`deploy.yml` 已不存在、`COPY content` 已删、
  `pages/reading` / `pages/challenge` 已删、`leaderboards/growth` 已删、`unfreeze` 已改名 `makeup`、
  spec 的「竞技场 ⊃ participations」旧结构。**做完的标志**：全仓 grep 不再命中这些过期描述；`pnpm check:docs` 绿。

- [ ] **B118** **端侧口音偏好（`users.accent`）** —— ⚠️ **口径已改**：用户选的本质是**发音角色 = TTS 音色**
  （2026-12-08 定），实现并入 **B138**（`users.voice_id`）；本条只留作历史描述，不再按 `accent` 落地。
  用户自己选练英音还是美音。
  做法：① `users.accent`（`us`/`uk`，默认 `us`）+ 设置页；② `/api/user/me` 下发；
  ③ 详情/卡片/时间戳接口按 `accent` 取那一条（缺了回退另一条）；④ 端侧 store 的
  详情缓存 key 要带 accent（否则切口音后听到旧的）。
  **做完的标志**：设置切到 `uk` 后，列表、朗读页、原声逐词时间轴全部换成英音；
  切回来立刻变美音；评分结果不受影响（评分只吃文本）。

- [ ] **B114** **~~现存 19 句重生成~~ —— 用户 2026-12 定：不做**。老句库保持"通用音"
  （只有 `standard_audio` 一条、无 instruction），由端侧「所选口音 → 另一种 → 通用音」回退兜住
  （prd §8.2）。⚠️ 因此**通用音那条列不许删** —— 删了老句库就整片没声音。

- [ ] **B121** **首页队列的锁定与组织（prd §7.1a）**：从列表点一条回首页时，
  队列按 **articleId 身份**处理 —— 已在 → 只移当前屏；不在 → **插到当前屏之后**（不是头部）；
  队列没加载 → 作为第一屏。**卡片数据跟着一次性投递一起带过去**（列表页已经有了），
  只有音频 / 参与状态 / 人数才异步补；只有"手里只有 id"（冷启动 / 分享）才回源详情。
  **做完的标志**：从收藏点一条 ⇒ 回首页停在那句且**不产生详情请求**；已在队列时不重排。

- [ ] **B122** **标准音播放钮的加载态（prd §7.1b）**：`audio-button` 本来就有 `loading`
  （转圈弧），但页面目前只在 playing/unplay 之间切。做法：在 `ensureLocalAudio` 未完成时
  传 `loading`，就绪后切 `unplay`；失败回 `unplay` 可重试（**不许停在永远转的 spinner**）。
  **做完的标志**：首次进首页 / 弱网时，按钮先转圈再变成喇叭；点转圈中的按钮不会静默无反应。

### C. 上线 / 运维

- [ ] **C1** dev / prod 跑迁移 **0031–0034** —— 内容是「清库 + id 缩到 16 位 + 删冗余列」；跑完靠 `SEED_ON_START` 重灌种子并上传新音频。⚠️ 推 `dev` 会自动触发（AUTO_MIGRATE + SEED_ON_START）
- [ ] **C2** dev 临时开 **MySQL 外网地址** —— 才能从本机灌种子；灌完可关
- [ ] **C3** **prod 的 `jushuo` 库还不存在**（`Unknown database`）—— 先建库再谈迁移
- [ ] **C4** 小程序开发者工具**清一次 Storage 缓存** —— 里面可能还留着旧的 64 位 id
- [ ] **C5** 清理旧对象存储 key（64 位 id 那批）—— 上线后它们成为孤儿
- [ ] **C6** **产品验证实验**：真人录音回答 5 个产品问题 —— ①朗读难度是否真影响拿分难度 ②分数分布→门槛标定 ③重口音识别率 ④竞技场长度与重录意愿 ⑤词级诊断准不准。需要讯飞密钥 + 4–6 位朗读者；方案见 docs/experiments/validation-experiment.md。⚠️ **方案级风险**：若 ①「朗读难度不影响拿分难度」成立，则「按难度分层」在产品里没有依据 —— 难度需要重新定位（可能动摇它的存在本身）
- [ ] **C21** **「dev 部署链路」修好之后要验的那一步**（用户 2026-09-29 报「admin 连 dev，两条句子删不掉」）：⚠️ 根因不在那两句 —— CI 从 `4458c44` 起每次 push 都死在 `pnpm install --frozen-lockfile`（`ERR_PNPM_OUTDATED_LOCKFILE … not up to date with tools/admin/package.json`），dev 云上因此一直停在 `3f67ad6`（CI run 74 / `jupin-090`），**C17 的 `DELETE /api/admin/articles/:id` 从没上去过** ⇒ 管理台连 dev 点删除一律纯文本 `HTTP 404`（同域 `GET/PUT/POST /api/admin/*` 都是 JSON、`DELETE /api/user/favorites/:id` 回 401 JSON ⇒ 不是网关拦 DELETE、也不是令牌问题）。**已做**：本地 commit `61f1442` 只补 lockfile 里 `tools/admin` 的 `@jushuo/shared`，并在 `/tmp` 干净副本按 CI 顺序预验 `install --frozen-lockfile` / `typecheck` / `test` 全绿 —— **只差 push**。**做完的标志**：push `dev` → CI 绿 → 云上 `DELETE /api/admin/articles/<id>` 回 JSON（不再是纯文本 404）→ 删掉 `zzdev653288`（早期非哈希 id 的重复行）与 `855299deffa0c8bd`（同一正文的规范哈希行，= `sha256(text)[:16]`）→ `GET /api/admin/articles?ids=…` 两条都查不到。⚠️ 若 DELETE 回 **409**，是它挂着用户历史（成绩 / 参与 / 收藏）：按规矩改「下架」，并把三个引用数摊开。⚠️ 别用 `node tools/deploy-cloud.mjs dev` 手动发 —— 那个脚本发的是**工作区**，会把别的会话的半成品（当时有 20+ 个未提交文件）一起带上；`push → CI` 才只发已提交的内容。

---

## 已完成

> ⭐ 本节的 `[x]` 由 `pnpm plan:status --write` **从 git 派生**，不要手写、不要手改。
> 天生没有 commit 的完成项写在下一节。

- [x] **B7** 把存量按主题拆成带 `plan <ID>` 的 commit —— 做完的标志：工作区干净、`plan:status` 认得出这批提交

- [x] **B8** plan 改用**统一 checkbox**（`- [ ]` / `- [x]`），`[x]` 由 `pnpm plan:sync` 从 git 派生并归档 —— 做完的标志：plan.md 全是 checkbox、`plan:status` 能报「有 commit 但没勾」、`--write` 幂等

- [x] **B9** 写清**多任务并行**的冲突规则（四个冲突面 + 各自的消法），并加 `pnpm task:*` worktree 工具 —— 做完的标志：AGENTS.md 有这一节、`pnpm task:start/list/remove` 可用

- [x] **B10** AGENTS.md 写清**「人怎么派活」**—— 四种句型、你只需要决定的三件事、每次任务的固定回路 —— 做完的标志：AGENTS.md 有这一节，派活不用再问

- [x] **B11** 难度定级改为**纯 LLM 判定**：废弃「脚本算特征」方案 —— 改掉步骤说明与注释、在 spec.md 记下这条决策 —— 做完的标志：全仓库没有把它当**现行方案**的地方（注释/文档里的「已废弃」说明不算；docs/archive 不动）

- [x] **B12** 难度提示词改为**中国学习者视角**：四档重写 + 加「中国学习者最常错的音」清单 + reason 必须点出具体难点 —— 做完的标志：提示词以中国学习者为基准，prd/spec 记下这条口径

- [x] **B13** 用新口径**重判存量内容**（B12/B14 已完成）—— 只改正文 JSON 的 `pronLevel` / `vocabLevel` / `reason`（`text` 不动 ⇒ **id 不变**），改完刷 `articles` 的派生索引（`pnpm content:regrade --apply`）—— 做完的标志：8 句的两轴与 reason 都是当前提示词判出来的，且 `articles.pron_level` / `vocab_level` 与 JSON 一致

- [x] **B14** 校准难度提示词的**档位分布** —— 实测（B12 之后重判 8 句）：**7 句上移**、5 句挤在「高级」，出现**天花板效应**。根因：清单写成「**出现即加难度**」，而 `the` 的 /ð/、连读几乎每句都有 → 要改成按**密度与叠加**升档，并写明「`the` 的 /ð/ 太普遍，**不单独**构成升档理由」—— 做完的标志：重判后档位至少覆盖 3 档、不挤在单档

- [x] **B16** **难度拆成两维**（词汇难度 + 发音难度）—— 轴已定（2026-09）。要做四件：
  ① 数据上两个档位（`vocabLevel` / `pronLevel`），库里两列（派生索引，供筛选排序）；
  ② `reason` **进正文 JSON 且给用户看**，固定格式：**以「相当于<级别>水平」开头**（级别用考试口径：小学 / 初中 / 高中 / 大学四级 / 六级 / 考研 / 雅思 6.5 / GRE），随后是发音难点，`；` 后是词汇与句式点评。例：
     `相当于大学4级水平，world 的 r 和 l 挨着念、结尾 -ngths 连读很别扭；词都比较常见，只有 sophistication 稍超纲。`
  ③ detail 接口改成**显式挑字段**（现在 `...content` 是"JSON 里有什么就漏什么"，reason 要漏给用户但别的内部字段不能）；
  ④ 顺带把轴无关的符号改名：`DIFFICULTY_LABEL`→`LEVEL_LABEL`、`DIFFICULTY_ORDER`→`LEVEL_ORDER`、`normalizeDifficulty`→`normalizeLevel`、`ArticleDifficulty`→`ArticleLevel`；字段/列 `difficulty`→`pronLevel`/`pron_level`
  —— 做完的标志：正文 JSON 有两个档位 + 一句 reason（格式如上）、库里两列、admin 与 detail 都能看到、8 句实测两轴分布都合理。**B15 并入本条**，词汇轴的锚点用你给的人工样本：
  - **专家**：The assumption that human behavior is governed entirely by rational choice ignores the profound influence of subconscious emotions, which often drive decisions long before logic has had the chance to intervene
  - **高级**：Companies that fail to adapt to the rapidly changing technological landscape risk being left behind by competitors who are quicker to embrace innovation.
  - **中级**：Although the internet has made it easier than ever to access information, finding reliable sources requires a high level of critical thinking
  - **中级**：The only thing we have to fear is fear itself, nameless, unreasoning, unjustified terror which paralyzes needed efforts.
  - **初级**：The best way to predict the future is to invent it.
  - **初级**：Don't count the days, make the days count.

- [x] **B17** admin「新增句子」改成**批量入库**（2026-09 需求）：① 多段输入（空行分隔）→ LLM **拆分 + 纠错** → ② 多选/可编辑候选列表（默认全选）→ ③ 批量生成（**先 LLM 出 N 条 → 再批量 TTS → 最后上传静态资源 + 入库草稿**）→ ④ 入库列表（URL + 勾选）→【发布】批量置为已发布 —— 做完的标志：粘一段多段文本（含 `itand` 这类错）能拆成多条、纠错、勾选、批量入库、批量发布，且**已存在的条目被跳过（不浪费生成成本）**

- [x] **B18** 批量入库的**拆分改成代码按空行**（一段 = 一条，确定性），LLM **只负责纠错 + 四项元数据** —— 用户 2026-09 决定：**接受将来出现超长句**，不要模型自己判切分 —— 做完的标志：段数 = 条数（代码保证），模型只填内容；提示词里删掉「切分规则」

- [x] **B19** 把 `The world is like a mirror…` 换成**纠错版**：纠错后的正文入库并发布；带错的那条（`c3cd0bb15f936445`）下架 —— 用户 2026-09 确认

- [x] **B20** 难度**收回成一个档位**（`difficulty`）+ `reason`，三个判据分另记进 `scores`：**判据是判据，不是字段**（用户 2026-09 三次纠正 —— 先「词汇 / 发音是两维」，再「输出就是一个难度字段和 reason」，最后「每个纬度的评分也记进去」）—— 撤掉 `pronLevel` / `vocabLevel` 两个字段与库列（迁移 0036），提示词改成「按 词汇×5 / 发音×3 / 长度×2 各打 1–5 分 → **代码**加权合成档位」，把 ECDICT 做成 LLM 的 `dict_lookup` 工具，并按用户给的 6 句锚点校准（**FDR 那句必须是中级**），存量 9 条已按新口径重判 —— 做完的标志：正文 JSON 是 `difficulty` + `scores` + `reason`、库里一列且与 JSON 一致（`content-files.test.ts` 会验算档位）、admin 只有一个徽章（三个分可改、档位实时算）、客户端只有一枚徽章 + 一句话

- [x] **B21** 冷启动「重试到预算用尽」时**抛的是原始错误、不是人话**：`requestWithRetries` 里预算预检查 `break`（client.ts:421）之后直接 `throw lastErr`（:481），绕过了下面那段 COLD_START / SCORING 的友好错误。而 `callContainer` 单次上限 15s、启动预算 25s，冷启动时请求正是「挂在半路直到超时」——几乎必然走 `break` 这条出口，于是用户看到的是 `request:fail timeout`，那段友好提示成了**死代码**。**只改这一处出口**：把「预算耗尽」的翻译抽成一个 `exhaustedError()`，循环内最后一次失败与 `break` 之后都走它；不动重试节奏、不动任何接口行为 —— 做完的标志：冷启动挂起导致预算耗尽时，页面拿到的是 `code: 'COLD_START'`（或 `SCORING`）的人话，而不再是原始超时串；`tsc` 通过

- [x] **B22** **部署后标准音全丢、前端所有播放按钮消失**：`seedStandardAudio` 逐行 `storage.put`，**第一次失败即整趟抛出、没有重试、没有逐行隔离**；调用方只 catch 打日志。迁移 0031–0034 清库后 `standard_audio` 全空，接口返回 `audio: null`，前端 `wx:if="{{entry.audio}}"` 于是**一个播放入口都不渲染**（dev 实测 `standardAudioConfigured: 0`、`fileInBucket: false`，而盘上 mp3 与 `/media` 都正常）。**不要**只做「再灌一次」——要让它抗住启动期的瞬时失败 —— 做完的标志：灌音频按行隔离 + 带退避重试，`/health?deep=1` 能报出**真实的上传错误**（现在只有 `fileInBucket: false`，看不出为什么），且失败不再让列留空

- [x] **B23** **dev 冷启动（`min=0`）下客户端首屏几乎必然失败**（用户 2026-09 选择「保持 min=0、改客户端」）：`LAUNCH_BUDGET_MS = 25s` < 云托管缩容后的冷启动（实测 30s 级），而 `callContainer` 单次上限只有 15s —— 启动请求在实例起来之前预算就耗尽。现象是「首次打开/打卡 → 连不上服务器，检查网络后重试」，**再点一次就好**（那时实例已热，0.15s）。这是省钱（`min=0`）与体验的同一个取舍，不是新 bug。① 启动预算提到能覆盖冷启动；② 冷启动失败时给「正在唤醒服务」而不是把平台缩容说成网络故障 —— 做完的标志：冷启动下**不用手动重试**首次启动就能成功（等待约 30 秒），超时文案不再误导成网络问题

- [x] **B27** **朗读页下方「历史挑战」列表**（`docs/design/reading/SPEC.md` 施工计划第 4 步）：接口 `GET /api/user/article-records` 与端侧 `fetchArticleRecords` 早就有了，但朗读页一个字段都没渲染 —— 用户看不到「我在这一句上读过几次、每次多少分」。要做的：`lib/article-history.ts` 把接口响应变成一行（第 N 次 + 时间 + 分数 + 最高），免掉「当前这一次」（口径见 SPEC「历史列表不含当前这一次」），行点进 `pages/challenge` 看那一次的详情；加载中 / 失败可重试 / 空列表三种文案各一条 —— 做完的标志：真机在朗读页（有分的那一次）能看到这句的逐次记录，行点进去是**那一次**的结果屏，且没有当前那一条

- [x] **B28** **朗读页的提交流程改成弹窗**（用户 2026-09 追加，覆盖 `docs/design/reading/SPEC.md` 里 s4–s6 的排版）：点下 s3 的绿 ✓ 的**同一帧**弹出浮层，里面依次是「正在上传录音（真实进度）→ AI 评测中 → 出分 / 失败」；原来的 s4 拆成 `uploading` / `scoring` 两态（"卡在 0%"和"卡在 99%"该说的话不同）。等待期点遮罩无效、不画 ×（能量已锁、云端已算，关掉只会让人以为白花一次）；结果态底部是**确认 + 评测详情**：确认 = 关窗 + 卡片回 s1 + 这一次立刻进下方历史，评测详情 = `navigateTo pages/challenge`（返回还回到结果弹窗）。等待超 10 秒补一句「比平时久，分数还在云端算」（不是超时；真超时仍是 2 分钟 → s6）。落地：`components/eval-dialog` + reading 页状态机改写，`prd.md` §7.3 已对齐 —— 做完的标志：真机上从提交到出分全在浮层里走完，等待期点不动下面的页面，点确认后卡片回 s1 且历史多出这一次

- [x] **B29** **提交评测前的三份检查**（用户 2026-09 追加，`prd.md` §7.3 已对齐）：① **时长**（本地，太短当场说清秒数，不提交不花能量）；② **身份** —— 判据与**导航栏那一格完全相同**（服务端应答过我 = `GET /api/user/me` 能返回），本机连身份都没有（uid=0）就先静默重登、仍不行就一句人话拦住，**不跳加入页**（那一页只是补昵称头像，同样需要身份）；③ **能量** —— 在弹窗里问一次**权威余额**（`/me` 会顺手补足），够就列清「消耗 2 点 / 确认后剩 1 点」等用户按确认，不够就给【去补能量】+ 差多少。落地：`lib/join.ts` 的 `ensureSessionForSubmit()`、朗读页 `onSubmit()` / `onConfirmStart()` / `onConfirmCancel()` / `onConfirmGoEnergy()`，确认层与评测层共用 `components/eval-dialog` —— 做完的标志：真机上三份检查逐一能复现（拔网线提交、录 0.8 秒提交、能量不足提交），且余额不足时**不锁能量、不白传一次**

- [x] **B30** **入口也拦身份**（用户 2026-09 定）：`lib/session.ts` 收成身份检查的唯一实现（`hasIdentity()` / `ensureIdentity()`：本机没有 uid 就静默重登一次）；首页「开始挑战」跳朗读页之前先过它（没有就先确认，仍失败 → 跳加入页，按钮在那几秒显示「确认中…」）；加入页的资料保存前也要一次身份（`profile-form` 的 onSubmit ⓪ 步）—— 否则 uid=0 时 `POST /api/user/profile` 没有 user_id 可挂，**那条 `users` 行根本还没建，成绩没有归属**。做完的标志：全新安装（清 storage）→ 服务端可达时点「开始挑战」能直接读、不可达时落地在加入页且保存按钮给出可行动的提示

- [x] **B31** **统一 auth + 唯一的跳页通道**（用户 2026-09 定：「我其实更希望你通过一个通用的 auth 函数或中间件来处理，而不是叠加一段乱七八糟的函数」）：`lib/auth.ts`（`isAuthed` / `ensureAuthed({needProfile})` / `requireIdentity`）+ `lib/route.ts`（`go`/`replace`/`goPublic`/`goOnce`/`back` + `ROUTES` 路径表）。受保护页（朗读页 / pages/me/*）的守卫只在那一个地方；`lib/session.ts` 与 `ensureSessionForSubmit` 删掉，全仓库不再有裸的 `wx.navigateTo`/`redirectTo`（公开页在 route.ts 里逐条列明）。判据与导航栏那一格相同：**服务端应答过我吗**（与昵称无关）。附 11 条 auth 单测（已有身份零请求 / 没身份登录一次 / 登录失败跳加入页且返回 false / /me 失败跳加入页 / 已在加入页不叠层 / needProfile 补一次 / requireIdentity 不跳页）—— 做完的标志：`grep -rn "wx.navigateTo" apps/miniprogram/src` 只剩 `lib/route.ts` 一处，且全新安装清 storage 后点「开始挑战」在服务端不可达时统一落到加入页

- [x] **B32** **凭据 ≠ 身份：把 openid 收进"凭据层"**（用户 2026-09 定：「不要拿 openid 当成我们库里的 userid，未来可能还有其他方式登录的用户」）：① `lib/token.ts` 写清 `userId` 只是可观测性、**鉴权不认它**；② `middleware/auth.ts` **删掉"按 userId 查"的回退** —— 没有凭据的老 token 一律 401（退回按 userId 查会在行被删、自增 id 被复用后**静默串号**：请求被认成另一个人）；③ 新增 `routes/identity-guard.test.ts` 机器守两条：响应体（`c.json`）里出现 `openid`/`unionid`/`sessionKey` 的键或取值即失败（剥注释后判，签名函数实参放过），除白名单外不许 `db.select().from(users)` 整行取账号（白名单必须带理由且必须仍然存在） —— 做完的标志：`pnpm --filter @jushuo/server test` 里那三条全绿，且全仓库搜「按 userId 查用户」只剩 token 签发处的日志用途

- [x] **B34** **朗读页收尾三件**（对着 `docs/design/reading/` 下那六张设计稿逐条核；用户 2026-09 让「继续完成阅读页的后续工作」）：① **顶行 `▶ 00:23`** —— 详情接口的 `audio` 从 `AudioRef` 升成 `ScheduleAudio`（带 durationMs），服务端与列表接口共用 `scheduleAudioOf`，端侧读不到就不渲染那几个字（不是 00:00）；② **s1 CTA 的麦克风字形** —— 补成 iconfont 第 13 个字形（`tools/iconfont/build.mjs` 的 ICONS + ui-button 的 KNOWN_ICONS），按钮挂 `mdi:microphone`；③ 把 SPEC 施工计划里 2/3/5 三步的真实状态标清（它们随前几轮已落地，别再挂着 ⬜） —— 做完的标志：`pnpm --filter @jushuo/server test` 里 `scheduleAudioOf` 那两条（带 durationMs / 无音频为 null）全绿，且朗读页 s1 那颗按钮左侧真的画出麦克风

- [x] **B35** **界面里不许出现工程备注**（用户 2026-09 报：「你能不能不要在界面上放你的一些工作备注？」）：WXML 注释里那些"写给自己看"的话（「本轮先不做」「⇒ 别看着这块少了一行又加回来」）**有机会被小程序编译器留成文本节点显示在页面上** —— 所以注释只活在源码里、产物里一条不剩。落地：`build.mjs` 新增 `stripWxmlComments()`（拷到 dist 之后删 `dist/**/*.wxml` 的全部注释，`src/` 照旧保留），`src/wxml-comments.test.ts` 盯着产物（dist 不存在时跳过），`AGENTS.md` 的样式/构建一节写明这条契约 —— 做完的标志：`pnpm --filter @jushuo/miniprogram build` 打印「从 N 个产物文件里删掉注释」，且 `grep -c '<!--' dist/pages/reading/reading.wxml` 为 0

- [x] **B36** **朗读挑战页（arena）改版**（用户 2026-09 定的五条）：① 标题「朗读竞技场」→**「朗读挑战」**；② 句子卡左上=播放参考音频、右上=收藏这一句（`arena-card` 加 `showFavorite`/`favorite` 两个属性 + `favorite` 事件；字形只有 outline 一个 ⇒ 已收藏画不透明、未收藏画半透明）；③ 句子卡下方**单独一张「参与概要」卡**：参与人数 / 全场最高分 / **全场最低分**（服务端新给 `lowestScore`，与 `topScore` 同一条 SQL、同口径：一人只算最好那次；没人参与是 null 不是 0）；④ 我的参与概要：挑战 N 回合（`participations.attempts`，只数出过分的）+ 位列第 N，下面接「重新朗读，再次挑战」；⑤ 底部 **`button[open-type=share]`**「邀请好友参与挑战」（普通 view 调不起转发面板；分享路径 = 这一句的挑战页）—— 做完的标志：真机上五项都在，且点右上角的心不会跳进详情页（catchtap 拦住冒泡）

- [x] **B37** **录音播放收成一个共用组件**（用户 2026-09：「你能不能同意采用播放组件？？？？」）：新建 `components/recording-player`（取音 → 落盘 → 播 / 停 / 失败说法全在它里面，只管行为，外观仍交给 `audio-button`）。替换两处手写实现：**朗读页历史行**（B36 里我抄的第二份）与**「我的挑战」列表**（`submission-card` 的 bar 形态，它的 `playing`/`loading` 两个属性与 `play` 事件一并退休）。⇒ 页面**不再需要**「正在播的是第几行」那种下标。⚠️ 剩下 `pages/challenge` 还有一份（结果屏那颗钮要缓存 `audioRef`、且 loading 要一路亮到真出声），本轮**没动**，见 B38。

- [x] **B44** **朗读交互改成「按住说话 + 边读边变色」**（B43 验出流式之后的新形态，替代 B42 里"录完才标色"的形态 A）。
  **交互**：按住 → 开始录 + 识别；**读的过程中每个词随识别进度变色**；松手 → 定稿 + 缺位门禁。
  ⚠️ **三个必须处理的手势细节**：`bindtouchstart` / `bindtouchend` / **`bindtouchcancel`**（手指滑出按钮时**只有 cancel 会来**，漏了它录音停不下来）；最短录音时长（防误触）；松手即 `stopRecognize()`。
  ⭐ **中间结果的两种"没读到"必须分开**（这是本任务的核心算法点）：流式过程中，**已经越过的位置上的缺位才是"漏读"**，而**还没读到的位置是"未读"**。直接用 `missingWordsOf` 会把后半句全报成漏读 —— 那是错的。所以要在对齐结果上再切一刀：**以最后一个匹配上的参考词为界**，界前是漏读（红）、界后是未读（灰）。定稿（`onStop`）时不再有"未读"，剩下的缺位全都是漏读。
  ⚠️ **门禁仍然只对定稿生效** —— 流式过程中的红色只是提示，不能拦（那时候句子本来就没读完）。
  ⭐⭐ **录音必须有两套后端，且能自动降级**（用户 2026-10 定：「模拟器需要做个兜底策略，可以不支持标色，但是要支持按住录音」）：

- [x] **B46** **删掉三个成长值维度（纯减法）**：自我超越 / 坚持不懈 / 人中翘楚全部下线
  —— 口径见 prd §7.6（其中 2/3 与已有数据重复：坚持不懈 = 连战，人中翘楚 = 名次；
  自我超越会**平台期归零**，本来就不能当累计值）。
  **删**：三个指标的纯函数模块（`shared` 的 growth.ts，已随本次改动删除）+ 它的单测、
  `GROWTH_*` / `DILIGENCE_*` / `STANDOUT_*` 常量、
  `users.growth_*` 三列（迁移）、成长榜接口与页面、结果页那三张卡（含失败态的三张 `+0`）、
  主页的三处展示、`docs/design/growth-and-energy.md` 里对应的章节。
  ⚠️ **存量数据不删列之前先确认没人读**（成长榜 / 用户面板 / profile 三处同源）。
  **做完的标志**：全仓 `grep -i growth` 只剩历史迁移与无关词；结果页只显示分数 + 副标题。

- [x] **B47** **删掉解冻卡**（口径见 prd §7.8：改成花能量的「补签」）。
  **删**：`unfreeze_cards` 表（迁移）、`GOODS_KIND.unfreeze` 与相关商品、奖励规则 A
  （`UNFREEZE_EVERY_DAYS = 7` 每连续 7 天发卡）、`services/unfreeze.ts`、连战日历里的「解冻日」、
  `unfreeze_marker_streak` 列。
  ⚠️ **必须处理存量卡**：线上用户手上还有没花的。三选一 —— 折算成能量 / 保留可用一段时间 /
  直接作废并公告。**先定这个再动删除**。
  **做完的标志**：全仓 `grep -i unfreeze` 只剩 B50 要改的那些；存量卡有明确处置。

- [x] **B48** **饼干账本 + 攻克判定（服务端，本批的基础）**。口径见 prd §7.6。
  · **攻克** = `本次得分 > max(85, 我在这句上的历史最好成绩)`；85 复用 `WORD_GREEN_LINE`，**不新增常量**；
  · **下发** = 难度基准（10/20/30/40）× 排名系数（前 10% 100% … 90–100% 10%）；
    ⚠️ **样本 < 10 人时一律 100%**（早鸟优势，是刻意设计，不是缺陷）；
  · ⚠️⚠️ **必须写成纯函数并按 `growth.ts` 那套做**：结果会**落进 submissions 的快照**、
    依赖"提交那一刻的历史"，**事后无法重算** ⇒ 写错一次就是永久数据损坏。
    排名分位必须在**提交那一刻快照**，之后别人成绩变化不改。
  ⚠️ **重复攻克是允许的**（每次刷新个人最好就再算一次），但**同一份提交幂等** ——
  重试不能重复发。
  **做完的标志**：`cookiesOf()` 纯函数 + 边界单测（样本 0 / 1 / 9 / 10 人、平手、85.0 边界、
  刷新 best 与没刷新）；快照落库；重试幂等。

- [x] **B49** **饼干兑换能量 + 流水**：**40 🍪 = 1 点能量**（另有钱的路径：¥1 = 10 点，已有）。
  ⚠️ 币与能量的关系是**资源换资源**（见 prd §7.7），所以兑换只能单向、不能反过来用能量买饼干。
  流水要能回答"什么时候补的、什么时候花的、花在哪"。
  ⚠️ 兑换要**原子**：扣饼干与加能量必须在同一个事务里（能量扣错 = 用户白花）。
  **做完的标志**：能换、流水可查、余额与流水之和自洽；并发下不超扣。

- [x] **B50** **解冻 → 补签**：改名 + 新定价 + 天数上限（依赖 B47）。
  · **改名**：用户可见文案与标识符一起改（日历"解冻日"→"补签日"、接口字段、服务方法）；
  · **定价**：**每天 3 点能量，等差**（1 天 3 / 2 天 6 / 3 天 9）—— 口径见 prd §7.8。
    ⚠️ 是**等差不是成倍**：成倍（3→6→12）会让断 3 天要 14 点，而每天保底只有 3 点 ⇒ 补不起；
  · **当天还要读一句**（逻辑必然）⇒ 合计 `3n + 2`，**缺口 `3n − 1`** 靠饼干或充值；
  · **上限 3 天**：第 4 天不给补（⚠️ 是**天数**上限，不是价格上限）。
  ⚠️ **不要改动"当天还得读一句才接上"** —— 那不是额外要求，是逻辑必然
  （今天不读，今天本身就是新缺口）。所以补签当天共需 5 点，缺口 2 点由 B49/B51 承接。
  **做完的标志**：全仓 `grep -i unfreeze` 归零；断 3 天能补（花 3 点）、断 4 天不能补；
  补签当天能量不够时给的是"吃饼干 / 充值"两条路，不是死胡同。

- [x] **B51** **饼干展示**（依赖 B48）。口径见 prd §7.6 的「边界与例外」。
  · 结果页：**拿到才显示** `+N 🍪`；**没拿到不显示 0**，改显示「再高 X 分就能攻克」
    （`差 = max(85, 个人最好) + 1 − 本次得分`）；**评测失败整块不出现**；
  · 主页与明细：**两个位置** —— 「累计获得」（只增）与「可用」（可花）。
  ⚠️⚠️ 屏幕上**永远不出现"0 🍪"**：那是把"你什么都没得到"说出来；
  "还差 3 分"说的是同一件事，但它是**邀请**，不是判决。
  **做完的标志**：真机上三种状态（攻克 / 没攻克 / 评测失败）的呈现都对；
  花掉饼干时「累计获得」不掉。

- [x] **B52** **连战提醒：站内分级那半（线 B）** —— 口径见 prd §7.8.1。
  · **线 B（补救，打开即见）**：`lib/streak-nudge.ts` 分五级 ——
    今天没读 ⇒ 一行轻提示；断 1 天 ⇒ 一行 +【去补签】；断 2 天 ⇒ 卡片；
    **断 3 天 ⇒ 原生弹窗**（最强打断，只配给真的最后一天）；
    断 ≥4 天 ⇒ 引导重启（⚠️ 不说失败，提 `streakBest`）。
    放在首页**最上面**：断档的价值随时间衰减，第一眼看不到就等于没提醒。
  **做完的标志**：五个分级的呈现都对；`restart` 的文案里不出现"失败"、且含 `streakBest`。
  ⚠️ 已完成（`streak-nudge.test.ts` 14 条，其中三条专门盯"不报失败"与"稀缺必须是真的"）。

- [x] **B53** **清两个死常量**：`FREE_DAILY_CHALLENGES` / `MEMBER_DAILY_CHALLENGES`
  （`constants/index.ts:97,99`）—— **全仓零引用**，
  每天的次数限制早已完全由能量承担（`每天补到 3` + `一次 2 点`）。
  **做完的标志**：两个常量消失，构建与测试照常。

- [x] **B54** **连战提醒：订阅消息那半（线 A）**
  · 模板「打卡提醒」（ID `rak1vQqHyFycH9FG6gQCtw1hChw90q03dML_jHE82G8`）：thing1 固定「金句跟读，每日挑战」，
    number2 = 当前连战天数，thing3 固定「连续打开天数越多，饼干奖励系数越高。」；点击回首页。
  · 客户端：**每天第一次**点成绩确认面板的「确认 / 更新战绩」按钮时请求一次 `wx.requestSubscribeMessage`
    （每天只弹一次；拒绝不影响确认）。不改其它入口。
  · 服务端：`POST /api/cron/reminders`（CRON_SECRET），北京时间 18:00–18:59，按 `user_id % 60` 分时；
    对象 = 账号正常 + 打过卡 + 今天未打卡 + 18 点前已加入；`checkin_reminders` 主键 `(user_id, day)` 保证一人一天一条。
  · ⚠️ 现有容器内 crond 在 minNum=0 缩容期间不会跑：18–19 点若没有任何请求唤醒实例，提醒不会发出；
    要保证准点需要平台级定时触发器或常驻实例（见 docs/research/cloud-hosting-constraints.md §六）。
  · 做完的标志：真机收到订阅消息且同日只一条；`pnpm check` 全绿；commit 带 `plan B54`。

- [x] **B55** **定时触发器打兜底清扫** —— ✅ **服务端已做完**（`routes/cron.ts`），
  剩下的是控制台里配触发器（只有你能做，步骤见 `docs/research/cloud-hosting-constraints.md` 第六节）。
  ⭐ **它才是定时触发器真正要紧的用途**：`sweep.ts` 要修的两个洞都在**"没人来问"**的时候发生，
  而它的触发方式是"有人读数据时跑一次" ⇒ **恰恰在要修的场景里不跑**。
  配上之后：悬空的 `scoring` 行会被判失败退能量、漏发的结算会被补上 —— **不需要有人打开小程序**。
  **做完的标志**：控制台里配好触发器；手动打一次 `POST /api/cron/sweep` 返回 `{failed, resettled}`；
  一整天没人打开小程序后，卡住的行确实被清了。

- [x] **B56** **看激励视频补能量（1 点/次 · 能量页固定入口）** —— 广告位 `adunit-04750c1a391e3d72`（你已创建）。
  · **服务端**：`POST /api/user/ad-energy {requestId}` → 一个事务里先查幂等 → `addEnergy(reason='ad_reward')` → 回新余额与剩余次数；
    ⚠️ 必须走 `services/energy.ts` 的 `addEnergy`（`users.energy` / `energy_ledger` 的所有权守卫盯着）。
  · **客户端**：`pages/me/energy` 一张固定卡片；`wx.createRewardedVideoAd` **单例 / 在 `onLoad` 创建 /
    只在当前页面有效**；`onClose` 里 **`res.isEnded === true` 才发奖**；`requestId` 按一次动作生成（`lib/request-id.ts`）。
  · ⚠️ **不做我们自己的日限**（你 2026-10 定）：数量上限交给微信广告系统（官方原文「每个用户每天可观看激励式视频广告的次数**有限**」，
    数字未公布）。服务端只留一个 **5 秒最小间隔** —— 它不是产品日限，是挡「绕过客户端直接打接口」的脚本。
  · ⚠️ 官方红线（《流量主行为规范》二级违规）：**未完全播放就发奖**、**承诺了不发**、**设计「付费免广告」/自设关闭逻辑**
    ⇒ 因此入口**不按付费身份分流**，文案只写「观看完整视频可得 1 点」。
  **做完的标志**：真机点按钮 → 看完广告 → 能量 +1 且流水多一条「看视频」；中途关掉**不**发；
  快速连点**只**发一次。
  ⚠️ 开发者工具里广告必然 `onError`（1000/1004 一类）—— 本地要能量就用现成的 `DEV_ENERGY_TOPUP`（`.env.local`），
  **不要为广告加一条 mock 发奖通路**（那是一条能在生产误开的白送通道）。

- [x] **B58** **后端：参与记录的结算改成「用户确认时才落」**（prd §7.2/§7.3，2026-10 定）
  ⚠️ **现状**：出分时 `syncParticipation` 就写参与行（取最高）⇒ 分数一出来战绩/榜单立刻变。
  **要改成**：出分只是**临时结果**；**确认**那一刻才把这次 submission 的成绩+分数细节写到 participation 上，
  新分 > 前高则替换、否则不更新。
  ⚠️ **语音文件跟着 participation 走**：全站只留"当前最高分那一份"；**被替代的**与**没超越前值的**
  submission 的**语音删除**，但 **submission 行保留**。
  ⚠️ **清理只在确认那一刻发生**；用户**永不确认** ⇒ 状态永久停在 `scored`、语音**不清理**。
  ⇒ **做完的标志**：① 新增"确认"接口（形状与 `POST /{id}/claim` 的关系要定清，别做两条并行的"确认"）；
  ② 未确认时 participation / 榜单**不变**；③ 确认后按"超越/未超越"分别替换或保留；
  ④ 非认可的 submission 语音被删、行还在；⑤ `/api/docs` 与端侧类型（`Equal<>` 双向比对）同步；
  ⑥ 服务端测试绿。

- [x] **B59** **前端：`sentence_card` 的两种尺寸 + 参与区 5 态**（prd §7.2）
  `lg` = 首页今日挑战 / 详情页（含参与区）· `sm` = 最近更新等列表（**点整卡进详情页参与**）。
  ⭐ **两种尺寸都显示译文**（旧 `list` 的"无译文"作废）；⭐ `lg` 支持**点词播 TTS**（复用 `lib/audio/tts.ts`）。
  5 态：`try` / `retry` / `recoded` / `checking` / `scored`，**状态从服务端恢复**（`recoded` 来自本地）。
  卡内按钮配色：`--btn-bg = 卡片前景色`、`--btn-fg = 卡片背景色`（= 现在 CTA 的写法）。
  ⇒ **做完的标志**：五态在展示页/真机上都能看到；`sm` 点进详情；译文两种尺寸都在；点词出声。

- [x] **B61** **前端：出分面板（两态 + 五维 + 逐词）**（prd §7.2）
  出分 ⇒ 入口**立刻** `scored`；**面板弹出与按钮状态不耦合**（用户还在页面就顺手弹，忽略/不在就点按钮再开）。
  两态：`更新战绩: 前高 → 新分`（绿）/ `保留战绩: 前高`（橙，不显示本次分）；
  下句 `超越前高 {新−前高} 分，🍪 +N` / `本次未能超越`。
  ⭐ **五维照搬 `pages/challenge` 的 `PART_META`**（语调/咬字/发音/流利/完整 + 进度条 + 数值），
  数据是 `SubmitResponse.parts` —— **不另起一套、不拿引擎四维顶替**；⭐ 两态**都要有逐词高亮**。
  ⇒ **做完的标志**：超越/未超越两条路径都能看到，数字与 `pages/challenge` 一致。

- [x] **B62** **前端：`energy-tips` 重做 `eval-dialog`**（prd §7.2）
  `recoded` 的 `✓` → 弹面板；充足 = `本次 AI 检测将消耗能量 N ⚡，剩余 M ⚡` + 大号 `⚡-N` + 取消/确认；
  不足 = 沿用现有文案（`能量不够了`/`本次评测需要 N 点`/`去补能量`）；固定扣 `ENERGY_PER_CHALLENGE`（2）；
  取消 ⇒ 停在 `recoded`；确认 ⇒ 提交并切 `checking`。用词是「**能量**」。
  ⇒ **做完的标志**：够/不够两条路径都在真机上看过。

- [x] **B63** **整体替换 `pages/reading`**（prd §7.2，用户 2026-10 定「这一套搞完直接整体替换 reading 页」）
  用新的 `sentence_card(lg)` + `recorder` + 5 态 + 出分面板 + `energy-tips` 重写朗读/详情页；
  旧的 `s1/s2/s3/s5/s6` 内联态式**作废**。
  ⚠️ 替换时逐条核对 §7.2 的"既有硬经验"清单（停声音/实时波形/定稿 disabled/缓存恢复标注…），**别一起删掉**。
  ⇒ **做完的标志**：`grep` 不到旧的 `s1|s2|s3|s5|s6` 相位；真机走通完整一轮；构建 + 测试绿。

- [x] **B64** **把参与区抽成 `btn-record` 组件**（用户 2026-10 定：「这个按钮在详情页也要共用」）
  ⚠️ 它要在**两处**共用：首页今日挑战的 `lg` 卡（原地参与）· **详情页**（`sm` 卡点进来之后）。
  各写一份的后果是两处的状态/尺寸/文案慢慢长歪，而它们说的是同一件事。
  ⭐ 组件**只报动作**（mic/redo/confirm/panel/play），**不认识录音与面板** —— 流程由宿主编排。
  ⚠️ 配色不写死：由宿主声明 `--btn-bg`/`--btn-fg`（prd §7.2）。
  ⇒ **做完的标志**：`arena-card` 里不再有参与区标记与 `.ac-pill` 样式（只剩一个 `<btn-record>`）；
  构建 + 测试绿。

- [x] **B66** **修：提交失败仍扣能量**（⚠️ 2026-10-15 真机联调时实际踩到）
  **症状**：`POST /api/user/submissions` 每次 500，而**每次都扣 2 点能量** ——
  用户看到"提交失败"，账上却一路在掉。
  **根因**：受理顺序是 ① `holdChallengeEnergy` 锁能量 → ② 落 `submissions` 行；
  ② 有两条失败路径，而**只有一条**被兜住：
  · `affectedRows === 0` ⇒ 有 `releaseChallengeEnergy` ✓
  · **抛异常**（那次是 `unknown column confirmed_at` —— schema 少了列）⇒ 冒到 Hono 的 onError ⇒ 500，
    那笔 `challenge_hold` **永远留在能量账本里** ✗
  **修法**：把落库那句包进 `try/catch`，异常与 `affectedRows=0` **走同一条退能量 + 回 500 的路**。
  **守门**：新增 `routes/submit-energy-guard.test.ts`（静态：try/catch 在不在、catch 里退没退、退能量出口 ≥ 2）
  —— 已注入验证过它会红。
  ⚠️ **同类风险**：其它"先锁资源、再写库"的地方也要照这条查一遍（锁了什么、哪几条路径会漏）。

- [x] **B67** **受理事务化 + 能量计费分界改成「成功调用即计费」**（用户 2026-10-15 定）
  **① 受理 = 一个事务**：`锁能量 + 落 submissions 行` 放进同一个 `db.transaction`。
  落行抛异常 ⇒ **整体回滚**，预扣自动消失（B66 那个补偿式修复升级成事务，补偿留作无害兜底）。
  ⚠️ 事务**只圈受理**，不圈引擎调用 —— 引擎要 10–20 秒，而 `callContainer` 上限 15 秒
  ⇒ 受理必须毫秒级返回（`void runScoring` 那条不 await 的规矩不变）。
  **② 计费分界**：`invalid`（引擎**答了**，判这段音频无效）⇒ **扣**（调用成功即计费）；
  `infra`（**没触达到**引擎：读音频失败 / 网络 / 解析异常）⇒ **退回** + 整行删掉（等于没发生）。
  ⚠️ 为了让这两种在**同一个 catch** 里可区分：给引擎的"判无效"加**类型**
  `EngineRejectedError`（`engines/types.ts`），**不按 reason 文案匹配**
  （按文案匹配改一个字就静默失效，且无测试会发现）。
  ⚠️ 顺带修正两处会误扣的分类：「文章不存在」→ `infra`；引擎抛异常 → `infra`。
  **③ 文案与文档跟着改**：`energy-tips` 那句「评测失败不扣能量」**改掉**
  （现在只承诺"检测没跑成才退"）；`prd.md` §7.3 的失败口径重写。
  **守门**：`scoring-energy-guard.test.ts`（静态：类型分流在不在、只退 infra、charged 有没有记、
  受理在不在同一个事务）—— 已注入验证过它会红。

- [x] **B68** **修：确认能量后直接显示了历史最高分（应该是 loading）**（用户 2026-10-15 报）
  **症状**：点完能量面板的「确认」、检测还在跑的那一刻，参与区**冒出一个分数**，
  而那个分数是**历史最高分**。用户原话：「应该是 loading 状态啊」。
  **根因是两层错叠着**（只要有一层，"一个不属于这一次的分数"就会被显示得像真的）：
  ① `participate-flow.restore()` 把缓存里的 submissionId **写死成 `status: 'scored'`**
     ⇒ 提交后一刻状态机就判成 `scored`；
  ② `displayScoreOf('scored', …)` 在这把分还没到时**退回 `bestScore`** ⇒ 显示出来的正是战绩。
  **修法**：① `scored` / `checking` 的**唯一分界**改成"本会话真的拿到结果了吗"（`scratch.resultOf`）
  ⇒ 只有 submissionId 时一律 `checking`（转圈）；② `scored` 拿不到这把分就返回 `null`，
  **绝不拿战绩顶替**（宁可什么都不显示，也不显示一个错的分）。
  ⚠️ 顺带：进页面补问走 `silent`（**不**自动弹面板，同一把只自动弹一次）——
  否则每次进页面都会弹一次结果面板。
  **守门**：`participate-flow.test.ts`（静态：restore 必须按 resultOf 判、不许写死 scored、
  提交后必须清 resultOf、补问必须 silent）+ `record-state.test.ts` 的回归用例
  —— ⭐ 已注入验证过它会红。

- [x] **B69** **按 Figma `539:871` 校正 `btn-record`（五态逐层对齐）**（用户 2026-10-15）
  ⭐ 先把拉设计稿的路子打通（见 AGENTS.md「设计稿（Figma）已经配好了」那节）——
  ⚠️ 之前反复被问"读一下设计稿"而每次都答"读不到"，其实 `.env.local` 里 `FIGMA_TOKEN` 早就配好了。
  **从稿子改出来的 8 处**：
  ① `retry` 的波形是**画出来的 5 根矩形**（2 宽 · 高 8/16/24/16/8 · gap2），不是图标；
  ② `checking` **保留 ↺**（稿里 opacity 0.2 = 禁用）；
  ③ 字形换成**稿子原名**的 `material-symbols:*`（mic-outline / undo / play-arrow / check /
     progress-activity-sharp / arrow-forward-ios）；
  ④ `try` 文案 14/400（原来 15px 且没给字重）；⑤ `retry` 分数 16/700、`scored` 14/700；
  ⑥ `scored` 的 › 是 `arrow-forward-ios`；⑦ `scored` 左圆 24（其余态 32）；
  ⑧ 尺寸按 **1px = 2rpx**（48 高 / r36 / 波形 4rpx 宽…）。
  ⚠️ **两处稿子自相矛盾，我按可读性判断**（写进代码注释）：↺ 那颗圆稿里是"深色圆 + 深色图标"
  （几乎同色 ⇒ 看不见）⇒ 我按**图标自己的颜色**实现（圆不填充、图标前景色），
  顺带让"次要动作 ↺"与"主要动作 ✓（实心圆）"一眼分得开；分数色稿里是 `#000000`（白底假设）
  ⇒ 一律走 `currentColor`（我们的卡片是主题色底，可能是深色）。
  **顺带补的两处机制**：① 图标生成器支持 **`as` 别名**（`material-symbols:check` 与 `mdi:check`
  撞类名），并把别名写进生成物（`ICON_CLASSES` / `CLASS_SUFFIX`）——
  ⚠️ 不写进去的话 `iconClassOf` 会拼出一个 wxss 里不存在的类名 ⇒ **图标静默不画**；
  ② `btn-record` 的时长入参改成**我那段录音**的时长（稿里 00:33 是"我刚读了多久"，不是标准音）。
  ⇒ **做完的标志**：五态的尺寸/字形/字号与稿子逐条对上；`icons-wxss.test.ts` 绿（别名同序对账）。

- [x] **B70** **`↺` 改用 glass 按钮 + 更正我对稿子的误读**（用户 2026-10-15 定）
  用户一句话点破：「↺ 这个图标用 glass 按钮」。
  ⭐⭐ 于是稿子完全自洽了：那颗圆的 fill 是 `#2b142c`，而 **`--tk-primary-glass` 正是
  `rgba(43,20,44,0.2)`** —— 它不是"深色实心圆"，是 **20% 主色的玻璃底**；图标用 ink（`#2b132c`），
  与 `.ub-glass { color: var(--ub-bg) }` 逐字一致。
  ⚠️ 那颗圆是 **20% 主色的玻璃底**（`--tk-primary-glass`），不是"深色实心圆"。
  ⇒ b67 里那条"按可读性自作主张"的说明已删掉，改成正确的解释。
  **落地**：`↺` = `ui-button variant="glass"`（`size="sm"` 正好 64rpx = 稿里 32px）·
  `✓` = `variant="fill"`（实心 + 反色，主要动作）· checking 时 `↺` 用 `disabled`（稿里 opacity 0.2）。
  **守门**：`icons-wxss.test.ts` 新增「名字→类名」解析链测试 —— 逐条断言名单里每个名字解析出的类
  **在 wxss 里真实存在**（⚠️ 别名没写进生成物时，`iconClassOf` 会拼出不存在的类 ⇒ **图标静默不画**，
  控制台也不报错）—— 已注入验证过它会红（报出 5 个解析不出的名字）。

- [x] **B71** **`↺` 的语义改成「放弃这一把」+ 清之前先确认**（用户 2026-10-15 定）
  用户原话：「↺ 点击后**本质是恢复大 try/retry 状态**，并**清除掉录好的声音**，
  建议清除前可以让用户确认下清除。」
  ⚠️ 不能做成"**点了就开录音面板**" —— 错的，两个理由：
  ① 少一次确认 ⇒ 手一抖刚录好的那段就没了（**不可撤销**）；
  ② 少一个"我不想录了"的落脚点 ⇒ 用户只能退页面。
  **现在**：`↺` ⇒ `wx.showModal` 问一次 ⇒ 确认后清掉**本机**这一份（录音 + 幂等键 + submissionId）
  ⇒ 状态回到 **`try`/`retry`**，**不自动开录音**（要录，用户自己点麦克风）。
  ⚠️ 文案跟着代价走：`recoded` 说"录音会被删掉"；`scored` 说"还没确认、不算进战绩"。
  ⚠️ `checking` **不给退**（稿里那颗 ↺ 正是 0.2 的禁用态）：那一段已经在云里算了。
  ⚠️ 清之前必须 `stopPoll()` —— 否则清完缓存、轮询回来又把它写成 `scored`。
  ⚠️ 服务端那一行**不动**（`scored` 放弃后永远停在未确认、音频不清理），清的只是本机这一份。
  **守门**：`participate-flow.test.ts` 新增两条（必须先确认再清 / 清完不许自动开录音 /
  必须先停轮询 / checking 必须早退）—— 已注入验证过它会红。

- [x] **B72** **修：粗筛提示弹在了「结束录音」上面**（用户 2026-10-15 报）
  用户原话：「好像没读完那个提示为什么加载手工结束录音上面？？之前说了，
  **结束就是结束**，声音太短不符合提交**应该放到 recoded 用户点击确认后提示**！！！」
  **根因**：我在 `onRecorderDone`（录音刚落完）里**顺手多调了一次** `precheck()` ⇒
  那句「好像没读完，建议重读」在录音刚停的那一刻就弹出来，而且盖在"结束录音"那条路上 ——
  看起来像**录音本身出了问题**（其实录音一切正常，只是短）。
  **修法**：从 `onRecorderDone` 里删掉那次调用 ⇒ **全流程只剩一个触发点**：`recoded` 的 `✓`
  （顺序仍必须在 `energy-tips` **之前** —— 粗筛的意义就是省能量）。
  **守门**：`participate-flow.test.ts` 新增一条（`onRecorderDone` 里不许出现 `precheck(`/`showNotice(`；
  `onConfirm` 里必须有 `precheck` 且在 `openEnergy` 之前）—— 已注入验证过它会红。
  文档：prd §7.2「漏读粗筛」把"唯一触发点"写死。

- [x] **B74** **`↺` 确认弹窗的文案定为「抹除录音」**（用户 2026-10-15 定死）
  标题「**抹除录音**」· 正文「**你确认抹除掉刚才录制的这一段语音吗？**」· 按钮「**取消** ｜ **确认**」。
  ⚠️ 原先是"文案跟着代价走"的两套（`recoded` 说录音被删、`scored` 说还没确认不算战绩）——
  用户给了**一套统一文案** ⇒ 按他的来。
  ⚠️ 不存在"漏提示战绩"的问题：**↺ 只在 `recoded` 态**（那时还没提交检测，
  抹除的就是那段录音，没有分数可谈）。
  **守门**：`participate-flow.test.ts` 把这三句**逐字钉住**（产品定死的文案不该被重构顺手改掉）。
  ⇒ **做完的标志**：弹窗与 prd §7.2 逐字一致；测试绿。

- [x] **B75** **`↺` 只在 `recoded` 态 + 修图标入参写成别名**（用户 2026-10-15 定）
  **① `↺` 只在 `recoded`**：用户原话「抹除的肯定是当前的录音啊，又不是抹除提交的分数，
  **recorded 状态下才有这个按钮**，现在还没有提交检测呢」。
  ⇒ 它抹除的对象是"**这一段还没提交的录音**"，所以 `checking` / `scored` 里**不画**它。
  ⚠️ **设计稿在那两态里也画了 ↺**（`checking` 是 0.2 不透明度）—— 那是稿子多画的，**不照抄**（已写进 prd）。
  **② 顺带抓到一个真 bug**：`btn-record` 里 `ui-icon name="ms-play"` 用的是**别名**，
  而 `ui-icon`/`ui-button` 的入参必须是 **iconify 原名**（`material-symbols:play-arrow`）——
  写成别名时 `isIconName()` 判否 ⇒ **图标静默不画，只有一块空白，控制台之外没有报错**。
  **守门**：① `btn-record.test.ts`（静态：↺/✓ 必须挂在 `state === 'recoded'` 上；
  checking = 试听+转圈；scored 的箭头是 `arrow-forward-ios`）；
  ② `icons-wxss.test.ts` 新增**全仓**一条：扫所有 wxml 里的 `ui-icon name=` / `ui-button icon=`，
  断言每个值都是**在名单里的 iconify 名**（带集合前缀）—— 已注入验证过它会红。
  文档：prd §7.2 写清"`↺` 只在 recoded"。

- [x] **B76** **按 Figma `539:860` 修句子卡的排版（6 处）+ 修"逐词空格被吃掉"**（用户 2026-10-15）
  用户给了一张实现截图问「跟我的设计图有哪些区别」，并明确「**不存在颜色问题，布局**」。
  **对出来的 6 处**（稿 `sentence_card`）：
  ① **卡内四块间距**：稿 `VERTICAL gap=16`（⇒32rpx）**均匀** —— 我写的是 `mb-2`/`mt-3`/`mt-4` 各写各的；
  ② **参与区胶囊**：稿 `main=SPACE_BETWEEN`（三组贴两边）—— 我做成了 `center`（三组挤在中间）；
  ③ **句子**：稿 **20px/400**（常规）—— 我 44rpx + **semibold**（重得多，换行都不一样）；
  ④ **译文**：稿 12px —— 我 26rpx；⑤ **头部行文字**：稿 12px —— 我 22rpx；
  ⑥ **圆角**：稿 r=12（24rpx）—— 我 20rpx。（卡片内边距 40rpx 本来就对 ✅）
  **另外修一个真 bug**：逐词渲染**粘成一串**（真机截图 `Everythingshouldbemadeas`）——
  我抄的"让每个词自带一个尾随空格"**不行**：小程序渲染 `<text>` 会把结尾空格吃掉。
  ⇒ 改成仓库里已验证的排法：**词与词之间用 margin**（`pages/challenge` 的逐词就是 `mr-1`）。
  **守门**：`arena-card.test.ts`（逐词必须有 margin 类 / 不许再往词尾拼空格 / 卡内必须有 gap 32rpx /
  句子必须是 40rpx 且**不许加粗** / 译文 24rpx）—— 已注入验证过它会红。

- [x] **B77** **`recoded` 中间那格试听要能放「我自己的录音」**（用户 2026-10-15 定）
  ⚠️ 这条链原来是**断的**：`btn-record` 发 `play` → 卡片转成 `playRecord` 事件，
  但**两个宿主都没绑** ⇒ 点了没反应（而且它还会吞掉点击）。
  **落地**：播放归**流程**（只有它知道该放哪一份），宿主只转发：
  · 未提交（`recoded`）⇒ 播**本机**那一段（就是这份文件本身，不必去服务端转一圈）
  · 已提交（`checking` / `scored`）⇒ 播**服务端存档**那一份（本机那份可能已被清掉/换掉）
  ⚠️ 播之前先 `stopAudio()` —— 它与**标准音**是两路声音，同时响用户根本分不清在放哪一段。
  ⚠️ 播不出来就说一句（本地文件可能被系统清掉），不要静默。
  **守门**：`participate-flow.test.ts` 两条（先停标准音且在 play 之前 / 未提交走本机·已提交走服务端；
  以及那条**跨文件**的链：卡片必须接 `play`、两个宿主必须绑 `playRecord`）
  —— 已注入验证过它会红。

- [x] **B78** **「叮」挪到录音落地回调里**（用户 2026-10-15 定）
  用户原话：「现在录音结束，点击结束会播放音效，对吗？我希望这个音效播放**放到录音完成的回调函数中**，
  要不然会**破坏用户录音**」。
  ⚠️⚠️ 确实会：`requestStop()` 只是**发出"停"的请求**，那一刻**麦克风还在收**
  （要等录音器把文件落完才真的关）⇒ 在那之前响的"叮"会被**原样录进用户这一段**的尾巴
  （真机上一听就是"我读完了，结尾还带一声叮"）。
  ⚠️ 这与仓库既有的那条是同一条道理：**开录前**要"先停所有声音 → 再嘟 → 最后开麦"
  （麦克风开着的时候不放任何声音）。
  ⇒ "叮"移到 `onDone`（录音落地），仍然表达"你按的那一下生效了"，只是晚几百毫秒。
  **守门**：`recorder.test.ts` 新增（"叮"必须在 onDone、不许在 requestStop；
  begin 里必须是 停→嘟→开麦 的顺序；全文件只放两次提示音；录音面板上不许出现"太短/没读完"）
  —— 已注入验证过它会红。

- [x] **B79** **按稿子对 `energy-tips` + `recorder`**（用户 2026-10-15：「继续」）
  ⭐ 先把整份设计稿的节点索引拉全了：`GET /v1/files/<key>?depth=2` ⇒
  `sentence_card 539:860` · `btn-record 539:871` · `recorder 583:1727` ·
  `score-update 588:1791` · `score-nonupdate 588:1814` · `energy-tips 612:2044` · `btn-audio-orgin 604:1964`。
  ⭐ 顺手确认了**三个面板都是 366 宽的弹层**（页面 390×844）⇒ 不是整页。
  ⭐ 配色映射清楚了（稿里就是我们的调色板，只差 Figma 浮点取整）：
  `#2b132c`=`primary #2B142C` · `#20b99a`=`success #21B99B` · `#342335`=`primary.on(dark) #352436`。
  **`energy-tips`**：纵向顺序改成 **文案 → 大号 `⚡-2`（64px/400）→ 两个按钮**；
  面板 366 宽 / r24 / pad 30·18·22；按钮 40 高（`ui-button md`=80rpx 正好）、
  **取消在左（描边）· 确认在右（实心）**、间距 21。
  **`recorder`**：⚠️ 稿是**白底 + 红系**（不是我原来的深色底）——
  纵向 **句子(20px) → 红点+「录音中，请朗读」(12px) → 胶囊[计时 14px 红 ｜ 波形 62×24 ｜ 停止]**；
  胶囊 317×48、**描边红**、r36、pad12、SPACE_BETWEEN、**贴在面板底部**（句子与它之间是空白）。
  **守门**：`recorder.test.ts` 新增两条（白底/胶囊 96rpx·space-between·margin-top auto·红色描边；
  停止钮必须走 ui-button 且定稿窗口 disabled）。
  ⚠️ **三处与稿子的差异，需要用户拍板**（已在本条写明，见 §「待定」）：
  ① 稿里录音红是 `#d30d0d`，我们的 `error` 是 `#FF4C4C` —— 不是一个色（我用的是 error）；
  ② 稿里停止钮 24×24（48rpx），`ui-button` 最小档 `sm`=64rpx ⇒ 我取大一档（真机上 24px 太小）；
  ③ 稿里**没有**「读完会自动结束」那行说明 —— ⚠️ 我按稿删掉是**错的默认**：
  那是**稿子不全**，而这条是用户 2026-10 定的产品规矩（"不告诉他的话，用户会一直等着自己点结束"）。
  **已加回**（放在胶囊下面，弱化一行；定稿窗口换成"正在处理你的录音，请稍等"），
  并加守门 + 写进 prd「不许删」。

- [x] **B80** **按稿子重排出分面板**（用户 2026-10-15：「继续啊」）
  稿：`588:1791`(score-update) / `588:1814`(score-nonupdate)，366×340 白底 r24 弹层。
  ⚠️⚠️ **最大的错**：五个分项在稿里是**五个色块**（57×54 · r8 · pad8 · 上标签 12px / 下分数 14px），
  **不是进度条** —— 我原来做成了"进度条 + 数值"。
  **新结构（照稿的 y 顺序）**：
  ① 头部一行：左 = 波形 5 柱 + `00:23`(12px) ····· 右 = **这一把的分（20px/400 · success 绿）**
  ② 句子（20px/400 · ink · **逐词上色**，点它看完整明细）
  ③ **五个分项色块**（浅橙底 `#fbe5ce`）
  ④ **战绩胶囊**（331×40 · 实心 ink · r36）—— ⭐ 稿里**没有单独的确认按钮** ⇒ 它就是「确认」这一步
  ⑤ 下句（14px · 居中）
  ⚠️ 分数色**两态都是 success 绿**（稿里"保留"那态不是橙色）—— 我原来给保留态上了橙，已改掉。
  ⚠️ 胶囊文案照稿逐字：更新「更新战绩 : {前高} → {新分}」· 保留「保留战绩，{新分} → {前高}」。
  **守门**：`score-panel.test.ts` 六条（必须色块不许进度条 / 分项只写一份 / 分数 20px+success /
  不许再给保留态上橙 / 战绩胶囊必须接确认 / 逐词必须有 margin / 胶囊文案形状）
  —— 已注入验证过它会红。
  ⚠️ 待定：`#fbe5ce`（色块底）我直接用了稿里的值 —— 要不要收进 token（见下）。

- [x] **B81** **修：「更新战绩」失效 —— "算不算战绩"的判据散了两处**（用户 2026-10-15 报）
  用户原话：「跟新战绩失效！！！！」。
  **根因**：B58 定了「**只有确认过的提交才算数**」，但**判据只加在了一处**：
  · `participations.scoredOf()` ✅ 过滤了 `confirmed_at`
  · `leaderboard.getBestExcluding()`（面板上的"前高"）❌ **没过滤**
  ⇒ 出分面板拿一个**没算数的分**当"前高" ⇒ 明明超越了却显示「**保留战绩**」。
  ⭐ 用真机数据复现得很干净：该用户在同一句上有 **22 条未确认**的老分（含 `91.4`、`88.9`、`86.8`），
  而今天确认过的只有 75.3 → 80.6 → 60.0 ⇒ 打 80.6 时面板会说「保留战绩，80.6 → 91.4」，
  可他真实的战绩就是 80.6。
  **同类隐患（一起修了）**：`cookies.highestInSentence()`（🍪 攻克线的"历史最好分"）与
  `cookies.arenaSnapshot()`（"与榜单同一个口径"的分位快照）**也都没过滤** ——
  后者尤其自相矛盾：榜单读 `participations`（只认已确认），而它读 submissions（全认）。
  **修法**：判据收成**一处** —— 新增 `services/record-rule.ts` 的 `countedAsRecord()`，
  四个调用方全走它（`participations` / `leaderboard` / `cookies`×2），
  **谁也不许把那行条件抄进自己的 where**（抄一份的症状是**数字对不上**：不报错、类型不报错）。
  **守门**：`confirm-semantics.test.ts`（已合并原先重复的那条）：四个调用方必须走统一判据 +
  任何文件里都不许再出现内联的 `isNotNull(submissions.confirmedAt)` —— 已注入验证过它会红。

- [x] **B82** **数据结构：`participations` 从"纯派生索引"变成"有状态的竞技档案"**（用户 2026-10-15 定）
  **模型**（prd §7.2 已对齐）：`submissions` = 一次算分的**临时成绩单**（只增不改、行永久保留）；
  `participations` = 我在这一句上的**唯一档案**（对外一切都读它）。两张表**解耦** ——
  成绩单只是"**更新档案的参考依据**"。
  **档案要新增的列**：① 明细（五维，现在是 submission 的）② **被采纳的那份录音**（audio 三元组）
  ③ **薄弱词汇（累计的结构化事实）** ④ **AI 总结文本**（+ `summary_state`）⑤ **`pending_submission_id`**。
  ⭐ **薄弱词汇是结构化事实**（词 / 错音频次 / 最低分 / 出现次数），**由 submissions 聚合而来**（确定性、可重算）；
  ⭐ **AI 总结文本才是 LLM 产物**（见 B83，复用 `services/llm.ts`）—— 两者**分开存**，
  这样"哪些是事实、哪些是模型说的"一眼可分（也才可能只重算事实、不动文本）。
  ⚠️⚠️ **它会开始装"算不出来的状态"** ⇒ `rebuildParticipations` **整表重建这条路作废**，
  必须退化成"**只补缺失行、不动已有状态**"（否则重建一次就把 AI 总结/薄弱词清空）。
  做完的标志：`db:participations` 不再覆盖已有行；schema + migration 落库。
  ⚠️ 迁移是**串行资源**：这条不能与任何别的任务并行。

- [x] **B83** **确认规则改造 + 接口改名 `claim` → `confirm`**（用户 2026-10-15 定）
  **规则**（prd §7.2 的表）：
  · 这次的分 **≥** 档案分 ⇒ **采纳**：**分数 / 明细 / 录音**都换成新的（⚠️ **等于也采纳**）
  · 这次的分 **<** 档案分 ⇒ 分数 / 明细 / 录音**都保留**（只进不退）
  · **两条路都要**：挑战次数 **+1** · **薄弱词汇累计**（`新的 = 老的 + 这份的`，**合并不是覆盖**）· **AI 总结更新**
  · ⭐ **原始语音留不留跟着"是否被采纳"**：采纳 ⇒ 保留；**没采纳 ⇒ 删**（submission 行保留）
  ⭐ **AI 总结（复用 `services/llm.ts`，不新增客户端）**：
  · 输入 = **结构化事实**（上一版总结文本 + 这次的五维/逐词短板/错音频次 + 累计薄弱词汇）
    —— ⚠️ **不把原始提交历史塞给模型**（A18 定：连续性靠聚合后的事实）；
  · 输出 = 新的总结文本（+ 顺带模型认为的薄弱词，作为事实的补充）；
  · ⚠️ **异步 + 失败静默降级**：确认**立刻成功**（分数/次数/薄弱词/录音都定下来了），
    总结走 `summary_state`（`pending` → `ready` / `failed`），失败**不阻塞确认**，下次读取或重试时补；
  · ⚠️ 这与 `llm.ts` 现有的"调用失败返回 null、不拖垮主流程"是同一条纪律，别另起一套。
  **接口**：`POST /api/user/submissions/{id}/claim` → **`/confirm`**
  （"claim"是**领饼干**的意思，而它现在做的事远不止领饼干 —— 名字与语义不符是下一次误解的种子）。
  做完的标志：接口 spec / shared 类型 / 端侧一处改完；两条路径各有测试。

- [x] **B84** **公开与分享收敛到"竞技档案"**（用户 2026-10-15 定）
  「**语音一律公开**，隐藏起来就失去社交的意义了」；「**submission 不支持分享，成绩单的展示页直接干掉**」；
  **唯一分享路径 = 分享我的竞技档案**。
  ✅ **落地**：
  · 去掉「是否公开」这个开关 —— 提交参数 / `submissions.is_public` / `visibility` 路由 /
    端侧 `setSubmissionVisibility` 全删（迁移 0066 同时删掉 `likes` 表与 `submissions.like_count`：
    点赞是"展示单次成绩"那条路上的东西，随展示页一起作废）；
  · **删掉成绩单展示页**（`pages/challenge`，稿 `546:1227`）—— app.json 16 → 15 页；
    "看某一次挑战"改指**这句子的竞技场**（`openArenaPage(articleId)`），出分面板的"看明细"同理；
  · **分享我的战绩**：竞技场页新增一颗 `open-type="share"` 按钮（`data-kind="record"`），
    路径 = `/pages/profile/profile?u=&pid=`（**我的竞技档案**，对方看到的是我在这句上的分数与那条录音）；
    ⚠️ 没有我的记录时**不画**这颗按钮。
  ⚠️ **剩下的**（属于"竞技档案页"本身，见 B87）：把 `weak_points` / `ai_summary` / 明细 / 录音画到
  `pages/profile` 的参与详情上 —— 服务端已经在给这些字段了，界面上还没消费。

- [x] **B86** **清对象存储里的孤儿录音**（用户 2026-10-15：「B86你先清除一下」）
  **为什么**：`wipe-history` **只清库** ⇒ 库清了、盘上那些用户录音还在（没人引用，
  白占存储，而且里面是用户的语音）。
  **判据一条**：**盘上有、但库里没人引用**（引用来源两处：`submissions.audio_key` +
  `participations.audio_key`）。⚠️ **只碰 `audio/` 前缀**（用户录音 = `audio/{句子}/{用户}/{attemptId}.{mp3,pcm}`）——
  标准音在 `content/audio/` 下，卷进来就是**全站标准音被删** ⇒ 脚本里有**硬断言**，不靠"我记得"。
  **工具**：`pnpm recordings:prune [--yes]`（`apps/server/scripts/prune-recordings.ts`，默认只看不改）。
  ✅ **本机已清**：150 个孤儿 / 18.5 MB；复核 `audio/` 剩 0，`content/` 的 90 个标准音**一个没动**。
  ⚠️⚠️ **云端清不了**（不是"没做"，是**做不到**）：云托管对象存储只有
  `/tcb/uploadfile` · `/tcb/batchdownloadfile` · `/tcb/batchdeletefile` **三个接口，没有列举**；
  而孤儿之所以是孤儿，正是"库里已经查不到它们的 key 了"（key 里带客户端生成的 attemptId，猜不出来）
  ⇒ **没有枚举就无解**。脚本遇到 `STORAGE != local` 会**直接说清楚并退出**，不假装清过。
  ⇒ 云端请在**控制台按前缀 `audio/` 删除**（或在开通「开放接口服务」后用 COS 的列举接口）。
  **守门**：`prune-recordings.test.ts`（只删 audio/ 前缀 + 硬断言在 / 默认根与 storage/local.ts 同源 /
  云端必须明说并退出 / `--yes` 必须被认）—— 4 条。

- [x] **B87** **竞技档案页把新数据画出来**（用户 2026-10-15：「直接拉取 participation 来出展示即可」）
  落点是**已有的独立页** `pages/participation?id=<participations.id>`（⚠️ **不是** `pages/profile`：
  主页回答"这个人积累了什么"，档案回答"他在这**一句**上表现如何"——两件事，别借同一个路径）。
  ⭐ **它没有"待确认成绩单"的入口**（用户明确否掉了这一条）：档案就是**拉那条 participation 展示**，
  待确认那件事归卡片/面板（`participated-flow` 的 `scored` 态）管。
  **已画上**（字段服务端早就在给）：那条录音（播放）+ 五维明细（五个色块）+ 累计薄弱词汇（chips，含次数与错法）
  + AI 总结（`pending` / `failed` 分开说，别让空白自己解释）。
  ⚠️ 顺带修掉一个**静默缺陷**：B84 的分享路径当时写成了 `pages/profile?u=&pid=`，
  而那一页**只认 `u`、根本不读 `pid`** ⇒ 分享出去点开只会看到对方主页、看不到那条战绩。
  已改成 `pages/participation?id=`（与榜单点一行同一个落点），并把 AGENTS.md 里那条过时的落点说明改对。

- [x] **B89** **删掉死掉的「上一次录音」本地缓存**（`lib/audio/last-recording.ts`）
  它只有**自己的测试**引用（`last-recording.test.ts`）—— 旧朗读页那套"录完落盘、回来恢复"的设计，
  已被 `lib/participate-cache.ts`（一次参与一份、键带 articleId）取代。
  ⚠️ 它占着一个 storage 键（每句一个槽位）：留着既是死代码，又会在用户存储里堆没人读的数据。
  做完的标志：模块与它的测试一起删；全仓没有悬空引用（`pages-exist.test.ts` 那类守门不管这个，
  靠 `grep -rn` 与 tsc 兜）。

- [x] **B90** **今日推荐更智能**（用户 2026-10-15 挑了 **①②③** —— 原话：「今日推荐肯定是需要在服务端做推荐的，理论上应该为这个用户智能化推荐最适合他的句子」）
  ⚠️ 用户已定**先用 A**（保住"同档同句"这个竞技场前提，见 prd §7.2a）⇒ 个性化只能做在
  **档位判定**与**档内选句**上，**不能**改成"一人一句"（那会让榜单散成一人一张）。
  **用户已挑：①②③（④⑤ 暂不做）**：
  ① ⭐ **用上薄弱词**：档内选句时优先挑"含这一档普遍读不好的音/词"的句子 ——
     数据已经在 `participations.weak_points` 里（B82/B83 刚落地），**现在完全没用**；
  ② ⭐ **档位判定更聪明**：现在只看"最近参与的句子在哪档 + 两句 ≥ 85" ⇒
     加**最近分数趋势**（在涨就该升级）、**连战断档**（久没来 ⇒ 降一档保连战）、
     **从未参与**（按句库难度分布给起步档，而不是默认初级）；
  ③ **防重** —— ⚠️ **核过是已经有的**（未读优先 + 整档都读过时挑"**放得最久**"那句 ⇒
     轮回来的间隔天然≈池子大小），**没有重复实现**；
  ④ **攻克优先**（规则 ③ 的加强版）；
  ⑤ **LLM 参与排序**（可选增强）：把「我的薄弱词 + 最近表现 + 候选句子」交给模型排序 ——
     ⚠️ 有成本/延迟/可解释性问题，建议**先做规则版**再谈它。
  做完的标志：每条各自可单独验收（推荐理由 `levelBasis` 能说清"为什么是这一句"）。

- [x] **B91** **统一弹窗组件 `ui-dialog`**（用户 2026-10-15 定：「统一封装一个弹窗组件」，
  DOM 结构参考 Figma `662:2476`）
  ⚠️ 与 B57 同一族：`ui-button` 统一了按钮，这一条统一**浮层** —— 现状是四份各写各的
  （`energy-tips` 居中放大 · `user-sheet` 贴底上滑 · `participate-flow` 的本地提示卡居中无动画 ·
  `boot-overlay` 整页盖住），尺寸 / 遮罩浓度 / 出入场各抄一遍。
  **对外只有四条属性**：`show`（受控开关，组件自己不关自己）·
  `position`（`center` = **宽度自适应外容器**：两边各留 12px、最多 390px，居中 + **从中心放大**出现 /
  `bottom` = 100vw 贴底、**向上滑出**）·
  `title`（空则不画那一行；**与 head 槽互斥** —— 配了 title 就忽略 head）·
  `closable`（默认 true，**只决定点遮罩能不能关** —— 它就是 prd §7.2 那条「等待期点遮罩无效」）；
  槽位 `head` / `main` / `foot`，间距 = `space.md`；基础样式 `bg-page` · `text-page-on` · `rounded-lg`；
  高度下限 240（稿 1px = 2rpx ⇒ 480rpx）；关闭时抛 `hide`。
  ⚠️ **宽度刻意不折 rpx**（用户 2026-10-15：「居中 dialog 的宽度感觉太宽了」）：rpx 随屏宽整体放大，
  而「不超过 390px」是**上限** —— 折了之后手机上看不出问题，换宽一点的机器就跟着变宽；
  同理**不许有 min-width**（375 宽的屏上 100%-24px 只有 351px，它会把 12px 边距吃成 12rpx）。
  落地：`components/ui-dialog/`（纯逻辑 + 结构/契约守门单测）· `pages/ui-kit` 展示页。
  **做完的标志**：`pnpm --filter @jushuo/miniprogram build` + `test` 绿；ui-kit 上五种形态肉眼过一遍。
  ⚠️ 本次**不迁业务页**（上面那四个浮层都还在原位、行为不变）—— 迁移见 B92。
  ⚠️ 稿子当天读不到（Figma REST 一直 429），面板 padding / 标题字号是**按仓库既有口径取的**，
  等能读稿时按稿核一遍。

- [x] **B92** **把既有浮层迁到 `ui-dialog`**（B91 的下一步，等用户点头再动）
  ⚠️ **一次只迁一个**并真机复验：`energy-tips`（居中 + 两个按钮）·
  `participate-flow` 的本地提示卡 · `user-sheet`（贴底 + **抓手拖拽** —— 那套手势是它独有的，
  要定"搬进组件"还是"留在页面"）· `boot-overlay`（整页盖住，**它不是弹窗**，大概率不迁）。
  **做完的标志**：这几个组件里不再各自出现 `.xx-layer` / `.xx-mask` / `.xx-card` 三件套；
  遮罩浓度、出入场、最小尺寸在全站只剩 `ui-dialog` 一处定义。

- [x] **B93** **AI 锐评**（用户 2026-10-15：「现在每一次提交调用 LLM 生成的信息，我认为要重新定义，它更应该是一句 AI 锐评」）
  口径见 prd §7.2b。**做完的标志**：
  ① `coach.ts` 的产出一句话锐评（40–70 字、温度调高、必须点名具体词/音 + 用上句子语境）；
  ② **不再生成 advice**（讯飞报告已够）—— 字段与迁移一并清掉，别留死列；
  ③ 竞技场页「我的参与」显示**这一句上我最好那把**的锐评；
  ④ 拿不到就整块不渲染（不许影响成绩落库）。
  ⚠️ ⚠️ 改号说明：这条原来被我写成 **B91**，而 **B91/B92 已属「统一弹窗组件 ui-dialog」那条线**
     —— 撞号的后果是 `plan:sync` 把两条任务勾成同一条，所以改成 **B93**。
  ⚠️ 起因：这段文本**当时存了但谁也看不到**（显示它的 `pages/reading` 已删）——
     `submissions.ai_comment` / `ai_advice` 两个字段没有任何读取方。

- [x] **B94** **把 LLM 的默认模型改成 `deepseek-flash`**（用户 2026-10-15：「改成为 deepseek-flash 吧」）
  ⚠️ 起因：查官方文档时发现默认值还写着 `deepseek-chat` —— **已不在模型清单里**；
  `.env.local` 用的 `deepseek-v4-flash` 官方标注**已退役**（请求被 V4.1-Flash 接走、按 Flash 计费）。
  ⚠️ 而这个错**是静默的**：模型名不对 ⇒ 调用被拒 ⇒ 锐评整块不渲染、**不报错**。
  **做完的标志**：① 默认模型 = `deepseek-flash`；② **配置只有一处来源**
  （`services/coach.ts` 的 `llmConfigOf`，两个调用方 scoring / summary 都不许自己拼）；
  ③ `.env.local` 与 `.env.local.example` 同步；④ 守门盯着（含"不许再写回旧名字"）。

- [x] **B96** **讯飞喂帧不再按「实时节奏」**（用户 2026-10-16：「调用讯飞和 LLM 效率非常慢」）
  **现状**：`engines/xfyun.ts` 每 40ms 发 1280 字节（正好 40ms 音频）—— 上传耗时被钉成
  **音频多长就传多久**。本机实测（8.46s 音频）：生产节奏 **9.00s** vs 一次灌完 **1.13s**，
  两者返回的 XML **逐字节相同**（`diff` 0 行；另一条 6.56s 的样本 `total_score` 与长度也一致）。
  ⚠️⚠️ 它还顺带制造了一个**必然失败**：`TIMEOUT_MS` 只有 30 秒，而录音上限是 60 秒
  （`recorder.ts` 的 `duration: 60_000`）⇒ **任何超过约 29.5 秒的录音永远打不出分**：
  超时 → 判 `infra` → **整行删掉** → 端侧轮询拿到 404 却继续问到 `POLL_MAX`（80 × 1.5s = **2 分钟**）
  ⇒ 这正是「要等 1-2 分钟」的形状（见 B88）。
  **做**：① 帧不再按 40ms 发（保留 `aus` 语义：首帧 1 / 中间 2 / 末帧 4）；
  ② 超时改成**闲置超时**（收到任何一帧就重置）—— 30 秒是"多久没动静"，不是"总共能跑多久"。
  **做完的标志**：`apps/server/src/engines/xfyun.test.ts` 钉住帧切分与首/中/末 `aus`；
  本机实测同一份 8.46s 音频的 ISE 段落到 1 秒级，且返回与改前**逐字节相同**。
  ⚠️ 上线前建议拿 20–50 次真实调用做回归（逐字节比 XML，重点看讯飞那 11 类行为异常检测）——
  这是**付费**调用，成本要算进去。

- [x] **B97** **AI 锐评移出打分的关键路径**（同 B96 的一次诊断）
  **现状**：`services/scoring.ts` 先 `await generateCoachFeedback(...)`，**之后**才把状态写成
  `scored` ⇒ 用户多等一次模型调用。本机实测锐评 **1.3–4.4 秒**（`callLlm` 的超时上限是 12 秒），
  而且它的方差正好解释了库里那 5 条记录里「音频之外耗时」在 2.2–7.3 秒之间乱跳。
  对照：`confirm.ts` 的 AI 总结是 `void refreshParticipationSummary(...)`（不 await）—— 正确形状。
  **做**：① 分数先落库并翻 `scored`（`ai_comment` 留空）；② 锐评在同进程里 `void` 生成 →
  二次 `UPDATE` 补 `ai_comment` / `ai_tag`（失败只 warn，绝不影响成绩）；
  ③ 轮询响应加 `aiCommentPending`（只在"刚出分 + 没锐评 + 配了模型"时为真）；
  ④ 端侧拿到 `scored` 后**再多问几轮**（上限 ~12 秒）把锐评补进面板 ——
  ⚠️ 补的那几轮**不许**动面板可见性（否则会把用户正看着的面板关掉）。
  **做完的标志**：本机实测「提交 → 看见分数」不含锐评耗时；锐评在随后的轮询里出现在面板上；
  `pnpm check` 绿（`SubmitResponse` 两端 schema/类型双向比对不许漂移）。

- [x] **B98** **文档整改（jobs）**：按「先说真话 → 消重复 → 归档」三批整改产品文档 ——
  prd §5.2 改「确认才上榜」· §7.2b 锐评收敛两处 · §7.3 整节重写（删 old→new 层叠）·
  §7.7 四来源 + 三档价 · §6 新增「已做过、后整体废除」唯一清单；
  `docs/README.md` 重写为唯一文档索引；6 份设计/实验稿移入 `docs/archive/` + banner + 重定向桩；
  payment 状态改「代码已实现」+ prod 事实；validation 收敛 P1–P4；domain-model 加历史快照 banner。
  **做完的标志**：`pnpm check:docs` 绿；全仓「已实施」不再命中已废机制；prd 内与代码相反的事实陈述为 0。
  ✅ jobs 已改完，待 commit。

- [x] **B99** **AI 锐评收敛到 2 处（JP1）**：删 `pages/arena` 的锐评块（`arena.wxml:102–112`）、
  `arena.ts` 的 `remark` 数据、`remark.test.ts` 改成断言「arena 不再渲染锐评」；保留出分面板 + 竞技档案。
  **做完的标志**：arena grep 不到 `remark` /「AI 锐评」；miniprogram build + test 绿。

- [x] **B100** **难度标签 + 一句「为什么是这句」（JP2）**：服务端 `TodayPick` 加 `why`
  （new / same-level / unread / fallback）+ 纯函数出四种理由文案（`shared`，带单测）；
  `GET /api/articles/today` 响应加 `reason`（匿名也给），同步 `openapi/schemas.ts` + `types/api.ts`（40 项双向比对）；
  客户端 `arena-card` 句子上方加难度 chip、今日卡参与区下方加理由行；index / arena / browse 补 `difficulty`。
  **做完的标志**：首页今日卡有难度 + 理由；列表/详情有难度无理由；typecheck/test/build 绿。

- [x] **B101** **饼干「再高 X 分就能攻克」（JP3）**：`participate-flow` 把 `cookies.passLine` 传进面板；
  `score-panel` 加 `passLine`，`earned === 0` 时用 shared 的 `pointsToConquer` 显示「再高 N 分就能攻克」
  （0.1 粒度向上取整）。**做完的标志**：34.8 / 线 85 → 51；已攻克只显示「+N 🍪」；`cookies` 缺失整块不渲染；单测绿。

- [x] **B102** **海报 tag 上限统一 6（JP5）**：`services/coach.ts` 提示词 + 注释、`participation.wxml` 注释里的
  「≤4」统一到「≤6」（解析上限本来就是 6）。**做完的标志**：三处一致；相关测试绿。

- [x] **B105** **修 CI 红：`/api/users` 孤儿接口**：`api-contract-guard.test.ts` 断言 spec 每条路径都有客户端在用
  （或显式登记为服务端专用），而 `/api/users` 零消费。二选一：① 删路由 + service + schema + types + AGENTS 描述；
  ② 若确实要保留，在测试里显式登记并写清理由。**做完的标志**：`pnpm test` 全绿、CI dev/main 绿。

- [x] **B107** **样式标准定为「原子优先」（用户 2026-10-19：「大部分你都没采用 unocss 的原子 CSS，这个做法很不推荐」）**：
  `docs/research/styling-decision.md` 增加「用法定调」——新写 / 改动的 UI 一律用 UnoCSS 工具类；
  WXSS 只留五类原子类表达不了的例外（`ui-button` 变量机 / `color-mix` 同属性降级 / `:host` /
  safe-area 双声明 / 平台默认皮肤重置）；动画收进 `uno.config.mjs`；组件用工具类必须有
  `styleIsolation: "apply-shared"`；取值换算（1 单位 = 8rpx、`w-*` 是 1:1 rpx）。`AGENTS.md` 样式一节指向它。
  ⚠️ **存量不动**（用户同批决定）：现有组件的手写语义类**不做专门重写**，只规定「改到哪块换哪块」；
  四个仍在讲「刻意不用工具类」的组件注释（`nav-bar` / `user-sheet` / `skeleton` / `boot-overlay`）改成「存量」说明。
  **做完的标志**：两份文档口径一致且指向同一处；`pnpm check:docs` 绿；代码只改注释、无视觉改动。

- [x] **B113** **标准音按句意念（delivery 进内容工作流，prd §8.1）**：原来 fish 只发
  `{ text, reference_id }` —— **一个表达标签都没有**，所以是生硬的裸念。已做：
  ① `articles.delivery`（迁移 0075）+ shared 的七档枚举 `delivery.ts`（`normalizeDelivery` 认不出就是 null）；
  ② LLM 在纠错/定级那一次调用里**按句意**给一档（选项由 shared 枚举生成，不手写第二份）；
  ③ `synthesize(text, { lead })`：标签只加在**发给引擎的那份文本**前面，
     对齐仍按**原句**做（实测：标签不发音、不进 alignment，返回段数 = 原句词数）；
  ④ 缓存键与清单指纹**包含标签** —— 改一档会真的重新合成，不会静默命中旧 mp3；
  ⑤ 管理台：候选列表可改档、详情页可改档 + **单句「重新生成」**（`POST /api/articles/:id/audio`）；
  ⑥ 补音工具（`pnpm docker:audio`）也读档位，修音频不会把情绪抹平。
  **做完的标志**：新生成的内容都带 delivery；改一档后 🔊 重生成，声音真的变；`pnpm check` 绿。

- [x] **B116** **标准音引擎切到 Qwen + `instruction` 表达（prd §8.1）**：`delivery` 七档枚举换成
  **LLM 按句意写的一句指令**（≤100 字符、只写情绪/语速/停顿、**不写口音/语种/人设**）。
  做法：① 在 `tools/pipeline/src/lib/` 下新增 Qwen provider（DashScope WS：`qwen-audio-3.1-tts-flash` +
  `word_timestamp_enabled` + `instruction`）；② `articles.delivery` → `articles.instruction`（迁移）；
  ③ LLM 在纠错/定级那一次调用里一起产出；④ 缓存键/清单指纹含 **instruction + voice**；
  ⑤ 管理台可改、可单句重生成（复用 B113 的 `/audio` 接口）。
  ⚠️ **行内标签 `[excited]` 不许用**：实测它会让 `words[]` 时间戳退化成**等分**（见调研），
  而 `instruction` 的时间戳是真实的。
  **做完的标志**：19 句都有 instruction；`alignToWords` 全过；同一句加/不加 instruction 时长与听感确有差别。

- [x] **B117** **双口音标准音：英音 + 美音各一条（prd §8.2）**：每句生成两条 mp3，
  同一句**共用一条 instruction**，差别只在音色（英/美音色各固定一个）。
  做法：① `standard_audio` 拆成 `standard_audio_us` / `standard_audio_uk`（迁移）+
  对应的 `*_ms`；② `audioKeyOf(id, accent)`；③ 上传/对账/`manifest` 都按口音；
  ④ admin 一次生成两条、任一条失败要如实报（不许只传一条就当成功）。
  **做完的标志**：库内每句两条 key 都能播；只有一条时接口如实标出可用口音（不回退成沉默）。

- [x] **B119** **部署不灌库（2026-12 用户定）**：`SEED_ON_START` 在 `tools/deploy-cloud.mjs` 里
  **显式写 false**（云托管环境变量是持久的，省略等于沿用旧值）；句库只由管理台/后台接口写入。
  本地开发不受影响（本机容器走 entrypoint 的 `pnpm seed`，那是开发动作）。
  **做完的标志**：部署后 `/health` 的 `articleCount` 只反映库里的真实内容（不会因冷启动被灌）；
  AGENTS §4.5 与第 3 条前置清单口径一致。

- [x] **B120** **「我读过的 / 我收藏的」点一条 → 回首页并锁定那一句（2026-12 用户定）**：
  以前是**再压一层竞技场页**（返回落回列表，还要自己滑回首页那一句）。
  做法：`lib/route.ts` 的 `backToHome(articleId)` —— 在页面栈里找首页，
  `navigateBack` 到它（找不到就 `reLaunch`），锁定走 `lib/focus-article` 的**一次性投递**，
  首页 `onShow` 取走后调 `loadLocked(id)`（它本来就有：`?articleId=` 同一个入口）。
  **做完的标志**：两个列表点一条 ⇒ 回到首页且第一屏就是那一句；再切回来不会重复跳。

- [x] **B123** **用户面板去掉「我的挑战 / 连战记录」入口，删掉我的挑战列表页（2026-12 用户定）**：
  `user-sheet` 菜单只留 读过的句子 / 收藏的句子 / 个人主页；`pages/me/challenges` 整页删除
  （app.json、`ROUTES.challenges`、`openChallengesPage` 一并清掉，别留死引用）。
  连战**页**保留（面板上的连战卡仍可点进去），只是菜单入口去掉。
  **做完的标志**：面板只有三项；构建产物里没有 `pages/me/challenges`；`pnpm check` 绿。

- [x] **B124** **用户面板加「学习报告」入口（占位，暂不可点）**：`user-sheet` 菜单末尾加一项，
  `soon: true` → 整行压暗、右侧写「敬请期待」、不画箭头；点了给一句 toast
  （**不许静默无反应**）。真实页面另开任务。
  **做完的标志**：面板出现「学习报告」但灰着；点它只弹提示、不跳页。

- [x] **B125** **接口结构化梳理（进行中）**：把「一次评测 / 一句的战绩 / 音频」收敛成**统一形状 + 单一来源**，清掉这轮暴露出的三套真相（participation record / submissions list / status 各自一套字段名）。目标：①「一次评测」只有一个 schema（`SubmissionView`：score/parts/wordScores/audio{src,durationMs}/status/previousBest/gapToPrev/rank），`POST /api/user/submissions`、`GET /api/user/submissions/{id}`、`GET /api/user/participation/{articleId}/submissions` 全部返回它；②「我的这一句」只有一个接口（`GET /api/user/participation/{articleId}` = best(SubmissionView) + pending(SubmissionView|null) + rank/attempts/weakPoints），pb 与待确认面板都只读它；③ 音频内嵌进 `SubmissionView.audio.src`（服务端解析好），客户端不再自己拼 `/api/challenge/{sid}/audio`；④ 路径与命名统一（article 单数=一条 / articles 复数=集合；参与记录统一在 `/api/user/participation*`）。**做完的标志**：客户端 pb / 面板 / 读过的句子三个页面都不再调用 status 与 audio 两个接口；`api-contract-guard` 与 `Equal<>` 全绿；prd §7.2 与 openapi 同步。⭐ 评估稿（数据模型 / 废弃接口 / 迁移 6 步 / 风险）见 [docs/design/participation-model.md](docs/design/participation-model.md)，**待用户拍板后动代码**。

- [x] **B126** **评分口径 v2：四维直接取引擎 + 三道有效性拦截**（用户 2026-12-04 定）
  ⭐ 四维改成**准确 / 语调 / 流利 / 完整**，全部**直接取讯飞的四个数**
  （`accuracy` / `standard` / `fluency` / `integrity`），权重 **40 / 25 / 25 / 10**；
  「短板」整个取消（它把同一个信号汇总了三次 = 重复计扣，用户指出）；
  封顶（`总分 ≤ 词准确度+12` 与错词递减封顶）一并取消。
  ⭐ **三道拦截**（判「这次算不算朗读」，在打分之前）：`is_rejected` → `VOICE_NOT_DETECTED`；
  `except_info ≠ 0` → `AUDIO_QUALITY_LOW`；完整 < 80% 且读准 < 50% → `CONTENT_MISMATCH`。
  实测：中英混读（完整 57.1 / 读准 25）旧口径给 49 分，这类必须**不出分**。
  ⭐ 诊断改成**规则生成**（不漏读/读错/多读/重复/最差词/音素/停顿/语调/准确，最多 3 条，每条挂证据）。
  ⭐ `failReason` 编码 `[invalid:CODE]`，轮询响应加 `code`，端侧按码给不同提示。
  ⇒ **做完的标志**：新分 = 40/25/25/10 加权；混读样例判 `CONTENT_MISMATCH` 不出分；
     四维标签是「准确/语调/流利/完整」且不再随数据换项；`pnpm check` 全绿。

- [x] **B127** **首页原声只手动恢复 + 双击顶栏回到最新**（用户 2026-12-05 定）
  · 去掉句子浏览里的浮动「回到最新」按钮；**双击顶部状态条 / 顶栏（含标题区）**跳回最近一批新句的起点。
  · 切页 / 浮层 / 切后台 / 滑动过阈值触发的暂停**一律不自动续播** ——
    恢复只有一个入口：**点句子空白处**。
  **旗标**：开浮层再关、去二级页再回、切后台再回，原声都停在暂停处；点空白能接着播；
  双击顶栏能回到最新批次；`pnpm check` 绿。

- [x] **B128** **无限能量包（单日 / 单月 / 全年）+ 能量页改版**（用户 2026-12-06 定）
  · 三档商品 `infinite_energy_1d` / `_1m` / `_1y`（¥1 / ¥20 / ¥180，微信道具 ID 同名），
    下单后把有效期写进 `users.energy_infinite_until`（1 / 30 / 365 天，叠加时从当前截止日续）；
  · 生效期内能量显示 **♾️（截止 YYYY年MM月DD日）**，不再显示百分比；
  · 生效期内提交**不扣能量、不写流水**（服务端锁能量直接放行）；看广告 / 吃饼干入口置灰并说明；
  · 原三档一次性能量包（`energy_10` / `energy_300` / `energy_3000`）**下线**（历史订单不受影响）；
  · 能量页按设计稿重排：余额卡（环 + 帮助）→ 看广告 / 吃饼干 → 购买无限能量包 → 流水。
  **旗标**：`pnpm check` 绿；本机买一档（mock）→ 出现截止日、提交不掉能量且无流水；旧能量包不再出现在购买区。

- [x] **B129** **结果页补齐引擎全量反馈（2026-12-07 用户定）**：
  ① `submissions.engine_raw` 落**整份**引擎返回（讯飞 XML，迁移 0087）—— 引擎按次计费、
     重跑要再花钱，而"它到底给了什么"只有看原文才知道（`syll_accent` 恒为 3 就是这么发现的）；
  ② `WordScore` 加**全量** `sylls[]` / `phones[]`（不只是 `badPhones` 里那几个错音 ——
     只留错音的话，前端画不出"哪个音 ✓、哪个音 ✗"）；
  ③ 结果页：尾部折叠展示原始返回、**点词**展开该词的音节分与音素 gwpp。
  ⇒ **做完的标志**：真机提交一次，结果页能展开看到 XML，点词能看到 `syll_score` / `gwpp`。

- [x] **B130** **饼干发放加入音节因子**（用户 2026-12-07 定）
  公式：`round(得分 × 难度系数 × 音节数)`；新句全额，重读**未超前高一律 0**。
  · 难度系数 A1 0.05 / A2 0.06 / B1 0.07 / B2 0.08 / C1 0.09 / C2 0.10；
  · 音节数由 `shared/syllables.ts` 的**纯算法**从正文算（不读 `words[].syllables` 快照）；
  · 音节数落进 `cookie_meta`（事后能解释"为什么是这个数"）。
  **旗标**：`pnpm check` 绿；90 分 B1 的 14 音节句 = 88 🍪、52 音节句 = 328 🍪。
  ⚠️ **当天即被 B131 取代**（乘数改成单词数）—— 现行口径以 B131 + prd §7.6 为准。

- [x] **B131** **饼干乘数从音节数改成单词数**（用户 2026-12-07：「用音节数还不如单词数量」）
  公式：`round(得分 × 难度系数 × 单词数)`；单词数 = `wordCountOf(正文)`
  （`shared/tokenize.ts`，与朗读逐词对齐**同一套切词**；只数含字母的 token）。
  ⚠️ 取代 B130 的音节数；`syllables.ts` 整文件删除（它只服务过这一条）。
  **旗标**：`pnpm check` 绿；90 分 B1 的 5 词句 = 32 🍪、22 词句 = 139 🍪。

- [x] **B132** **管理台新增的句子没有逐词时间戳 / 响度包络**（用户 2026-12-08：
  「ADMIIN新添加的句子，在播放语音的时候，都缺少声音响度的节奏」）
  · **根因**：`articles.timing` 只由离线脚本写（`docker:timing` / `docker:envelope` / `upload-timings`），
    而管理台的生成流程（批量新增 / 单句重生成）把 mp3 传完就结束了 ⇒ 新句子 `timing` 恒为 NULL：
    端侧逐词高亮退回等分估算、底部渐变光退回「呼吸」（`npBreath`）—— 用户听到的就是"没有响度节奏"；
  · **修**：① 服务端在**收标准音那一刻**从同一份字节算响度包络（音频的唯一入口，谁传都覆盖到）；
    ② `timing` 允许「只有 levels 没有 items」（包络是音频属性，不绑死在 TTS 对齐上）；
    ③ 管理台生成时把对齐数据换成逐词时间戳 POST 到 `/api/admin/articles/:id/timing`；
    ④ 存量回填：`POST /api/admin/articles/:id/envelope`（从对象存储/静态目录重算）+ 脚本；
    ⑤ 端侧详情缓存升版（老条目里 `timing` 是 null，不升版本要等 30 天）。
  **做完的标志**：新加的句子 `GET /api/article/{id}` 的 `audio.timing` 同时有 items 与 levels；
  dev 存量 15 条回填后同样有；`pnpm check` 绿。

- [x] **B134** **新上的句子逐词高亮「跟不上」，老句子能对上**（用户 2026-12-08）
  · 差别只有一处：`articles.timing.items`。老句库 19 条有真实逐词时间戳；
    管理台新增的那批（dev 15 条 + 本地 1 条）**一条都没有** ⇒ 端侧按词数等分 ⇒ 必然漂。
    （B132 修的是"以后生成的会写"，已经传过音频的句子不会自己长出来。）
  · **免费恢复（两条路，都不调引擎）**：新增 `tools/backfill-timings.ts`
    （`pnpm audio:timing --env <env> [--apply]`）：
    ① **缓存键精确命中**（模型 / 音色 / 指令都一致 —— 最硬的证据）；
    ② 键没命中就按**词序列**在两代引擎的缓存索引里找：合成参数后来变过，但音频与对齐是同一条
      —— dev 那 15 条就是这种（键 0 命中、词序列 100% 命中）。
    ② 的判据三条：段数必须等于 `plainWordsOf`、与响度包络相关 ≥0.2、缓存时长与库里时长差 ≤250ms
    （引擎报的时长**不含 mp3 帧填充**，实测稳定差 110–140ms）。
  · ⚠️⚠️ **零长度的词不能丢**：引擎偶发给 `start == end`（实测 fish 的 `are 2.000→2.000`），
    旧过滤把它丢掉 ⇒ 条数 ≠ 词数 ⇒ 客户端**整句**退回等分估算（照样"跟不上"，且无报错）。
    现在 `normalizeTiming` 只丢"倒过来"的坏条目，路由那条重复过滤也删了。
  · ⚠️ 顺手撤掉了「查包络时提前一格」那次尝试：它的前提（呈现链路慢）不成立 ——
    老句子本来就能对上，慢的是缺 items 的逐词高亮。
  **做完的标志**：dev 34 句的 `items` 条数**全部等于词数**（含 15 条新句 + 2 条老句的 13/20 条旧账）；
    本地那句 17 词、最后一段 6850ms < 时长 6960ms。

- [x] **B135** **文章数据结构：多语言骨架 + 音频资产 + 建议/分类收敛 —— 设计稿已对齐**
  （用户 2026-12-08：「先设计一份数据结构，我们对齐后再动工」「其它小语种只是定结构」
  「分类可以几十个，以职场共鸣为准」「直接用 TTS 的音色信息」）
  · 设计稿 v3：[docs/design/article-data-model.md](docs/design/article-data-model.md)（§11 决策记录 + §7 分类清单）
  · 结构：`articles.lang` + `LanguageProfile`；`article_audio(article_id, voice_id, key, duration_ms, timing)`
    让 **timing 跟音频文件走**（接口仍是单个 `audio`）；标点是 `words` 里 `kind='punct'` 的特殊 token
    （带 `alignIndex`，基础朗读单元/评分锚点不变）；`tips` 合并 grammar+advice；`category` 固定枚举；
    难度删判据分、LLM 直定 A1–C2；删死列 `articles.content`。
  · 最终拆分（v4 减法版）：**B136 内容字段一次改完（lang/audios/难度/tips/删列）/
    B137 词与标点 token 化 + 快照迁移 / B138 音色偏好 / B139 内容侧 tags 受控词表**。
  · ⚠️ 不实现任何非英语内容/评测/TTS（评测是真正门槛）。
  **做完的标志**：设计稿对齐（✅ 2026-12-08）→ 由 B136–B139 分别交付。

- [x] **B136** **A：内容字段一次改完（加 lang/audios，删 5 列 + 死列 + scores + advice）**
  （设计稿 v4 §1/§3/§6/§9；用户选「少一次部署」= 原 P0 卫生 + P2 难度 + 音频收列 合并）
  · 加 `articles.lang`（默认 `en`，入库后不可改）+ `audios`（JSON 列，`[{voice,key,durationMs,timing}]`），
    从 `standard_audio_us/uk`、`standard_audio_ms_us/uk`、`timing` 回填后**删这 5 列**；
  · 删死列 `articles.content`；删 `articles.scores` 与 `difficultyFromScores`；
  · `difficulty` 改**标签**（`0..5` → `A1..C2`），提示词加四条判断思路；管理台改单选、端侧渲染 + `?difficulty=` 改标签；
  · `advice` → `tips`（`[{kind:'reading',text}]`，老数据转一条）；`VOICES` 常量目录（`Betty_v3.1` / `Eric_v3.1`）；
  · 三条管理接口 `accent` → `voice`（保留一版别名）；包络/时间戳写进 `audios` 对应条目。
  **做完的标志**：`audio` 接口形状不变、timing 与回填前逐字段一致；全库难度都是合法标签；
  `pnpm check` 绿；删列的迁移有备份/回滚说明。

- [x] **B139** **内容侧：共鸣标签词表（12 个，不动 schema / 接口）**
  （用户 2026-12-08 定：从「让人产生共鸣」出发，不是学科分类）
  · 词表唯一真相 `packages/shared/src/tags.ts`：燃/通透/成长/时间/爱/认知/治愈/智慧/自由/幽默/扎心/孤独；
  · 提示词由词表生成（本期只选 **1 个主标签**，增量再补）；一个都不符合 ⇒ `reject`，不生成、不入库；
  · 管理台候选用下拉（主标签），拒收条目不可勾选、不可生成；
  · 存量**只做增量**：旧标签保留、后面追加一个新标签；12 个里没匹配就不补（`tools/reclassify-tags.ts`）；
  **做完的标志**：新内容 tags 100% 落在词表内；拒收有明确原因；存量已增量追加（拒收的保留旧标签）。

- [x] **B143** **录音面板：按音节显示句子（每个音节底部一条 1px 横线）**
  （用户 2026-12-08：`absolutely`，每个音节底部一条 1px 横线，线宽 = 音节宽度 90%、居中；
  ⚠️ 试过首字母 accent（识别差）、大小圆点（散）、首字母黑+其余 60%（连字干扰）—— 终版用下划线）
  · 用 `ArticleWordItem.syllables`（拼写分块，拼回去必须等于原词）；缺失/对不上 ⇒ 整词一块；
  · 只改**录音中**的句子显示：首页整屏 recording 态（`player.wxml` 的词块）+
    竞技场录音面板（`recorder.wxml`，其 chrome=true 的那条路）；
  · 音节切分是纯函数（`lib/syllable-view.ts`）+ 单测；不改 `text`、不参与评分；
  · ⚠️ 横线用绝对定位画，不占布局 —— **词块高度必须与不加线时完全一致**。
  **做完的标志**：录音态每个音节底部 1px 横线（宽 90%、居中）（`absolutely` / `are`）；
  `pnpm --filter @jushuo/miniprogram build` 绿。

- [x] **B144** **录音态：连读弧线（1px）浮在词间空隙里**
  （用户 2026-12-08：`you are` 两个词块中间的空格位置浮动显示）
  · 数据：`ArticleDetail.links`（长度 = words−1，空串 = 不连）→ `PlayItemInfo.links` → Slide；
  · 只在 **recording** 态、`links[index]` 非空时显示；绝对定位居中在两词空隙，**不占布局**；
  · 不改词块高度 / 换行；竞技场录音面板（recorder）本轮不做。
  · 弧线宽 **0.3em**、高 **0.15em**、1px 描边；**中线对齐下划线**（盒子底边上移半个高度）。
  **做完的标志**：连读处出现 1px 弧线、不连处没有；`pnpm --filter @jushuo/miniprogram build` 绿。

- [x] **B145** **首页分类面板改版（3 列 emoji 网格 + 其它入口）**
  · 分类固定 12 个（`/api/tags` 带 emoji），3 列卡片、不显示 count；
  · 顶部「搜索短句」输入框（搜索接口未上线，明确提示）；
  · 其它入口：用户排行榜 / 常见问题 / 关于句拼（前两者先给明确提示，不跳死页）；
  · 「全部」重置只在已选分类时出现在标题右侧。
  **做完的标志**：分类面板与设计稿一致；build / 测试绿。

- [x] **B146** **分享最佳战绩：分享卡面板 + 小程序码回流弹层**
  （用户 2026-12-09「上硬活」，参考设计图 1 / 2）
  · **入口**：pb 态底部右侧分享按钮（原占位）⇒ 页面弹出「分享战绩」面板；
  · **分享卡**：canvas 2d 生成 —— 头像 / 昵称 / 分数 + 声波图标 / 原文（逐词上色）/
    译文 / 底部文案 / 小程序码；背景 = 这一句 theme 背景色 → 白色渐变，文字 = theme 前景色；
  · **三种分享**：保存卡片 `wx.saveImageToPhotosAlbum`；朋友圈 / 转发好友统一走
    `wx.showShareImageMenu` —— 分享的是**生成的图片**，不是页面（基础库 3.8.2+ 的菜单含朋友圈）；
  · **小程序码**：服务端 `wxacode.get` 生成，path 固定为
    `pages/index/index?participation=<参与 id>&autoplay=false`（公开接口、按参与 id 缓存）；
    端侧把 base64 写临时文件后画进 canvas；
  · **扫码回流**：首页照常加载推荐播放列表（`autoplay=false` ⇒ 列表加载后不自动播），
    再弹「TA 的战绩」居中浮层（头像 / 昵称 / 分数 / 逐词原文 / 译文 / 四维条）；
    取消 ⇒ 关浮层、播放底部 player 当前推荐句；加入挑战 ⇒ 关浮层、`locate(articleId)` 重新加载该句；
  · **公开参与详情**补 `userId` + 被采纳录音 / 逐词分 / 四维（回流弹层要昵称头像、逐词上色、试听）；
  · ⚠️ **不做「开放语音」开关**：录音一律公开（prd §7.11 既定口径）。
  **做完的标志**：pb 分享面板出图（含小程序码）；三种分享方式可用；
  `?participation=<id>&autoplay=false` 冷启动不自动播、弹层两按钮行为符合；`pnpm check` 绿。
  ⚠️ **已被 B147 推翻**：分享改为直接调 `wx.showShareImageMenu`（无自绘面板）；语音默认不公开。

- [x] **B150** **总分口径：发音 0.6 + 流利 0.2 + 词汇 0.1 + 完整 0.1**
  （用户 2026-12-10 定：词汇 = 所有单词分数之和 / 单词数；总分原始值保留 5 位，展示 1 位）
  · `scoreSentence` 改为四维加权，新增 `vocabulary`；不再把 `standard` 当韵律计入总分；
  · `submissions.score` / `participations.best_score` / `worst_score` 改为 `decimal(8,5)`；
  · 结果页四项改为 发音 / 流利 / 词汇 / 完整；排行榜按 5 位原始分排序；
  · 迁移 `0090_same_silver_sable.sql`；测试覆盖 60/20/10/10 与 5 位精度。
  **做完的标志**：总分 = 0.6×发音 + 0.2×流利 + 0.1×词汇 + 0.1×完整；库里存 5 位、界面显示 1 位；
  构建 / 类型检查 / 测试 / 文档检查绿。

- [x] **B152** **最终总分：60/20/20 × 完整度**
  （用户 2026-12-10 定：不再归一化词均；完整度用覆盖率做乘数）
  · `SCORE_WEIGHTS`：发音 0.6 / 流利 0.2 / 词汇 0.2；完整度不再占权重；
  · `complete = 读到的词数 / 参考词数`（有道需传 referenceWordCount；讯飞按 dp != omission）；
  · 总分 = (0.6×发音 + 0.2×流利 + 0.2×词均) × 完整度；原始 5 位、展示 1 位；
  · 词均直接用原始词分，不做标准音归一化；F0/Prosody 不进总分。
  **做完的标志**：标准音 99.5（不是 100，接受）；少读词按比例打折；构建/测试/文档绿。

- [x] **B153** **切到有道引擎（iseapi）**
  （用户 2026-12-10 定：ENGINE=youdao；有道负责 pronunciation/fluency/integrity/词素报告）
  · 新增 `engines/youdao.ts`：iseapi v2 签名、WAV 包装、JSON → ScoreResult；
  · `parseYoudaoResponse` 映射词/音素/时间戳；`standard=0`（有道没有，不参与新公式）；
  · `engines/index.ts` 支持 youdao；`env.ts` 校验 YDS_APP_KEY/SECRET；
  · `deploy-cloud.mjs` 透传 YDS 凭据并区分 xfyun/youdao 日志；
  · 本地 `.env.local` / `.env.dev` 已切 `ENGINE=youdao`（不提交）。
  **做完的标志**：标准音有道 99.5、用户录音可出分；单测/类型检查/构建绿；dev 部署时 `ENGINE=youdao`。

- [x] **B155** **首页浏览台：封面全屏背景 + 统一主题**
  · 封面 `aspectFill` 撑满全屏、横向居中；出现/消失 opacity 0↔100（0.5s）；
  · 背景色覆盖：上下 100% / 中间 80%（全局 page 色），文字统一 `page-on`；
  · 去掉句子个性化 theme（首页 / 句子详情 / 播放器 dock 不再跟 theme 变）。
  **做完的标志**：首页浏览台背景是封面 + 渐变，不再是每句主题色；暗色下文字仍可读。

- [x] **B156** **管理台封面：随机兜底 + URL/上传手工替换（16:9 裁剪）**
  · 自动选图搜不到目标时，最后退回随机图，不生成空封面；
  · 详情页封面支持粘贴图片 URL（同源代理拉取）或上传本地图片；
  · 两种手工方式都居中裁成 1280×720 / 640×360 JPEG 再入库。
  **做完的标志**：管理台可 URL/上传换封面；新句无目标图时仍有随机封面。

- [x] **B157** **标准音改走 Qwen HTTP 接口 + `instruction` 表达（2026-12-11 用户定）**
  用户听感：「标签版没情感，instruction 版还行」。实测同一句 / `Donna_v3.1` / `seed=42`：
  `[empathetic]` 在 **HTTP** 上 F0 167→186 Hz、时长 +0.9s（真生效），在 **WS** 上 172→171（无效）；
  HTTP 上标签会把逐词时间戳降级成等分（每词 374ms 一刀切），而 `instruction` 同时给情感（F0→193）
  与真实时间戳。⇒ ① 传输从 WS 换成 HTTP SSE（`/api/v1/services/audio/tts/SpeechSynthesizer`）；
  ② 正文禁行内标签（`[]` / `【】`，`【共情】` 会被念出来）；③ 默认美音 `Donna_v3.1`；
  ④ 加**等分守卫**（实测引擎对 `Don't` / `Can't` / `Won't` 开头的句子会退化成等分，坏数据不许入库）；
  ⑤ 缓存键带传输层版本（旧 WS 缓存不复用）。
  **做完的标志**：5 句抽样里 4 句 `alignToWords` 全过且时间戳有差异，第 5 句（`Don't…`）由等分守卫**如实报错**；`pnpm check` 绿。
  ⚠️ 全量重生成 22 句另开任务（要管理台 / 对象存储，且老句库的 `instruction` 是空的，得先补）。

- [x] **B158** **Qwen 等分时自动强制对齐（ADMIN 管线）**
  Qwen 对部分文本（缩写 / 生僻词 / 短句）把 `words[]` 退化成等分；不能写坏 timing。
  ⇒ ① Qwen 增加 `allowEqualTiming`，等分时先拿音频不抛错；② `audio-assets` 检测等分后调
  `tools/pipeline/src/lib/forced-align.py`（ctc-forced-aligner + ONNX）做 CTC 强制对齐；
  ③ 对齐失败/未配置**抛错**，不静默降级；④ ADMIN 新句与「重新生成标准音」自动走同一条；
  ⑤ dev 全库按 Donna + 共情 instruction 重建，含 3 句原本等分的。
  **做完的标志**：ADMIN 生成遇到等分自动补对齐；dev 39 句 Donna/Eric 都有真实 timing。

- [x] **B159** **出分/确认与「最佳战绩」改版（pb 态 → confirm 态 + 独立最佳战绩页）**
  （用户 2026-12-11 定；设计稿 `1. pages/index/confirm` 1255:7728 / `2.pages/personal-best/index` 1461:3176）
  · player 去掉 `personalBest`，改成 **confirm 覆盖态**：顶部这一把录音 / 逐词上色 /
    分数卡（总分 + 发音·流利·词汇·完整 四个环 + 右侧展开）/ 👍 点评行 /
    底部「✓ 前高 ← 本次」对比行 + 大按钮 + 「确认战绩后，系统下发饼干奖励」；
  · **删 `pages/check-result`**（confirm 就是结果页，只是展示对齐新稿）；逐词明细仍用首页 bottom-sheet；
  · confirm **刻意不提供退出**（只能确认；异常路径 = 用户直接关小程序）；
    未确认再次进入句子页 ⇒ 底部「待确认战绩」胶囊 → 点开原地回 confirm；
  · 新增二级页 `pages/personal-best/index`：大分数 + 被采纳录音 / 逐词 / 「累计挑战 N 次，
    最高得分从第 X 次挑战中产生」/ 逐次成绩卡（分数 + 四个环，展开看这一把的提交信息）/
    「分享最佳战绩」/ 「位列第 R，共 M 人参与」；
  · 已参与句子左胶囊 ⇒ 跳该页；分享战绩从 player 移到该页（交互不变，§7.11a）；
  · 接口：恢复 `GET /api/user/participation/{articleId}/submissions`（**只回 scored**；每项补 `parts`）；
  · 确认成功 ⇒ 回 browsing + 跳最佳战绩页 + `+N🍪` toast；饼干规则不动（未破前高是否发少量饼干待定）；
  **做完的标志**：`pnpm check` 绿；browsing→…→confirm→最佳战绩→返回 走通；未确认重进有「待确认战绩」胶囊。

- [x] **B160** **flow-modal：每步 theme + 唯一 canvas 场景（绘制 / 音效 / 时长一段代码）**
  （用户 2026-12-13：改造 flow-modal 支持 step 传 theme → 火焰先小后大两层 →
  「整体统一为 canvas，不用支持普通图片」→「音效和动画直接传递到一个 canvas 属性，一段代码」）
  · 一步收成 `{ key, title, content, theme: { bg, fg, image }, confirm: { text }, scene }`
    （只有 `title` / `scene` 必填；不传 theme = 默认页面配色）；
  · ⭐ 图区只有 **canvas**：`canvas-stage` 组件按 `scene` 从 `canvas-stage/scenes.ts` 取
    `{ durationMs, sounds, draw }` —— 绘制、卡点音效、确认按钮等待都在这一段代码里；
    步骤不再有 picture / sound / animation 字段。⚠️ 函数过不了 WXML 数据层，所以外面传场景名，
    场景代码放模块里（不是直接传函数）；
  · 场景：`flame`（fire.svg 两层路径逐帧采样 + 摆动场；0ms 内芯、300ms 外层爆开、1060ms 落定；
    match.wav）· `cookie`（程序化饼干 + 碎屑；780ms；220ms 的**饼干落桌**闷响 cookie-land.wav）；
  · ⭐ 直接接进业务管线：首页 `showConfirmFlow` 的 steps（scene: flame / cookie）→ flow-modal →
    canvas-stage → scenes.ts；页面只写 steps，不挂任何动画组件；
  · 页面主题（用户 2026-12-13）：连战 `#4177C9` / 白字，饼干 `#FFF189` / 黑字，饼干标题「饼干+N」；
  · ⭐ **去掉背景光晕 + 白闪**（用户 2026-12-13）：不再有铺满画布的环境光，也没有整屏白闪；
    只保留冲击波 / 火星 / 碎屑；画布仍是 100vw，给冲击波/火星留边；
  · 颜色去掉渐变（用户 2026-12-13：「直接用 svg 的单色」）：火焰 #FF8F1F / #FFB636 / #FFD469，
    饼干本体 #D19B61、巧克力豆 #4F3D30 / #332A23，全部平涂；
  · 主体尺寸（用户 2026-12-13：「都占据画布 60% 左右」→「图案太小了，加大 1 倍」）：火焰 24 单位
    映射 1.26（可见高度 ≈ 120%），饼干直径 = 图区 120%；两者都以图区中心为锚点，
    画布是 100vw，溢出 320rpx 图区的部分不会被裁；
  · ⭐ 切步两段动画（用户 2026-12-13）：同一个 canvas 上先播旧场景的退场
    （`SCENE_EXIT_MS = 240ms`，整体淡出 + 缩到 82%），到点才换 scene、新场景从 t=0 进场；
    退场期间确认按钮不吃点击；新场景的 durationMs 从换步后开始算。
    舞台负责 clearRect 与 fade 参数，场景绘制函数只管画（不再自己清屏）；
  · ⚠️ 关闭弹层时 canvas 用 `wx:if="{{show}}"` **立即摘掉**：原生 canvas 不跟着面板的
    translate/opacity 走，常驻会留下「幽灵画布」；打开时重新挂载、init 重查节点；
  · 主题过渡：底色 / 字色 420ms transition，背景图用两层 `<image>` 交叉淡入淡出；
  · 确认按钮 `opacity-0 → 100` 淡入，淡入前 pointer-events-none；按钮用主题反色；
  · ⚠️ 原生 canvas 的坑：必须 `type="2d"`、**不加 virtualHost**（节点查询会拿不到）、
    `wx.nextTick` + 退避重试、失败/异常在画布里显示错误、`run=false` 停 rAF；100vw 光场 dpr 封顶 2；
  · `pages/ui-kit`：静态预览（区分 canvas 本身 vs 弹层）+ 两步 / 火焰 / 饼干三种演示；
  · 删掉 CSS 版 `flame-ignite` / `cookie-burst`、拆出来的 fire-outer/inner 与对应 keyframes；
    构建守卫修掉压缩三元 `cond?.97` 被误判成可选链的假阳性。
  **做完的标志**：`pnpm typecheck / test / build` 绿；`flow-modal.test.ts` 钉住
  归一化 / 告警 / 背景层过渡 / 按钮等场景时长 / 无插槽；`canvas-stage.test.ts` 钉住
  两个场景（时长+音效）/ 路径采样 / 入场时序 / canvas 生命周期 / 100vw 光场 / ui-kit 入口。

- [x] **B161** **生词本 ① 服务端词典（有道 jsonapi → 词库缓存 → 内容兜底）**
  （用户 2026-12-14 定：服务端提供词典 API；先取我们的数据，取不到再从有道拉、写库、返回、端上缓存）
  · 新表 `dict_entries`：`word`（小写词形）主键 + `headword` / 英美音标 / 义项 /
    变体（复数·比较级…）/ 中英例句 / 助记 / AI 释义 / 来源 / 抓取时间；
    **只存解析后的字段**，不存原始 JSON（原始响应 30–200KB/词）；
  · `services/dict.ts`：查库命中即返回 → 未命中调 `https://dict.youdao.com/jsonapi?q=` →
    解析（`simple` 音标 / `ec` 义项 / `expand_ec.wfs` 变体 / `blng_sents_part` 例句 /
    `wordMnemonic` + `individual.mnemonic` 助记 / `aiDefinition` AI 释义）→ upsert → 返回；
  · **兜底**：有道失败 / 查不到、且请求带了 `articleId` ⇒ 用这句正文的 `words[]`
    拼一条最小词条（音标 + 句中释义），标 `source=article`，**不写词库**（下次还会重试有道）；
  · `GET /api/dict/:word?articleId=`（公开，进 OpenAPI）+ 端上 `lookupWord` 改为调它
    （删掉端上直连 `dict.youdao.com` 的 request；本地 Storage 缓存保留）；
  · 解析器单测：英美音标、义项拆分、屈折形 `prototype`、变体、助记、AI 释义、缺字段。
  **做完的标志**：同一个词第二次查**不发外网**；词卡能显示上述字段；typecheck / test 绿。
  · ⚠️ 2026-12-14 用户改口径：**走纯词典 API** —— 上面的「正文兜底 / `articleId` / `source=article`」
    已移除，见 B164。

- [x] **B162** **生词本 ② 用户词库 + SM-2 复习 + 饼干**
  （用户 2026-12-14 定：生词本列表返回复习时间；SM-2 记忆曲线；复习发饼干但要有上限与去重）
  · 新表 `vocab_words`（`user_id + word` 唯一；ease（×100）/ interval_days / repetitions /
    lapses / due_at / mastered / last_reviewed_at）与 `vocab_reviews`（每次答题的流水）；
  · `shared/srs.ts`：SM-2 纯函数（默认 ease 2.5、下限 1.3；对/错 + 用时 → 质量分；
    1 天 → 6 天 → 上次间隔 × ease；答错重置 1 天）+ 单测；
  · 接口（全部 `/api/user/vocab/*`，进 OpenAPI、写 `security`）：列表 / 汇总 /
    某词状态 / 加入 / 移出 / 标已掌握 / 取到期卡 / 提交一次答题；
  · **复习卡选项**：正确词 + 3 个干扰词（本人词库 → 全局 `dict_entries` → 正文 `articles.words`），
    同长度带、不同首字母、打乱；池子不足 4 个就少给，不硬造；
  · **饼干**：只有「到期 + 答对」发 2 🍪；北京时间每自然日最多 20 个词；
    账本幂等键 `reason=vocab_review, refType=vocab, refId=<word>:<day>`；
    入账走 `services/cookies.ts`（`cookie_ledger` 的唯一写入方），不在生词本服务里直写；
  · 先加入的词 `due_at = now`（立刻可复习）；复习**不耗能量、不算连战**。
  **做完的标志**：`pnpm db:migrate` 能建三张表；`/api/docs` 有全部接口；
  SM-2 / 奖励上限 / 选项生成有单测；列表按「今天到期 → 以后 → 已掌握」排。
  · ⚠️ 2026-12-14 改口径：饼干改成**整场结束后统一结算** + flow-modal 展示，见 B165。

- [x] **B163** **生词本 ③ 小程序：词卡加入 / 生词本页 / 复习卡**
  （用户 2026-12-14 定：长按词 → 词卡加「加入生词本」；用户面板进生词本；一键复习启动 flashcards）
  · 词卡（`components/word-sheet`）：查词走服务端；显示变体 / 助记 / AI 释义；
    底部加「加入生词本」（已加入则显示已加入；未加入先进加入页）；
  · 用户面板菜单新增「生词本」，右侧显示「今天 N 个待复习」；
  · 分包新增 `pages/me/vocab`（列表：到期数 / 一键复习 / 下次复习时间 / 移出 / 已掌握）
    与 `pages/me/vocab-review`（4 选 1、自动发音、即时对错、背面详情、结算、
    0 到期时的「随便复习 10 个」）；
  · 图标：`tools/iconfont/build.mjs` 的 ICONS 加一个「生词本」图标并重跑生成
    （预算 ≤40 个 / ≤55KB）；`app.json` 分包声明同步；
  · 复习提交失败必须留在当前卡并可重试，不许静默丢进度。
  **做完的标志**：开发者工具走通「长按收词 → 生词本 → 复习 → 结算」；
  发布构建主包 ≤1MB；typecheck / test / build / check:docs 绿。

- [x] **B164** **生词本 · 去掉 `/api/dict` 的 `articleId` 兜底（走纯词典 API）**
  （用户 2026-12-14 定：词典接口只按词查，不掺正文提示）
  · `GET /api/dict/:word` 不再收 `articleId`；`POST /api/user/vocab` 体里只剩 `word`；
  · 有道失败 / 没收录 ⇒ 回 `entry: null`，词卡显示「词典没取到」且**不可加入**
    （prd §7.12 已写「查不到的词不能加入」）；
  · 删掉 `articleFallback` 与 `saveDictEntry` 的 article 分支；`dict_entries.source` 列保留作来源，
    但接口不再下发；历史 `source=article` 的残缺行下次查词会被有道覆盖；
  · 词卡仍用 `articleId` 拉正文（ipa / tip），那是内容接口，不参与词典。
  **做完的标志**：`/api/dict/:word` 无 query；加入接口体只有 `word`；typecheck / test / build 绿。

- [x] **B165** **生词复习：饼干改为整场结束后统一结算，展示改用 flow-modal**
  （用户 2026-12-14 定：饼干统一在复习完成后下发；展示参考语音提测后的流程）
  · `vocab_reviews` 增加 `session_id` / `was_due`：答题只记资格，**不发饼干**；
  · 新增 `POST /api/user/vocab/review/settle`：按 sessionId 把整场捞出来，一次性算
    （到期 + 答对、日上限 20 词、同词同日只算一次），走 `cookie_ledger`
    （`reason=vocab_review_session`，一场只发一次、重试回放同一金额）；
  · 端侧最后一张点「完成复习」→ 结算 → `earned>0` 时弹 flow-modal
    （与语音共用 `cookieFlowStep`），`earned=0` 不弹；结算失败留在当前卡可重试；
  · 答题响应不再带 `reward`，也不在每张卡上 toast「+N 🍪」；
  · 抽 `cookieFlowStep()` 到 flow-modal-steps，语音流程与生词复习共用同一份。
  **做完的标志**：答题时账本不变；结算一次入账、重试同一金额；flow-modal 与语音流程同款；
  typecheck / test / build / check:docs 绿。

- [x] **B166** **flow-modal 的标题被 100vw canvas 盖住**
  （用户 2026-12-14 截图：饼干页只有图，没有「饼干+N」）
  · 根因：canvas 是 100vw 原生层、以图区中心为锚点；标题那段普通节点没有
    `position/z-index`，被 canvas 压在下面（同屏「我知道了」按钮因为 `z-[310]` 才可见）；
    **不是 step 数据的问题**，语音流程的饼干 / 火焰步骤同样会中招；
  · 修法：标题/内容那层 `relative z-10`，抬到 canvas 之上；
    `flow-modal.test.ts` 钉住这条类名，防止以后被"整理样式"时删掉。
  **做完的标志**：真机/模拟器里「饼干+N」与 content 都可见；typecheck / test / build 绿。

- [x] **B167** **flow-modal：图区按「页面中心锚点」重排 + 确认按钮最少 200ms**
  （用户 2026-12-14：canvas 位置要和首页口语流程一致；底边在中线上面、标题在中线下面；
   canvas 100vw×100vw 但最大 50vw×50vh；页眉/按钮层级在 canvas 上；按钮等 canvas 播完、最少 200ms）
  · flow-modal：图区放上半屏（`h-[50vh]` + `items-end`），文字区从 `top-[50vh]` 开始；
    标题 `z-10`、页眉 `z-[320]`、按钮 `z-[310]`（都在原生 canvas 之上）；
  · canvas-stage：bleed 画布 `bottom:0`（底边贴图区底边 = 页面中线），
    `width/height:100vw` + `max-width:50vw` / `max-height:50vh`，水平居中；
  · flow-modal：确认按钮定时改为 `Math.max(MIN_CONFIRM_DELAY_MS=200, durationMs)`；
  · 测试钉住布局类名 / 50vw / 50vh / 200ms 下限。
  **做完的标志**：模拟器里图区在中线以上、标题在中线以下且可见；语音/生词两流程一致；
  typecheck / test / build 绿。

- [x] **B168** **词典发音静态存储（有道拉一次 → 我们的对象存储）**
  （用户 2026-12-14 定：发音也静态存储，"消耗不了多少存储资源"；有道以后访问不了，已存词仍可听）
  · `dict_entries` 加 `audio_us_key` / `audio_uk_key`（迁移 0095）；
  · `services/dict-audio.ts`：hash key（`dict-audio/<24hex>.mp3`）、
    `acquireDictAudio`（有道 `dictvoice` → `storage.put` → 写回 key）；
    本机引用 `/media/dict-audio/<file>`、云端 `cloud://` fileID（与标准音同一套）；
  · `lookupDictEntry` 补齐缺失发音并回写 key；复习卡从 key 生成 `audio` 引用；
  · 新增 `GET /media/dict-audio/:file`（本机公开字节流，长缓存）；
  · `DictEntryView.audio` / `VocabReviewCard.audio`；端侧 `dictAudioSrc` 优先静态副本，
    回退有道直连 → 微信 TTS；客户端词典缓存升到 v3（旧缓存没有 audio）。
  **做完的标志**：词卡 / 复习卡播我们自己的发音；断有道后已存词仍可播；
  存量词条按"下次被查/被加入"补；typecheck / test / build / check:docs 绿。

- [x] **B169** **词典查看组件按设计稿重做：bottom-sheet + 排版 + 加入/移除双态**
  （用户 2026-12-14：用 bottom-sheet 外框，回拉关闭和 bottom-sheet 一致；排版参照例图；
   底部「加入生词本」，加入后变图 2 的「从生词本移除」；底部按钮背后有透明→bg-page 渐变）
  · 外壳：`bottom-sheet`；新增 `drag-from-grab` —— 只从抓手下拉关闭，内容区 `scroll-view` 能滚；
  · 排版：词头分拍（`sea·shell`）/ 英美音标 / 词性+义项两列 / 变体 / 助记 /
    例句目标词高亮 / AI 释义分块（小标题 / 段落 / 列表 / 行内粗体）；
  · 底部：透明→`bg-page` 渐变遮罩 + 88rpx 按钮；未加入深色「加入生词本」，
    已加入浅橙「从生词本移除」，再点移出；
  · `lib/dict-view.ts` 纯函数（词性拆分 / 例句整词高亮 / AI 分块 / 分拍显示），有单测；
  · 数据沿用 B168 的静态发音；未加入门禁沿用 `ensureAuthed`。
  **做完的标志**：词卡能下拉关闭、内容可滚；按钮两态切换；build/test 绿；真机视觉待用户确认。

- [x] **B171** **生词本五页按 2026-12-14 设计稿重做（首页 / 复习选择 / 反馈 / 汇总 / 列表）**
  （用户设计稿 `pages/me/words/index` / `review` / `right` / `wrong` / `result` / `list`：
   ① 首页「N 个待复习生词」+「复习生词」；底部「已添加 N 个生词 >」→ 生词列表；
   ② 复习选择态：标题「复习生词 (N)」、分段进度条、听发音选词、4 个选项在底部；
   ③ 对错反馈：选择正确/错误 + 单词/音标/义项 +「继续下一个」/最后「查看结果」；
   ④ 单次汇总：每张卡一行（勾/叉 + 底色）、正确/错误计数、点「完成复习」才结算并弹饼干；
   ⑤ 生词列表：发音 / 单词 / 未掌握·已掌握 / X，点整行打开词典查看组件）
  · 首页 `pages/me/vocab` 只做入口 + 装饰单词胶囊；新增受保护页 `pages/me/vocab-list`（路由 `vocabList`）；
  · 复习页：`progressCells` 分段进度（success/error/current/pending）、结果行 `resultRows`；
    `onNext` 最后一张只到汇总，`onFinishReview` 才 `settleAndFinish()`；flow-modal 确认后回上一页；
  · 列表页：`word-sheet` 弹窗（articleId 空）、发音静态副本、状态切掌握、X 移出确认；
  · prd §7.12 按新设计更新；测试钉住首页/列表/复习各状态与账号/进度/结算顺序。
  **做完的标志**：五个状态与设计稿一致；完成复习才结算饼干；typecheck / test / build / check:docs 绿；
  真机视觉待用户确认。

- [x] **B172** **生词复习饼干改按正确率（单场上限 100），不再按词数**
  （用户 2026-12-14：按单词数量发，用户可以无限加词刷饼干；一次复习最多 100，
   `100 × 正确率`，取整）
  · 删除「每个到期词 2🍪 / 每日 20 词 / 同词同日只算一次 / 只算今天」旧规则；
  · `shared/vocab.ts`：`VOCAB_REVIEW_REWARD_MAX=100`，`planVocabReward({correctWords,totalWords})`
    = `floor(100 × correct / total)`；0 题 / 全错 → 0；正确数超总数按总数封顶；
  · `settleVocabReviewSession`：本场流水按正确率算；`was_due` 全 false（随便复习）→ 0；
    账本幂等仍按 sessionId（重复返回同一金额）；不再写 per-word `reward`；
  · `todayEarned` 改从 `cookie_ledger`（reason=vocab_review_session）汇总当天；
  · 类型/OpenAPI：去掉 `rewardedWords/dailyCapWords/rewardPerWord`，加 `maxReward=100`；
  · prd §7.12 与 shared 单测更新。
  **做完的标志**：全对 20 词 = 100；4 对 1 = 25；把单词加到 100 个也不会按词数加钱；
  extra 仍 0；typecheck / test / build / check:docs 绿。

- [x] **B173** **生词复习每日累计上限 100（跨场 / 新词批次）**
  （用户 2026-12-14：练习间隔 1 天一次，一次最多 100 ⇒ 每天上限 100；
   今天练完第一批后又新增一批也不能再拿满）
  · `shared/vocab.ts`：`capVocabRewardByDaily(rawEarned, earnedToday)`，按当天账本已发再封顶；
  · `settleVocabReviewSession` 用 `todayEarned` 从 `cookie_ledger` 汇总后再扣；
  · 新词加入即到期 / 恢复已掌握不能再突破每日 100；重复结算仍回放原金额；
  · 冒烟：4 词 3 对 → 75；新增 1 词 → 25；再新增 1 词 → 0；首场重结 → 75。
  **做完的标志**：每天累计 ≤100；新词批次不重复发满；typecheck / test / build / check:docs 绿。

- [x] **B174** **句子搜索：分类面板入口 → 搜索二级页 → 回首页锁定结果**
  （用户 2026-12-14：① 分类面板的搜索框本质是按钮；② 搜索二级页输入框默认聚焦、键盘弹起；
  ③ 二级页打开成功回调里隐藏分类面板；④ 点搜索结果回首页并锁定到那一句）
  · 入口：`category-sheet` 的假搜索框（`view`，不再是 `input`）→ `search` 事件；
    首页 `navigateTo(ROUTES.search)`，只在 **success** 回调里关分类面板，失败 toast；
  · 搜索页：`pages/search/index`（分包）；打开后延迟聚焦输入框（避开转场抢位置）；
    输入防抖 250ms + 键盘确认键立即搜；空关键词不请求；`sentence-list` 展示结果 + 触底翻页；
  · 接口：`GET /api/articles?q=`（公开）—— 原文或译文包含关键词，按空白分词全部命中（AND），
    大小写不敏感，与标签 / 难度 / 排序 / 分页叠加；
  · 结果点击：`markPendingLocate(articleId)` + `navigateBack`，首页 `onShow` 消费并 `controller.locate`。
  **做完的标志**：分类面板点搜索框进入搜索二级页（输入框聚焦、键盘弹起）；成功回调后分类面板隐藏；
  搜原文 / 译文都出结果；点结果回首页并锁定到该句；
  `pnpm typecheck / test / build / check:docs` 绿。

- [x] **B175** **生词当日添加不立即到期，次日 00:00 才进待复习**
  （用户 2026-12-14：关键问题是当日添加的词直接进了待复习列表；应计入次日待复习）
  · `shared/vocab.ts`：`nextVocabDueAt(now)` = 次日北京时间 00:00；
  · `addVocabWord`：`dueAt = nextVocabDueAt(now)`（不再 due_at=now）；
  · `setVocabMastered(false)`（恢复未掌握）：也推到次日 00:00，避免当天绕过 1 天间隔；
  · 当天新增后：`dueCount` 不增加、`review?mode=due` 不取到；`mode=extra` 可随机练但不发饼干；
  · prd §7.12 / 单测更新。
  **做完的标志**：当天加入的词不进待复习；次日 00:00 起进；恢复已掌握也次日；typecheck / test / build / check:docs 绿。

- [x] **B176** **搜索占位文案统一改为「搜索金句」**
  （用户 2026-12-14：分类面板入口与搜索二级页 placeholder 都改为「搜索金句」）
  · `category-sheet` 入口文案 + aria-label、搜索页 input placeholder、空态引导文案统一用「金句」；
  **做完的标志**：两处都显示「搜索金句」；`pnpm typecheck / test / build` 绿。

- [x] **B177** **生词本首页改「生词小考」周期：待完成/已完成两态 + 24h 倒计时 + 数字永远是本次小考词数**
  （用户 2026-12-14：① 上面的数字永远显示本次小考的单词；② 完成一次小考倒计时重置 24h，
   例如 3:19 完成 → 次日 3:19；③ 小考未参与前新增词加入待完成小考数量，完成后显示刚完成数量）
  · 新表 `vocab_exams`（sessionId 唯一、wordCount、completedAt、nextExamAt）＋迁移；`settle` 仅在 due 成功时记录，
    重试不重置；extra 不记；
  · `visited` `vocabExamStateOf`：completed 24h 内数字=刚完成词数；pending 数字=dueCount；
    `addVocabWord` / 取消掌握：pending → due now（进本次），completed → due at nextExamAt（进下次，不改数字）；
    due 小考在 24h 倒计时内不返回卡片；extra 随时可抽；
  · 首页：`examCount` 两态文案、绿色已完成、灰色「下次小考：X小时Y分」、常驻「随机抽查」、
    `examCountdownTextOf` + 每秒倒计时、到点重拉；保留装饰层/背景遮罩/间距；
  · 类型 / OpenAPI：`VocabExamState`（phase/count/nextExamAt/serverNow）进 list/summary；
  · prd §7.12 改为小考周期；删掉旧的 `nextVocabDueAt` 次日 00:00 规则。
  **做完的标志**：冒烟——新增待完成数量增加；完成后数字保持本场词数且 due 卡被锁；新增词不改已完成数字；
  把 nextExamAt 拨到过去后进入下一场待完成；typecheck / test / build / check:docs 绿。

- [x] **B178** **排名提示 · 先在 ui-kit 设计并展示「夜场冲刺」动画（验收后再接流程）**
  （用户 2026-12-14：语音检测确认后的 flow-modal 在饼干领取步骤之后加排名提示，未超越前高也显示；
  红黄蓝三辆跑车从屏幕边缘快速冲刺、从右侧消失，再从右侧返回屏幕中心，随后一前一后交错并行
  （要体现运动）；冲刺时泛起水花；theme 按动画定义；标题「位列第 N」；内容按情形给
  「你已经超越了 N% 的读友」/「你是第一个参与者，位列最后，继续加油！」/「位列最后，继续加油！」）
  · 新场景 `rank`（`canvas-stage/rank-draw.ts`）：三车分三线；0–0.57s 错峰从左向右冲刺
    → 0.57–0.70s 全部出画留白 → 0.70–1.30s 从右向左缓停在屏幕中心
    → 1.30s 起一前一后错位、持续并行摆动（按钮出现的 2.6s 后仍保留轻微运动）；冲刺 / 返回的轮胎带水花；
    场景 `durationMs = 2600`，新增场景级 `settledMs` 供静态预览取落定帧；不放音效
  · 主题：夜赛深蓝 `#0D1B2A` + 暖白 `#F7F4EA`；红黄蓝三车是画面主体
  · `rankFlowStep(rank, participantCount)`：标题「位列第 N」；普通过线「你已经超越了 N% 的读友」
    （沿用 `beatenPercentOf` 的下取整），**仅自己**「你是第一个参与者，位列最后，继续加油！」，
    多人最后一名「位列最后，继续加油！」；名次 / 人数无效 ⇒ 不造这一步
  · ui-kit：三种文案的演示入口 +「饼干 → 排名」主题过渡 + 排名落定帧静态预览；**本轮不接业务流程**
  **做完的标志**：ui-kit 能打开 / 看到三种文案的动画与静态预览；时序 / 色彩 / 文案有测试；
  `pnpm typecheck / test / build / check:docs` 绿。

- [x] **B179** **排名提示 · 接入语音确认 flow-modal（等 B178 动画验收后）**
  （接在饼干步骤之后；**未破前高（没发饼干）也要显示**；名次 / 人数从可信的服务端口径取，
  拿不到就不显示、不写 0；名次步骤出现的时机与响应字段等 B178 验收后定；不动生词复习流程）
  **做完的标志**：语音确认后每一步的顺序是 饼干 → 排名（→ 连战），未发饼干时也出排名；
  三种文案走同一 helper；拿不到名次 / 人数不出排名；端到端测试与 `pnpm check` 绿。

- [x] **B180** **排名动画第二轮：赛道一角的透视镜头 + 干净夜赛背景 + 侧面三车竞速停格**
  （用户 2026-12-14 反馈：① 背景不干净；② 缺少透视感；④ 三车冲出来应是镜头在赛道一角看到的画面；
  ⑤ 停格应是像从侧面看到三辆车在竞速）
  · 0–0.57s 冲入改成赛道一角的透视镜头：弯道从左远方扫到右下近景，三车沿弯道由小变大冲过，
    湿路面、路肩、护栏、看台 / 灯塔有近大远小；去掉旧的同心圆、棋盘格、满地速度线等杂物
  · 0.57–0.70s 一个干净的甩镜切到侧面；0.70s 后从右侧返回 → 中心 → 一前一后交错并行的侧面镜头
  · 侧面停格用近大远小的三车道（红远小 / 黄中 / 蓝近大）＋赛道环境，不再像三辆车停在三条横轨上
  · 主题随夜景更新；`durationMs` / `settledMs` 保持不变；**仍只改 ui-kit，不接业务流程**
  **做完的标志**：预览里看到「弯道透视冲刺 → 侧面三车竞速」两镜；背景简化但保留赛道纵深；
  透视 / 时序 / 文案测试更新；`pnpm typecheck / test / build / check:docs` 绿。

- [x] **B181** **排名动画第三轮：统一用赛道一角的透视镜头，背景减法**
  （用户 2026-12-14 再反馈：背景反而更复杂了；第一镜视角不错，第二镜也应沿用同一透视角度；
  第一镜从左上沿弯道冲出来，第二镜从右侧沿透视冲向左上、停在画面中央）
  · 不再甩镜切平直侧拍：全片同一机位、同一条弯道；第二镜三车沿原弯道从右侧倒序回来，
    车头朝左上、停在画面中央，并行摆动也继续在这条透视带上（s 往返振荡）
  · 背景做减法：只留渐变夜空 + 一条干净的弯道路面 + 路肩 + 一条护栏 + 一条细车道线；
    删掉看台分排 / 多座灯塔 / 天际线 / 光柱反光 / 满地虚线等第二版加上的装饰
  · 仍只在 ui-kit 验收，不接业务流程；保留 `durationMs=2600` / `settledMs=2300`
  **做完的标志**：预览是一镜到底的弯道透视；冲刺 / 返回方向与用户描述一致；背景明显更干净；
  测试更新、typecheck / test / build / check:docs 绿。

- [x] **B182** **排名动画第四轮：删灯 / 删路肩 / 赛车与背景全部单色平涂**
  （用户 2026-12-14：去掉赛道后面的那些灯和红色护栏细节；赛车细节简化，尽量单色，
  不要渐变高光之类）
  · 背景删去唯一的灯塔、红白路肩、天空 / 路面 / 光晕的所有渐变与高光；
    只留纯色夜空、纯色弯道路面带 + 两条细车道线 + 一条细边线
  · 赛车删去高光腰线 / 侧进气口 / 头尾灯 / 玻璃反光 / 分层明暗 / 多色轮辐；
    车身一种主色 + 深色玻璃 / 轮胎 + 同色简单轮毂，单根轮辐点表示转动
  · 水花与拖影简化成车色 / 水蓝的单色半透明；去掉彩色湿地反光和地面高光，只留轮胎下的暗影
  · 仍只在 ui-kit 验收，不接业务流程；保留两镜 / 一条弯道的透视与全部时序
  **做完的标志**：源码无 `create*Gradient`；预览背景只剩纯色块和线；车不再有分色高光；
  typecheck / test / build / check:docs 绿。

- [x] **B183** **排名动画第五轮：canvas 透明 + 去写实，赛道 / 赛车对齐火焰、饼干的平涂画风**
  （用户 2026-12-14 最新反馈：canvas 背景要透明；赛道感觉太写实；赛车的画风也比较写实，
  和前面火焰 / 饼干不一致）
  · canvas **不铺任何整块背景**：删掉夜空底色，只有赛道图形和车画在透明画布上；
    底色 / 字色仍由 flow-modal 的 theme 给（ui-kit 静态预览的容器就是 theme 底色）
  · 赛道去写实：从有路面 / 上沿线 / 连续车道线的「沥青路」改成一条干净的圆润透视平涂弯带
    + 简化的虚线车道线；没有护栏 / 路肩 / 灯 / 光晕 / 渐变
  · 赛车从长鼻跑车改成圆润的「玩具小车」：圆角车身 + 圆顶座舱 + 简单尾翼 + 大圆轮；
    保持每车一种主色 + 深色玻璃 / 轮胎，细节继续单色平涂
  · 时序、一眼透视、第二镜从右沿同一弯道回中央全部保留；仍只在 ui-kit 验收，不接业务流程
  **做完的标志**：canvas 不再 fillRect 全画布；预览在 theme 底色上只有弯带和车；
  typecheck / test / build / check:docs 绿。

- [x] **B184** **排名动画第六轮：赛道宽度均匀化 + 两缘渐隐**
  （用户 2026-12-14：赛道不均匀；希望赛道两段边缘能淡化，可以加渐变）
  · 透视缩放从倒数式 0.48→1.50 改成**线性、平滑的 0.62→1.20**，弯带宽度按 25×scale；
    远 / 中 / 近的比例更均匀（不再突然膨胀）
  · 弯带两缘用 **24 层整条弯道的同心半透明带**叠出 alpha 渐隐（中心实、最外到透明）；
    不用沿路切段的四边形渐变（会露竖向抗锯齿接缝）；去掉描边和虚线，只留一条软边飘带
  · 其余不变：canvas 透明、两缘淡出、平涂玩具车、同一条透视弯道 / 相同时序；不接业务流程
  **做完的标志**：弯带边缘平顺消失且看不到竖条纹；缩放比原先均匀；测试更新、typecheck / test / build / check:docs 绿。

- [x] **B185** **排名提示候选：奖杯 2D 透视版（参考火焰画风，先在 ui-kit 展示）**
  （用户 2026-12-14 发来一张金色立体奖杯：要参考火焰的风格 2D 化，**但保留参考图的透视角度**；
  动画：奖杯从中心点放大 → 定格后上下飘动 → 两边星星闪烁）
  · 新 `canvas-stage/trophy-draw.ts` + `trophy` 场景：平涂金 / 棕 / 奶白（无渐变高光），
    保留参考图的向右倾斜约 18° 的 3/4 透视 + 杯口椭圆、双耳、带厚度的底座 / 斜牌
  · 0–0.55s 从中心 backOut 放大（小 → 过冲 → 落定）；之后只做上下浮动（±1.7u / 1.6s）；
    两侧共 6 颗星星 / 圆点分时出现后循环闪烁（缩放 + 透明度），不闪成噪声
  · 主题金色配 `#2B142C` 深梅底 / 暖白字；`trophyFlowStep()` 文案 / 百分比与 `rankFlowStep` 同源；
    ui-kit 增加奖杯版按钮；**原 rank 赛车场景保留，不切业务流程**
  **做完的标志**：ui-kit 能打开奖杯版排名提示；透视角度 / 缩放 / 浮动 / 星星闪烁有测试；
  typecheck / test / build / check:docs 绿。

- [x] **B186** **奖杯候选第二轮：用 2D 平涂色块画出 3D 体积感（仍保留斜侧透视）**
  （用户 2026-12-14：需要用 2D 的方式描绘出 3D 特征）
  · 不引入渐变 / 模糊 / 位图：只用硬边平涂色块 + clip 做杯身亮面 / 暗面 / 杯口内壁层次
  · 双耳改成深色外沿 + 亮色芯的「管状」；杯座改成真正的前 / 顶 / 侧三个平涂面，
    招牌黄牌有投影边；杯身星徽加一层偏移暗面；保留 18° 斜侧透视与全部动画
  · 颜色仍来自火焰色系（加大地棕的中 / 深两档），无渐变高光
  · 仍只改 ui-kit 的 trophy 候选场景，不替换 rank、不接业务流程
  **做完的标志**：预览里奖杯一眼有杯口内凹 / 杯身圆面 / 底座厚度 / 星徽浮雕；typecheck / test / build / check:docs 绿。

- [x] **B187** **奖杯候选第三轮：按原图改成无开口的实心顶盖（更简洁）**
  （用户 2026-12-14：复刻不够到位，原图是没有开口的，这样简洁得多）
  · 删掉深色内口 / 内壁 / 内壁月牙与相关配色；杯顶只留一块闭合的亮金椭圆顶盖，
    下面一小圈深橙色仅作唇边厚度，不再看起来像杯子开着口
  · 其余 2D 平涂 3D 特征保留：杯身亮暗面 / 硬边高光、管状双耳、浮雕星徽、
    底座顶 / 侧 / 正面、黄牌厚度；18° 斜侧透视与全部动画不变
  · 仍只改 ui-kit 的 trophy 候选场景，不替换赛车 / 不接流程
  **做完的标志**：预览杯顶是闭合的一块实心金色（看不到“洞”），观感更接近参考图；
  typecheck / test / build / check:docs 绿。

- [x] **B188** **奖杯候选第四轮：按参考图逐像素描摹外形与视角，7 色平涂简化高光**
  （用户 2026-12-15：准确复刻这张图的视角和外形，简化它的高光就好了）
  · 从参考图饱和色掩模取最大连通域 + 两个把手洞；逐像素轮廓描出、RDP 简化成矢量多边形
    （`trophy-shapes.ts`，1 个剪影含 2 个洞 + 7 类色块约 1400 个点），不再自己画对称图标
  · 颜色归并 7 个平涂色（3 金 + 3 棕 + 奶白）；边缘 5px 从内核向外的色类传播，
    避免原图白底抗锯齿混色被误归成奶白亮环
  · 坐标按参考图锚点/比例映射到 100×100，并绕中心反向旋转 TILT；渲染时再转回 → 视角不变
  · 星星位置 / 大小也改用参考图连通域换算；全部动画（中心放大 / 上下飘 / 闪烁）保留
  · 仍在 ui-kit 的 trophy 候选场景，不动 rank / 不接业务流程
  **做完的标志**：预览轮廓、耳朵洞、杯盖 / 杯身 / 底座比例、斜侧角度与参考图一致；
  高光只剩几块硬边色块；typecheck / test / build / check:docs 绿。

- [x] **B189** **奖杯候选第五轮：轮廓磨平 + 剪掉碎阴影 / 高光**
  （用户 2026-12-15：形态太多毛刺了，做平滑出来，阴影高光细节剪掉一些）
  · 色板从 7 色压到 5 色（main / light / cream / brown / blight），合并细碎明暗；
    去掉面积 <45px 的碎块，环数从 68 降到 29，顶点从 1659 降到约 600
  · 轮廓先做高斯（1.8px）→ 阈值平滑；RDP 简化 1.3→1.5px；渲染时每个顶点当二次曲线
    控制点、用边中点做 corner-cutting，把折线磨成圆润闭合曲线（含把手洞）
  · 外形 / 视角 / 动画都不变：仍是参考图描摹、TILT=.32 的斜侧视角、中心放大 / 飘动 / 闪烁
  · 仍只改 ui-kit 的 trophy 候选场景
  **做完的标志**：预览轮廓顺滑、没有明显锯齿与碎色块；typecheck / test / build / check:docs 绿。

- [x] **B190** **奖杯候选第六轮：轮廓继续加圆（更强掩模平滑 + Chaikin 两轮）**
  （用户 2026-12-15：形状依然不够平滑和圆润）
  · 掩模高斯平滑从 σ1.8 加到 σ2.8（外轮廓 σ1.4→σ2.4），RDP 容差 1.5→2.0，
    小碎块面积门槛 45→80：色块环数 29→27、顶点 604→449，外轮廓 139→98 点
  · 渲染路径的二次曲线角切换成 **2 轮 Chaikin** 角切（每条边取 1/4、3/4 两点）反复加密，
    所有尖角、缺口和轮廓的小抖动都被磨圆
  · 5 个平涂色 / 参考图外形 / 18° 斜侧透视 / 全部动画保持不变；仍在 ui-kit 候选场景
  **做完的标志**：高分辨率预览轮廓圆顺、没有折角毛刺；typecheck / test / build / check:docs 绿。

- [x] **B191** **奖杯候选第七轮：剪掉底座上方的大高光，阴影再磨圆一档**
  （用户 2026-12-15：底座上面的那块高光太毛边，简化处理；阴影继续减少毛边）
  · 掩模高斯再加强：色块 σ2.8→σ3.5、外轮廓 σ2.4→σ3.3；RDP 容差 2.0→2.4；
    小碎块门槛 80→100：环数 27→22、顶点 449→333
  · 去掉底座上方茎部那块大亮金高光（light 类 1 条 12 点的环）：light 环 11→10，
    全体环 22→21 / 顶点 333→321；茎部保留主金色，不再有毛边亮斑
  · 底座顶面窄高光沿用原参考的描摹形状（不改成整块大平面），只让边缘更圆
  · 5 色 / 描摹外形 / 18° 透视 / 动画都不变；仍只动 ui-kit 的 trophy 候选
  **做完的标志**：底座附近的高光、阴影轮廓圆顺无锯齿；typecheck / test / build / check:docs 绿。

- [x] **B192** **奖杯候选：深红底 + 奖杯 / 星星 0.8 缩 + 底部椭圆柔边投影随飘动变化**
  （用户 2026-12-15：先这样吧；底色换深红，奖杯和周围星星缩到 0.8，下方画黑色椭圆形
  模糊边缘投影，且随奖杯上下晃动变化）
  · `TROPHY_BG` 从 `#2B142C` 深梅改成 `#4A1017` 深红，暖白字保持 `#FFF3D8`
  · `TROPHY_ART_SCALE` 1→0.8；奖杯 pop 缩放用同一值，星星绘制也套同一 0.8 缩放组
  · 新增 `trophyShadowAt(t)` 纯函数 + `drawTrophyShadow(ctx, time)`：底部椭圆 (x47.8,
    y82.6, rx15.5, ry3.3, α.55)，用径向透明渐变做模糊边缘；画在奖杯后面
  · 阴影与动画同步：出场时随 scale 从 0.16 放大到 1；bob 正值（奖杯飘低）时投影
    跟着下移 0.45×bob、rx +8%、ry +12%、alpha +18%；飘高时相反
  · 仍只在 ui-kit 的 trophy 候选场景，原 rank / 业务流程不动
  **做完的标志**：深红底上奖杯+星星整体 0.8；底部黑色软边椭圆在奖杯下方且随飘动变化；
  typecheck / test / build / check:docs 绿。

- [x] **B193** **排名提示收尾：紫色底 + 奖杯出现音效 + 删除跑车 canvas / 旧演示**
  （用户 2026-12-15：底色换成紫色，配一个奖杯出现的音效，接入到提测流程，删除原来的跑车 canvas）
  · `TROPHY_BG` 从 `#4A1017` 深红换成 `#2B142C` 深紫（暖白字不变）；
    B179 的语音提测确认流程现在用 `rankFlowStep` → `trophy` 场景（确认响应里的 rank / 人数）
  · 新增包内音效 `assets/trophy.wav`（1.12s，上行四音铃 + 高频闪烁，自合成）；
    `trophy` 场景 `sounds: [{ at: 0, src: '/assets/trophy.wav' }]`，`CUE_VOLUME` 0.55，
    加入 `warmCues()` 预热名单
  · 删除 `rank-draw.ts` + `rank-draw.test.ts`，从 scenes 注册表移除 `rank`；
    `flow-modal-steps` 只留 `rankFlowStep`（trophy 场景 / 深紫 theme），删除 `trophyFlowStep` 重复
  · ui-kit 删掉夜场赛车的卡片、按钮与静态预览；奖杯卡片改为「排名提示 · 奖杯（已接入语音提测）」，
    新增 `trophyLast` / `cookieTrophy` 演示 case
  **做完的标志**：ui-kit / 语音确认都能打开紫色主题奖杯排名提示并响出现音效；`scene="rank"` 不存在；
  typecheck / test / build / check:docs 绿。

- [x] **B194** **奖杯排名提示：底色精确改为 #8A38F5**
  （用户 2026-12-15 指定：底色换成 #8A38F5）
  · `TROPHY_BG` 从 `#2B142C` 改成 `#8A38F5`；暖白字 `#FFF3D8` 不变
  · `flow-modal` 的 `rankFlowStep` 与 ui-kit 静态预览衬底都读同一常量，自动跟着变
  · 不改动画、音效、场景与流程
  **做完的标志**：模拟器里奖杯弹层的底色是 #8A38F5；typecheck / test / build / check:docs 绿。

- [x] **B195** **排名提示文案改 4 类：靠前报百分比 / 靠后报人数 / 1 人 / 多人最后**
  （用户 2026-12-15 定的四类提示文案）
  · 多人靠前（rank ≤ participantCount / 2）：`厉害，你打败了 N% 的读友`（beatenPercentOf）
  · 多人靠后：`不错啊，你打败了 N 个读友`（N = 参与人数 - 名次）
  · 1 人参与：`你是第一个挑战者`；多人最后：`这次你垫底啦，建议重读！`
  · 标题仍是 `位列第 N`；名次 / 人数无效仍返回 null 不出这一步
  · 「垫底拉 / 打败的」按常用写法落成「垫底啦 / 打败了」
  **做完的标志**：四种文案有测试；typecheck / test / build / check:docs 绿。

- [x] **B196** **真实提测流程中 canvas 偶发空白：rAF 看门狗兜底**
  （用户 2026-12-15 截图反馈：真实流程里 1/2 步的奖杯画布空白）
  · 复现走 cookie → trophy 两步；个别基础库在 `wx:if` 挂回画布 / 弹层显隐切换后
    第一次 `requestAnimationFrame` 不回调，画面停在空白
  · `canvas-stage` 增加首帧看门狗：start 后 450ms 内 `lastFrameAt` 没有推进 ⇒
    清掉旧 rAF、`start(false)` 重新拉起，**不重播已经响过的音效**；每帧刷新 lastFrameAt
  · 看门狗只在 running+run 时工作；stop / 首次正常帧都会让它不再触发
  **做完的标志**：真实提测的 cookie→trophy 两步画布正常；typecheck / test / build / check:docs 绿。

- [x] **B197** **排名提示奖杯接入 WebGL 3D（flow-modal 的排名 step）**
  （用户 2026-12-15：在 WebGL 3D 原型上继续调形，然后直接接进 flow-modal 的排名 step）
  · 新增 `trophy3d-stage`（WebGL + vendored Three.js r162）：用完销毁上下文，`run` 启停 rAF，
    `exit` 用 CSS 240ms 淡出缩放，0ms 播 `/assets/trophy.wav`；静态预览画 0.7s 落定帧。
  · `flow-modal` 按场景名分流：`trophy` 走 3D 舞台，其余仍是 `canvas-stage`；ui-kit 奖杯静态预览也改走 3D。
  · 模型：车削杯身 / 颈圈 / 底座、Torus 双耳、圆角厚倒角五角星；参考图视角（前下方约 9°）、
    杯颈加高、底座压矮、星和底座边角软化；六颗星闪烁 + 地面柔边投影。
  · 动画：0–0.55s 从中心 backOut 放大；之后绕 Y 轴自转（1.05 rad/s，0.35s 内加速），不上下晃动。
  · 实测开发者工具 `Canvas#getContext` 只认 `webgl`（不认 `webgl2`），因此锁 Three r162；
    vendor 源码不复制进 dist（只留许可证）；模型 bundle 约 507KB，主包 1325KB（限额 2MB）。
  **做完的标志**：devtools 的 ui-kit 排名弹层能看到 3D 奖杯、星、投影并自转；typecheck / test / build / check:docs 绿。

- [x] **B198** **饼干到账场景也切到 WebGL 3D（flow-modal 的 cookie step）**
  （用户 2026-12-15：参考新饼干图 3D 化，放大后自转，背面也要深色颗粒、底部投影、周围绿色圆点闪烁）
  · 共用 `scene3d-stage`（把 B197 的 trophy-only 舞台泛化成按 `scene` 选模型）；新增 `cookie3d-model.ts`：
    参考图轮廓 96 点 → 扁球饼身（WebGL 程序生成），正面 10 颗巧克力豆按参考位置建模、背面一组镜像颗粒；
    绿色圆点 12 颗（黄绿 / 翠绿 / 薄荷 / 青绿）、各自错峰闪烁；底部柔边地面投影。
  · 0–0.55s 从中心 backOut 放大到 0.95（直径接近参考图占比）；0.55s 起绕 Y 轴自转（同 trophy 的 1.05 rad/s 加速曲线），
    不上下晃。保留 cookie 场景 220ms 的落桌音效与 780ms 后的确认按钮。
  · `flow-modal` WXML 现在 `trophy` / `cookie` 都走 `<scene3d-stage scene="{{current.scene}}">`；
    `cookie → trophy` 切步时同一 WebGL 上下文上重建视图，不复用旧饼。
  **做完的标志**：devtools 的 ui-kit 能打开 3D 饼干并自转、背面有巧克力豆、投影与绿点都在；
  typecheck / test / build / check:docs 绿。

- [x] **B199** **饼干 step 换青绿底 + 饼干 3D 缩到 0.6**
  （用户 2026-12-15：饼干 step theme 背景 `#59D4B5`；3D 饼干尺寸缩到 0.6 左右）
  · `cookieFlowStep().theme.bg` → `#59D4B5`（fg 仍 `#000000`）；ui-kit 的本地 cookie 演示同步读同一常量。
  · 3D 饼干 `COOKIE3D_ART_SCALE` 0.95 → 0.6；底部投影按比例收小并贴近饼干底沿（不能留在原来 0.95 的位置）。
  **做完的标志**：devtools 的 cookie step 是 #59D4B5 青绿底，饼干约 0.6、投影贴着底部、绿点仍闪烁；
  typecheck / test / build / check:docs 绿。

- [x] **B200** **饼干初次出场不再在页面底部闪一下 + 尺寸 0.7 + 彩点内收改红黄蓝**
  （用户 2026-12-15：饼干第一次出场会在页面底部闪一下才放大；尺寸改到 0.7；周围彩色点往中心靠、用红黄蓝）
  · `scene3d-stage` 首次初始化后等 `ENTER_SETTLE_MS = 280`（= flow-modal 从底部滑入的 280ms）再开 rAF，
    弹层到位后饼干才从中心放大；同一实例换 scene（cookie→trophy）不等，直接播。新加 enterTimer，stop/dispose 清掉。
  · `COOKIE3D_ART_SCALE` 0.6 → 0.7；投影随比例同比；彩点半径位置按 0.8 收近中心，颜色改 红 / 黄 / 蓝 交替。
  **做完的标志**：devtools 打开 cookie step 时不在底部闪，居中放大到 0.7；彩点红黄蓝且更靠近；
  typecheck / test / build / check:docs 绿。

- [x] **B201** **两幅 3D 图的确认离场：先缩小消失，再过渡背景**
  （用户 2026-12-15：点击确认后，trophy / cookie 都要先缩小消失，再过渡背景）
  · 根因：`scene3d-stage` 的离场原来只写在父级 view 的 CSS transform / opacity 上，
    开发者工具里的原生 WebGL canvas 不吃父级 transform —— 实际看不到缩小。
  · 改为真 WebGL 离场：两个模型的 `renderAt(t, exitProgress)` 用 `camera.zoom = 1 - exit`，
    整幅画面（含星/点/投影）在 `SCENE_EXIT_MS=240ms` 内平滑缩到中心，exit=1 时清屏；
    `scene3d-stage` 的 exit observer 记 exitAt，rAF 帧把 smoothstep 进度传进去；先缩完，flow-modal 到 240ms 后才换步 / 过渡主题背景。
  · 删掉 WXML 上无效的 CSS exit style；trophy / cookie 共用同一条离场路径和时长。
  **做完的标志**：devtools 连拍可见 cookie 与 trophy 都缩没后背景才开始变；typecheck / test / build / check:docs 绿。

- [x] **B202** **确认按钮跟 canvas 真正开播对齐：出场动画完立即显示**
  （用户 2026-12-15：所有的按钮都应该在 canvas 出场动画完成后立即显示）
  · 根因：flow-modal 的按钮定时从 `showStep` 起算，而 3D 舞台还有 280ms 入场等待 + WebGL init 耗时，
    按钮会早于动画结束出现。
  · 两个舞台（canvas-stage / scene3d-stage）在 `start()` 真开播时 `triggerEvent('started', {scene})`；
    flow-modal `<... bind:started="onStageStarted">`，收到且 scene 对得上后，重新从那一刻起等
    `durationMs` 才 `showConfirm: true`。showStep 里的原定时留作舞台初始化失败时的兜底。
  · `waitingStart` 防旧事件串台；clearTimers 复位。2D / 3D 同一条路径。
  **做完的标志**：devtools 实测 cookie 按钮出现从 ~860ms 调到 ~1156ms（= init+280+780），
  cookie→trophy 后奖杯按钮 ~1783ms（含退场 240 + 重建 + 1400）；typecheck / test / build / check:docs 绿。

- [x] **B203** **两个 3D 主体按边界盒居中，主体宽压进 canvas 65-70%**
  （用户 2026-12-15：所有图案都应该在 canvas 中心位置，主题图案面积在 canvas 65-70% 宽度内）
  · trophy：`TROPHY3D_ART_SCALE` 0.8→0.91；去掉参考图留下的 x=-12 偏置（bbox 中心归 0），
    `TROPHY3D_CENTER_Y` -26→-20.9；实测主体 bbox 470/698=67.3%，中心 (348.5,349.5) ≈ canvas 中心。
    星星外圈随主体放大略外移（SPARK_SPREAD 1.32→1.42），避免压到再放大的双耳。
  · cookie：`COOKIE3D_ART_SCALE` 0.7→0.85；`cookie.position` 微调 (0.15,-0.47) 把轮廓 bbox 摆正；
    实测主体 466/698=66.8%，中心 (348.5,348.5)。彩点半径再 ×1.04，避免被放大的饼身压到。
  **做完的标志**：两张主体宽度都落在 65-70%、水平/垂直居中；星点不压主体；typecheck / test / build / check:docs 绿。

- [x] **B204** **饼干换真实 3D 投影（不再预画椭圆）**
  （用户 2026-12-15：饼干下面的阴影太假，饼干还没出来阴影就先在了，要用真实 3D 投影）
  · 删掉 cookie 的屏幕空间 ShaderMaterial 椭圆（原来按 popped 手动缩放！与饼干本体无关）。
  · 改 `ShadowMaterial` 承接面 + key 方向光的真实 shadow map：本体 / 正反面巧克力豆都 castShadow，
    承接面在饼干后方 z=-120、receiveShadow；投影由光的实际方向投出来，随出场缩放、自转、退场自动变形 / 消失。
  · 不渲染时没有阴影先出现；空画布阶段不画 fake shadow；`renderAt` 不再单独动阴影透明度。
  **做完的标志**：devtools 里饼干出来前看不到预置阴影；影子跟着饼干同步出现、旋转变形；typecheck / test / build / check:docs 绿。

- [x] **B205** **饼干阴影收紧：顶光往下打、地面承接、不溢出 canvas**
  （用户 2026-12-15：阴影溢出屏幕边缘了；打光从顶部往下打，阴影面积要小）
  · 把 cookie 的 key 灯 x 从 -280 归到 0（`position(0,760,520)`），光从顶部偏前打下来；
    主光方向改变后饼干高光仍由现有 fill / rim / bounce 保持。
  · 阴影承接面从身后的竖面（z=-120）改成饼干下方 y=-252 的水平地面，仍由 ShadowMaterial
    + shadow map 真投影；面积小、贴着下沿、整幅都在 canvas 内，自转时也不会与饼干相交。
  **做完的标志**：devtools 里阴影不再溢出边缘，顶光、小面积真实投影；typecheck / test / build / check:docs 绿。

- [x] **B206** **饼干再缩到 canvas 60% 内，阴影更小更柔和**
  （用户 2026-12-15：阴影再小一点、柔和一点；饼干太大，尺寸限制在 canvas 60% 内）
  · cookie `COOKIE3D_ART_SCALE` 0.85→0.76，`cookie.position` 对应改 (0.114,-0.357)；
    实测主体宽 417/698=59.7%、bbox 中心 (349,349)。
  · 主光更像顶光 `position(0,760,400)`；地面从 y=-252 跟主体收至 `-297*ART_SCALE`（约 -226）。
    shadowMap 改 `VSMShadowMap`，radius 10、blurSamples 24，ShadowMaterial opacity 0.34→0.26；
    阴影小一圈、边缘明显变软，仍由真实 shadow map 投出。
  **做完的标志**：devtools 看饼干宽 ≤60% canvas、阴影更小更软不溢出；typecheck / test / build / check:docs 绿。

- [x] **B207** **奖杯高度≤canvas 65%；连战火焰改 WebGL（高度=65%）；背景加火光闪烁**
  （用户 2026-12-15：奖杯小一点，高度控制在 canvas 65% 以内；火焰高度 = 画布 65%；火焰也要用 WebGL 让燃烧更真实，背景要有一点火光闪烁）
  · trophy：`TROPHY3D_ART_SCALE` 0.91→0.82、`TROPHY3D_CENTER_Y` -20.9→-18.4、SPARK_SPREAD 1.42→1.32；
    实测 698 画布：bbox 424×452 = 宽 60.7% / 高 64.8%，中心 (348.5,348.5)。
  · 新增 `scene3d-stage/flame3d-model.ts`：复用 fire.svg 的三层轮廓做 ShapeGeometry，逐顶点 WebGL 摆动 +
    渐变 / 加色暖光晕 / 火星；外焰 bbox 高严格 65%（`FLAME3D_HEIGHT_RATIO=0.65`），内芯→外焰 0–1.06s 单调入场；
    scene3d-stage 增加 flame 分支，flow-modal 的 WebGL 分支加入 flame（不再走 2D canvas-stage）。
  · flow-modal 在 flame step 叠 `.flame-ambient-a/b` 两层整屏暖光 + app.wxss `fire-flicker-a/b` 不同节奏闪烁，
    show 才出现、exiting 240ms 淡出、pointer-events-none。
  **做完的标志**：devtools 火焰是 WebGL、bbox 高 65%、背景火光可见闪烁；奖杯高 64.8%；typecheck / test / build / check:docs 绿。

- [x] **B208** **火光收小、去掉可见边缘**
  （用户 2026-12-15：火光太假了，还有明确的边缘；火光范围小一点）
  · 删掉 WebGL 里的 radial 光晕与 150vw 的大圆盘（原生 WebGL 8bit 合成下仍能看出圆边）；
    改 flow-modal 里的 `w-[88vw] h-[102vw]` 小暖光斑：两层 gradient + `blur-[70rpx]` / `blur-[50rpx]`，
    不再用 rounded-full 裁切；边界由 CSS blur 打散（看不见几何轮廓）。
  · 保留 a/b 两层 opacity keyframes（2.1s / 1.35s，.48–.96）闪烁；仅 flame show 时出现，exiting 240ms 淡出，
    pointer-events-none 不挡操作。背景主体仍是主题蓝。
  **做完的标志**：devtools 里火光只剩火焰周围一小圈、看不出边界、闪烁自然；typecheck / test / build / check:docs 绿。

- [x] **B209** **flow-modal 衔接加速：去掉 280ms 首帧空等；按钮固定时钟；最后一步也退场**
  （用户 2026-12-15：排名 3D 在文字显示 1 秒后才出现，等太久；希望 火焰点燃→确认→熄灭→饼干放大→确认→缩小…→排名图标缩小消失；
   背景正常过渡不管图标节奏；按钮出现时间固定）
  · flow-modal 打开不再滑入：show 时加 `transition-none`，只有收起保留 280ms transition；3D 的
    `ENTER_SETTLE_MS` / `startAfterEnter` / `enterTimer` 全删，init 完立即 start。
  · `showStep` 记 `stepStartedAt`，经 `start-anchor` 传给 scene3d-stage + canvas-stage，起播 `startAt` 用它；
    按钮从 showStep 固定等 max(durationMs,200ms)（扣掉 setData 回调已过毫秒），删除 started 事件重排、
    waitingStart / onStageStarted / bind:started。
  · last step 点确认也先 setData(exiting:true) → 240ms 后 done（保持 exiting 直到父级收起）；
    非 last 仍退场后 showStep。背景 420ms 过渡不动。flame 退场在 zoom 外乘 (1-exit) 透明度 → “熄灭”。
  **做完的标志**：devtools 初启与切步文字/图标同帧出现，不断档；按钮时刻固定在 showStep + durationMs；
  最后一步也会缩没再收口；typecheck / test / build / check:docs 绿。

- [x] **B210** **Three.js 按需导出 / 按名导入，压缩 3D 包体**
  （用户 2026-12-15：加入 3D 动画后整个包增加快 1M，能压缩吗）
  · 根因：`three-bundle.ts` 用 `export *` 且三个模型 `import * as THREE` —— three-bundle 本身是独立入口，
    export * 会把整包 Three 全保留；esbuild 的 tree-shaking 无从下手。
  · 改法：three-bundle 改成显式导出 37 个实际用到的 class（含 RoomEnvironment 的 import）；
    trophy / cookie / flame 三个模型改 named imports；不改渲染行为。增守门测试禁止 export * / import * as。
  · 实测：three-bundle 672,330 → 513,412 字节（−158,918，−23.6%）；
    dist 逻辑总字节 1.58 → 1.43 MiB，主包 1.47 → 1.32 MiB（已 esbuild minify；仅按用到的 Three 类）。
  **做完的标志**：typecheck / test / build 全绿，三个 3D 场景无变化，体积下降。

- [x] **B211** **换掉饼干的低频闷响音效 → 明亮轻快的到账双音**
  （用户 2026-12-15：我觉得饼干音效不好听）
  · 旧 cookie-land.wav 是 150→90Hz 低频闷响 + 木头模态：手机小喇叭上发闷、不清脆，所以不好听。
  · 新 cookie-land.wav（22.05kHz mono 16bit，0.56s，peak 0.62）：G5→C6 的软木琴双音
    （ 784/1046 Hz + 少量泛音、指数衰减 ）+ 起音处 360→720Hz 短气泡，整体明亮但不刺；
    220ms 触发，220+560=780ms 刚好落在确认按钮出现时。路径不变（预热/CUE_VOLUME 仍 0.65）。
  **做完的标志**：首页 / 生词复习 / ui-kit 的 cookie 场景都直接播新 wav；typecheck / test / build 绿。

- [x] **B212** **试跑官方 XR-FRAME 小样（对比 Three.js 包体/效果/性能）**
  （用户 2026-12-15：XR-FRAME「试试啊」）
  · 建了最小 `<xr-scene>` 小样（内置 sphere + ambient/directional light + camera），既有 ui-kit 分包入口也有主包页面验证；
    按官方 quickstart 补 width/height 数字属性，试了 `useMultiFrameRuntime` / `useIsolateContext`。
  · 结果：当前 DevTools Stable 2.02.2608060 / 基础库 3.18.2 一挂载就报
    `Cannot read properties of undefined (reading 'PhysSystem')`；`wx.getXrFrameSystem()` 有 AnimationSystem/PhysicsSystem，
    但缺初始化读取的 `PhysSystem`。主包 / 分包 / 两种工程开关都一样，无法进入效果或性能对比。
  · 小样代码已全撤，工作区不留不可用组件；证据与下一步见 `docs/research/xr-frame-probe.md`（已登记 docs/README）。
  **做完的标志**：结论入库、试验撤回、测试绿；待 Nightly/真机验证后再决定是否迁移一个场景。

- [x] **B213** **换 Nightly 后 XR-FRAME 最小球体跑通；cookie 小样仍卡在多网格**
  （用户 2026-12-15：切到 Nightly「好了」→ 继续试 XR-FRAME）
  · Nightly 2.02.2612142 / 基础库 3.18.2、同一项目配置：`<xr-scene>` + 内置 sphere + ambient/directional +
    camera 正常渲染；log `[xr-frame] scene ready` → `[xr-probe] ready`。Stable 同代码报 `PhysSystem` undefined。
  · ui-kit 保留最小 `components/xr-probe` 小样（默认关，点开才 mount）；dist 只增 ~10.7KB，XR runtime 是基础库内置。
  · cookie 近似：内置椭球主体能显示；20 颗巧克力豆 wx:for 只出 1 颗，改 ready 后 scene.createElement + 显式
    Transform.setArray（坐标/缩放值已确认写入）仍只见 1 颗，未查清；所以还不做 XR-FRAME 效果/性能结论。
  · 证据更新见 `docs/research/xr-frame-probe.md`；没有迁移生产场景。
  **做完的标志**：Nightly 跑通最小球体、小样留 ui-kit、文档对照更新、typecheck/test/build 绿。

- [x] **B214** **XR-FRAME cookie 小样补完整：20 颗巧克力豆 + keyframe 自转跑通**
  （继续用户 2026-12-15「继续啊」：B213 后卡在只显示 1 颗 chip）
  · 根因：官方内置 `sphere` 半径是 **1**，不是 0.5；之前坐标/厚度按 0.5 换算，把 20 颗豆埋进椭球里，
    只露出大的那 1 颗。改用 `/278` 归一位置（x/y 不再乘 0.5）、z 贴 0.22 厚椭球面、豆半径按 rx/ry 后 20 颗全出现。
  · 补 `assets/xr-cookie-anim.json`（4s 绕 Y 轴 0→2π 匀速，keyframe）；`<xr-node>` 包住主体 + `xr-shadow` 动态豆后自转生效。
  · 观感对比：XR 版只有光滑椭球 + 球豆 + 无阴影/星光，明显不及现版 Three 的不规则边、软阴影、星光圆点。
    效果 / 性能没有定论，不迁生产；下一步若要继续，用 glTF / 自定义几何追形后再比。
  · 小样仍在 ui-kit（默认关）；doc `docs/research/xr-frame-probe.md` 更新了正确根因。

- [x] **B215** **去掉 XR-FRAME 试验代码；Three.js 3D 渲染实现改分包异步加载**
  （用户 2026-12-15：去掉 XR-FRAME 的测试代码，做好分包方案）
  · 删除 `components/xr-probe`、`assets/xr-cookie-anim.json`、ui-kit 入口与其 data/method；XR-FRAME 结论留在
    `docs/research/xr-frame-probe.md` 作证据，不再占包。
  · 新建普通分包 `pages/scene3d`（`name: scene3d`）：迁入 three-bundle + trophy/cookie/flame 三个 model；
    主包 `components/scene3d-stage` 只留 WXML / 控制器，模型通过 `scene3d-loader.ts` 的 `require.async` 单例加载。
    主包不再同步 require Three。`app.json` 给首页 + 生词复习配 `preloadRule` 预下载。
  · 加载失败留 `err` + 可重试；不改变现有 3D 时长 / 音效 / 镜头 / 退场。
  **做完的标志**：app-config / scene3d 守卫更新；`build` 后 three-bundle.js 落到 `dist/pages/scene3d/`、
  主包少 ~0.54MB；typecheck / test / check:docs 绿；devtools 里三个 scene 正常播。

- [x] **B216** **flashies 新全屏 XR-FRAME 组件 MVP：cookie 的真实 glTF + 纯 XR 文字/按钮 + 运镜**
  （用户 2026-12-15：别只拿内置圆球糊弄，另起 flashies 全屏组件，全部画在 XR-FRAME 里，用镜头控制入场/离场）
  · 新 `components/flashies`（json `renderer:"xr-frame"`，WXML 根只有一个 `<xr-scene>`，没有 view 叠层）：
    标题 / 正文 / 按钮全部是 `xr-text` / `xr-mesh`；按钮挂 `cube-shape` + `bind:touch-shape`。
  · 把现有 `cookie3d-model` 的 96 点轮廓 + 20 颗倒角豆原样烘焙成 `pages/scene3d/cookie.glb`（224KB），
    不再用歪斜椭球假装饼干；xr-gltf 读它。
  · 相机：入场从远推近 + 透明→背景色；确认后沿弧线推远（下一步并行换对象/换背景色）；最后一步转向远离→背景透明→done。
    HUD 按相机位置/朝向逐帧跟随（保持屏幕距离 2.4 世界单位）；图标按帧绕 Y 自转；clearColor 逐帧 tween。
  · ui-kit 加入试用入口（常驻挂载，非 wx:if；默认 show=false 且 pointer-events:none）。
  · 单屏已实拍验证：真实轮廓 glTF、`xr-text` 标题/正文、黑色按钮和“我知道了”都在 XR-FRAME 内可见；typecheck / 764 测试 / build 绿。
    ⚠️ 多步转场、trophy / flame、旧 flow-modal 业务替换都还在 B217；旧业务代码未动。

- [x] **B227** **confirm 态逐词评分线把单词排版挤歪**（2026-12-16 用户截图）
  · 用户：「这个战绩确认页，怎么单词排列歪歪扭扭的，他不是应该和recording态一致吗？，只是线面的标注线，换成带颜色的」
  · 现象：confirm 的句子与 recording 不一致 —— 带词尾标点的词（截图里 possible / simpler）比同排其他词低一截。
  · 根因：逐词评分把 `border-bottom + leading-none` 加在**词块容器**上（行高 1.34 → 1、多 3rpx 边框）；
    有 `trail` 标点的词块里标点仍是 1.34 行高，flex 行顶对齐 ⇒ 各词块基线不同。
  · 修法：评分点状线移到音节内的**绝对定位线元素**（与 recording 音节线同一层、同一位置），
    词块容器不再带线/改行高；最佳战绩页走无音节分支，同样处理。
  · 做完的标志：confirm / 最佳战绩两处的逐词线不改变词块尺寸与基线（sentence-parts 守门测试覆盖）；
    recording 态外观不变；`pnpm check` 通过。

- [x] **B228** **逐词评分词块加分值色 50% 背景**（2026-12-16 用户）
  · 用户：「词块增加一个分值色的背景把，分值色的50%作为词块背景」
  · 只给有评分的词块铺背景：red / yellow / green 用 score.bad / low / high 的 50% alpha；
    normal 的 `score.normal` 是 `page-on` 的别名（Uno 的 `/50` 对 var 值不生效）⇒ 用 `bg-page-on/50`。
  · 背景加在词块容器（含原有 padding），recording / plain 不加；背景色随 260ms 过渡，不涉布局。
  · 做完的标志：confirm 与最佳战绩（sentence-item 两条分支）都有四种档位的 50% 背景；
    sentence-parts 守门测试覆盖；构建产物里四个背景类都产出 rgba(..., 0.5)。

- [x] **B229** **逐词词块背景去掉左右内边距铺色，透明度 50% → 30%**（2026-12-16 用户）
  · 用户：「词块背景能否左右不覆盖内边距呢？现在连成一片了，透明修改为30%」
  · 词块保留 `px-[0.15em]`；背景加 `bg-clip-content`（`-webkit-background-clip: content-box`），只铺内容区。
  · 四档评分背景 `/50` → `/30`（bad / low / high + normal 的 page-on），其余不变。
  · 做完的标志：sentence-item 两条分支的评分背景都是 `bg-clip-content` + `/30`；
    sentence-parts 守门测试；构建产物产出 `background-clip:content-box` 与 `rgba(..., 0.3)`。

- [x] **B230** **逐词背景拉通为 20%，右侧补 1px 分值色内阴影**（2026-12-16 用户）
  · 用户：「算了，直接拉通色块，右侧增加1px的内阴影，透明度改为20%」
  · 撤掉 B229 的 `bg-clip-content`：背景重新铺满词块（含左右 `px-[0.15em]`）；四档 `/30` → `/20`。
  · 每个评分词块右缘加 `inset -1px 0 0 0` 内阴影，颜色用对应分值色（normal 用 page-on）；
    `box-shadow` 也进 260ms 过渡。
  · 做完的标志：sentence-item 两条分支都带 20% 背景 + 右侧 1px 内阴影、没有 `bg-clip-content`；
    构建产物含四条内阴影规则；sentence-parts 守门测试。

- [x] **B231** **词块内边距上下左右各 1px + sentence flex 加 1px gap；评分只留背景色、去掉 underline**（2026-12-16 用户）
  · 用户：「哎，算了，你没get到，你按我说的改，你把所有词块组件的内边距上下左右各见1，
    然后再sentence的flex中设置1px的词块gap, 然后结果标色，统一用背景色，去掉underline」
  · 词块容器 `px-[0.15em]` → `p-[1px]`（上下左右各 1px）。
  · 调 `<sentence>` 的 flex-wrap 容器（player / 最佳战绩）加 `gap-[1px]`。
  · 结果态评分只留 20% 分值色背景：去掉评分点状下划线（recording 的音节线仍在）、去掉右侧内阴影。
  · 做完的标志：WXML 不再有评分 border 线 / 内阴影；两条分支都 p-[1px] + 背景；两个 flex 父容器都 gap-[1px]；
    守门测试与构建通过。

- [x] **B232** **词块内边距四边 0.15em → 0.14em**（2026-12-16 用户定）
  · 用户：「padding减少1」「不是让你变成1px」「之前是0.15em, 你变成0.14em即可」（B231 的 p-[1px] 是误解）。
  · `p-[1px]` → `p-[0.14em]`（两条分支）；gap-[1px] 保留，评分只用 20% 背景 / 去掉 underline 保持不变。
  · 做完的标志：WXML 两条分支都是 p-[0.14em]；构建产物有 padding:0.14em 且没有 p-[1px]；测试通过。

- [x] **B233** **词块去掉上下内边距（py）**（2026-12-16 用户）
  · 用户：「去掉py」
  · B232 的 `p-[0.14em]`（四边）→ `px-[0.14em]`（只左右）；上下回到 0，垂直留白只来自行高 1.34。
  · 做完的标志：两条分支都 `px-[0.14em]`、没有 `p-[0.14em]` / py；构建产物只有
    `padding-left/right:0.14em`、没有上下 padding；测试通过。

- [x] **B234** **播放/确认页词块行高 1.34 → 1.3 试一下**（2026-12-16 用户）
  · 用户：「改成1.3 试试」
  · player 传给 `<sentence>` 的 `lineHeight` 与 sentence 的默认值都改 1.3；最佳战绩页仍用固定 64rpx，不动。
  · 做完的标志：player 行高 1.3（字号仍 40–64rpx 自适应）；已有布局 / 背景 / padding 不变；构建 + 测试通过。

- [x] **B235** **播放/确认页词块行高 1.3 → 1.32**（2026-12-16 用户）
  · 用户：「改成1.32」
  · `lineHeight`（player 传入值 + sentence 默认值）都从 1.3 改 1.32；最佳战绩仍固定 64rpx，不动。
  · 做完的标志：player / sentence 默认都是 1.32；构建 + 测试通过。

- [x] **B236** **词级评分明细抽成 `word-score-sheet`（bottom-sheet），确认页 + 最佳战绩页点词块都打开**（2026-12-16 用户）
  · 用户：「采用bottom-sheet封装一个词级评分的组件，然后再最佳战绩和战绩确认页单击词块，可以打开产看这个词的分数及问题明细，
    我记得之前你好像做过一个类似的组件，现在好像把点击事件弄掉了，你确认下，如果有就统一用新的，删除旧的」
  · 新增 `components/word-score-sheet`（bottom-sheet 外壳）：分数 / 错法 / 句重音 / 读不准的音 /
    音节明细 / 音素明细 / 释义 / 听我这一遍 / 听标准。
  · 新增 `lib/word-score-detail.ts`：两页共用的对齐（`alignWordScores`）+ 展示视图；对不上 score=-1 不猜。
    confirm 的 `PlayerCheckView.words` 改用它（这次把 sylls / phones 也带上）。
  · 确认页：删内联 `<bottom-sheet show="{{scoreSheet.visible}}">`、scoreSheet 状态 / handlers / playWord；
    改用 word-score-sheet。最佳战绩页：`<sentence bind:itemtap="onWordTap">` → 同一个组件
    （数据 = rec.wordScores + bestSubmissionId）。
  · 核对：confirm 点击链（sentence itemtap → player wordtap → index）还在；之前没有独立评分组件，只有 index 内联抽屉。
  · 做完的标志：两页用同一组件；旧内联抽屉已删；明细映射 / 组件 / 接线守门测试通过；构建通过。

- [x] **B237** **去掉「点屏幕播用户录音」；确认页词块恢复可点**（2026-12-16 用户）
  · 用户：「战绩确认页，点击词块打不开，因为点击事件被用户录音事件劫持了，你这样吧，把点击屏幕报饭用户录音的事件删了吧，
    播放用户录音只能点击左上角的用户声音按钮（点击区域包括图标和时间）可播」
  · 删 `player.onBlankTap` + 透明拦截层上的 `bindtap`（原：recorded / checking / confirm 点空白 = 调 user-voice.onTap）。
  · 透明拦截层只在 recording / recorded / checking 挡手势；confirm 不盖，词块 click 才能到达 sentence。
  · 左上角 `<user-voice>` 自己的 catchtap 保留（图标 + 时长在同一个可点 view 里）→ 唯一播放入口。
  · 做完的标志：WXML / TS 无 onBlankTap；confirm 不盖拦截层；wordtap 链仍通；构建 / 测试通过。

- [x] **B238** **隔天确认旧的待确认成绩时，连战 flash 不该冒充"今天连战"**（2026-12-16 用户）
  · 用户：「1月12号提交检测但未确认的成绩，到了1月13号点击确认，居然算成了1月13日的连战」+「两条待确认成绩单点击后都提示连战了」
  · 数据核对（user 315）：streak_days=18 / last_read_date=2026-12-16 没变；7 条 12-16 提交的待确认在
    12-17 00:12 确认后 streak_delta 全是 counted:false。**连战日期没有算错**，错的是确认 flash：
    firstToday 只看前端旧快照 `!streakDone`，没看服务端返回的 `streak.readToday` ⇒ 隔天确认又弹「连战」。
  · 修法：`firstToday = !!streak && streak.readToday && !this.data.streakDone`（只有确属今天的连战才弹）；
    连战日期仍由 settle 时 `dayKey(submissions.created_at)` 定，confirm 不改 last_read_date。
  · 做完的标志：跨天确认的旧成绩不弹连战屏；今天首次仍弹；confirm-flow 守门测试 + 构建通过。

- [x] **B239** **用新的 UNO 颜色变量：词块底色走 score-normal 的 20%（不再 page-on）；三条测评维度条走 assessment 色**（2026-12-17 用户）
  · 用户更新了 uno.config：`score.normal: '#0A7178'`（变成 hex，有 `-rgb` 通道）；新增
    `assessment.{accent:'#8A38F5', fluency:'#EF7203', accuracy:'#21B99B'}`。
  · `sentence-item` 两条分支的 `bg-page-on/20` → `bg-score-normal/20`（Uno 的 `/20` 现在产出
    `rgba(var(--colors-score-normal-rgb), 0.2)`）；其它三档保持 `bg-score-*/20`。
  · `score-panel` / `score-bar` 的颜色从内联色值改成 `bg-assessment-*`：standard(韵律)→accent、
    accuracy(精准)→accuracy、fluency(流利)→fluency；轨道用同色低透明度。删旧的 COLORS / color / track 属性。
  · 同步 `ui-kit/color-tokens.ts`（score-normal 新值 + assessment 三项），以及硬编码镜像
    score 四档色的 share-card / participations（normal 也变 #0A7178）。
  · 做完的标志：词块 WXML 无 `bg-page-on/20`；构建产物里 `bg-score-normal/20` 是
    `rgba(var(--colors-score-normal-rgb), 0.2)`、三个 `bg-assessment-*` 类存在；相关守门测试通过。

- [x] **B240** **最佳战绩分享卡按新稿改版**（2026-12-17 用户截图 + 5 条）
  · 用户：「最佳战绩分享，我希望你参照这张图改一下」：① #FDFDFD 纯色底、去掉背景图 / 渐变；
    ② 逐词改「20% score 色背景块 + 黑字」；③ 底部总分旁加 3 条 80×12 assessment 色维度条；
    ④ 总分整数 96 / 小数 32；⑥ 小程序码 104。
  · share-card 模型：`bg` #FDFDFD（金句卡另用 #F1F1F1）、`tokens.scored`（无分不铺）、
    新增 `dims`（renderParts(scoreParts)），删 `coverUrl` / `footer`；分享不再加载封面。
  · canvas：drawShareCard 不再 drawCover / 不再传 cover；词块 8px 内边距 + 2px gap，分值色 @20%；
    底部删灰竖线 + 三行文案，换成三条维度条；整数 96 / 小数 32 / 码 104。
    ⚠️ 金句卡保持原样（#F1F1F1、封面叠底、码 128）。
  · 做完的标志：canvas 守门测试覆盖纯色底 / 20% 色块 / 三条维度条 / 字号 / 码 104；金句卡测试不变。

- [x] **B241** **战绩分享卡：总分整数位下移 8px**（2026-12-17 用户截图）
  · 用户：「整数位文字下移8px」——画 `scoreInt` 时 y 从 `scoreTop` → `scoreTop + 8`；小数位不动。
  · 做完的标志：canvas 测试断言整数位 y = 原来 + 8（小数位仍 1004 / 整数 1012）；构建 / 测试通过。

- [x] **B242** **战绩分享卡：译文 / 用户名 / 维度标签统一 20px；头像旁文案改「<username>的金句听读」**（2026-12-17 用户）
  · 用户：「译文，用户名，韵律，标准，流利 字号统一为20px」「头像旁边的文案修改为：<username>的金句听读」
  · 战绩卡译文从 24 改 20（金句卡仍 24；它的 TRANS_FONT 不共享）；昵称与维度标签本来 20 不动。
  · 头像旁文案 `nickname + 的听读挑战` → `nickname + 的金句听读`。
  · 做完的标志：canvas 测试断言头像文案 / 译文 20px / 维度标签 20px；金句卡测试不回归。

- [x] **B243** **战绩分享卡：维度条改直接显示数值，数值用维度专用色**（2026-12-17 用户截图）
  · 用户：「简化一下分值条，直接显示数值吧…数值颜色用对应的评测维度的专用色」
  · share-card 的 dims 增加 `value`（= renderParts 的 `d.value`，一位小数）。
  · canvas 不再画 80×12 条 / 轨道，改「标签：数值」三行；数值 20px，颜色按参考稿：
    韵律 #8A38F5 / 精准 #EF7203 / 流利 #21B99B。
  · 同时统一 score-panel 的维度角：按参考稿 精准=#EF7203、流利=#21B99B
    （uno.config 里这两个值的 key 名是 assessment.fluency / accuracy，别按 key 名硬对）。
  · ⚠️ 用户后续：整数位不要下移 8px（真机与模拟器渲染不同）⇒ 撤回 B241 的 `SCORE_INT_OFFSET_Y`，整数/小数恢复顶边对齐。
  · 做完的标志：canvas 测试无数值条、三个 value 文本颜色正确；score-panel 映射测试更新；构建 / 测试通过。

- [x] **B244** **修分享卡 JupinSerif 真机 loadFontFace 失败（WOFF + 只加载一次）**（2026-12-17 用户）
  · 用户：「loadFontFace 应该是真机上没有load成功，这个想办法解决！查资料！」「不应该每次绘制都load一次」
  · 官方文档：`wx.loadFontFace` 建议 TTF / WOFF，**WOFF2 低版本 iOS 不兼容**；`scopes:['native']` 才在 Canvas 2D 生效。
    现在的 `fonts.wxss` 是 WOFF2（fontTools 确认 `wOF2`），真机 canvas 注册失败后静默退回 serif。
  · 修：同一份 Noto Serif Latin 子集用 fontTools 无损转 WOFF（wOFF，18.4KB）替换 `fonts.wxss` 的 base64；
    `build.mjs` 的 `__JUPIN_FONT_SOURCE__` 从 CSS 读 MIME（不再写死 woff2），加 `charset=utf-8`。
  · 缓存：`ensureCanvasFont` 成功后的 Promise 全局缓存（一次启动只 load 一次，不在每次绘制 / 每次分享里重复）；
    只有 fail / 超时才清缓存，下次分享重试。超时 1500→3000ms，fail / 超时打 `[share]` 日志。
  · 画布 serif fallback 栈对齐 UI 的 font-jupin（去掉 Noto Serif，补 Songti SC）；share-thumb 同栈。
  · 做完的标志：字体测试（wOFF 魔数、MIME、缓存只调一次、失败重试）通过；构建产物 `__JUPIN_FONT_SOURCE__` 是 font/woff。

- [x] **B245** **Canvas 2D 真机字体仍不生效：ctx.font 只写单 family + App.onLaunch 预热**（2026-12-17 用户）
  · 用户：「真机上依然没生效」。
  · 查到的社区实踩：真机 Canvas 2D 的 `ctx.font` 带 `"JupinSerif", Georgia, ...` fallback 列表时可能直接忽略自定义字体
    （UI 的 CSS `font-family` 可以带列表）；写单个 family 才能稳定命中。官方 docs 也确认 `scopes:['native']`。
  · 修：`setCanvasSerifFontLoaded(loaded)`：成功后 `canvasSerifFontFamily = 'JupinSerif'`（单 family、无引号），
    失败才用 UI 同款回退栈 `"JupinSerif", Georgia, "Times New Roman", "Songti SC", serif`；所有画布 serif 的 setFont 都用它。
  · App.onLaunch 里 `void ensureCanvasFont()` 预热：等用户点分享时字体早已 load 成功；
    成功缓存仍然只 load 一次；失败才在下次调用重试。
  · 做完的标志：字体测试断言成功→单 family、失败→回退栈；app 启动预热；typecheck/test/build 通过。

- [x] **B246** **Canvas 字体 global:true（单 family 后变黑体的修复）**（2026-12-17 用户）
  · 用户：「更不对，直接加载黑体了」——说明 B245 的单 family 生效后 `JupinSerif` 在 Canvas 2D 里没被命中。
  · 查官方文档：`global` 默认 false，「2.10.0 起支持全局生效，需在 app.js 中调用」；B245 仅在 App.onLaunch 调用、
    没设 `global:true`，注册只按页面作用域，离屏 canvas 拿不到。
  · 修：`ensureCanvasFont` 的 `loadFontFace` 加 `global: true`（调用点已在 App.onLaunch 预热）；保留成功后单 family。
  · 做完的标志：字体测试断言 opts.global===true / scopes===['native']，app.ts 有预热；typecheck/test/build 通过。

- [x] **B247** **Canvas 2D 字体改内部 family 名：Noto Serif → JupinSerif**（2026-12-17 用户）
  · 用户：「依然不行」（global:true 后仍不生效）。
  · 查资料：真机 Canvas 2D 按字体**内部 name 表 family** 匹配；WXSS `@font-face` 的别名只在 WebView 有效。
    fontTools 看原字体：name ID 1 还是 `Noto Serif`（CSS 写的是 JupinSerif）—— 真机匹配不上。
  · 修：fontTools 重写 name ID 1/3/4/6 → `JupinSerif`（`JupinSerif Regular` / `JupinSerif-Regular`），
    保留版权名 / 281 glyph；重新压 WOFF 替换 `fonts.wxss` base64（24584 字符）。
  · 做完的标志：fontTools 确认 name ID 1/4/6 = JupinSerif、glyph=281；字体 MIME WOFF + 缓存测试仍通过；构建 / 测试通过。

- [x] **B248** **战绩分享卡改用页面真实 canvas 2d（离屏 canvas 自定义字体兼容性）**（2026-12-17 用户）
  · 用户：「依然是黑体，也没任何错误提示」。
  · 查资料：第三方 wxml2canvas-2d README 明确「离屏画布模式下，大部分设备均不支持画布使用自定义字体
    （小程序基础库 v3.8.7 及以上已修复）」。我们之前一直是 `wx.createOffscreenCanvas` → 无失败日志但字体不命中。
  · 修：`personal-best` 页加一张移出屏幕的真实 `<canvas type="2d" id="share-card-canvas">`；
    onShare 用 selectorQuery 取 node 传给 `shareBestRecord(articleId, node)` → `exportShareCard(..., presetCanvas)`；
    `exportOffscreenCard` 接受 presetCanvas，不再新建离屏画布。取不到 node 才退回离屏。
  · 同时：`loadFontFace` success 回调的 `res.status` 必须是 `loaded` 才算成功（之前只看 success 就信了），并打 info / warn；
    金句卡仍走离屏 canvas + UI 回退字体栈，不被战绩卡单 family 连累。
  · 做完的标志：字体测试（隐藏 canvas / 传 node / 金句卡回退栈 / status）通过；typecheck/test/build 通过；真机确认。

- [x] **B249** **loadFontFace 已 loaded 但真机仍黑体：补 webview 作用域 + desc，加诊断日志**（2026-12-17 用户）
  · 用户日志：`[share] JupinSerif loadFontFace loaded`，但战绩卡依然是黑体。
  · 官方迁移指南示例的 scopes 是 `['webview', 'native']`（我们上几轮只传了 native，虽然有 success/loaded）；
    补上 webview，并加 `desc:{style:'normal',weight:'400'}`。成功后仍写单 `JupinSerif`。
  · 加诊断：loaded 日志带 `wx.getAppBaseInfo().SDKVersion`；页面取到 canvas node 时打「页面节点」；
    exportShareCard 打当前实际的 `canvasSerifFontFamilyOf()` family。真机若仍黑，用这三行确认 SDK 版本与是否命中页面画布。
  · 做完的标志：font 测试断言 scopes 双值 / desc / node 传递；typecheck/test/build 通过。

- [x] **B250** **点分享就报 flashies 子包错、selector 回调不回来：加 onShare 入口 / 查询完成日志**（2026-12-17 用户）
  · 用户：点击分享战绩卡，日志里除了 `subpackages/flashies/...` 的 `i.functions` 报错外，没有
    `[share] 战绩卡 canvas 2d = 页面节点` / `没取到 share-card-canvas 节点` 这两行。
  · 说明 onShare 里的 `createSelectorQuery` 可能根本没回调（或回调前脚本被 flashies 子包预载错打断）。
  · 加日志：onShare 第一行「[share] onShare 点击」、无 articleId 时 warning、`exec` 回调的「查询完成」；
    下一轮用它确认是点击事件没进、query 没回，还是节点为空。
  · 做完的标志：typecheck/test/build 通过，请用户反馈这三行里哪些出现、ActionSheet 是否弹出。

- [x] **B251** **验证 flashies 子包 `i.functions` 报错：去掉 `lazyCodeLoading: requiredComponents`**（2026-12-17 用户）
  · 微信社区同类「启动/进入页面就报 undefined is not an object」多例解决办法：删掉 app.json 的
    `lazyCodeLoading: requiredComponents`（和 preloadRule / 热重载一起出现过 bug）。
  · 我们的点击路径现在可能被 `batchInjectComponents` 里 flashies 子包的 require 错误打断，selectorQuery 不回。
  · 先移除该配置验证分享按钮是否恢复；如果验证有效再决定是否保留（会失去按需注入优化）。
  · 做完的标志：typecheck/test/build 通过；真机确认 flashies 报错和分享点击。

- [x] **B252** **恢复 `lazyCodeLoading: requiredComponents`（撤销 B251 的验证改动）**（2026-12-17）
  · B251 去掉后真机 `Can't find variable: __wxAppCode__` / `Page route 错误(system error)`，页面都打不开了 —— 立刻回滚。
  · `app.json` 恢复 `"lazyCodeLoading": "requiredComponents"`；flashies 的 `i.functions` 仍另行定位，不能再动这个开关。
  · 做完的标志：恢复后 typecheck/test/build 通过；真机能重新打开页面。

- [x] **B253** **Canvas 单 family 改为带引号 `"JupinSerif"`**（2026-12-17 用户真机日志）
  · 用户日志确认：onShare 触发、查询到页面 canvas node、`canvasSerifFontFamilyOf() = JupinSerif`、图片导出成功，
    但图片仍是黑体。说明 `wx.loadFontFace` loaded + 页面 canvas 已就绪，问题在 Canvas 的 `ctx.font` 匹配。
  · 目前写的是无引号 `48px JupinSerif`；Canvas 2D 规范/CSS font 语法对族名建议加引号，
    改成单个带引号 family：`ctx.font = '48px "JupinSerif"'`（仍不带 fallback 列表）。
  · 做完的标志：canvas getter / 测试断言 `"JupinSerif"`；typecheck/test/build 通过。

- [x] **B254** **字体源从 WOFF 换成 TTF（真机 Canvas 仍不命中）**（2026-12-17 用户）
  · 用户日志：页面 node 已取到、loadFontFace loaded、family = JupinSerif，但图仍黑体；上次加引号也无变化。
  · 官方只建议 TTF / WOFF；我们 WOFF 仍不命中，下一步直接改用 TrueType。
    同一份改名后的 WOFF（281 glyph / JupinSerif）用 fontTools 转 TTF（32964 B），
    fonts.wxss 的 data URI 改为 `data:font/ttf;base64,...`，build.mjs 仍自动读取 MIME。
  · 做完的标志：字体测试的魔数改成 TrueType（0x00010000）、长度 >30KB；typecheck/test/build 通过；真机确认。

- [x] **B255** **改走 `canvas.loadFont` + USER_DATA 本地 TTF（不再依赖 base64 的 loadFontFace）**（2026-12-17 用户）
  · 用户：loadFontFace + base64 在真机始终不命中（即便 loaded）→「你按照后面说的方式试试」。
  · 已写本地 TTF：`__JUPIN_FONT_SOURCE__` 的 base64 写到 `USER_DATA_PATH/jupin-serif-canvas.ttf`，每个 app 生命周期只写一次；
    App.onLaunch 预热写文件。
  · 每张 canvas 只 `canvas.loadFont(path)` 一次（WeakMap 缓存）：返回的内部 family 原样塞给 `ctx.font`（不自己编 alias）；
    空返回则带第二参 'JupinSerif'；注册后等 120ms 再画；不支持 loadFont 才退回 loadFontFace 结果。
  · 做完的标志：字体测试断言本地文件写入一次 / 同一 canvas 只 loadFont 一次 / family 用返回值；typecheck/test/build 通过。

- [x] **B256** **撤掉 canvas.loadFont（3.18.2 真机没有这个 API），改回页面上下文的 wx.loadFontFace**（2026-12-17 用户）
  · 用户真机日志：`[share] 当前 canvas 没有 loadFont（基础库不支持），继续用 loadFontFace 的结果` ——
    社区文章说的 `canvas.loadFont` 在 SDK 3.18.2 不存在；B255 的本地文件路线全部删掉。
  · 之前 loadFontFace 都是 App.onLaunch 预热（global:true）或更早的 offscreen+WOFF2/名字未改。
    现在改成：去掉 App.onLaunch 预热、去掉 global，首次在 `exportShareCard`（页面上下文）里加载；
    scopes 仍是 ['webview','native']、desc 400、TTF、内部 family=JupinSerif、单引号 family。
    成功一次缓存（失败/超时才下次重试），不在每次绘制里反复 load。
  · 做完的标志：测试去掉 loadFontFile path、断言 app 不预热 / 无 global；typecheck/test/build 通过；真机确认。

- [x] **B257** **Canvas 字体改用独立 alias `JupinSerifCanvas`（避开 WXSS @font-face 同名冲突）**（2026-12-17 用户）
  · 用户日志：页面 canvas 取到、页面上下文 loadFontFace loaded、family=`"JupinSerif"`、导出成功，但图还是黑体。
  · 猜想：WXSS 的 `@font-face` 已占用 `JupinSerif` 这个 family；wx.loadFontFace(native) 用同名可能不覆盖 webview 的字体表，
    Canvas 仍然找不到它。换一个与 CSS 不冲突的家族名：loadFontFace `family: 'JupinSerifCanvas'`，成功后的 `ctx.font` 写 `"JupinSerifCanvas"`。
  · 字体内部 name 仍 JupinSerif；`scopes` 双值 / TTF / page canvas / 页面上下文加载 / 缓存都不变。
  · 做完的标志：字体测试断言 CANVAS_SERIF_FAMILY / family 返回 `"JupinSerifCanvas"`；typecheck/test/build 通过；真机确认。

- [x] **B258** **字体源改走云存储 HTTPS URL（社区实踩 Data URL + native 在真机 loaded 但不生效）**（2026-12-17 用户）
  · 用户日志：页面 node、页面上下文 loadFontFace loaded、family `"JupinSerifCanvas"` 都有，图仍黑。
  · 官方文档说 source 可为 https 或 Data URL；社区文章说 Data URL + scopes native 真机常 network error / 不生效。
  · 修：`__JUPIN_FONT_SOURCE__` TTF base64 → 写 `USER_DATA_PATH/jupin-serif-canvas.ttf`（会话缓存）
    → `wx.cloud.uploadFile`（按本地持久 owner 的 cloudPath，fileID 写 storage）
    → `wx.cloud.getTempFileURL`（https URL 会话缓存）→ `wx.loadFontFace({ source: 该 https URL })`。
    云不可用 / 取不到 URL 才退回 Data URL；成功仍缓存一次，失败才下次重试。
  · 做完的标志：云源测试断言 source 用 https（不是 data:）、只 upload / write 一次；typecheck/test/build 通过；真机确认。

- [x] **B259** **字体共享一份：不再每个用户上传（共享云存储 fileID）**（2026-12-17 用户）
  · 用户：「你不可能每个用户都传一次吧？」
  · 已用 `wxcloud storage:upload` 把 TTF 上传到 dev 云存储 `share-card/fonts/jupin-serif-v1.ttf`（32964 B）；
    从 storage:list 的 bucket 拼出共享 fileID：
    `cloud://dev-d9gwooc6u41c18bd0.6465-dev-d9gwooc6u41c18bd0-1258596499/share-card/fonts/jupin-serif-v1.ttf`。
  · `ensureCanvasFontHttpsSource` 先按 `CLOUD_ENV_ID` 取这个固定 fileID → 只调 `getTempFileURL` → loadFontFace；
    不再 uploadFile（dev）。原本的本地 owner + upload 只留作未配置共享 fileID 的环境的临时兜底；
    本机 CLI 只有 dev 环境权限，prod 需在有权限时传同一文件再补映射。
  · 做完的标志：字体测试断言共享 dev fileID / 按 CLOUD_ENV_ID 先取；typecheck/test/build 通过；真机确认。

- [x] **B260** **共享字体上传并入环境初始化（deploy-cloud）；fileID 不再手填映射**（2026-12-17 用户）
  · 用户：「这个我建议做到环境初始化过程中」（指 prod 的共享上传 + fileID 映射）。
  · `tools/deploy-cloud.mjs` 在 resolveStorageConfig 之后：从 fonts.wxss 解 TTF 写临时文件 →
    `wxcloud storage:upload ...share-card/fonts/jupin-serif-v1.ttf` → 拼 `cloud://<env>.<bucket>/<key>` →
    writeEnvVar 根 .env 的 `MP_SHARE_FONT_FILE_ID_DEV` / `_PROD`。每次部署上传一次（32KB，幂等）。
  · build.mjs 注入 `__MP_SHARE_FONT_FILE_ID_DEV/PROD__` → config.ts `SHARE_FONT_FILE_ID` → share-card-export 使用；
    代码里原先写死的 dev fileID map 已删。缺 fileID 的环境仍走本地首传兜底（临时）。
  · 做完的标志：字体测试覆盖 deploy 上传步骤/env→define→config 链路；typecheck/test/build 通过。

- [x] **B261** **共享字体改用稳定的 CdnDomain 静态 URL（替代 fileID + getTempFileURL）**（2026-12-17 用户）
  · 用户：「最好找一个可以共享稳定的静态资源环境」。
  · 已验证 dev 对象存储自带 `Storages[0].CdnDomain = 6465-dev-…tcb.qcloud.la`：
    `https://<cdnDomain>/share-card/fonts/jupin-serif-v1.ttf` 直接 200 / application/x-font-ttf / 32964B，
    sha256 与包内 TTF 一致；同一域名是环境级稳定入口（不走临时签名 URL）。
  · deploy 初始化：上传后写 `MP_SHARE_FONT_URL_DEV/PROD = https://<CdnDomain>/<key>` 到根 .env；
    build define `__MP_SHARE_FONT_URL_DEV/PROD__` → config `SHARE_FONT_URL` → loadFontFace 的 source。
  · 删除客户端所有 wx.cloud.uploadFile / getTempFileURL / fileID / 本地 owner 上传兜底代码 —— 共享一份字体的 URL，
    客户端只 fetch 静态 URL；不再每个用户上传、不再每次会话换临时 URL。
  · 做完的标志：fonts 测试断言 source = define 注入的 CDN URL，EXPORT 不含 getTempFileURL/uploadFile；typecheck/test/build 通过。

- [x] **B262** **客户端字体加载加 fallback：HTTPS 失败 → 包内 DataURL → 系统 serif 回退栈**（2026-12-17 用户）
  · 用户：「客户端字体加载还是要把fallback加上」。
  · `ensureCanvasFont` 现在按顺序试两个源：① SHARE_FONT_URL（环境 CdnDomain 稳定 https URL）；
    ② `__JUPIN_FONT_SOURCE__` 的 TTF DataURL（包内 fonts.wxss 同一份）。每个源 3 秒超时，只有 status=loaded 算成功。
  · HTTPS 失败 / timeout / status≠loaded 会立刻试 DataURL；任一成功仍缓存成功（后续不重复 load）；
    两个都失败 → setCanvasSerifFontLoaded(false) → ctx.font 用 UI 同栈回退（JupinSerif → Georgia → Times → Songti SC → serif）。
  · 做完的标志：字体测试补「HTTPS fail → DataURL 成功」与双源都失败的重试次数；typecheck/test/build 通过。

- [x] **B263** **结果页逐词底色依次上色（纯 CSS）**（2026-12-17 用户定）
  · 用户：「现在所有词都是有颜色的，你直接实现」—— 确认战绩（confirm）与「最佳战绩」页进入结果态时，
    评分词块的底色按词序从左到右依次淡入，不再整句同时出现。
  · `sentence-item` 的评分词块（四档 variant）挂 `animate-word-fill`：keyframes 仍在 uno.config 的 getCSS
    集中区，`animation: word-fill 240ms ease-out both`；内联 `animation-delay: index * 60ms` 逐词错开。
    plain / underline（recording）不带动画；不改分数口径与既有颜色。
  · 做完的标志：确认页与最佳战绩页进入时底色依次淡入；离开结果态再进入能重播；录音 / 浏览不触发；
    新增 WXML 结构 / Uno 产物守门测试；`pnpm check` 绿。

- [x] **B264** **confirm 入场顺序：逐词上色 → 分数（分值条与总分同拍）→ footer**（2026-12-17 用户定）
  · 用户：「footer基本上把占位放好，然后完成词块逐个上色动画，然后显示底部分数，
    分值条和总分的数字动画同步执行，然后再显示底部按钮」。
  · `lib/confirm-reveal.ts` 按词数算时间轴：`scoreMs = (n−1)×60 + 240 + 80`；
    `footerMs = scoreMs`（footer 与底部分数同一刻淡入；分值条 / 总分动画照旧 +180ms 起跑）。
    confirm 的分数块用 `animation-delay: checkScoreDelayMs`，
    `score-panel` 用 `revealDelay`：三条分值条与总分滚轮统一在 +180ms 起跑（去掉原来逐条 80ms 错开）；
    footer 整块从 confirm 起占位、`animate-sl-body-in` + `animation-delay: checkFooterDelayMs` 淡入，
    到点前 `pointer-events-none`，`checkFooterReady` 的计时器 + `onConfirm` 双挡。
  · 做完的标志：确认页按顺序只播一次；词数不同时基准跟着变；无词分 / 重进 confirm 不出负延迟；
    离开 confirm 清掉 footer 计时器；相关守门测试 + `pnpm check`。

- [x] **B265** **confirm 反馈改为按三维分 6 类（新 6 条人声 + 顶部点评替换）**（2026-12-17 用户定）
  · 用户：声音太闷 + 6 类规则：全 ≥90 → excellence「💯 太惊艳了！」；韵律最高 → impressive accent!
    「👍 韵律很棒！」；流利最高 → very fluent!「👍 很流利！」；精准最高 → very accurate!「👍 很精准！」；
    全 <60 → not bad!「👏 还不错！」；全 <40 → keep it up!「💪 继续加油！」。用户更正：Authentic accent → impressive accent。
  · `lib/voice-feedback.ts`：`voiceFeedbackOf(parts)` → `{ key, emoji, text }`；优先级 全≥90 → 全<40 → 全<60 →
    最高维（同分按 韵律→精准→流利）；缺维不做「全部」判断。confirm 顶部那行「👍 第N次挑战」有分时换成
    这个 emoji + 文案，缺分才回退旧文案。人声用 Shihan / drama-3 的 6 条英文短句
    （旧人声生成脚本 + manifest 同步；脚本已随 B398 删除）；play.ts 的 CUE_SRCS / CUE_VOLUME 换新 key、旧 9 条音频删掉。
  · 「待确认战绩」胶囊 → `openPending` 也带 `voiceFeedbackKey`（不再只在 applyResult 新出分才带）；
    `queueVoiceFeedback` 原有的同提交 marker 去重保留（同一页面会话只播一次）。
  · 做完的标志：6 类优先级 / 边界 / 缺分单测；WXML 文案切换 + controller 两入口都有 key；
    旧 9 条音频删掉；typecheck / test / build 绿。

- [x] **B266** **加入页的输入框收成自研组件**（2026-12-17 用户定）
  · 新增 `ui-field`（字段行：标签 + 控件槽）、`ui-input`（单行）、`ui-textarea`（多行）；
    原生输入框的 value / placeholder / maxlength / focus / disabled / type / 事件全部由组件透传，
    样式只走 UnoCSS，组件 JSON 带 `styleIsolation: apply-shared`；
  · `profile-form` 的每一行改用 `ui-field`（头像 / 性别 / 昵称 / 年龄 / 简介），
    昵称 / 年龄 / 简介由 `ui-input` / `ui-textarea` 渲染（加入页与修改资料页共用同一份表单）；
    保留微信昵称输入（`type="nickname"`）、年龄数字键盘、简介自动增高与原有事件处理；
  · 守门测试钉住：事件透传、属性透传、「profile-form 不再有裸 input / textarea」和 JSON 注册；
  **做完的标志**：加入页 / 修改资料页不再直接写原生输入框；typecheck、相关单测与小程序 build 通过。

- [x] **B268** **jupin skill 支持中文金句翻译后入库生产**
  · 用户可直接粘贴中文原创/金句，skill 自动翻译成自然、适合朗读的英文候选，再按现行句库标准生成译文、难度、标签、tips、词表等；句子表确认后复用现有 build 生产流程。
  · 明确区分「用户提供的中文原句」与「机器生成的英文正文」；中文输入时译文直接沿用中文原句，不再二次翻译；英文输入的中文译文要简洁、有中文之美与共鸣感，避免直译腔。展示中文原句、英文候选及译文供用户审核；作者不可猜，版权 / 来源不清的内容需提示审核。
  **做完的标志**：直接输入中文金句可完成候选生成和查重；生成表经用户确认后，现有两音色音频 / timing / 封面 / 词表 / 静态预览流程可用；英文输入原流程不回归；测试通过。

- [x] **B268** **对齐器支持词内 Unicode 横线（receive—until）**（2026-12-17 用户）
  · 用户原句：plainWordsOf 按空白切成 22 个本地词，第 18 个是 receive—until；引擎把 em dash 当词边界拆成 23 段（receive / until）。旧 alignToWords 只按 ASCII '-' 拆，于是这里抛「对齐校验失败」。
  · alignToWords：先试整词对一段（引擎不拆时也能通过），否则按 Unicode 横线（Dash_Punctuation + U+2212）拆片段逐段消费，再合并回一个本地词（start=首段、end=末段）；本地词表 / 时间戳条数不变；硬校验不放松。报错序号改 1-based。
  · 回归：用户原句 22 词 / 23 段夹具必须通过，receive—until 覆盖 receive.start → until.end；既有连字符 / 缺段 / 错词用例保持通过。
  **做完的标志**：该句能完成对齐；fishaudio 单测、pipeline typecheck 通过。

- [x] **B270** **句库生产改成 jupin skill + admin 待发布 / 多环境发布**（2026-12-17 用户定）
  · 新 DSH skill `jupin`（触发：显式调用、jupin / 句拼 / 添加金句）：支持粘贴 1–N 句、金句网页 URL、RSS、quote 图片；
    先获取内容并拆句纠错，给用户一张句子表勾选；选中的才生成（两音色 TTS + 逐词时间戳 + 封面 + 词表等字段），存进本机 `content/pending/`，不写任何环境。
  · admin 新增「待发布」页：列待发布候选（含封面 / 试听 / 字段），勾选后选一个或多个环境（local / dev / prod）发布；
    发布按环境记状态，失败留草稿可重试。原 admin「新增句子」入口撤下，admin 只做查 / 改 / 发布。
  **做完的标志**：skill 能从粘贴文本 / 图片出候选表，用户确认后 pending 可见；admin 可勾选多环境发布成功；
    单测覆盖候选选择解析、pending 读写、封面纯逻辑；用 local 真环境冒烟过 pending → 发布；typecheck、测试通过。

- [x] **B271** **待发布草稿支持在 admin 本地移除**（2026-12-17 用户）
  · 待发布列表每行加「移除」；确认框写清：只删本机 content/pending 的候选 + 音频/封面，已发布到环境的句子不动、不下架。
  · 复用 `DELETE /api/pending/:id`；删后刷新列表，按钮在请求中不可重复点。
  **做完的标志**：待发布条目能在 admin 点移除并消失；已发布环境的数据不受影响；typecheck、文档检查通过。

- [x] **B272** **待发布草稿支持手工编辑后再发布**（2026-12-17 用户）
  · admin 待发布每行加「编辑」：可改 译文 / 难度 / 标签 / 挑战宣言 / 朗读建议 / 语法建议；正文、词表、音频、封面是生成快照，不在这里改。
  · `PUT /api/pending/:id` 只收这些字段并复验（难度 normalizeLevel、标签白名单、tips normalize、译文/挑战非空），写回 record.json 后刷新列表。
  · 已上线环境不会因编辑待发布记录而自动更新（沿用「已上线跳过」的发布语义）。
  **做完的标志**：待发布页面能编辑保存并稍后发布；非法值有明确报错；smoke 覆盖合法/非法更新；typecheck、文档检查通过。

- [x] **B273** **待发布草稿支持全量修改：正文 / 念法也改，派生自动重算**（2026-12-17 用户）
  · 编辑表单补英文正文与念法 instruction；保存仍走 `PUT /api/pending/:id`。
  · 改正文：id 按新正文重算（与已有 pending 冲突就拒）、重算词表 / 连读、重抓封面（失败沿用旧图并复制到新目录）、重生成两音色音频 + timing、清空旧 publishes、保存新记录后移除旧 id 目录。
  · 改念法：只重生成两音色音频 + timing；其他字段只改 record。词表 / 音频 / timing / 封面不手填，由正文 / 念法自动重算。
  **做完的标志**：编辑框可改正文和念法并保存；改正文后 id 变、词表 / 音频 / timing / 封面随之更新、旧 id 目录移除；smoke 通过；typecheck 过。

- [x] **B274** **待发布草稿与句库详情对齐：词表 / 封面 / 已上线重新发布覆盖更新**（2026-12-17 用户）
  · 「全量修改」= 句库详情里能改的项草稿都能改：补逐词编辑（音标 / 句重音 / 音节 / 句中义 / 发音技巧）与封面（上传 / URL / 自动重抓）。
  · 已上线环境再勾选发布不再跳过：用当前草稿快照覆盖更新字段 / 两音色音频 + timing / 封面，保持 `isActive`。
  · words 只对同一正文有效（改正文仍重算）；服务端复用 `validateWordTable` 校验；封面存待发布目录。
  **做完的标志**：草稿能改词表 / 封面；已上线环境重新发布能同步更新；smoke 通过；typecheck、文档检查过。

- [x] **B275** **草稿确认页归 skill：一次性临时页面，admin 只管句库**（2026-12-17 用户）
  · 新增 `jupin review --port 0`（tools/jupin/server.ts + web）：免登录列出草稿，提供全量编辑、选 1–N 条 × 一个或多个环境推送、loading、逐项结果、删除草稿、取消并关闭；远端有则更新、无则创建。
  · 页面是本次 skill 运行的一部分：用 `--port 0` 起临时端口，用户点「完成 / 取消并关闭」后进程自己退出，不做常驻服务；admin 清退「待发布」页和 `/api/pending*`。
  · 推送规则（同一套）：改正文 / 念法重算音频 timing；已有则覆盖更新，不存在才创建；每个环境失败互不影响，可重试。
  **做完的标志**：`jupin review --port 0` 输出临时 URL、页面可用、完成后服务退出；admin 无待发布入口；编辑 / 推送 / 结果 / 删草稿 / 取消 smoke 通过；typecheck、docs 过。

- [x] **B276** **jupin 改为 .jupin JSON + 静态预览 + 对话内推送（最终口径）**（2026-12-17 用户）
  · skill 的单次状态只落本地工程 `.jupin/`：`draft.json`、`pending/<id>/record.json` + 资产、`preview.html`。预览是统一模板的纯静态 HTML，无 webserver、无登录页、不属于 admin。
  · prepare 拆句后统一查 local / dev / prod；远程已有同 id 的候选标出并跳过生成。build 之后写出 preview。
  · 所有编辑 / 选择 / 推送都在对话里完成；用户说「推送」先弹 local/dev/prod 多选，再 `jupin push --ids --envs`。推送一律 `isActive=false` 草稿，编辑人员去 admin 上架；全成功后及时清理本批 `.jupin` 临时文件。
  **做完的标志**：`.jupin` 流程可用；静态预览生成；查重、草稿推送、清理 smoke；typecheck、docs 过。

- [x] **B277** **战绩分享卡：词块 + 译文按头部 / 底部之间的内容区自适应铺满**（2026-12-17 用户）
  · 用户：「现在分享战绩卡，我觉得词块的尺寸动态调整比较差，我希望词块 + 译文 区域能尽量填充满除去头部，底部，-40px- -60px 左右的范围内」。
  · 战绩卡原文不再固定从 48 往下逐级缩：以头部下方 48（y=168）到页脚上方 48（y=952）为内容区，
    在 96→16 里取能让「词块行 + 译文」完整放下的最大字号；词块四边内边距 / 横纵 gap 随字号等比缩放
    （48px 时仍是 8px / 2px）；译文仍 20px / 行高 34。
  · 剩余高度均分到词块行距与「译文之前」的间距（译文整组底边贴到 952，不压页脚）；超长句把译文截断并带 …
  · 做完的标志：26 句现有句子的字号落在 43–96、内容底边 = 952；短句不再大段留白、超长句不压页脚；
    canvas 测试覆盖字号随句长变化 / 内边距等比 / 译文贴底 / 与页脚间隔；金句卡不变；`pnpm check` 绿。

- [x] **B278** **战绩分享卡：词块间距固定 2px；内容区下沿改到页脚上方 72px**（2026-12-17 用户截图）
  · 用户：「词块之间的垂直,横向间距保留固定的2px，内容区容器的范围控制在页脚上方 72px」。
  · 字号 / 词块内边距仍随内容区自适应；词块之间横纵 gap 一律固定 2px（不再随字号缩放，也不参与分剩余高度）。
  · 剩余高度只留给词块→译文之间（译文底边贴到 y=928 = 页脚顶 1000 − 72）；无译文时不分。
  · 做完的标志：96px 时词块横纵 gap 都是 2；译文底边 928、距页脚 72；现有句子仍全放得下（实测字号 42–96）；
    测试 / build / 金句卡不回归。

- [x] **B279** **修逐词对齐：原文弯撇号 I’m 对不上引擎 i'm ⇒ 该词不标色**（2026-12-17 用户截图）
  · 用户：「为什么 I'm会存在不标色的情况？」。实例：文章原文 `I’m`（U+2019）而讯飞词表给 `i'm`（ASCII），
    `norm` 只留 ASCII 撇号 ⇒ 原文被归一化成 im、引擎是 i'm，LCS 对不上 ⇒ scored=false 不铺色。
  · 归一化在这唯一入口统一弯 / 全角撇号到 ASCII `'`（同根因也会影响结果页 / 词级明细的对齐）；
    不改切词与对照逻辑，真漏词仍不铺色。
  · ⚠️ 不是「句库生产没拆标点」：`plainWordsOf` 的 token 与 words / 评分下标必须一致（words 本来含标点，
    见 B137）；`I’m` 的撇号在词内，拆标点也不会改变它。
  · 做完的标志：`alignWordScores('I survived … I’m grateful.', [… "i'm" …])` 的 I’m 对上索引 6；
    shareCardTokensOf 里 I’m 照常 scored=true；shared / miniprogram 测试通过。

- [x] **B280** **标点类容器：不铺背景 + 50% 透明（分享卡 / sentence 两处）**（2026-12-17 用户）
  · 用户：「标点符号类容器，不要标背景色，且透明为50%」「这个在 sentence组件中也要应用这个规则」
    「我看是句库生产没拆标点符号导致的」。
  · ⚠️ 句库 `words[].text` 含标点是既定契约（与 plainWordsOf / 评分下标一一对应，B137 未做）——
    不改数据、不动下标；拆标点只在展示层（shared `splitWordPunctuation`，player 原 splitWord 收编）。
  · 分享卡：词块背景只包「词」（前后标点在外面）；前 / 后标点与纯标点 token 不铺背景、文字 50% 透明；
    无字母的纯标点 token 永不 scored。
  · sentence：personal-best 的 sentenceParts 走同一 split（此前 lead/trail 恒空，标点混在 word 里）；
    sentence-item 的 punct 分支已无背景 + opacity-50（规则落在这里），player 改共用 shared helper。
  · 做完的标志：分享卡 "grateful." 只剩 grateful 有背景 / "." 50%；纯标点 token 无背景；
    personal-best 的 <sentence> 同样；测试覆盖 shared split / canvas / sentence 守门；build 通过。

- [x] **B281** **sentence 组件自己拆词块（页面只传 word），拆词块统一走 shared 一个函数**（2026-12-17 用户）
  · 用户：「那你前端 sententce 组件要做好词块拆分，整个词块拆分建议你共享一个函数」。
  · `<sentence>` 内部新增 `viewParts`（observers + attached 同步）：把传入 `parts[].word` 里粘着的
    词首 / 词尾标点拆开、与已有 lead/trail 拼接；纯标点 token 进 lead。拆词块只走 shared
    `splitWordBlock`（内部复用 splitWordPunctuation；分享卡 Canvas 同一入口）。
  · 最佳战绩页只传原始 word（撤掉页面侧拆）；player 因 syllables 需要无标点词形仍保留 split。
  · 做完的标志：给 `<sentence parts=[{word:'grateful.'}]>` 渲染出 word='grateful' + trail='.'；
    标点无背景 + 50% 透明；sentence 组件不再靠调用页面预先拆；测试 / typecheck / build 通过。

- [x] **B282** **战绩分享卡：译文行高改 1.1（20px → 22px）**（2026-12-17 用户）
  · 用户：「战绩分享卡，译文的行高修改为1.1」。只改战绩卡：`BEST_TRANS_FONT=20` → 行高 22（=20×1.1），
    金句卡仍 24 / 34 不动。
  · 行高参与自适应字号 / 译文贴底计算；译文仍 20px / 50%、底边贴 928。
  · 做完的标志：战绩卡译文行距 22、金句卡不变；canvas 测试通过；build 通过。

- [x] **B283** **战绩分享卡：译文与词块间距固定 20px（不再吃剩余高度）**（2026-12-17 用户截图）
  · 用户：「译文和词块之间的间距要固定啊！」——当前译文被推到底，和词块隔了一大段。
  · 删掉「剩余高度都给词块→译文」的分配：译文直接跟在最后一行词块后 20px；字号仍按
    「词块 + 20 + 译文行数×22 ≤ 内容区高」取最大值；内容不再强撑到 y=928。
  · 做完的标志：任意句子的词块底 → 译文顶 = 20px；译文行高仍 22；测试 / build 绿。

- [x] **B285** **浏览态战绩胶囊：「分享战绩」按钮（24×24 点击区）→ 同一个 ActionSheet**（2026-12-17 用户截图）
  · 用户：「我想在浏览台的这个胶囊按钮上增加一个直接分享战绩的按钮：1. 点击整合胶囊到最佳战绩；
    2. 点击分享按钮（点击区 24*24px），弹出分享选择的 actionsheet」。
  · player 已参与胶囊右侧加 ui-button onlyIcon size="24px"（icon local:share）；内层 ui-button 的 catchtap
    吃掉点击，不冒泡到外层「整胶囊」ui-button（onOpenBest 不动）；新增 statechange kind=shareBest。
  · 页面收到 shareBest → shareBestRecordFromPage：复用 `shareBestRecord` 的 ActionSheet（分享最佳战绩 / 及语音）
    与出卡流程；首页也放同款隐藏 `<canvas type="2d" id="share-card-canvas">` 供真实字体 canvas。
  · 做完的标志：点胶囊主体进最佳战绩；点分享（24×24）只弹 ActionSheet；两页共用同一取 canvas + 分享 helper；
    测试 / build 绿。

- [x] **B286** **浏览态战绩胶囊：名次改 `No.N`（不带总人数）+ 分享按钮前 8px；左侧文案改「最佳：」**（2026-12-17 用户）
  · 用户：「1. 1/1 修改为：No.N, 和分享按钮之间预留8px的间距；2. 左侧文案简化为：最佳: 87.5」。
  · player.applyDock：rank → `dockRankText = rank > 0 ? 'No.' + rank : ''`（不再拼 `/总人数`，旧 dockRankTotal 删掉）；
    右侧 group gap 4rpx → 8px；左侧「最高分：」→「最佳：」。
  · 做完的标志：rank=3 时显示 `No.3`；No.3 与分享按钮之间 8px；左侧显示「最佳：87.5」；测试 / build 绿。

- [x] **B287** **首页推荐流：主权重改成「没刷到过 × 累计参与人数」，并接上英语水平 / 历史完播率**（2026-12-17 用户定）
  · 用户原话：「优先推荐用户没刷到过，但参与人数多的句子，本质上这个条件的权重因子最大」；参与人数是**累计、去重**，不混播放量。
  · 加权：`没刷到过 × 参与人数归一` 0.5（最大）；`users.level`（旧代码写死目标 B2，从未真读这个字段）0.2；各难度档历史完播率 0.12；新鲜度 0.05 / 到期复习 0.08 / seed 小随机 0.05。去掉按固定配额的三个池子。
  · 一并修：热度分被 freshRows 先到覆盖成 0（hot 只在 hotRows 行里，merged.has 直接 return）；Gumbel 噪声 0.35 把所有权重差都盖掉（改 0.04）。
  · `cutoff` 快照扩大：`firstSeenAt <= cutoff` 才算「刷到过」；参与人数 / 完播统计也截止到 cutoff。性别不进排序（无可用的偏好信号）。
  **做完的标志**：`services/playlist.ts` 与单测覆盖「没刷到过 × 人多 > 其余」「users.level 生效」「历史完播率生效」；typecheck / test / check:docs 通过（`plan:status --strict` 的既有旧记录报错与本任务无关）；commit 带 `plan B287`。

- [x] **B288** **推荐顺序纠偏：没刷到过的按参与人数硬排在前；老句重读每 N 条穿插 1 条（最久没参与 → 人多）**（2026-12-17 用户定）
  · 用户原话：「你没搞对顺序吧，我认为一律以先上用户没读过的句子，参与人数高的更优先，然后老句重读可以没N条穿插一条，优先推荐最近参与时间较久了，参与人数多的。」
  · 去掉加权求和：第一层 = 没刷到过的句子（cutoff 前无 article_views 行）一律先上，按累计参与人数 desc → 并列才用个人适配度（level / 历史完播率 / 新鲜度 / 到期）→ seed 噪声；第二层 = 已刷到过的老句：每 `REREAD_EVERY` = 5 条新句后穿插 1 条，按「距上次参与 / 刷到最久 → 参与人数 desc → 适配度」；新句用完接剩余老句。`lastTouchedAt` = 有 participations.lastAt 用 lastAt，否则 articleViews.lastSeenAt。
  · 去掉 Gumbel 噪声与「opportunity 权重 0.5」；W 只剩并列细排权重。freshScore 的 now 由调用方传入（不再逐调用 Date.now ⇒ 同 seed 结果不稳）。
  **做完的标志**：orderPlaylist 单测覆盖「没刷到过一律在前」「没刷到过按参与人数排（level 不反超）」「每 5 条新句插 1 条老句、新句用完接老句」「老句按最久未参与 → 参与人数」；typecheck / test / check:docs 通过；commit 带 `plan B288`。

- [x] **B289** **封面改 1:1 正方形：只做首页全屏背景；详情页不再显示封面图**（2026-12-17 用户定）
  · 封面生产（jupin build / fetch-covers / admin 手工换图）统一**居中裁成正方形**：full 1280×1280、thumb 640×640；
    meta 的 width / height 记实际尺寸；jupin 静态预览的缩略图框也改正方形。
  · 首页句子屏 `<sentence-cover>` 用 `aspectFill`：正方形在竖屏下按高度铺满、横向居中裁，不拉伸。
  · 句子详情页删掉顶部整宽封面图（连带只供它的 coverColor / coverCredit / coverPageUrl / onCoverCredit 与视图字段）；
    分享金句卡 / 分享缩略图里的封面底图不动（详情的 `coverUrl` 仅留给金句卡）。
  · 已上 dev 的 0ccc5ed44921370c：按原图重裁 1:1（1280×1280 / 640×640）并更新 dev 封面（仍是已上架状态）。
  **做完的标志**：新生成 / 手工上传的封面都是 1280×1280（thumb 640×640）；详情页 WXML 里没有封面 `<image>`；
    首页背景仍按 `aspectFill` 铺满；preview 正方形；SKILL.md 的封面尺寸同步；typecheck / test / check:docs 通过；commit 带 `plan B289`。

- [x] **B290** **能量页道具图恢复：三档无限能量包用用户给的 1D / 1M / 1Y 图；补上 ui-icon 注册**（2026-12-17 用户）
  · 用户：「图片发你了，1D是单日的，1M是一个月的，1Y是一年的」。
  · B128 把商品图换成 `<ui-icon>` 时没把 ui-icon 注册进 energy.json ⇒ 道具图 / 余额环图标 / 帮助问号全空白；
    `src/assets/energy/{1d,1m,1y}.png`（200×200，用户给的图）按商品码挂回卡片，认不出的码退回 ∞ 占位块；
    energy.json 与 cookies.json（同一个漏注册）补 `ui-icon`。
  · 加守卫测试：wxml 里用到的带连字符组件必须在自身 / 全局 usingComponents 中登记。
  **做完的标志**：能量页三档显示各自的 1D / 1M / 1Y 道具图；ui-icon 三个图标恢复；守卫测试覆盖该漏注册；
    typecheck / test / check:docs 通过；commit 带 `plan B290`。

- [x] **B291** **加入页 / 修改资料页改版：统一表单规格、头像与下拉组件、条款和提交 loading**（2026-12-18 用户定）
  · 按用户给的两张「加入句拼」图重排：四块（头像 / 表单 / 条款 / 按钮）纵向 `gap=xl`，按钮用 `ui-button` 的 `lg + accent`；
    底部两行说明 `text-xs`，固定在底部安全区上方 16px；
  · 输入行统一 `text-sm`、可输入高度 32px、label 槽最小 72px / 宽 24%、行 `gap=sm`、`py=sm / px=xs`；
    错误项 label 变红（统一组件 prop）；
  · 头像选择器 88×88、中间 `<plus>` 24×24；下拉箭头统一 `<Dropdown>` 12×12 装在 24×24 居中容器；
    头像 / 下拉 / 条款 / 字段行均组件化；加入页补上性别、年龄（选填）与必勾服务条款，
    修改资料页继续保留简介；昵称必填且 10 字内；
  · 统一校验失败时确认按钮 disabled；提交时按钮 loading、导航栏 loading（返回位置换 spinner 且禁止返回）、
    全部表单控件 disabled；失败 `wx.showToast('加入失败')` 并释放状态；成功回首页并 toast「恭喜你成为句拼的一员」。
  **做完的标志**：两页布局与组件规则一致；规则单测 + WXML 守门测试 + 小程序 build / typecheck / test / check:docs 通过；
    commit 带 `plan B291`。

- [x] **B292** **ui-button 禁用态：去掉渐变，边框透明度与背景一致**（2026-12-18 用户定）
  · 所有 variant 的 disabled 态都不画背景渐变；fill / glass 用同一个 `--ub-disabled-alpha`
    同时计算背景与边框（50% / 2.5%），outline / ghost 的背景与边框都明确为 `transparent`。
  **做完的标志**：`ui-button` 禁用态样式守门测试覆盖所有 variant 与共用 alpha；小程序 build / typecheck / test 通过；
    commit 带 `plan B292`。

- [x] **B293** **修改资料页去条款 / footer，改显示加入时间；头像文案按状态切换**（2026-12-18 用户定）
  · `profile-form` 的条款与 footer 只在加入页（registerMode）显示；修改资料页在原条款位显示一行灰字
    「加入于YYYY年M月D日 HH:mm」，时间来自 `/api/user/me` 的 `createdAt`（服务端用户行创建时刻，按北京时间）；
    修改资料页不再为固定 footer 预留 160rpx。
  · `ui-avatar-picker` 去掉固定「头像」label：无头像显示「添加头像」，已有头像显示「修改头像」；`aria-label` 共用同一句。
  **做完的标志**：接口类型 / OpenAPI / 服务端响应都带 `createdAt`；加入页仍有条款与 footer，修改资料页显示真实加入时间灰字；
    头像两种状态文案正确；相关单测、typecheck、build、check:docs 通过；commit 带 `plan B293`。

- [x] **B294** **加入页 / 修改资料页入口互斥：已加入去资料页，未加入去加入页**（2026-12-18 用户定）
  · 新增 `lib/profile-entry.ts` 入口守卫：`session === 'ready'` 时才判断；已加入打开 join → `replace` 为修改资料页，
    未加入打开 edit-user → `replace` 为加入页。pending 等 store 广播，unknown 不跳（与 auth 三态口径一致）。
  · 第一次身份明确后停止观察：未加入用户在加入页注册成功后继续走成功回首页，不会被守卫误送去修改资料页；
    两页 onLoad / onShow 接守卫，onUnload 退订。
  **做完的标志**：纯决策与 store 广播测试覆盖双向跳转、pending/unknown、注册成功不误跳、退订；
    小程序 typecheck / test / build、check:docs 通过；commit 带 `plan B294`。

- [x] **B295** **修改资料页：没有任何有效改动时保存按钮 disabled**（2026-12-18 用户定）
  · 表单记录载入时的有效值快照（昵称 / 性别 / 年龄 / 简介）；修改资料页只有校验通过且
    **当前有效值相对快照有改动**（或本次新选了头像）才让 `canSubmit=true`。昵称 / 简介比较 trim 后的值，
    年龄比较提交用的周岁整数，只在简介显示时比较简介；加入页不受 dirty 限制。
  · 选新头像、改简介后也重算按钮状态；年龄非法（ageError）不得放行。
  **做完的标志**：dirty 纯规则与表单接线测试覆盖「未改动 / 改回原值 / 只加空格 → disabled」、「任一有效改动 / 新头像 → enabled」、
    加入页不受影响；小程序 typecheck / test / build、check:docs 通过；commit 带 `plan B295`。

- [x] **B296** **修改资料保存成功：留在当页 toast，不跳页，并把新值设为 dirty 基线**（2026-12-18 用户定）
  · `edit-user` 的 `onSaved` 不再 navigateBack / reLaunch，只 `wx.showToast({ title: '资料修改成功', icon: 'none' })`。
  · 表单保存成功后把当前昵称 / 性别 / 年龄 / 简介写回 `initialProfile`、清 `avatarPath` 并立刻 `canSubmit:false`，
    再 `refreshValidation`：页面留下时按钮回到无改动 disabled，再次修改才会重新可点；加入页流程不变。
  **做完的标志**：页面保存测试断言只 toast 不导航；表单测试覆盖保存后基线重置；小程序 typecheck / test / build、check:docs 通过；
    commit 带 `plan B296`。

- [x] **B297** **词典面板发音图标跟随字体色**（2026-12-18 用户反馈）
  · 词头右侧发音按钮的 wrapper 用 `text-page-on`（播放中 `text-accent`）并设 `--btn-bg:currentColor`，
    ghost `ui-button` 的颜色取外层字体色，不再用固定 `primary`；图标仍用 `local:sound`。
  **做完的标志**：词典面板发音图标常态为页面字体色、播放中为 accent 并闪烁；相关测试 / 小程序 build / typecheck 通过；
    commit 带 `plan B297`。

- [x] **B298** **停止生成挑战宣言（challenge）：skill / 新生成句不再产出，数据库留空**（2026-12-18 用户定）
  · 用户：「现在句库中每次都要生成一句挑战宣言，我个人认为没必要。现在用不上了，可以skill中去掉这个字段生成，数据库中留空即可」
  · `article-meta.ts`：LLM 提示词 / 输出 schema 去掉 challenge；`ArticleCandidate` 去掉 challenge；
    朗读建议的提示词改成不依赖 challenge 的独立文案（仍按难度档位定开场语气）；admin「批量新增」共用这一入口，一并停止。
  · jupin：候选 → 草稿 → 推送都不再带 challenge（`PendingRecord` 去掉该字段；`pendingProblems` 不再要求挑战宣言）；
    admin 批量新增候选也去掉挑战宣言输入框。**DB 的 challenge 列与存量值不动**（新句留空 null）。
  **做完的标志**：`gradeArticles` 返回的候选没有 challenge；jupin pending 记录/预览没有 challenge；
    新句 PUT 不带 challenge（新行 DB 为 null）；旧句 challenge 列与值不改；typecheck / test / check:docs 通过；commit 带 `plan B298`。

- [x] **B299** **学习建议升级：朗读技巧 / 语法理解各 3–5 条、内容更具体**（2026-12-18 用户定）
  · 用户：「我觉得现在的朗读技巧，语法理解上我觉得写得太简单了」＋例：
    朗读「把 to 的发音简化为 t，会让连读更顺畅」「from it 的 m 和 it 连起来读成 mit，听感更自然」；
    语法「从结构上看就是标准的主谓宾，XXX 是主语，XXX 是谓语，XXX 是宾语，其他本质都是修饰词」；
    「一般根据句子的复杂度各自拆分为 3-5 条 tips」。
  · `article-meta.ts` 的 tips 提示词重写：reading 改成 3–5 条**具体发音技巧**（哪几个词 + 实际怎么读 + 为什么更顺 / 更有韵律；
    弱读 / 省音 / 连读 / 重音 / 停顿 / 语调）；grammar 改成 3–5 条**结构拆解**（先主谓宾 / 主系表等骨架，再讲从句 / 修饰 / 时态…）。
    旧的「一句 100 字朗读建议 + 跟挑战宣言拼段 + 按档位开场白」那套口令删掉。
  · `normalizeTips` 上限 6 → 10（两类各最多 5 条）；客户端详情页按「朗读技巧」「语法理解」分组、编号 1. 2. 3. 展示；
    admin 批量新增候选 + 句库详情支持多条 tips 的查看 / 编辑（每行一条，不丢多条）。
  · 实跑 `jupin prepare` 2 句：A2 句 4 reading + 4 grammar；B2 句 4 + 5；候选里没有 challenge。
  **做完的标志**：提示词要求两类各 3–5 条并给出具体写法示例；`normalizeTips` 能收两类各 5 条（共 10）；
    详情页两类分组编号显示；admin 候选 / 详情多条编辑不丢条；typecheck / test / check:docs 通过；commit 带 `plan B299`。

- [x] **B300** **句子屏 / 句子详情：译文尾部显示作者署名，并给署名留出高度**
  · 用户：「如果存在这个字段，我希望在译文的尾部增加一个：— name」；
    「要考虑控制好词块区域的高度，要在按钮容器上方面的空白区域能够显示完整」。
  · 已有 `author`（`articles.author`）非空时，把译文显示成 `译文 — 名字`；没有署名不补任何符号。
    句子屏的字号预算把译文（含署名）与底部动作行一起扣掉，词块区不能把译文 / 署名挤到按钮容器里；
    译文的 `max-height` 也不再写死 400rpx，而是按它自己折出来的行数给足，不截断署名。
  · 句子详情页的译文同样带署名。
  **做完的标志**：有 `author` 的句子在句子屏 / 详情页译文尾部有 `— name`，无 `author` 原样；
    长译文 / 长署名的字号变小且译文完整可见；新增字号预算 / 展示单测，typecheck / test / check:docs 绿；
    commit 带 `plan B300`。

- [x] **B301** **作者署名改成独立 inline-block（不是拼进译文文本），译文行高降到 1.6**
  · 用户：「author 单独做成一个inner-block, 一行放不下就折行，译文区域的行高可以减小一点」。
  · 「— name」单独 `<text class="inline-block">`（与译文间距 `ml-[0.35em]`），与译文同为 1.6 行高；
    译文最后一行放得下就同行，放不下整块折到下一行，太长时块内再折。
  · 高度预算 / max-height 的折行估算跟着改成 inline-block 规则，行高 44.8rpx；句子详情页同样。
  **做完的标志**：两处译文署名都是独立 inline-block；1.6 行高；预算单测覆盖同行 / 折行；
    typecheck / test / check:docs 绿；commit 带 `plan B301`。

- [x] **B302** **「待确认战绩」只认当前最佳战绩：低分未确认不再变成僵尸胶囊**
  · 用户：「怎么local环境老是会无端出一些待确认的胶囊？？？这里肯定有逻辑问题，你好好查一查」。
  · 查本地库：确实有 `scored` 未确认的提交；其中两条低于当前最佳（`cookies_earned=0`），
    但 `pendingSubmissionOf` 取「所有未确认里最近的一条」—— 出分即算数之后，低分重读
    既不改变战绩也没有饼干可领，却仍被画成「待确认战绩」，确认旧的一条还可能顶出下一条。
  · 改成只看 `participations.bestSubmissionId` 指向的**当前最佳战绩**那条：
    `status='scored'` 且 `confirmed_at IS NULL` 才是 pending；当前最佳确认后，
    其他低分的未确认提交不会再被翻出来。`pending_submission_id` 列只是遗留写法、不是读口径。
  **做完的标志**：低分未确认不再出现待确认胶囊；当前最佳未确认照旧提醒；
    派生判据有单测；typecheck / test / check:docs 绿；commit 带 `plan B302`。
  · ⚠️ 2026-12-18 用户纠正：待确认看参与行状态（`status` / `pending_submission_id`），
    不是 `bestSubmissionId`；已被 **B303** 改回。

- [x] **B303** **纠正 B302：待确认战绩由参与行状态决定（`status='pending'` + `pending_submission_id` 指针）**
  · 用户：「现在难道不是在分值拿到后，点击“更新最佳” or "保留最佳"去改变participation的状态？
    来判断这条参与上是否有未确认的submission?」
  · 不该拿 `bestSubmissionId` 当待确认判据（B302 错了）。参与行自己的状态才是来源：
    每次提交出分 → `status='pending'` + 指针=这一条；点「更新最佳」或「保留最佳」→ confirm
    → `status='confirmed'` + 指针清空。
  · 修 `ensurePendingParticipation` 的 `onDuplicateKeyUpdate` 漏写 `status='pending'`；
    两处读取按参与行状态 + 指针取待确认（分数从指针那条 submissions 取）；
    不再从 submissions 里按 createdAt 挑「最近的未确认」—— 那样会把旧的未确认一直翻出来。
  **做完的标志**：读取只用参与行状态 / 指针；提交会切回 pending、确认会清空；
    单测 / typecheck / test / check:docs 绿；commit 带 `plan B303`。

- [x] **B304** **待确认只读 participation.pending_submission_id：有值就显示胶囊，空就没有**
  · 用户：「participations 有一个 unconfirm 的字段，直接存待确认的成绩单 ID；拉取句子的
    participation，有这个 ID 就把首页按钮显示为待确认成绩的胶囊，为空就代表没有待确认」。
  · B303 读口径仍叠了 `status='pending'` 条件；按用户口径简化成**只看
    `pending_submission_id` 这一个指针**（代码里就是这个名字，不是 unconfirm_id）。
    两处 participation 读取都带出 `pendingRef`，`withPending` 只拿指针去取分数；
    提交时写指针、确认时清空不变。
  **做完的标志**：待确认判断只依赖 `pending_submission_id`；存在 / 空 / 残缺分支有单测；
    typecheck / test / check:docs 绿；commit 带 `plan B304`。

- [x] **B305** **出分与提交战果拆成两阶段：出分只出成绩单，确认才结算并替换最佳**
  · 用户 2026-12-18 同意「两阶段」：提交 → 讯飞 → 有效才写 submission + pending 指针
    + attempts+1；用户点确认（更新最佳 / 保留最佳 同一个接口）才清指针、算饼干、连战、
    替换最佳（≥ 已确认前高）、写流水、返回 flash 数据。连战归属日仍用 `created_at`。
  · `countedAsRecord()` 改回 `confirmed_at IS NOT NULL`（榜单 / 前高 / 饼干分位）；
    `computeParticipation` 拆分：attempts/firstAt/lastAt 数所有 scored（含待确认），
    best/worst/cookies 只算已确认；`settle` 从 finalizeScored 移到 confirm（先 mark confirmed
    再 settle，再 claimCookies，再 syncParticipation）；sweep 只补已确认未结算。
  · 顺手修 `freshConfirm` 的 affectedRows 读取（drizzle MySQL 返回数组，原来读
    `.affectedRows` 恒 undefined → `recordConfirmationStats` 不跑、待确认指针不清）。
  **做完的标志**：出分不改 best/榜单/饼干/连战；确认后最佳才可能变更、pending 清空、
    cookies/streak 入账；临时用户端到端验证通过；typecheck / test / check:docs 绿；
    commit 带 `plan B305`。

- [x] **B307** **本地 dev 容器：迁移前等 MySQL 可连接（Docker 重启后 api 比 db 先起来）**（2026-12-18 报）
  · 现象：`pnpm dev:docker` 的 api 容器报 `drizzle-kit migrate` → `ECONNREFUSED 192.168.165.2:3306`；
    时间戳显示 `jushuo-api` 比 `jushuo-db` 早 1.2s 启动（Docker 重启并行拉起容器时
    compose 的 `depends_on: service_healthy` 没兜住）。
  · `apps/server/docker-entrypoint.dev.sh` 在 migrate 之前用 node `net` 轮询
    `DATABASE_URL` 的 host:port，1s 一次、最多 60s，连上才往下走。
  **做完的标志**：db 晚起时 entrypoint 会等（不超过 60s）再迁移；正常启动多一行「数据库可连接」；
    `sh -n` 通过；commit 带 `plan B307`。

- [x] **B310** **回退首页背景乐电台（B306 / B308 / B309）**（2026-12-18 用户定）
  · 用户：「算了，把背景音乐功能关掉，没多大意义，回退到这个功能之前」。
  · 删除新增的 radio 模块 / 测试 / 音频素材 / 生成脚本；
    把 player / index / webaudio / guard 的改动恢复到加功能之前 `b72e57eb`；PRD 删掉 §7.1d。
  · 保留 B307（dev 容器等 MySQL）不变。
  **做完的标志**：全仓库搜不到背景乐 / radio 残留；`git diff b72e57eb` 只剩 B307 那三处改动；
    typecheck / test / build / check:docs 通过；commit 带 `plan B310`。

- [x] **B311** **支付到账：微信侧已付款状态 2 / 3 / 4 都走幂等发货**
  · 2026-12-17 Android 沙箱单：支付成功后 1 秒微信侧 `query_order.status` 就从 2 变成 3（发货中），
    而 `syncOrderFromWx` 只认 2 ⇒ 5 次 check 全 `delivered:false`、用户已付款但能量没到。
  · 修：`isXpayPaidStatus(2|3|4)` 判「已付款」，是否真的发仍由 `deliverOrder` 的行锁 + `payments.status` 幂等兜；
    `xpay.test.ts` 加状态用例 + 源码守门（不许写回只认 2）。
  **做完的标志**：单测通过、typecheck 通过；commit 带 `plan B311`。

- [x] **B312** **修 `deploy --image` 的 `--libraryImage`：CLI 要的是 Tag，不是完整 ImageUrl**
  · 2026-12-18 实测：docker push 成功、镜像也进了 `DescribeCloudBaseRunImages`（Tag=`788d9eb14ed8`），
    但脚本把完整 `ccr.../repo:tag` 传给 `--libraryImage` ⇒ CLI 用它跟 `Images[].Tag` 比 ⇒ 报「镜像不存在」。
  · 修：只传 `:` 后面的 tag；注释写清这个 CLI 契约。
  **做完的标志**：`--image` 部署能过；commit 带 `plan B312`。

- [x] **B313** **修 `deploy --image` 的镜像架构：本机 docker build 要显式 `--platform linux/amd64`**
  · 2026-12-18 实测：Apple Silicon 上 `docker build` 默认出 linux/arm64 镜像，
    推到云托管后容器起不来（只报 initenv.sh 的 `cannot exec in a stopped state`）⇒ 版本卡在 creating。
  · 修：docker build 加 `--platform linux/amd64`；注释记清症状。
  **做完的标志**：`--image` 部署的版本 normal、`/health` 的 build sha 是本提交；commit 带 `plan B313`。

- [x] **B314** **推荐顺序再纠偏：按「参与过」分桶；没参与过的按人数；参与过的每 5 条穿插，被超越的最优先**（2026-12-18 用户定）
  · 用户原话：「用户没有参与的句子一律优先，用户没参与过的句子中，参与人数（热度）因子最大；用户参与过的句子，间歇性穿插强化，最大优先级是用户参与过，但是排名被超越的那种。」
  · 把 B288 的「没刷到过（article_views）」改成「没参与过（已确认 participation）」：没参与过的一律先上，按累计已确认参与人数 → 并列才个人适配度；参与过的（已确认）每 REREAD_EVERY=5 条穿插 1 条：被超越（当前名次 > last_rank；无快照退化为当前名次 >1）→ 距上次参与最久 → 参与人数 → 并列。`participants` 计数、hot 召回 join 都加 confirmedParticipation；新增窗口函数批量算当前名次。
  **做完的标志**：playlist 单测覆盖「没参与过一律在前」「没参与过按参与人数（level 不反超）」「每 5 条插 1 条参与过的」「被超越的最优先」「被超越后距上次参与→参与人数」「wasOvertaken」；typecheck / test / check:docs 通过；commit 带 `plan B314`。

- [x] **B315** **支付自动到账兜底：容器内 crond 每分钟调 `/api/cron/sweep`；只回查近 1 小时的 pending**
  ⚠️ 原写 B314 —— 与并行进行的 playlist 任务撞号，改 B315（B314 归 playlist）。
  · 之前 dev 一直接不到平台发货推送、也没有任何定时触发器 ⇒ 支付后立刻退出小程序只能永远 pending。
  · 按云托管官方做法在容器内起 busybox crond（Dockerfile `crond -b` + `tools/cron-sweep.crontab`），
    `tools/cron-sweep.sh` 从 PID1 environ 取 `CRON_SECRET` → wget 本机 `/api/cron/sweep`；
    同一路由同时跑 `sweepStaleSubmissions` 与 `sweepStaleOrders`。
  · `sweepStaleOrders` 加 1 小时年龄上限（更老的废单不再每分钟打微信）；`minAgeMs=3min` 不变。
  · `/health.cron.lastSweepAt / lastSweepOk`（进程自述）：cron 打的是 localhost，云托管 accesslog 看不到它。
  **做完的标志**：`/health.cron.lastSweepAt` 每分钟在涨；无 pending 时 checked=0；typecheck/test 绿；commit 带 `plan B315`。

- [x] **B316** **无限能量「已激活」flash：玻璃 ∞ + 红蓝渐变持续流动 + 正面机位 + 能量页接入 + ui-kit 入口**
  · 新 scene `infinity`：程序化环带（Gerono 双纽线扫掠圆角矩形截面 + z 轻扭转），
    内层 ShaderMaterial 红/紫/蓝/青沿 uv.x 用 uTime 持续流动，外层玻璃壳（菲涅耳 + 高光 + 虹彩边）；不依赖 transmission / WebGL2。
    seam 复制顶点让 uv 0→1 连续（位置 / 法线从闭合拓扑抄）——第一版 uv 回绕会在环带出现亮线。
  · `infinity` 的 home 机位 **side=0（正面）**；enter / transit / leave 的时长与弧线同通用 flash（f3*Pose 加 kinds 参数），其它 scene 不动。
  · `infiniteEnergyFlashStep(until)` 共享 title「无限能量已激活」/ desc「YYYY年MM月DD日HH:MM失效」/ scene infinity / 深紫底暖白；
    能量页：waitPassArrival 返回新截止时间 → show → clicked → hide → done；没到账不弹，闪屏失败回落 toast「无限能量已开通」；
    注册 flashies-three + placeholder + preloadRule；ui-kit 的 flashies 小节加「打开『无限能量已激活』flash」测试入口（单屏）。
  **做完的标志**：∞ 预演截图无 seam、红蓝渐变在流；miniprogram typecheck/test 通过；commit 带 `plan B316`。

- [x] **B317** **无限能量 flash 的 ∞ 造型重做：方形玻璃条扭转 + 中段明确相交**（用户 2026-12-18：「太丑了！」）
  · B316 那版截面太圆、像一根粗管。这一版把截面改成接近方形的超椭圆（.19 × .07，指数 .18），
    并绕切线按 `TWIST_AMP=0.9·sin t` 来回扭 —— 是**一块方形玻璃条被拧成 ∞**；
    z 的 `.20·sin t` 继续让交叉处一前一后，从正面看**中间两段明确相交 / 叠压**。
  · 颜色渐变 / 玻璃壳 / 正面机位 / 能量页接入 / ui-kit 入口沿用 B316。
  **做完的标志**：预演截图是「扭了方玻璃」的 ∞、中段可见交叉；miniprogram test / typecheck / build 通过；commit 带 `plan B317`。

- [x] **B318** **无限能量 flash 的 ∞ 按用户新参考图精确复刻**（2026-12-18 用户：「准确复刻这个形状」）
  · 参考图（800×800，深色背景）：∞ 外包围盒 489×254 px（宽:高 1.925）、带宽 84 px、两洞各 109×87 px
    （洞心 x=±106、y=0）、交叉在原点。旧 B317 的「方玻璃扭转」整条作废。
  · 中心线改成 Gerono 族 + 谐波修正：`x=cos t`、`y=(0.85587 − 0.25716·cos2t + 0.057284·cos4t)·sin t·cos t`，
    扫圆角带（半宽 0.2051、半厚 0.10、超椭圆指数 0.55）→ 与参考 mask 的 IoU **0.984**。
    z 错开 `Z_SEP=0.06`（t≈π/2 段在后、3π/2 段在前）→ 左上→右下那段压在上方，与参考同向。
  · 截面去掉扭转；`infinityCenter` 加 z 的前后偏置；测试换成「参考图的宽高比 / 交叉 z 顺序 / 对称」。
  **做完的标志**：预演与参考并排形状一致（宽高比、带宽、洞位）；miniprogram test / typecheck / build 通过；commit 带 `plan B318`。

- [x] **B319** **无限能量 flash：去掉外圈描边，改单层菱形截面玻璃带**（用户 2026-12-18：「为什么非要周围放一个边线？直接做成菱形的玻璃质感的无限环不行？」）
  · 删掉两层网格（内层渐变 + 外层玻璃壳）→ **只留一层**；删掉玻璃的菲涅耳亮边（那圈「边线」就是它）。
  · 截面改菱形：四个尖面 (side=±W,z=0)/(side=0,z=±D)，半宽 0.2051、半厚 0.12。
    几何按「4 条切面 strip」建（t 方向共享顶点 → 面内平滑；棱线处各面独立 → 硬棱），
    不再是一个整网格的非索引三角面；seam 两排法线抄成同一份（否则最右点有细微接缝）。
  · 着色器：流动红紫蓝青渐变（uv.x + uTime）+ 两盏定向光 + 高光（菱形切面明暗 + 棱线），无 rim。
  · 形状仍是 B318 的参考图拟合（IoU .984）；测试改为断言「单层网格 / 硬棱法线不同 / seam 法线一致」。
  **做完的标志**：预演没有一圈亮边、带子两个切面可见；miniprogram typecheck/test/build 通过；commit 带 `plan B319`。

- [x] **B320** **无限能量 flash：玻璃外壳 + 红蓝液体循环流动 + 形状自转**（用户 2026-12-18：「我需要这个柱状是玻璃质感，红色蓝色液体在这个容器中循环流动，然后这个形状自己转动」）
  · 回到两层：外层透明玻璃壳（菲涅耳掠射 + 高光 + 双面 + depthWrite=false，alpha 0.035 起；
    不是 B318 那圈硬描边），内层 0.8 倍截面液体；玻璃 renderOrder 2 → 液体之后。
  · 液体：uv.x 沿环 + uTime 的循环波形（红→紫→蓝→青）+ 截面 v 上的晃动；wobble 相位必须用
    around 的整数倍频率（否则 u 的 0↔1 seam 处不连续，实测一条硬线）；uv.y 改成 (f+r)/4 让 v 走满一圈。
  · 自转：`art.rotation.y = t * INFINITY_SPIN_SPEED (0.9)`（与奖杯同一做法：转 art 不动 root）。
  · 形状仍是 B318 的参考图拟合（IoU .984）。测试：两层网格 / 玻璃透明双面不写深度 / 内层更小 / rotation.y 跟 t。
  **做完的标志**：预演可见透明玻璃壁里液体在流、不同 t 形状在转；typecheck/test/build 通过；commit 带 `plan B320`。

- [x] **B321** **无限能量 flash：加厚 + 液体切面吃光 + 空间阴影**（用户 2026-12-18：「这个形状没有厚度？？？还有这个形状透视到空间中没有阴影？」）
  · HALF_DEPTH .12 → .16（总厚 .32 vs 带宽 .41）；液体着色器加 N·L 明暗（之前只有 uv 颜色，没有法线光照 → 转起来像纸片）。
  · 阴影：共享主光（VSM）把 ∞ 的影子投到 ShadowMaterial 接收面上。⚠️ 水平地面不行 ——
    flash 相机俯角只有 9.2°，水平面侧视只剩一条线、且被 ∞ 自身挡住（实测）；
    改成竖在身后的背景墙（PlaneGeometry 4.2×3.2 @ z=-.25），影子落在图标下方 ≈ .38。
    平面挂 root（不转），随 uFade 淡出；liquid/glass 网格 castShadow=true。
  **做完的标志**：预演能看到切面明暗与影子；typecheck/test/build 通过；commit 带 `plan B321`。

- [x] **B322** **无限能量 flash 第三版：圆润单层玻璃体 + 与饼干同 fit/棚灯**（用户 2026-12-18 实拍反馈：「边角太锐利」/「玻璃和内部彩色材质割裂，圆环本身就是玻璃」/「位置及阴影不对，参考饼干的位置和打光角度」）
  · 截面回圆润：超椭圆功率 0.62、半宽 .2051、半厚 .15（.15→总厚 .30+错开 .12=.42）；一个闭合网格 + 平滑法线
    （seam 法线抄同一份）；硬棱菱形 / 4 面 strip 整条删除。
  · 单层玻璃体：删掉内芯 + 玻璃壳两层；颜色渐变就画在这层玻璃上（红/紫/蓝/青沿 uv.x 流 + v 方向 wobble），
    alpha 0.88→1 掠射微透；打光用共享棚灯方向：key (0,3.04,1.6)、fill (1.72,.32,2.48) + 高光 + 菲涅耳泛白。
  · fit：infinity 正面机位 (side=0) 到相机 3.44 vs 通用 4.14 → `shared-stage.slotFor` 对 infinity 乘
    `F3_FRONT_HOME_DIST / F3_SIDE_HOME_DIST`（≈.832）→ 屏幕宽 65% 画框 = 饼干同宽；中心同锚点（≈23.3%）。
  · 阴影：主光 VSM 投到身后竖着的 ShadowMaterial 墙（z=-.30、opacity .30、挂 root 不转、随 uFade 淡出；castShadow）。
  **做完的标志**：预演边角圆润、单层玻璃体、大小位置与饼干一致、影子可见；typecheck/test/build 通过；commit 带 `plan B322`。

- [x] **B323** **无限能量 flash 接入能量页：theme 底 #502C8E + 标题「无限能量激活」**（用户 2026-12-18）
  · 能量页已有链路（B316）：购买无限能量包 → waitPassArrival 拿到新截止时间 → showInfiniteFlash（scene infinity）→ 点「我知道了」→ hide → done。
  · 文案/配色统一在 `lib/flashies-steps.ts`：`INFINITE_ENERGY_BG` #1B123C → **#502C8E**；title「无限能量已激活」→ **「无限能量激活」**。
  · 另一对话的 flash 修改（柔影 canvas 贴图 / 入场 110ms liquid-glass-flow 音效 / infinity Y 偏移）原样保留，未改其模型代码。
  · 测试：flashies-steps-infinity / energy-infinity-flash / view / ui-kit 按钮文案跟着改；断言 bg=#502C8E、title=无限能量激活。
  **做完的标志**：typecheck/test/build 通过；commit 带 `plan B323`。

- [x] **B324** **无限能量环在画布中再下移 20% 图形高度**（用户 2026-12-18）
  · `shared-stage.slotFor`：infinity 的 rootY 在原有 `F3_INFINITY_Y_OFFSET=-0.12` 基础上再加
    `F3_INFINITY_Y_HEIGHT_RATIO(-0.2) × model.bounds.height × scale`（按图形自身世界高度，跟屏幕/缩放走；
    375×812 下 extra ≈ -0.089 世界单位 ≈ 屏高 3.1%）。其它 scene 不动；阴影/自转组随 root 一起下移。
  **做完的标志**：shared-stage 数值断言通过；miniprogram typecheck/test/build 通过；commit 带 `plan B324`。

- [x] **B325** **无限能量 flash 的步骤条改回「第 N 步」**（用户 2026-12-18）
  · 能量页 `showInfiniteFlash` 与 ui-kit 测试入口的 `cursor` 从「无限能量」→「第 1 步」（单屏 = 第 1 步；
    与 cookie 单屏 flash 同一个口径；`flashiesViewsOf` 的多屏流程仍是 `第 N 步`）。测试同步断言。
  **做完的标志**：typecheck/test/build 通过；commit 带 `plan B325`。

- [x] **B326** **修 infinity 下移不生效：偏移只挪模型 root，不挪取景中心 centers**（用户 2026-12-18：「位移完全不生效啊，你是移动这个元素在空间中的Z轴吧？」）
  · 根因：`slotFor` 把 rootY（含偏移）同时写进 `centers[anchor]`，而 `f3HomePose` 的 target/cam 都由 centers 派生
    → 相机跟着一起下移，屏幕上纹丝不动。另一对话的 `F3_INFINITY_Y_OFFSET=-0.12` 也是同样原因（一直没生效）。
  · 修：`baseY = F3_GROUND_Y + h/2×scale`（无偏移）→ `centers[anchor] = [x, baseY, z]`（相机 target / 灯光组用）；
    模型 rootY = baseY + `F3_INFINITY_Y_HEIGHT_RATIO(-0.2) × h × scale`。删掉无效的 F3_INFINITY_Y_OFFSET。
    ⇒ 屏上真实下移 20% 图形高度：375×812 下 0.089 世界单位 ≈ 屏高 3.1%，中心 23.3% → 26.4%。
  · 测试改为断言「yOffset 只进 rootY、centers 用 baseY」+ 数值（-0.089 world / 屏高 3.1%）。
  **做完的标志**：预演里 icon 中心下移 3.1% 屏高；typecheck/test/build 通过；commit 带 `plan B326`。

- [x] **B327** **能量页两条反馈：看广告成功 toast「能量补给20%」+ 数字/圆环补间；吃饼干先 wx.showModal 确认**（用户 2026-12-18）
  · `lib/ad-energy.ts` 的 `adRewardToast`：`'能量已恢复'` → `'能量补给' + AD_ENERGY_REWARD + '%'`（= 「能量补给20%」）。
  · `energy.ts`：`load()` 里非首次、非无限、能量变多 → 不直接写终值，调 `animateEnergyUp(prev, new)`
    （600ms / 30ms 步进 / easeOutCubic；逐帧改 `energyText` 与 `energyRing = ringDataUri(v)`）；
    `data.energy` 仍是权威值立刻更新；`stopEnergyAnim()` 在重新 load / onUnload 清定时器。
  · `onExchange()`：先弹 `wx.showModal` —— 标题「扣除饼干 N 块」、
    正文「将扣除 N 块饼干，将能量补足到 100%，剩余饼干 M 块」、取消 / 确认；取消直接 return，
    确认后才 `exchanging=true` + `newRequestId('exchange')` + `exchangeCookies`；弹窗期间 `exchangeAsking` 防连点。
  · 测试：改 ad-energy.test 的 toast 断言；新增 `pages/me/energy/energy-feedback.test.ts` 静态守门。
  **做完的标志**：typecheck/test/build 通过；commit 带 `plan B327`。

- [x] **B328** **吃饼干兑换成功也 toast「能量补充到100%」+ 数字/圆环动画**（用户 2026-12-18）
  · `energy.ts` onExchange 成功分支：toast `'能量已补满'` → `'能量补充到' + floor + '%'`（floor = dailyFloor = 100）；
    随后 `refreshMe()` + `load()`，`load()` 的 `animateEnergyUp(prev, 100)` 照常触发数字与圆环补间（B327 的逻辑）。
  · 守门测试 `energy-feedback.test.ts`：断言成功 toast 文案 + 它之后的 `await this.load()`。
  **做完的标志**：typecheck/test/build 通过；commit 带 `plan B328`。

- [x] **B329** **无限能量期间能量页：余额大字 100% + 环比满 ∞ 图标；补给区块整块隐藏**（用户 2026-12-18）
  · `load()`：`balanceText = display.infinite ? '100%' : display.text`；`energyText` 用 balanceText。
    右侧圆环仍 `ringDataUri(100)` + 圆心 `mdi:infinity`（原有）。
  · WXML：②「补给（看广告 + 吃饼干）」卡加 `wx:if="{{!infinite}}"`，删掉块内 `生效中` 置灰分支与 `无限能量生效中，无需补充` 文案；
    `adNote` 始终是 `adRewardPromiseText()`。
  · 测试：`energy-infinity-flash.test.ts` 新增静态守门（100% / ∞ 图标 / 区块 wx:if）。
  **做完的标志**：typecheck/test/build 通过；commit 带 `plan B329`。

- [x] **B330** **能量流水独立成页 + 流水条目抽成共享组件（饼干流水 / 能量流水共用）**（用户 2026-12-18）
  · 新页 `pages/me/energy/ledger`（`ledger.ts/wxml/json`）：`app.json` 的 pages/me 分包加 `energy/ledger`；
    `ROUTES.energyLedger = { url: '/pages/me/energy/ledger', route: 'pages/me/energy/ledger' }`。
    页面用 `fetchEnergy(before=last.id)` 游标翻页，reason→文案映射（含 exchange / streak_makeup）搬到这里；
    空态 / 加载中 / 重试 / 下拉刷新 / 「加载更早的」。
  · 能量页：删除 rows/hasMore/loadingMore/onMore/REASON_TEXT/toRow 与内嵌列表 WXML；
    底部留「能量流水」入口卡片（`mdi:chevron-right`）→ `onOpenLedger` → `go(ROUTES.energyLedger.url)`。
  · 新组件 `components/ledger-item`（`component: true` + `styleIsolation: apply-shared`）：
    props label / time / delta / income；左侧名目+时间、右侧变动值（入账 text-success / 出账 text-error）。
    饼干页 `cookies.wxml` 换成 `<ledger-item>` 并在 `cookies.json` 登记；ledger 页同样登记并使用。
  · 测试：新增 `pages/me/energy/energy-ledger.test.ts` 守门（路由/登记/入口/分页/共享组件）。
  **做完的标志**：typecheck/test/build 通过（component-registration、pages-exist、app-config 全过）；commit 带 `plan B330`。

- [x] **B331** **能量页无限能量：余额下方倒计时「♾️无限能量将于N天N小时后失效」+ 下方文案更新**（用户 2026-12-18）
  · shared `energyPassRemainingText(until, now)`：生效中返回 `♾️无限能量将于N天N小时后失效`（剩余毫秒 → 小时向上取整 → 拆 N 天 N 小时；≤0 / 坏值 → ''）。
  · energy.ts：新增 data `energyRemainText`（load 里 display.infinite 时算一次）；余额下方 `{{energyRemainText}}`；
    `energyEndText`（截止日期）仍给购买区「当前生效中 · …」和帮助文案。
  · WXML 下方说明改为「无限能量生效期间，提交口语测评不消耗能量，也不产生流水；」。
  · 测试：shared energy-pass.test 新增倒计时用例（1天0小时 / 30天0小时 / <1h → 0天1小时 / 过期坏值为空）；miniprogram 静态断言。
  **做完的标志**：shared + miniprogram typecheck/test/build 通过；commit 带 `plan B331`。

- [x] **B332** **无限能量包购买记录一条能量流水（权益流水 delta=0）**（用户 2026-12-18：「无限能量购买，不记录一条能量流水？」）
  · server `ENERGY_REASON.infinitePass = 'infinite_pass'`；`services/energy.ts` 新增
    `recordInfinitePassPurchase(ex, { userId, outTradeNo })` → `insert(energyLedger).ignore()`，delta=0、
    reason=infinite_pass、refType='purchase'、refId=outTradeNo（energy_ledger 唯一写入方仍是 energy.ts）。
  · `energy-pass.ts` `extendEnergyPass(ex, userId, days, outTradeNo, now?)`：延长截止日后同一事务记流水；
    `order.ts` 发货调用传 `pay.outTradeNo`（幂等 refId；重复推送 / 查单兜底只留一行）。
    delta=0 不改 users.energy、不影响 `db:energy` 对账 SUM(delta)。
  · miniprogram `ledger.ts`：REASON_TEXT 加 `infinite_pass: '购买无限能量包'`；toRow 对 infinite_pass
    显示 `deltaText: '∞'`、income: true（绿色），不显示「−0」。
  · 测试：server 新增 `services/infinite-pass-ledger.test.ts` 静态守门；miniprogram `energy-ledger.test.ts` 补断言。
  **做完的标志**：server + shared + miniprogram typecheck/test 通过、miniprogram build 通过；commit 带 `plan B332`。

- [x] **B333** **排行榜首页改版：横向 swiper 参与卡 + 参与点赞 + 最新参与动态**（用户 2026-12-18）
  · 设计稿：排行榜首页 `1551:5201` / 最新参与 `1551:5530`；
    用户拍板：最新参与 = 当前句的最新参与者（按 `participations.lastAt` 倒序）；点赞 = 赞参与记录（一人限一次、可取消、自己也能点）；
    swiper 分页懒加载（首屏 20 张，滑近末尾自动加载下一批）；状态行箭头去「最佳战绩」页；卡片录音可点击收听。
  · 新组件 `leaderboard-card`（头像+昵称 / 时长+波形 / 逐词上色句子=`sentence` / 总分 + `score-bar`×3 /
    `No.名次` + 上榜时间 / 点赞）与 `avatar-stack`；页面改按名次横向 swiper + 顶部「当前/总人数」指示 +
    下方我的参与状态（已参与：最佳得分 / 名次 → 个人最佳战绩；未参与：你还没有参与这一句）+ 主按钮回到首页锁句 +
    底部最新参与入口（最近 5 个头像 + 文案）→ `pages/leaderboard/newest`。
  · 新页 `pages/leaderboard/newest`（分包内）＝ 本句最新参与者列表（`sort=time`，`lastAt` 倒序）：
    头像 + 「发起第 N 次挑战，最佳战绩 X」（N=`attempts`，X=`bestScore`）+ 相对时间。
  · 服务端：`ArticleParticipationRow` 补 `reachedAt / scoreParts / wordScores(只 word+score) / bestSubmissionId / bestDurationMs / likeCount`；
    新表 `participation_likes`（`participationId + userId` 复合主键）与 `GET /api/user/participation-likes?articleId=`、
    `PUT|DELETE /api/user/participation-likes/{participationId}`；新增公开 `GET /api/participation/{id}/audio`
    （排行榜上被采纳的录音可点听）；PRD §7.4 / §7.11 / §10 同步（录音公开口径是用户明确的例外）。
  **做完的标志**：shared/server/miniprogram typecheck + test 通过；miniprogram build 通过；commit 带 `plan B333`。

- [x] **B340** **参考 WeUI 实现独立 `action-sheet` 组件并在 ui-kit 验收**（用户 2026-12-19：「https://weui.io/#actionsheet 参考实现我们自己的 action-sheet 组件」）
  · 独立于 `half-screen-dialog` / `bottom-sheet`：底部上滑菜单弹层（遮罩 + 顶部圆角面板，220ms 动画），组件自关闭时先置 `show=false` 再抛事件，打开时向 `overlay-pause` 登记，面板与遮罩都拦底页滚动。
  · 接口：受控 `show`；可选 `title`（居中说明文字、最多两行）；`menus` 为 `{ key?, label, desc?, warn?, disabled? }`；`showCancel` 默认 true、`cancelText` 默认「取消」、`maskClosable` 默认 true。点可用菜单先抛 `select`（`{ key, index, item }`）再抛 `close`（`{ source:'select', key, index, item }`）；遮罩 / 取消抛 `close`（`source:'mask' | 'cancel'`）。禁用项、越界项和重复点击无事件；`maskClosable=false` 时点遮罩无效。
  · 视觉按 WeUI ActionSheet 结构与项目 token：标题 24rpx 半透明居中、菜单主文案 34rpx 居中、`desc` 24rpx 半透明、`warn` 用 `text-error`；菜单组与取消组之间 16rpx 的 `bg-page-1` 分隔带；面板 `rounded-t-lg bg-page text-page-on shadow-lg`，底部安全区统一落在面板；只用 WXML + UnoCSS，不建 WXSS。
  · ui-kit 增加三种演示：标准（标题 + 副标题 + 负向项 + 取消）、无标题、仅菜单（无取消 + 禁用项）；页面在 `close` 里同步 `show=false`。
  **做完的标志**：组件单测 / 运行时测试覆盖接口、关闭路径、动画、禁用项、遮罩开关、安全区与事件细节；ui-kit 可逐一打开三种演示；`pnpm typecheck / test / build / check:docs` 通过；commit 带 `plan B340`。

- [x] **B341** **句子详情 / 首页的分享金句菜单改用 `action-sheet`**（用户 2026-12-19：「把句子下面那个分享按钮点击后，用新的action-sheet来实现」）
  · `quote-share` 外壳从 `half-screen-dialog` 换为 `action-sheet`：标题「分享这一句」，菜单「转发金句给好友」（`openType: 'share'`）与「生成金句分享卡」，取消沿用默认；仍由首页浏览态与句子详情页共用，对外 `show` / `close` 与 `shareQuoteCard` 调用不变。
  · `action-sheet` 菜单项支持 `openType?: 'share'`：可用项渲染原生 `<button open-type="share">`（与普通行共用分隔线、字号、间距与 select → close 事件；禁用项仍走普通禁用行），普通项仍是 view，其他 openType 值忽略；微信只允许用户点击原生 share button 拉起转发面板。
  · 更新 half-screen 迁移测试的消费者列表（quote-share 归 action-sheet）、action-sheet 与 quote-share 测试、PRD；typecheck / build / test / docs 通过；commit 带 `plan B341`。

- [x] **B343** **action-sheet 高度按内容自适应 + 空标题整块不渲染**（用户 2026-12-19：「1. 高度要自适应啊！！！ 2. 标题是可选项，不配标题，标题条就没必要显示」）
  · 面板显式 `h-auto`（由标题 / 菜单 / 取消撑高，不设固定高度）；菜单组与取消组之间的间隔从 `h-sm`（尺寸刻度 220rpx）改为 `h-[16rpx]`，避免被命名高度拉成一大块空白。⚠️ `h-*` 是尺寸刻度，不跟 spacing 的 `sm` 走。
  · 标题统一归一化为 `titleText`（trim 后为空就不渲染标题块）；`title` 属性变化和挂载都同步，未配 / 纯空白标题不占高度、不留分隔线。
  · 更新测试与 PRD；typecheck / build / 全量 test / check:docs 通过；commit 带 `plan B343`。

- [x] **B344** **最佳战绩分享的 ActionSheet 也统一用自研 `action-sheet`**（用户 2026-12-19：「把最佳战绩分享的action-sheet也统一封装为我们自己开发的」）
  · 新增 `best-share` 外壳组件（action-sheet）：不配标题（不显示标题条），菜单「分享最佳战绩」「分享最佳战绩及语音」+ 默认取消；选 plain / voice 抛 `pick`（`{ articleId, withVoice }`），close 透传；不直接调分享。
  · 最佳战绩页「分享最佳战绩」与首页浏览态战绩胶囊分享按钮都只打开 `<best-share>`；选定后由页面调 `shareBestRecordFromPage(page, articleId, withVoice)` 取页面 canvas，再走 `shareBestRecord(articleId, withVoice, node)`。`lib/share-best.ts` 删除 `wx.showActionSheet`，不再自己问选项。
  · 生成卡片 / `sharing` 防连点 / URL / 错误提示保持；更新 share-card-font 测试、新增 best-share 测试、PRD §7.11a；typecheck / build / test / docs 通过；commit 带 `plan B344`。

- [x] **B345** **shared-invite 改版：half-screen-dialog 半屏 + 排行榜同款战绩卡 + 参与两态底部**（用户 2026-12-20）
  · 设计稿：`1339:2588`（参与过）/ `1557:6173`（未参与）。
  · 外层从居中 `ui-dialog` 换成 `half-screen-dialog`（fixed 高度 `calc(100vh - 180rpx)`，标题栏「听读挑战邀请」+ 关闭 X）。
    主体直接复用 `leaderboard-card`（页面用 `leaderboardCardOf` 造同形卡视图）；底部两态：
    已参与「你的最佳得分X，位列第N」+「再次挑战这一句」；未参与「你还没有参与过」+「参与挑战这一句」。
  · 关闭（X / 遮罩）＝ 收起半屏、停声，**不自动播放**默认随机推荐列表；后台列表照常加载、不被面板锁句。
    主按钮 / 状态行（未参与）＝ 收起半屏 → `controller.locate(articleId)`：刷新底部列表并锁到目标金句。
  · `ParticipationRecord` 补 `reachedAt / likeCount`（同一张卡要的两列；openSharedInvite 拼 LeaderboardCardView +
    `myStandingOf` + `refreshParticipation`）；卡片上的点赞 / 词块面板 / 听音限制也走同一套（参与者可听；audio=true 是分享授权）。
  **做完的标志**：typecheck / test / build 通过；模拟器确认半屏、两种底部态与关闭 / 参与挑战；commit 带 `plan B345`。

- [x] **B346** **half-screen-dialog footer 底边距改为安全区 + 12px**（用户 2026-12-20：「我觉得安全区预留+12px足矣」）
  · `hsd-footer-slot` 的 `pb-[24px]` → `pb-[12px]`（安全区仍由面板 padding-bottom 承担）；
    shared-invite 的卡片动态高度同步把这 12px 用上（footer 高度 126→114）。
  **做完的标志**：typecheck / test / build 通过；模拟器确认邀请底部按钮下方为 safe-area + 12px；commit 带 `plan B346`。

- [x] **B347** **half-screen-dialog footer 底边距再减到安全区 + 8px**（用户 2026-12-20：「都高了，安全区 +8px」）
  · `hsd-footer-slot` 的 `pb-[12px]` → `pb-[8px]`（安全区仍由面板 padding-bottom 承担）；
    shared-invite 的卡片动态高度同步把这 4px 用上（footer 高度 114→110）。
  **做完的标志**：typecheck / test / build 通过；模拟器确认 footer 底部为 safe-area + 8px；commit 带 `plan B347`。

- [x] **B348** **half-screen-dialog 标题条最小高度 64→48px**（用户 2026-12-20：「min-h-[48px]」）
  · 默认 `hsd-titlebar-default`、ui-kit 的 titlebar 插槽示例、shared-invite 的自定义 titlebar 都改为 `min-h-[48px]`；
    shared-invite 的卡片动态高度同步把省下的 16px 用上（titlebar 64→48）。
  **做完的标志**：typecheck / test / build 通过；模拟器确认标题条 48px；commit 带 `plan B348`。

- [x] **B349** **shared-invite 内容区去掉 985rpx 固定上限，吃满剩余视口**（用户 2026-12-20：「shared-invite 中间的内容区是固定高度的？？」）
  · 卡片 wrapper 的 `max-height:985rpx` 删掉，只保留 `height:calc(100vh - 180rpx - 172px - env(safe-area-inset-bottom))` 的剩余高度；
    与排行榜页的 `flex-1` 卡片一样随视口伸缩（小屏时由卡片内部句子区 scroll-view 滚动）。
  **做完的标志**：typecheck / test / build 通过；模拟器确认内容和标题条 / footer 一起占满、无外层滚动条；commit 带 `plan B349`。

- [x] **B350** **半屏面板只圆上两角 + 标题条 min-h-[56px]**（用户 2026-12-20：「半屏面板底部不要圆角」「标题条调整为 min-h-[56px]」）
  · `half-screen-dialog` 面板根 `rounded-lg` → `rounded-t-lg`（底边直角）；
    默认标题条、ui-kit titlebar 示例、shared-invite 自定义 titlebar 都 `min-h-[48px]` → `min-h-[56px]`；
    shared-invite 卡片动态高度同步扣减（titlebar 48→56，−102px→−110px / 兜底 −136→−144px）。
  **做完的标志**：typecheck / test / build 通过；模拟器确认底部直角、标题条 56px、卡片仍吃满；commit 带 `plan B350`。

- [x] **B351** **shared-invite 内容容器去掉顶部 16rpx 留白**（用户 2026-12-20：「shared-invite 内容容器顶部你留了一个顶边距？」）
  · content 槽 `px-[40rpx] pt-[16rpx]` → 去掉 `pt-[16rpx]`，卡片顶边直接贴标题条；
    卡片动态高度公式同步去掉这 16rpx（320rpx→304rpx，多出的高度给卡片）。
  **做完的标志**：typecheck / test / build 通过；模拟器确认标题条到卡片 56px（无额外 8px）；commit 带 `plan B351`。

- [x] **B352** **标题条统一改回 min-h-[64px]**（用户 2026-12-20：「标题条统一改成min-h-[64px]」）
  · `half-screen-dialog` 默认标题条、ui-kit titlebar 示例、shared-invite 自定义 titlebar 均 `min-h-[56px]` → `min-h-[64px]`；
    shared-invite 卡片动态高度同步扣减（titlebar 56→64，−110px→−118px / 兜底 −144→−152px）。
  **做完的标志**：typecheck / test / build 通过；模拟器确认标题条 64px、卡片仍吃满；commit 带 `plan B352`。

- [x] **B353** **shared-invite 半屏高度封顶 75vh，灰色战绩卡随剩余高度自动收缩**（用户 2026-12-20：「shared-invite 面板太高了」「最大高度控制在 75vh，中间的灰色卡片自动按照最大高度自动收缩」）
  · 面板 `height="calc(100vh - 180rpx)"` → `height="75vh"`；卡片动态高度从 100vh 改按 75vh 计算：
    `75vh − 124rpx（状态行 + 按钮）− 118px（titlebar 64 + footer 上/间隔/下 + 边框 + 2px 余地）− 底部安全区`，不再扣顶距。
  **做完的标志**：typecheck / test / build 通过；模拟器确认面板总高 75vh、卡片随之收缩、无外层滚动条；commit 带 `plan B353`。

- [x] **B354** **shared-invite 面板高度封顶 85vh（原 75vh）**（用户 2026-12-20：「调整为85vh吧！」）
  · `height="75vh"` → `height="85vh"`；卡片动态高度公式从 75vh 改按 85vh 减去 footer / 标题栏 / 安全区计算。
  **做完的标志**：typecheck / test / build 通过；模拟器确认面板总高 85vh、卡片随之伸缩；commit 带 `plan B354`。

- [x] **B355** **全站排行榜：分类面板入口 + 三个榜单接口 + 三榜切换页**
  · 参考 Figma `1569:6459`（`pages/topplayer/index`）：分类面板「其它」的排行榜入口不再弹即将上线，进入独立公开页；顶部切换「🔥 连战最久 / 📖 参与最多 / 🍪 饼干最多」，每行显示名次 / 头像 / 昵称 / 指标值，点一行进入用户主页。
  · 三个公开接口：`GET /api/leaderboards/streak`（当前连战天数）、`GET /api/leaderboards/participation`（已出分提交次数）、`GET /api/leaderboards/cookies`（当前可用饼干余额，实时）；只列正常账号与正数 / 有次数的用户，并列按用户 id 升序，支持 `limit` 并向端侧回 `total`（平均成绩榜已由 B356 替换为参与次数榜）。
  **做完的标志**：分类面板排行榜入口能进入新页；三榜可切换且各自取数、空态 / 错误可重试；OpenAPI 与 shared 类型对齐；typecheck / test / build / check:docs 通过。

- [x] **B356** **全站排行榜：平均成绩榜换成参与次数榜**（用户 2026-12-21：平均成绩榜一人读一次就能榜首，逻辑有问题，先换成参与次数的排行）
  · 去掉平均最佳成绩排行与 `GET /api/leaderboards/average`（含 shared 类型 / OpenAPI schema / 客户端包装）；换成参与次数排行 `GET /api/leaderboards/participation`，按已出分提交次数（`submissions.status='scored'`，同一句反复读逐次计数、含待确认提交，与个人主页「挑战回合」同口径）降序，只列正常账号且次数 > 0；并列按 userId 升序，返回 `participationCount`、`items` 与 `total`。
  · 页面第二榜改为「📖 参与最多」，值显示「N次」；保留三榜切换、缓存、错误重试与点行去主页。
  **做完的标志**：三个公开接口与页面 / shared / OpenAPI 契约对齐；平均成绩榜残留与替用接口清理干净；typecheck / test / build / check:docs 通过。

- [x] **B357** **小程序 rawTheme 对齐 OpenPencil 新设计变量**
  · 以 `jupin-design.fig` 的 Colors / Numbers 为准重写 `apps/miniprogram/uno.config.mjs` 的 `rawTheme`：Page/1 接原 surface default、Page/2 接原 surface strong，Page/3 与 Page/on 一并入 theme；Primary / Accent / Error / Warning / Success 采纳 DEFAULT、weak、strong、on 全档位（light/dark），score、assessment 沿用新变量。
  · Numbers 同步按新刻度：spacing 0–10、fontSize xxs–display、borderRadius none–full；旧 surface 与旧命名刻度退出 rawTheme，页面/组件的旧 token 类名和 `--colors-*` / `--spacing-*` / `--fontSize-*` / `--borderRadius-*` 引用同步迁到新名，ui-kit 色板与守门测试同步。
  **做完的标志**：`uno.config.mjs` 的 rawTheme 与当前设计变量逐项一致（含 light/dark）；源码旧 surface / 旧命名刻度引用清零；`pnpm check` 通过。

- [x] **B358** **ui-button 用 default 取代 surface 颜色（--bg = page-2，--fg = page-on）**（已撤销，见 B360）
  · 按钮合法颜色里去掉 `surface`，改为 `default`；它的背景走 `--colors-page-2`、前景走 `--colors-page-on`（即 `page.2` / `page.on`）。ui-kit 按钮色板同步，旧 `default → primary` 的兼容映射删掉。
  **做完的标志**：`COLORS` 含 `default` 不含 `surface`；`buttonStyle({color:'default'})` 产出 `--colors-page-2` / `--colors-page-on`；相关测试与小程序 build 通过。

- [x] **B359** **default 按钮的 outline 用 --ub-fg 做边框和文字色**（已撤销，见 B360）
  · `default` 的 outline 不吃 `--ub-bg`（page-2），边框与文字改用 `--ub-fg`（page-on）；其他按钮颜色的 outline 仍用 `--ub-bg`，禁用态的淡化色也跟各自 outline 色走。
  **做完的标志**：`buttonStyle({ color: 'default' })` 为 outline 提供 `var(--ub-fg)`；`.ub-outline` 的 border-color / color 用该变量；相关测试与 build 通过。

- [x] **B360** **撤销按钮 default 色系（规则复杂；按钮默认仍 primary）**
  · 用户 2026-12-21 拍板：不提供 default 这种按钮色，撤回 B358 / B359。删除 default 颜色与 `--ub-outline` 特殊分支，outline 回到 `--ub-bg`；`<ui-button>` 不传 color 仍是 primary。ui-kit 的按钮色板也不再列 surface / default，只保留 primary / accent / success / warning / error。
  **做完的标志**：`COLORS` 只有五个语义色、不含 default / surface；buttonStyle 回到通用的 `--colors-<color>` / `--colors-<color>-on` 规则与 `--ub-bg` outline；相关测试与 build 通过。

- [x] **B361** **glass 按钮边框减淡：50% → 20%**
  · 用户感觉 glass 边框太重。`ui-button.wxss` 的 `.ub-glass` 边框 alpha 改用设计变量的 Opacity/20（20%），底色 5% 与降级声明保留。
  **做完的标志**：`.ub-glass` 的 border-color 为 `color-mix(in srgb, var(--ub-bg) 20%, transparent)`，前一条降级声明仍在；`wxss-color-mix` / ui-button 测试与 build 通过。

- [x] **B362** **分类面板的分类列表底色改为 page-2**
  · `category-sheet.wxml` 里 12 个分类格子（wx:for 项）从 `bg-page-1` 改成 `bg-page-2`；搜索框仍保留 `bg-page-1`。
  **做完的标志**：分类格子底色是 `bg-page-2`；相关分类网格测试与 build 通过。

- [x] **B363** **用户面板的能量 / 饼干 / 连战 stats-block 底色改为 page-2**
  · `stats-block.wxml` 根节点底色从 `bg-page-1` 改为 `bg-page-2`（三块共用这一个组件；文字仍 `text-page-on`）。
  **做完的标志**：stats-block 底色是 `bg-page-2`；相关测试与 build 通过。

- [x] **B364** **同步 OpenPencil 的 Page/1、Page/2、Page/3 暗色值**
  · OpenPencil 最新 Colors 变量：Page/1 dark #111111、Page/2 dark #222222、Page/3 dark #333333（light 不变；Page/on 不变）。同步 `rawTheme.colors.page`、ui-kit 色板镜像、`page-theme.ts` 与 `theme.json` 的暗色底。
  **做完的标志**：UnoCSS preflight 的三个 page 暗色值与设计变量一致；相关测试与 build 通过。

- [x] **B365** **分类面板搜索框底色改为 page-2**
  · `category-sheet.wxml` 的搜索入口（bindtap="onSearch" 的胶囊按钮）底色从 `bg-page-1` 改为 `bg-page-2`；12 个分类格子保持 `bg-page-2`。
  **做完的标志**：搜索框底色是 `bg-page-2`；分类网格测试与 build 通过。

- [x] **B366** **接入 OpenPencil Opacity/10–90，把应用里的 opacity 用法归到变量**
  · Numbers/Opacity 的 9 个变量（10–90 → 0.1–0.9）进 `rawTheme.opacity` 和 preflight `--opacity-*`；自定义 rule 让 `opacity-10..90` 输出 `var(--opacity-*)`，0 / 100 继续走 Uno 默认。
  · 检查全应用 opacity 用法：方括号任意值（`opacity-[0.72]` 等）和非整十档（35 / 55 / 75 / 85）归到最近设计 token；动态 `style="opacity:{{…}}"` 与动画中间帧保留，不走静态刻度。
  **做完的标志**：`opacity-50` 的产物是 `opacity:var(--opacity-50)`，`--opacity-10..90` 由 preflight 输出；WXML 里非标准 opacity 类清零；相关测试与 build 通过。

- [x] **B367** **padding / margin / gap 的 spacing 刻度改用 UnoCSS token 类**
  · 全应用 WXML / TS 里的 spacing 工具类按 rawTheme.spacing 0–20 归一：如 `p-[40rpx]` → `p-5`、`mt-[24rpx]` → `mt-3`、`gap-[24rpx]` → `gap-3`；`px` 任意值按 ×2 换 rpx。不在刻度上的残值（60 / 14 / 260rpx 等）保持原样，等设计补刻度。
  · styles-token-guard 增加 WXML 守门：padding / margin / gap 的方括号值若正好等于 spacing token 就报错。
  **做完的标志**：可命中的任意值 spacing 类清零；相关测试、typecheck 与 build 通过。

- [x] **B368** **所有弹窗面板加 1px page-2 高亮边框**
  · half-screen-dialog 的边框色从 `border-page-1` 改成 `border-page-2`（本来就有 `border-2 border-solid`）；action-sheet 与 ui-dialog 的面板根节点补上 `border-2 border-solid border-page-2`。2rpx = 稿上的 1px。
  **做完的标志**：三个弹窗面板都用 1px 的 page-2 边框；相关测试、typecheck 与 build 通过。

- [x] **B369** **首页浏览态短按单词直接播发音，不展开词卡**（用户 2026-12-21）
  · 浏览态词块短按 ⇒ 走和词卡同一条发音链路（静态词典音频 → 有道直连 → 微信 TTS），
    直接出声，不打开 `word-sheet`；长按仍轻震后打开词卡；confirm 态短按仍开 `word-score-sheet`。
  · 播单词前先让原声让路（播放中 / 缓冲中暂停并保留位置；加载中取消这一轮加载），
    单词播完不自动续播原声（点空白处继续）；异步查词只认最新一次短按（旧请求晚到不出声）；
    切屏 / 离开页面 / 弹词卡时作废在途的短按发音。
  · 底部提示补「点词听发音」；双击正文的收藏口径不变。
  **做完的标志**：首页浏览态短按单词能直接听到该词发音且不弹面板；长按仍打开词卡；
  原声暂停 / 续播与旧请求作废按上述口径；相关测试、typecheck、build、check:docs 通过。

- [x] **B370** **首页点词听发音：远端等待有反馈 + 同词重复点击有防护**（用户 2026-12-22 反馈：
  「现在这个在真级远程加载的情况下，点击有很长的等待，点击之后你没做重复点击的防护」）
  · 短按单词后先锁住这个词的加载：同一词在查词 / 取音还没回来时，重复短按直接忽略
    （不重复查词、不重复停声、不重置 loading）；换词仍按新的一轮处理，旧请求在代次处作废。
  · 超过 120ms 还没出声才弹「加载单词发音」的原生 loading（mask=false，不挡滑动）；
    开始播放 / 失败 / 取消 / 切屏 / 离页时收起；失败仍给一句 toast。
  · `lookupWord` 合并同词在途请求：同一词并发查词共享一次 `/api/dict/:word`（词卡与短按都受益）。
  **做完的标志**：慢网下短按单词 120ms 后出现加载提示；加载中连点同词只发一次查词请求、
  只播一次音；出声后提示消失；相关测试、typecheck、build、check:docs 通过。

- [x] **B371** **首页点词听发音改用当前句 TTS 原声切片（本地，不查词）**（用户 2026-12-22：
  「你现在不是直接播放的TTS原声？」）
  · 浏览态短按单词优先播**当前句 TTS 标准音里这个词那一段**：用该句 `audio.timing.items`
    的 `startMs / endMs` 切 `playItemInfo.audio.src`（已落本地），不查词典、不等网络；
    `PlayItemTiming` 把 TTS 对齐的 `ends` 一并带进组件（缺省仍用下一词起点 / 音频时长兜底）。
  · 拿不到时间戳 / 词数对不上 / 切片播放失败 ⇒ 回退现有词典发音链路
    （静态词典音频 → 有道直连 → 微信 TTS）；慢回退仍沿用 120ms loading 与同词防连点。
  **做完的标志**：有 timing 的句子短按单词能直接听到该词那一段（不请求 `/api/dict`）；
  没有 timing / 切片失败时词典音兜底正常；相关测试、typecheck、build、check:docs 通过。

- [x] **B375** **所有弹窗面板统一用 rawTheme 的新 Float 阴影**
  · rawTheme.boxShadow 改为 flat / uplift / float / inner / none 后，half-screen-dialog 与 action-sheet 原有的 `shadow-lg` 改为 `shadow-float`；ui-dialog 补上 `shadow-float`。面板底色 page-1 + 边框 page-2 不变。
  **做完的标志**：half-screen-dialog / action-sheet / ui-dialog 三个面板根节点都用 `shadow-float`；相关测试、typecheck 与 build 通过。

- [x] **B376** **排行榜用户战绩卡（含分享回流弹窗）底色改为 page-2**
  · 听读排行榜的 `leaderboard-card` 根节点 `bg-page-1` → `bg-page-2`。排行榜页与 `shared-invite`（分享扫码回流弹窗）共用这一张卡，因此两处一起生效。
  **做完的标志**：`leaderboard-card.wxml` 根底色为 `bg-page-2`；排行榜 / shared-invite 相关测试、build 通过。

- [x] **B377** **shared-invite 改用 grabber 抽屉窗口（去掉标题栏和关闭按钮）**
  · 听读挑战邀请的 half-screen-dialog 改为 `mode="large" height="85vh" grabber="{{true}}"`；删掉 titlebar 插槽的「听读挑战邀请」标题与关闭按钮、删掉 onTitleClose；卡片高度按 grabber 36px 重算（固定 118px → 90px）。
  **做完的标志**：WXML 无 titlebar / onTitleClose，有 grabber；shared-invite 测试、typecheck 与 build 通过。

- [x] **B378** **shared-invite 改回 fit-content grabber；fit-content 上限 75vh → 85vh**
  · `half-screen-dialog` 的 `FIT_CONTENT_MAX_HEIGHT` 改成 `85vh`；shared-invite 用 `mode="fit-content" grabber="{{true}}"`，不要 height、不再上滑展开（下拉关闭仍保留），卡片高度算式仍以 85vh 为总高上限。
  **做完的标志**：shared-invite 不含 `mode="large"`/`height="85vh"`，有 fit-content + grabber；fit-content preflight 样式 max-height 为 85vh；相关测试、typecheck 与 build 通过。

- [x] **B379** **半屏窗口顶部圆角 rounded-t-lg → rounded-t-xl**
  · 只改 half-screen-dialog 面板（user / category / word / word-score / shared-invite 等共用这个外壳）；action-sheet / ui-dialog 的圆角不动。`borderRadius.xl` = 48rpx。
  **做完的标志**：half-screen-dialog 面板顶角用 `rounded-t-xl`；相关测试与 build 通过。

- [x] **B380** **点词加载 toast 的标题显示当前单词**（用户 2026-12-22：「toast的标题 = 单词；」）
  · 浏览态短按单词的 `wx.showLoading` 的 `title` 从固定「加载单词发音」改为这次点的 `word`；
    回退词典链路的慢加载期间，toast 显示的就是所点的那个单词。
  **做完的标志**：慢加载 loading 的标题 = 所点单词；相关测试、typecheck、build 通过。

- [x] **B381** **点词发音改回词典音 + 提示条从 loading 变声波、播完才收**（用户 2026-12-22：
  「时间戳定位不太精准，去掉播放原音的逻辑，直接调词典的声音，就跟词典面板打开之后
  点播放原声按钮的逻辑一致」「toast 加载完之后最好不消失，把 loading 图标换成声音播放图标，
  等播放完才消失」）
  · 撤回 B371 的当前句标准音切片：短按单词改走和词卡「播放原声」同一条词典链路
    （静态词典音频 → 有道直连 → 微信 TTS）；删掉 word-segment 与 PlayItemTiming.ends。
  · 提示条不再用 wx.showLoading：短按立即显示页面自绘提示条（标题 = 单词）——加载中是
    旋转的 loading 图标，出声后只把图标换成声波（不消失），直到 onEnded 播完才收；
    失败 / 取消 / 切屏 / 离页同样收起。同词加载 / 播放中重复短按直接忽略。
  · `playWordPronunciation` 接 onEnded；兜底 5s 收尾（onEnded 没回调时也不让提示条常驻）。
  **做完的标志**：短按只调词典音、不再切标准音；提示条 loading → 声波 → 播完消失；
  同词不连点；相关测试、typecheck、build、check:docs 通过。

- [x] **B382** **点词提示条配色统一：背景 page-on/80，前景 page-1**（用户 2026-12-22：
  「自定义 toast 背景统一用 page-on + 80% 透明度，前景色统一用 page-1」）
  · 浏览态短按单词的提示条从 `bg-[rgba(19,19,17,0.86)] text-primary-on` 改为
    `bg-page-on/80 text-page-1`；文字和图标都吃 `currentColor`。
  **做完的标志**：提示条背景 = page-on 80%，文字 / 图标 = page-1；相关测试、typecheck、build 通过。

- [x] **B383** **单词发音不要带动底部响度背景**（用户 2026-12-22：「单词发声，不用影响底部背景
  （跟随响度。放大，缩小。）」）
  · 采样器里"引擎还在响"的兜底在 WebAudio 可用时只看 `webAudioStatus()`，不再用
    `isAudioPlaying()` —— 它读的是共用的 InnerAudioContext，词典单词音也会让它为真，
    把已暂停的原声误判成在播 ⇒ `npLevel` / `coverScale` 跟着单词音放大缩小。
  · 旧基础库（没有 WebAudio）仍回退 InnerAudioContext；抽 `standardAudioAudible` 纯函数 + 单测守两路。
  **做完的标志**：短按单词播放时 `playing=false`、`npLevel=0`、背景 scale 回 1（底部光不亮 / 不缩放）；
  WebAudio 路径下 WebAudio 自己在播仍算数；相关测试、typecheck 通过。

- [x] **B384** **词典无静态发音的词不再直连有道（500 + 解码错误），直接退微信 TTS**（用户 2026-12-22 日志：
  `GET https://dict.youdao.com/dictvoice?audio=growth-driven&type=1 500` / `Unable to decode audio data`）
  · `dictAudioSrcOfEntry`：词条查到了、但 `audio.us` / `audio.uk` 都是 null ⇒ 返回空串（不拼有道直连 URL），
    由调用方走微信 TTS；词条都没查到（entry null）仍保留有道直连兜底。
    `growth-driven` 这类连字符复合词有道回 500「returned null audio」，静态 ref 为空还直连 ⇒ 必然报错。
  · 短按点词 / 词卡 / 词级评分明细 / 生词列表 / 生词复习都改用这个入口。
  **做完的标志**：点 `growth-driven` 不再出现有道 500 / 解码错误，直接出 TTS 音；正常有静态发音的词不受影响；
  相关测试、typecheck、build 通过。

- [x] **B385** **排行榜参与卡：单击词块播该用户该词录音 + 带分数提示条；长按仍开词级面板**
  （用户 2026-12-22：交互与首页点词听音一致；提示条背景同首页，单词文本用 `text-score-*`
  四档分值色，词后跟分数数值（page-1）；先 loading，再播用户自己的这个词的发音）
  · `leaderboard-card` 把 `itemtap` / `itemlongpress` 拆成 `wordtap`（单击）与
    `wordlongpress`（长按）两个事件；长按后补的 tap 吞掉。`sentence` 把 `tappable` /
    `longpressable` 真正传给 `sentence-item`（之前只声明没传）。听读邀请里的同款卡保持原交互
    （两个事件都转发去开面板）。
  · `leaderboard-view` 按词对齐产出 `wordPoints`（scoreText + `scoreClassOf` 的 `text-score-*`）；
    新增共用 `word-speak-toast` 组件（首页也改用它）：背景 page-on/80、前景 page-1，可选
    score / scoreClass（单词吃分值色，分数数值固定 page-1）。
  · 单击：`onWordPlay` 显示 toast loading（同词加载/播放中重复点忽略）→ 并行取该参与明细
    （该词 startMs/endMs）与公开录音地址（`fetchParticipationAudio`）→ `playAudioUrl` 播该词段
    → 出声后 loading 图标换声波（不消失）→ 播完 onEnded 才收；换词 / 切卡 / 离页 / 开面板作废。
    未参与者仍走原 `onListenDenied`；长按 `onWordLongPress` 仍走原 word-score-sheet 流程。
  **做完的标志**：排行榜单击词块出同款 toast（分值色单词 + page-1 分数）并播放该用户该词录音，
  播完收起；长按仍开词级面板；首页原行为不变；相关测试、typecheck、build、check:docs 通过。

- [x] **B386** **排行榜点词提示条改为分数色底（50%）+ page-1 文字，词本身不按分数变色**
  （用户 2026-12-22：不能逐音素标到单词上就不给单词文字标色；toast 底色用分数色，
  文字用 page-1，透明度 50%）
  · `word-speak-toast` 去掉单词的 `text-score-*` 着色（也不再叫 `scoreClass`）；新增 `tone`：
    `wordPoints.tone` 用 `scoreLevelOf` 的四档；组件 WXML 用字面量三元把 tone 映成
    `bg-score-bad / low / normal / high` 加 `/50`（动态 TS 不能写 slash 类）；没分数时回落默认 `bg-page-on/80`。
  · 排行榜提示条把 `bgClass` 作为整条底色，单词和分数文字统一 `page-1`；首页仍用默认底色。
  **做完的标志**：有分数的词 toast 底色 = 对应 score 色 50%，文字统一 page-1；无分数 / 首页仍默认底色；
  相关测试、typecheck、build 通过。

- [x] **B387** **排行榜点词提示条的分数色底色透明度 50% → 90%**（用户 2026-12-22）
  · `word-speak-toast` 四档 tone 背景：`bg-score-*/50` → `bg-score-*/90`；
    文字仍 page-1，首页 / 无分数的默认 `bg-page-on/80` 不变。
  **做完的标志**：四档产物生成 `_sl_90` 背景类；相关测试、typecheck、build 通过。

- [x] **B388** **战绩确认页（confirm）也接上：单击词块播这一把词音 + 带分数提示条，长按开词级面板**
  （用户 2026-12-22：「用户此块的单击和长按交互，我需要在战绩确认页也应用上」）
  · 播放器 confirm 短按不再发 `wordtap`，改发 `wordscoreplay`；长按仍走 `wordtap`（打开 word-score-sheet）。
  · 首页 `onWordScorePlay`：用 `controller.wordAt(wi)` 的 score / startMs / endMs（与面板同一份），
    toast 底色 = `scoreLevelOf` 对应 `bg-score-*/90`，词 + 分数 page-1；点击立刻 loading，
    用 `check.audioSrc` 或 `fetchSubmissionAudio(checkSubmissionId())` 播这一把录音的该词段
    （同词级面板「听我这一遍」），出声 → 声波图标，onEnded 收；同词加载 / 播放中重复点忽略；
    离开 confirm（按确认等）时 cancelWordSpeak。
  · `wordSpeakToast` 增加 score / tone（首页浏览态传空）；复用 `word-speak-toast` 的分数底样式。
  **做完的标志**：确认页单击词块能听到这一把该词录音并看到带分数提示条；长按仍开 word-score-sheet；
  相关测试、typecheck、build、check:docs 通过。

- [x] **B389** **接入 OpenPencil 的 Size 设计变量作为宽 / 高 / size 刻度**
  · `Numbers / Size` 的 13 个变量（`Size/0.5`、`0.75n` … `10n`，设计 px ×2 → rpx）只写进 UnoCSS 的 `width` / `height` 主题，供 `w-*`、`h-*`、`size-*` 使用；不要混进 spacing / padding。
  **做完的标志**：`rawTheme.size` 与设计变量一致；`w-1n` / `h-2n` / `size-2.25n` 等类能生成对应 rpx；不影响原来的数值宽高与 `w-full` 等关键字；测试、typecheck、build 通过。

- [x] **B390** **Size 刻度补 `0.5n` 别名并接到 min / max 尺寸**
  · OpenPencil 的 `Size/0.5` 同时提供 `w-0.5n` / `h-0.5n` / `size-0.5n` 的别名，保留原 `0.5` 写法；`theme.minWidth` / `maxWidth` / `minHeight` / `maxHeight` 也接同一份 `rawTheme.size`。
  **做完的标志**：`h-0.5n`、`min-w-1n`、`max-w-2.25n` 等能生成；原 `min-w-0`、`w-full` 等不受影响；测试、typecheck、build 通过。

- [x] **B391** **宽度 / 高度 / min-max 的写死尺寸值迁移到 Size 刻度**
  · 扫 `apps/miniprogram/src` 里能对应 OpenPencil `Size/*` 的任意值尺寸类（w / h / size / min-w / max-w / min-h / max-h），按 `px ×2 → rpx` 换 token：`w-[12px]` → `w-0.75n`、`w-[16rpx]` → `w-0.5n`、`w-[32rpx]` → `w-1n` 等；不在 Size 刻度上的值保持原样。
  **做完的标志**：源码里能映射到 Size 刻度的写死宽高类清零；相关测试、typecheck 与 build 通过。

- [x] **B392** **评分 v5：词分按 serr_msg 修正，基础分与词分 60/40 混合，完整度门槛 90（原始值）**
  · 2026-12-22 用户定：基础分 = `0.10×accuracy + 0.30×fluency + 0.60×standard`；最终分 = `0.60×基础分 + 0.40×修正后 wordMean`（不做标准音归一化）。
  · 修正词分：`serr_msg=0 → syll_score`、`2048 → syll_score×0.5`、`1/2049 → 0`；词分 = 音节分之和 ÷ 音节数；`word.dp_message != normal → 0`。`word.total_score` 不再当展示词分。
  · 完整度：**直接用讯飞原始 `integrity_score`**，`<90` 拒收（INCOMPLETE_READING）。假漏读复核仍只用于把 90–99 中的 0 时长 omission 从 wordMean 剔除，不再抬高门槛用的 integrity。
  · 旧 v4 的 wordMean/音节均/pitch 扣分项退役；`syll_accent`、`gwpp`、增读/回读、长停顿暂不进总分；旧成绩不回溯。
  **做完的标志**：shared 词分/总分/有效性纯函数与单测更新；讯飞解析、服务端打分链路、完成度门槛和 API 类型同步；`pnpm check` 通过。

- [x] **B393** **逐词分值色阶：按实际词分取 0–90 十档，统一词块 / 词级明细 / 点词提示条 / 分享卡**
  · 用户 2026-12-22 在 Uno 增加 `theme.colors.score["0"…"90"]` 十档色；每个词按实际分数向下取十位档，`<10→0`、`10–19.99→10`、…、`≥90（含 100）→90`；非有限分不铺色。
  · 词块底色（20% alpha）在 confirm、最佳战绩、排行榜卡、分享回流卡、我的参与下划线统一；点词提示条（90% alpha）、词级明细分数文字与分享卡 Canvas 逐词色同表。总分与维度仍用原四档/专用色。
  **做完的标志**：`renderWordColors` + `sentence-item` variant/字面量映射切换（slash 经 build 重写）；share-card Canvas 与词级详情同表；单测、typecheck、build 通过，小程序产物含十档 `bg-score-N/20` 与相应文字/提示条类。

- [x] **B394** **评分 v6：serr_msg≠0 的音节按本音节音素质量修正 syll_score（音素 dp≠0 计 0，gwpp 线性折减）**
  · 用户 2026-12-23 定：`serr_msg=0` 用 `syll_score`；`serr_msg≠0`（1/2048/2049 同一套）检查本音节所有音素：`dp_message≠0 → 音素质量 0`，否则 `clamp(1 + gwpp/10, 0, 1)`；音节系数 = 音素质量均值；`修正音节分 = syll_score × 系数`。无音素明细的 serr≠0 ⇒ 0。`word.dp_message≠normal` 仍整词 0。
  · 取代 B392 的 serr 1/2049→0、2048→×0.5 固定映射；gwpp 从纯诊断进入 serr 非零音节的修正系数；解析层把 phones 挂回所属音节（同时保留拍平 phones 给结果页），API 类型/schema 与评分版本 v6 同步。
  **做完的标志**：shared 音素/音节/词分纯函数与单测；xfyun 解析、服务端链路、schema、PRD 同步；全仓 typecheck/tests、小程序 build 通过；用本地真实样本重算 v6 数值。

- [x] **B395** **逐词标色按界面显示的整数词分取档（修 59.711 显示 60 却落 50 档色）**
  · 用户 2026-12-23 发现「60 分和 65 居然不是一个颜色」：词级明细显示 `Math.round(raw)`，而 `wordScoreTierOf` 用未取整 raw 取十位档；真实词分 59.711 显示 60、色块却落 50 档。
  · 统一：`wordScoreTierOf` 先按 `Math.round` 夹到 0–100（`wordScoreShownOf`），再向下取 10 位档，最高 90；词块/点词提示条/词级明细/分享卡共用；`wordScoreDetailOf` 的显示分不另起一套。
  **做完的标志**：单测锁住 59.711 与 65 同为 `score-60`、9.99 显示 10→10 档；PRD 同步；小程序测试与 build 通过（十档色类仍生成）。

- [x] **B396** **评分 v7：撤回音节/音素自算词分，词均直接用讯飞 word.total_score 平均**
  · 用户 2026-12-23 定：基础分 = `0.10×accuracy + 0.30×fluency + 0.60×standard`；词均 = 讯飞 `word.total_score` 累计 ÷ 词数；总分 = 基础分×0.6 + 词均×0.4。
  · 撤掉 v5/v6 的自算音节词分（serr/gwpp/phoneQuality 整套不再进分）；`word.dp_message` 不另判 0，词分按讯飞原词分；完整性门槛仍用原始 integrity。保留 sylls/phones 解析数据作诊断。
  **做完的标志**：shared 计分简化与单测；xfyun 解析 word.score 回退为 total_score；类型/schema 版本 v7；PRD 同步；typecheck/tests/build 通过；本地样本 v7 重算。

- [x] **B397** **逐词回放客户端波形修正：短词补足 200ms、用整句 PCM 能量把词边界外扩，别切掉首尾**
  · 用户 2026-12-23：讯飞词时间戳粗，the/but 太短常听不到，长词首尾被截。**不重新识别、不改评分**。
  · 新增 `lib/audio/word-segment.ts`：整句音频解码成 10ms RMS 包络；在词边界 ±50ms 找峰值的 10% 声音线，只向外扩（外全面包络 +10ms 防抖）；短于 200ms 补到 200ms；无包络/解码失败退回纯 padding（±90ms，最短 200ms）。零时长 omission 保持 0 不造声音。
  · `确认页 onWordScorePlay` / `排行榜 onWordPlay` / `word-score-sheet onPlayMine` 三处共用；不改 `startMs/endMs` 存储值，只在 playAudioUrl 前算修正段。客户端解码复用 `decodeAudio` 缓存。
  **做完的标志**：纯函数单测（短词/拖尾/长词剪头/rms/零时长/fallback）通过；三处调用点接入；typecheck、全量测试、小程序 build 通过。

- [x] **B398** **出分音效改为按总分十档（用户提供的 10 条素材），撤掉旧 6 条英文人声**
  · 用户 2026-12-23 定：按出分确认页的总分匹配 `score_sound_effects_0-100` 的 10 个文件 ——
    0–9 → 01、10–19 → 02 … 90–100 → 10；替代旧版按三维分说的 very fluent / very accurate 等人声。
  · `lib/score-sound.ts`：按界面显示的一位小数总分向下取十位档（89.96 显示 90.0 → 第 10 档）；
    缺分 / 非有限分不播。`player-controller` 的 check 带 `scoreSoundSrc`，confirm 300ms 后播一次
    （同一提交同页一次；听录音 / 点词 / 确认先停），保活 / 去重逻辑沿用。顶部中文点评仍按三维分（6 类）。
  · 素材：用户给的 10 条 44.1kHz WAV 转 64kbps MP3（~960KB → ~112KB，避开主包 2MiB 限制）；
    删掉旧 voice-feedback 目录的 6 条 mp3 + manifest 与旧人声生成脚本。
  **做完的标志**：10 档边界 / 显示取整 / 缺分单测；10 条素材都在包内、preload 表包含它们；
  旧人声路径零引用；typecheck / tests / build 通过；主包体积仍低于 2MiB。

- [x] **B399** **强门槛：任意词 / 音节报错（dp_message != 0 或 serr_msg != 0）整次判 invalid，不出分、不上榜**
  · 用户 2026-12-23 定：音节读错、词块级报错等，但凡有报错就按错误处理，根本不上榜。
  · `checkValidity` 新增 `PRONUNCIATION_ERROR`：任一词 `dp != normal` 或任一音节 `err !=0` ⇒ invalid；`CONTENT_MISMATCH` / 原始 `integrity<90` 与引擎 `is_rejected`/`except_info` 保持不变。低分但无报错标记仍正常出分。
  · `invalid` 判定提到假漏读复核之前，omission 先被拦，不能花 System One 去救；同步 / 异步路由返回同一句人话「这次有读错或漏读，修正后再来挑战」；小程序 `INVALID_CODES` 识别新码。
  **做完的标志**：shared 单测覆盖 dp 四类 / serr 非零 / 正常通过；服务端消息与类型编译；全量 typecheck/test 通过；PRD 同步。

- [x] **B400** **放宽音节报错门槛：serr_msg≠0 但 syll_score >60 的放过，≤60 才整次拒收**
  · 用户 2026-12-23：B399 太粗暴；音节报错的还要看音节得分，`syll_score >60` 算过。
  · `checkValidity` 音节条件改为 `err !=0 && !(score > 60)`；**词级 dp≠normal / 句子级 is_rejected / except_info 不变**。
  **做完的标志**：shared 单测覆盖 80/61 放过、60/40 拒收、err 2048 同规则、词级 omission 仍拒；typecheck/tests/PRD 同步。

- [x] **B401** **无效提交的具体原因展示 + 统一弹窗（首次 / 轮询 / 缓存 / 预检）**
  · 用户 2026-12-23：前端要展示具体错误原因，并统一用弹窗。
  · 新增 shared `pronunciationErrorSummary` / `invalidMessageOf`：词级列漏读/增读/回读/读错 + 词名；音节列「词 · 音节（分数）」；完整度带分数。服务端同步 / 异步 invalid 都用这句。
  · 小程序 `submit` 的 invalid catch 和异步 `pollOnce` 的 invalid 分支改走同一个 `promptInvalid`（`wx.showModal`），不再 toast；轮询无效也缓存 invalidCode/message，保留录音，确认"抹除录音"才清。
  **做完的标志**：shared 摘要/消息单测；提交与轮询无效均弹窗且带详细原因；全量 typecheck/test、build 通过。

- [x] **B402** **音节强门槛改为「含 serr_msg 的词，词内音节均分 <40 才拒收」**
  · 用户 2026-12-23：不再按单个 syll_score 判 60 分线；有 serr_msg 时算词内音节均分，40 以下才拦。
  · `checkValidity`：只对存在 err≠0 音节的那个词，求该词全部 syll.score 均分；`<40` ⇒ PRONUNCIATION_ERROR，`≥40`（含40）放过。词级 dp、完整度、句子级门槛不变。弹窗摘要同步只列被拦的词及均分/错音节。
  **做完的标志**：shared 单测（一个低音节但均分≥40 放过；均分 39.x 拒；正好40 过；无 serr 不触发；词级 dp 仍拒）；弹窗摘要更新；typecheck/test/PRD 同步。

- [x] **B403** **接 `qwen-audio-3.1-asr-flash` 做内容门槛：转写对得上原文就放行，不再用讯飞词/音节报错拦**
  · 用户 2026-12-23 定：这一关只判「有没有按原文正常读」，不评发音；便宜优先，选 qwen-audio-3.1-asr-flash。
  · 新增 shared `transcriptMatchOf`：小写 / 标点 / 撇号 / 连字符归一化，词级 WER ≤20% ⇒ match。
  · 新增 `content-asr.ts`：整句 16k PCM→WAV dataURL（带 format/sample_rate，不带原文提示），用 DashScope 原生
    multimodal-generation 接口调 `qwen-audio-3.1-asr-flash`，拿 `output.text`；3 类 verdict match/mismatch/unknown，失败退回。
  · `computeSubmission` 每份讯飞结果后都跑：match 清掉讯飞 invalid（即使 dp / 音节均分 / 完整度烂）并照 v7 算分；
    mismatch ⇒ CONTENT_MISMATCH；unknown 保留原 `checkValidity` 兜底。
  · 环境：server env / deploy-cloud / .env.example 加 DASHSCOPE_API_KEY（本地已有，dev/prod 待配）。
  **做完的标志**：shared matcher + content-asr 单测（match/mismatch/unknown、payload shape）；全量 typecheck/test/build 通过；PRD 同步。

- [x] **B404** **ASR 不匹配：标题「部分单词没读对」+ 具体错词正文；无效结果幂等回执让二次提交直接回原错**
  · 用户 2026-12-23：ASR 和原文对不上要像「the 你发成了de」这样；同一段音频重复提交不能重新跑流程浪费 API。
  · shared `wordMismatchContent`（词级对齐）：替换→`ref 你发成了heard`，漏词→`ref 没读出来`，多词→`多读了 heard`，最多 5 条。
    `invalidAfterContent` mismatch 返回 `READING_MISMATCH`；`ComputedSubmission.invalidMessage` 透传，路由/异步 fail 带回 error 字段。
  · 客户端 `INVALID_CODES` + `promptInvalid(reason, code)`：READING_MISMATCH 弹窗标题 =「部分单词没读对」；同步 400 / 异步 failed / 缓存 / 幂等 200 failed 都走同标题。
  · 同步无效（含 engineRejected）在扣能量后写一条 `submissions.status='failed'` 回执（failReason 带 code/正文），attemptId 重发会在原 dup 检查里 describe 出来 → 200 failed，不再算分；客户端收到 200 failed invalid 立即弹窗不轮询。
  **做完的标志**：错词正文单测（替换/漏/多）；invalidAfterContent 测试更新；类型/全量测试/构建通过；PRD/plan 同步。

- [x] **B405** **评分 v8：去掉完整度 `<90` 门槛；总分 = min(0.65×基础分 + 0.35×词均, 基础分×完整度/100)**
  · 用户 2026-12-23 确认：基础分权重维持标准 0.60 / 流利 0.30 / 精准 0.10；权重 65/35；完整度不再拦，只作乘性上限。
  · `checkValidity` 去掉 `integrity<90⇒INCOMPLETE_READING`；`integrity`（缺省沿用 coverage×100）只用于 `base×完整度/100` 与候选分取 min。
  · `SCORE_BLEND` 65/35，`ScoreParts.version` v8（兼容老版读取）；完整度低仍出分，会被上限压低。其他门槛不变。
  **做完的标志**：shared 单测覆盖 89.9 仍通过、min 上限、65/35 权重、v8；类型/schema/PRD/注释同步；全量 typecheck/test/check:docs/build 通过。

- [x] **B406** **删除残留的讯飞发音报错门槛：音节均分 <40 与词级 dp 不再拦分**
  · 用户 2026-12-23 追问：ASR 接入后音节均分 <40 的门槛没删。查明 `checkValidity` 里还留作 ASR unknown 兜底；按最初目标彻底删。
  · `checkValidity` 只剩 `words.length===0 ⇒ CONTENT_MISMATCH`；删除 `dp != normal` 与词内音节均分 <40 判 `PRONUNCIATION_ERROR`；删 `SYLLABLE_ERROR_MEAN_MIN` / `pronunciationErrorSummary` / `InvalidDetailWord`。
  · `computeSubmission`: ASR unknown 也不再回退讯飞报错；保留技术性 EngineRejectedError 与 ASR 内容门槛；旧 PRONUNCIATION_ERROR / INCOMPLETE_READING 只作旧缓存兼容话术。
  **做完的标志**：shared 单测改为低音节均分/内有 dp/serr 仍通过、空词仍拒；全量 typecheck/test/check:docs/build 通过；PRD/注释同步。

- [x] **B407** **延迟清理：删 pitch F0 / System One 复核 / 重复查正文；ASR 与讯飞并行**
  · 用户 2026-12-23：远程调用慢，检查并删除评测流程不必要逻辑。
  · `computeSubmission`：删未进总分的 pcth/F0 诊断（不下载/解码标准音、不跑 YIN），pitch 字段留兼容默认 100；
    删 System One 假漏读复核（模块/test、ARK env、deploy 条目一起删，ASR 接管后不再改 wordMean）；
    `refText` 直接用已查出的 article.text，不再二次 `loadArticleRefText` DB 查询；Qwen 内容 ASR 与讯飞评分并行发出。
  · 保留：音频读取/归一化、讯飞、内容 ASR（并行）、评分、幂等回执、必需收尾。
  **做完的标志**：上述调用不存在于热路径、死模块删除；typecheck/test/build 通过；真实 30s 样本 compute 实测 ~2.7s（并行后）。

- [x] **B408** **ASR 先行再决定是否调讯飞：mismatch 直接拒绝，不花讯飞钱**
  · 用户 2026-12-23：不能并行，先 ASR，对得上原文才调讯飞出分。
  · `computeSubmission`：归一化后先 `judgeReadingContent`；mismatch 抛 `ReadingMismatchError`（code+错词正文），
    match/unknown 才 `getEngine().score`；match 后不再跑内容 gate；删除 `invalidAfterContent` / `computed.invalidMessage`。
  · 路由 catch `ReadingMismatchError` → 扣能量后写 failed 幂等回执并 400；异步 `runScoring` 映射 invalid。
    实测 30s 不一致样本 ASR 约1.25s 即回错（无讯飞日志）。
  **做完的标志**：ASR-first 流程与错误类型测试；mismatch 不调用引擎（实测/日志）；typecheck/test/check:docs/build 通过；PRD 同步。

- [x] **B409** **内容门槛改严格逐词相等（多读/漏读/乱读任一差异即拒）；ASR 故障按网络失败不扣能量**
  · 用户 2026-12-23：WER 20% 不行，简单点：多读 / 漏读 / 乱读一律打回，标点之类不管；ASR 网络失败不得扣能量，要提示重试。
  · `transcriptMatchOf`：归一化小写、忽略标点/撇号/连字符后，英文词序列完全一致才 matched；删 `TRANSCRIPT_MATCH_MAX_WER`；WER 只留日志。
  · `computeSubmission`：ASR unknown 直接抛 Error（infra）——不调讯飞、不扣能量、不写 failed；mismatch 仍抛 `ReadingMismatchError`；
    只有 match 才调讯飞。路由/异步现有 infra 路径处理网络失败，用户重试。
  **做完的标志**：shared matcher 单测覆盖多读/漏读/替换/顺序/纯标点忽略；content-asr 测试与注释更新；全量 typecheck/test/check:docs/build 通过。

- [x] **B409** **录音态改为「金句复述」：随机隐藏部分词块，词字符 0% 透明**
  · 用户 2026-12-23 定：录音界面从对着原文读改成金句复述。只改前端 recording 态渲染与提示文案，评测 / 能量 / 恢复逻辑不变。
  · 数量 `min(10, max(1, round(词数×30%)))`；词等概率无放回纯随机（允许相邻 / 首尾 / 虚词）；每次进入 recording（含重录）重抽，单次录音内不变；离开 recording 立即恢复全文。
  · 隐藏只作用于单词字符 opacity 0：占位宽度、标点（50%）、音节下划线、连读弧、整句音标都保留；录音态提示改为「看提示复述整句，读完自动结束」。
  **做完的标志**：纯函数单测（数量 / 上下限 / 均匀性）与组件守门测试；录音态实例测试证明进录音抽、录中不变、重录换、离开清；typecheck / test / check:docs / build 通过；PRD 同步。

- [x] **B410** **首页首次参与按钮文案改为「复述金句，说出腔调」；隐藏词加灰色圆点占位**
  · 用户 2026-12-23 追加：idle 态大胶囊「说出你的腔调」→「复述金句，说出腔调」；金句复述的隐藏词块在字符位置上层覆盖灰色小圆点 placeholder。
  · 圆点一字符一颗（含词内撇号 / 连字符），绝对定位覆盖、不参与排版（词块宽度与换行不变）；只盖隐藏字符上层，标点 / 音节下划线 / 连读弧 / 整句音标保留；原文恢复时圆点一起消失。
  **做完的标志**：文案同步到按钮与 PRD；sentence-item 按字符生成圆点并绝对覆盖（有/无音节两分支）；圆点纯函数与组件守门测试；typecheck / test / check:docs / build 通过。

- [x] **B411** **录音态下划线按单词为单位（整词一条）；底部不显示 IPA，显示浏览态同款译文**
  · 用户 2026-12-23：现在的音节线有误导，底线按单词为单位标；底部 IPA 换成译文，和浏览屏样式一样，不用显示 IPA（看不懂）。
  · 下划线：每个词块底部一条连续 1px 线（宽 = 词块 90%、居中，绝对定位不占布局），隐藏词同样保留词级下划线；去掉音节内侧线；有/无音节两条词块分支用同一份线元素；圆点 / 词宽 / 字号 / 连读弧不变。
  · 译文：录音 / 已录态与浏览态一样显示译文（同一份译文视图、署名、字号行高、opacity-70、内边距与高度），不显示整句 IPA；删除 player 的 activeIpa / ipaOf 展示链路（wordIpas 数据本身留给词典 / 词表）。
  **做完的标志**：sentence-item 静态守门锁「每条词块分支一条线、画在词块根、音节循环内无下划线」；player 守门锁「无 activeIpa、译文在 idle/recording/recorded 可见且同样式」；注释 / PRD 同步；typecheck / test / check:docs / build 通过。

- [x] **B412** **评分 v9：基础权重改 55/40/05，总分 = min(80% 基础 + 20% 词均, 基础×完整度/100)**
  · 用户 2026-12-23 定：ASR 前置已挡住错读漏读后，强调引擎的标准度与流利度；基础 标准 .55 / 流利 .40 / 精准 .05，总混 .80/.20。
  · `SCORE_WEIGHTS` 更新；`SCORE_BLEND` 改 .8/.2；总分 `min(0.80×base + 0.20×wordMean, base×(completeness/100))`（完整度仍只作总分上限，不拦分）；`version` 新发 v9。
  **做完的标志**：shared 单测更新 v9 权重/公式/完整度上限样例；类型、schema、PRD、注释同步；typecheck/test/check:docs/build 通过。

- [x] **B413** **讯飞引擎侧只拦 `is_rejected=true` 且总分 <40；标准音被误标 is_rejected / except_info 均放行**
  · 用户 2026-12-23：标准音实测 06ef 被讯飞标 is_rejected=true/except_info=28676 但各维与总分 100，不能误杀；仅极端低分乱读才拦。
  · `parseIseXml`：先取 total 并校验 0–100；仅 `is_rejected && total < 40` 抛 VOICE_NOT_DETECTED；`except_info !=0` 不再单独拒绝（AUDIO_QUALITY_LOW 仅历史兼容）。
  · 测试钉住：is_rejected=true total74 放行；39.9 拦；40 边界放行；except_info 高/低分均放行；标准音式三项100+reject/28676 正常 total100。
  **做完的标志**：xfyun 单测过；重跑 8 条标准音全部能出分；typecheck/test/check:docs/build 通过；PRD 同步。

- [x] **B414** **金句复述保留词内标点（you're / it's 的撇号照常显示）；圆点只盖字母数字**
  · 用户 2026-12-23：像 "you're"、"it's" 这种中间有标点的单词，不要隐藏中间那个标点，标点要能显示出来。
  · 复述按字符分段：连续字母 / 数字一段（masked 时 0% 透明 + 每字符一颗圆点），词内标点一段（不隐藏、不盖圆点、原色显示）；单词外侧标点仍按原规则 50% 透明；隐藏 / 恢复共用同一 DOM 结构，词宽不因 masked 变化；整词下划线不变。
  **做完的标志**：纯函数分段测试（直 / 弯撇号、连字符、词首尾、纯标点、带音标字母、数字）；sentence-item 守门锁「标点段无 opacity-0 / 无圆点，字母数字段有」；组件数据测试；PRD / 注释同步；typecheck / test / check:docs / build 通过。

- [x] **B415** **后端：积分体系（朗读确认发积分 + 只增积分账本 + 接口/资料读出口）**
  · 口径见 prd §7.6a。新增 `point_ledger`（只入不出、只增不减）与 `submissions.points_earned / points_meta`；独立的难度系数表（数值待测算，先按 A2≈0.5 量级暂定）。
  · 朗读每次**确认**的提交（不分新句/重读/破前高）按 `round(得分 × 难度系数)` 发积分，0 分 0 积分；与提交幂等（重复确认只发一次）；确认响应带本次所得积分，me / 公开主页接口带积分总数。
  **做完的标志**：迁移与 schema/类型/OpenAPI 同步；确认两次只发一次；单测覆盖 0 分 / 各难度档 / 重复确认；`pnpm check` 通过。

- [x] **B416** **后端：背单词改发积分（不再发饼干）+ 连战每满 7 天发饼干**
  · 口径见 prd §7.6a / §7.12：复习结算改为按词发积分——每个答对的词 2 分、答错 0、不设上限，整场完成点「完成复习」一次性结算、幂等；任何复习模式（到期小考 / 随机抽查 / 提前复习）都不再写饼干。
  · 连战每满 7 天（7、14、21…）一轮饼干，补签补回的天照常计入；金额暂定（待测算）。只在确认结算路径发放、按里程碑幂等。
  **做完的标志**：vocab settle 返回积分而非饼干、账本不再出现 `vocab_review_session`；连战到 7 的确认多发一次对应饼干、14 天再发、非 7 的倍数不发、同日/重复确认不多发；单测与 `pnpm check` 通过。

- [x] **B417** **前端：积分展示与生词复习积分化**
  · 口径见 prd §7.6a / §7.12。个人主页与 me 数据接通积分（只增不减、不可花）；生词本首页按钮文案「完成小考赚积分」；复习结算后按积分入账展示（不再弹饼干 flashies），保留结算失败重试；更新相关测试与注释。
  **做完的标志**：主页显示积分；生词本两页不再出现「赚饼干 / 饼干到账」口径；小程序 build 与测试通过、`pnpm check` 通过。

- [x] **B418** **ASR 内容门槛恢复 15% 容错：词级 WER ≤15% 即放行，不再要求逐词完全一致**
  · 用户 2026-12-24：现在 ASR 门槛确实太高，还是得有 15% 的容错率；要每个单词都读得特别精准非常难。
  · `transcriptMatchOf`：`TRANSCRIPT_MATCH_MAX_WER = 0.15`，`matched = 编辑距离 ≤ 原文词数 × 0.15`（整数/误差安全）；换词 / 漏词 / 多词都计入；WER 继续保留诊断。空原文 / 空转写仍不通过；超阈值仍抛 `READING_MISMATCH` 并给错词明细，阈值内正常调讯飞评分。
  **做完的标志**：shared 边界单测（15% 通过、20% 拒绝；换/漏/多词；7 词 1 错过、6 词 1 错拒；空原文）；server `judgeReadingContent` 容差内 match / 超阈值 mismatch 测试；`pnpm check` 相关项（typecheck / test / check:docs）通过；PRD 同步。

- [x] **B419** **ASR 容错改为按去重错词数：15% 且下限 1、上限 10；相同单词错多次只算 1 个错词**
  · 用户 2026-12-24：错词容错率加最大上限不超过 10 个词、下限最小 1 个词；相同的单词算一个错词。
  · `allowedWrongWordsOf(n) = clamp(floor(n×15%), 1, 10)`（n=0→0）；`wrongWordsOf` 从词级对齐取错词：换词 / 漏词记原词、多读记听到的词，按词面去重；`transcriptMatchOf` 用「去重错词数 ≤ 允许数」判 matched（空原文 / 空转写仍不通过），WER 只留日志。
  **做完的标志**：shared 单测覆盖 15% 取整、下限 1（5 词错 1 通过）、上限 10（80 词 10 个通过 / 11 个拒绝）、同词重复错只算 1 个（原文重复词 ×2 / 多读重复词）、空原文 / 空转写；server `judgeReadingContent` 容差测试；PRD / 注释同步；typecheck / test / check:docs 通过。

- [x] **B420** **3D 积分星 + 积分到账 Flash（口语确认 / 生词复习完成两处接入）**
  · 注：原提交说明误用了并发 ASR 任务占用的 B418，任务改号 B420；实现提交 `42905695`。
  · 按用户参考图（亮黄高光圆润五角星）在 flashies-three 里程序化建 3D 星形模型 `points3d-model.ts`：饱满圆角五角星 + 亮黄高光材质，绕 Y 轴匀速自转；新增 scene `points`（view / models / shared-stage / sounds 登记）。
  · 新增 `pointsFlowStep(points)`（标题「积分 +N」、深蓝底 + 暖黄字、无专属入场音）；**每次增加积分都弹**：口语测评确认成绩后（接在确认流程里，排名 → 饼干 → 积分 → 连战）、生词复习点「完成复习」结算出积分时（`pointsEarned > 0`）。
  **做完的标志**：积分星模型在共享舞台可展示/自转/退场淡出，单测覆盖模型几何与场景分派；口语确认与生词复习结算出积分都会走积分 Flash（0 分不弹）；typecheck / test / check:docs 与小程序 build 通过。

- [x] **B421** **去掉 ASR 错词容错下限 1：只按 15% 取整并封顶 10（短句 0 容错）**
  · 用户 2026-12-24：去掉「下限为 1 个词：短句也至少容许 1 个错词」。
  · `allowedWrongWordsOf(n)`：n=0 → 0；n>0 → `min(10, floor(n×15%))`（删除下限 1）；相同单词去重规则与上限 10 不变；空原文 / 空转写仍不通过。
  **做完的标志**：shared 单测去掉下限、改短句 0 容错（5 / 6 词错 1 拒绝、7 词错 1 通过、上限 10、同词去重）；server 容差测试；PRD / 注释同步；typecheck / test / check:docs 通过。

- [x] **B422** **ASR 内容判定完善：非英文直接拒、数词↔阿拉伯数字等价、重复词不拒收（流利度权重暂不做）**
  · 用户 2026-12-24：识别出非英文语言直接拒掉；Five 被识别成阿拉伯数字 5 应放行；重复词（it 说两次、原文只有一次）不能说拒绝。随后用户明确：流利度修正权重先不做，需要先实测讯飞自身是否已对该类重复有流利度权重。
  · 判定：转写里出现非拉丁字母语言字符（中 / 日 / 韩 / 俄等）→ mismatch（不调讯飞，detail 指明非英文片段）；英文数词（zero–twenty、整十 thirty–ninety）与阿拉伯数字等价（Five ↔ 5、05 ↔ 5），展示错词仍用原词面。
  · 重复词：对齐里「原文已有的词被多读出来（insert）」归为 repetitions，**不计入错词数、不拒收**，只返回 / 记录重复次数；原文没有的插入词仍算错词。错词去重、15% 取整、上限 10 不变。**scoreSentence / 评分公式 / version 不动（仍 v9、仍用讯飞原始 fluency）**。
  **做完的标志**：shared 单测覆盖非英文拒收、数词 / 数字等价、重复词不进错词并计入 repetitions、非原文多读仍算错词；server `judgeReadingContent` 覆盖非英文详情 / Five→5 / 重复词放行；PRD / 注释同步且不含 v10 评分改动；typecheck / test / check:docs 通过。

- [x] **B423** **ASR 数字写法归一：3/three、年份读法 ↔ 2026、10% ↔ ten percent**
  · 用户 2026-12-24：千问 ASR 对数值可能返回阿拉伯数字（3 / 2026）或英文数词（three / twenty twenty-six），也可能 `10%` 或 `ten percent`；这类听写结果要在比对时统一。
  · 比较层归一：`%` → `percent`、`per cent` → `percent`；英文数词按语法折叠成数字（twenty-five → 25、two thousand and twenty-six → 2026、one hundred and five → 105），相邻两个 10–99 的数词块按年份读法合并（twenty twenty-six → 2026、nineteen ninety-eight → 1998）；纯数字去前导 0。错词展示仍用原词形，重复词 / 错词 / 容错计数规则不变。
  · Qwen ASR 接口没有数字输出格式参数，只能在我们侧归一；汉字「年」仍是非英文内容，按 B422 拒绝。
  **做完的标志**：shared 单测覆盖 3 ↔ three、2026 ↔ twenty twenty-six / two thousand and twenty-six、1998 ↔ nineteen ninety-eight、twenty-five ↔ 25、10% ↔ ten percent / 10 percent / ten per cent、错词展示原词形、普通数词不误并（one two three 仍是三个词）；server `judgeReadingContent` 年份 / 百分比放行测试；PRD / 注释同步；typecheck / test / check:docs 通过。

- [x] **B425** **数值归一通用化：统一管线补齐 oh 年份、小数、pct、千分位与更大数级**
  · 用户 2026-12-24：System One 路径放弃（撤回 B424，ASR 恢复主门槛）；ASR 真正的问题是数值写法归一，要更通用的归一而不是逐类死规则。
  · `transcript-match`：预处理统一 NFKC / 千分位 / 小数点→point / `%`·`per cent`·`pct`→percent → token 扫描 → 英语数词语法（0–90、hundred 到 trillion、and）+ 年份对与 oh/o 年份 + 小数 point 序列 → canonical numeric token；对齐、错词展示原词形、重复词与容错逻辑不变。不引第三方大依赖（`words-to-numbers` 旧依赖 + 不认年份；`compromise` 3MB 且不认 nineteen ninety-eight）。
  **做完的标志**：shared 单测新增 `nineteen oh five` ↔ 1905、`twenty oh five` ↔ 2005、`three point five` ↔ 3.5、`three point five six` ↔ 3.56、`3.5%` ↔ `three point five percent`、`10 pct`、`2,026` ↔ 2026、`trillion`；原有数词 / 年份 / 百分比 / 非英文 / 重复词 / 容错全回归；server 测试通过；PRD / 注释同步；typecheck / test / check:docs 通过。

- [x] **B426** **积分 Flash 描述文案改为「您的总积分已更新为<总额>」**
  · 用户 2026-12-24：积分 flash 的描述文案：您的总积分已更新为<总额>。
  · `pointsFlowStep(points, total?)` content 用总额（向下取整；缺失/非法回退旧文案）；口语确认传 `res.points.earned, res.points.total`；生词复习结算响应补 `pointsTotal`（服务端在结算事务内 `readPoints(userId, tx)`），前端 `showPointsFlashies(points, total)` 传 `res.pointsEarned, res.pointsTotal`；shared 类型 / OpenAPI schema / 路由描述同步。
  **做完的标志**：shared/miniprogram 文案单测与两处调用静态守门；server 结算单测/类型双向对齐；PRD 同步；typecheck / test / check:docs / build 通过。

- [x] **B427** **积分到账前先更新端侧余额：确认 / 复习结算都用服务端总额覆盖 store，再弹积分 Flash**
  · 用户 2026-12-24：增加积分时肯定要做用户余额更新；闪屏应在服务端与用户余额都已更新之后才出现。
  · store 新增 `applyPointsTotal(total)`（服务端权威总额，只覆盖不累加；非法值忽略，向下取整、非负）；口语确认 `applyConfirmResult` 在 `refreshMe` 异步刷新之前先 `me.applyPointsTotal(res.points.total)`；生词复习结算在 `showPointsFlashies` 前 `me.applyPointsTotal(res.pointsTotal)`；`pointsFlowStep(points, total)` 文案仍用同一总额。
  **做完的标志**：store 单测覆盖覆盖/取整/非法值不写；两处调用静态守门在弹 Flash 前更新；PRD 同步；typecheck / test / check:docs / build 通过。

- [x] **B428** **`jupin-design.fig` 移出 git 跟踪并加入 `.gitignore`**
  · 用户 2026-12-24：`jupin-design.fig` 应该 ignore 掉。
  · `.gitignore` 加 `jupin-design.fig`；`git rm --cached` 移出索引，本地文件保留不动。历史提交里的旧版本不重写。
  **做完的标志**：`git ls-files jupin-design.fig` 为空；工作区不再因它变脏；本地文件仍在。

- [x] **B429** **句子学习建议 tips 结构化（句型 / 朗读 / 词汇短语）**
  · 将 `articles.tips` 从扁平 `{kind,text}[]` 升级为 `schemaVersion:1` 的 `grammar / reading / lexis` 结构；旧数组继续兼容读取。
  · 改写 `article-meta.ts` 提示词：固定五类句型、意群（英文原句块，块界=停顿）、块内重读/弱读/连读/失爆、词汇短语字段；不再自由写 3–5 条散文。
  · `links` 由 `reading.chunks[].sound` 派生（块内才可有连读，跨块为空）；小程序详情与管理台/预览按新结构渲染，旧数据仍展示。
  · 补 shared 归一化 / 校验 / 派生测试与字段契约；`pnpm check` 通过。
  **做完的标志**：词表 `words` 与 `lexis` 独立；新句产出结构化 tips 且 links 同源；旧句不回退；相关测试与 `pnpm check` 通过。

- [x] **B430** **修正结构化 tips 生成提示词：意群边界 / 音变判定 / 块 meaning**
  · 真实生成暴露：`when you haven't / walked their journey` 被硬拆、辅音+辅音被标成连读、say 只把原词用连字符拼起来。
  · 朗读提示词固定意群边界禁区与块数原则，给每块加 `meaning`；逐类写清 link / unreleased / flap / assimilation / elision 的成立条件，禁止把“不停顿”当连读。
  · 句型拆解要求祈使句省略成分与 connector 的句中逻辑写进 note；用同一句重新生成验证可读。
  **做完的标志**：同一句重新生成后意群只按自然停顿切、块 meaning 可读、不再有假连读；小程序/管理台/预览能展示块 meaning；测试与 typecheck 通过。

- [x] **B431** **学习建议改为三字段自然语言老师建议（撤掉内容结构约束）**
  · `tips` 新形状 `{ grammar, reading, lexis }` 三个字符串，各一段面向学习者的建议；旧数组与旧结构化对象只读兼容。
  · 生成改为单独一次老师写作 LLM 调用：提示词只给老师任务和三个字段主题，不再规定句型枚举 / 锚点 / 音变类型 / 子字段。
  · 前端句子详情、管理台、jupin preview 按三段自然语言渲染/编辑；新建议不派生 links（全空）。
  **做完的标志**：用同一句真实调用生成三段可读建议；页面能直接展示；typecheck、测试、build 通过。

- [x] **B432** **tips 真正收成单字段：一篇老师建议（不再拆三个字段）**
  · `tips` 新形状就是 `string`：一整段面向学习者的建议，三个维度写在正文里，不再拆 grammar/reading/lexis 字段。
  · 提示词只保留用户给的老师任务原句；用 `chatText` 普通文本调用（只传原句），不再用 JSON 约束答案。
  · 共享类型 / OpenAPI / 服务端 / 小程序详情 / 管理台 / jupin 预览统一按单字符串渲染与编辑。
  **做完的标志**：同一句真实重跑 `tips` 是单个字符串且三类内容齐全；页面直接显示整篇建议；测试与 typecheck 通过。

- [x] **B433** **句库生产 skill 自包含：脚本 + 环境变量 + tips 提示词**
  · skill 目录自带 `scripts/`（prepare / build / preview / push）、`env/`（仓库四份 env）和 `prompts/tips.md`（老师建议提示词）；`SKILL.md` 只做简短说明并只引用脚本。
  · 环境加载支持 `JUPIN_ENV_DIR`（默认仍是仓库根）；tips 提示词支持 `JUPIN_TIPS_PROMPT_FILE`（默认仍是内置的同一句老师任务）。
  · 不改变仓库外 skill 之外的任何环境；用打包脚本从任意目录真实跑通 prepare。
  **做完的标志**：skill 目录内脚本可独立执行、读取自带 env 与 prompts/tips.md；`SKILL.md` 不再堆命令长文；typecheck/测试通过。

- [x] **B434** **jupin skill 完全独立：源码工程进宏仓库，安装产物不依赖主工程**
  · 新增 `skills/jupin/`：vendor 自带 pipeline / shared，esbuild 打成单文件 `scripts/engine/jupin.mjs`；自带脚本、env、tips 提示词、封面/对齐资源。
  · `node build.mjs --install` 安装到 `~/.agents/skills/jupin`，数据根 `workspace/` 在 skill 内；运行时不读仓库代码、env、node_modules 或 pnpm 脚本。
  · 去掉 Qwen 产物的 ffmpeg 转码依赖；复制强制对齐 venv/模型，封面 Python 脚本与对齐脚本随 skill 携带。
  **做完的标志**：从 `/tmp` 清空环境变量后仅调用 `~/.agents/skills/jupin/scripts/prepare.sh` 与 `build.sh` 跑通（真实 LLM/TTS/封面/预览）；skill 内不含仓库路径引用；构建源码可复现。

- [x] **B435** **用户面板右上角积分入口 + 积分详情页（总数 + 只增流水）**
  · 用户面板右上角原通知铃铛位置改为当前积分数量 + ⭐ emoji，点击进「积分」详情页（二级页 `pages/me/points/points`）。
  · 后端新增 `GET /api/user/points`（总数 + 流水，游标分页，形状与饼干流水同套）：`point_ledger` LEFT JOIN `submissions`/`articles` 带出朗读难度与成就时刻；朗读 reason `read_confirm`、背单词 `vocab_review`。前端流水复用 `ledger-item`，支持加载更早 / 下拉刷新 / 失败重试 / 空态。
  **做完的标志**：面板右上角显示积分数 + ⭐，点击进积分页；积分页显示总数与流水（朗读带难度、背单词、分页）；`/api/docs` 与类型/schema 对齐；单测、typecheck、小程序 build 通过。

- [x] **B436** **ASR 内容门槛改通用词级相似度：语言硬门槛 → 归一化 → Levenshtein 相似度 >79% 通过**
  · 用户 2026-12-25：改用通用文本相似度算法；相似度阈值不取 80%，取 **>79%**。硬门槛必须在归一化和相似度之前：中文 / 非英文语言明确拒绝。
  · `transcript-match`：删 15% 去重错词数 / 上限 10 / 重复词豁免，改 `相似度 = 1 - 词级编辑距离 / max(两比较词数)`，严格 >0.79；保留并扩展数值管线、缩略词展开（we're≠were）；repetitions/wrongWords 仅日志。
  · 新增 `services/content-language.ts` + tinyld：非拉丁文字直接拒；拉丁语言识别非英文且与英文原文 token 重叠 <50% 拒；实际判定顺序在 content-asr 调 transcriptMatchOf 之前。
  · 更新 shared/server 单测覆盖阈值边界、语言硬门槛、数字仍等价；PRD/注释/plan 同步。
  **做完的标志**：shared matcher / content-language / content-asr 测试；全量 typecheck/test/check:docs/build 通过；真标准音回归正常出分。

- [x] **B437** **修未确认成绩丢失：submit 事务的早 return 让 ensurePendingParticipation 永远不执行**
  · 用户 2026-12-25：录音提测出分后没确认，异常退出再回来，待确认成绩没了。
  · 根因：`routes/submissions.ts` 事务回调里 `return tx.insert(...)` 后还有 `await ensurePendingParticipation(...)`（死代码）；首次提交有 `scored` 行却无 participations 行 / 无 pending 指针，重开 app 就看不到待确认。
  · 修：事务里先 `const result = await tx.insert(...).onDuplicateKeyUpdate(...)`，再 `await ensurePendingParticipation(...)`，最后 `return result`。
  · `ensurePendingParticipation` 首次建行 attempts 按 scored 提交数现算，不能写死 1，供回填复用。给受影响的缺行/缺指针数据做一次性回填（只取每句最新 scored；最新未确认→恢复；最新已确认→不回填，避免复活历史旧单）。
  **做完的标志**：单测能钉住事务顺序/不早退；本地回填后 user315 article7ebc 参与行存在且 pending=最新 c83c；GET /api/user/participation/{id} 返回 pendingSubmissionId/pendingScore；typecheck/test/check:docs 通过。

- [x] **B438** **个人主页按最终设计稿重做（关注 / 近 7 日表现 / CEFR 金句参与统计）**
  · 2026-12-25 用户定稿（OpenPencil「个人主页改造 · v3」）：头部只留头像 / 昵称 / 关注·粉丝 / 关注按钮；
    「概要」三卡：听读句数 / 积分 / 连战；「近 7 日表现」双线（昵称 vs 你）按日积分；
    最下方六档 CEFR 每档：色条长度 = 参与句数 + 句数 + `最低 - 最高` 分数范围 + ›。
    移除挑战回合、饼干、能量、分享、简介与加入时间。
  · 关注是单向关系：`user_follows(follower_id, followee_id)`；公开主页返回 followerCount / followingCount / isFollowing
    （`/api/profile/:id` 走 optionalAuth 才能带出 viewer 的「你」与「已关注」）；新增
    `PUT/DELETE /api/user/follows/{userId}`（幂等，禁止关注自己、目标须为 normal）。关注 / 粉丝列表与取关确认本次不做。
  · 近 7 日积分按北京时间切天，朗读归 submission.created_at（achievedAt）、背单词归 ledger.created_at；
    viewer 仅在已登录且不是本人时给。等级统计在已确认 participations 上按 articles.difficulty 分组
    （句数、该用户每句最佳分的 min / max）；A1→C2 六档固定返回（无参与 count 0、分数 null）。
  **做完的标志**：迁移 / shared 类型 / OpenAPI schema / 路由对齐；服务获取关注状态、7 日双线、等级统计；
    小程序新主页按稿绘制（loading / error 保留）且无旧字段；关注按钮切换与计数；新增测试与全量 `pnpm check` 绿。

- [x] **B439** **撤掉录音态隐藏词块（金句复述）功能；首页 CTA 改「跟读金句，说出腔调」**
  · 用户 2026-12-25：隐藏词块功能暂时干掉（实测对很多用户门槛太高）；首页文案「复述金句说出腔调」改「跟读金句说出腔调」。
  · 删除随机掩码 `recite-hide`、圆点占位、`masked` props / 分段渲染 / 相关单测；录音态恢复完整原文显示，提示改回「录音中，朗读完句子自动结束」；保留 B411 的整词下划线与底部译文、保留所有评分/接口。
  · 首页 idle 大胶囊文案改为「跟读金句，说出腔调」；PRD §5 / §7.2 当前口径同步（撤掉金句复述与圆点规则），旧任务仅留历史记录。
  **做完的标志**：小程序源码 / 测试无 masked、recite-hide、圆点占位残留；录音态整句原文完整显示且有整词下划线；文案「跟读金句，说出腔调」；typecheck / test / build / check:docs 通过；PRD 同步。

- [x] **B440** **个人主页右上角：本人显示「分享」，访客显示「关注」**
  · 2026-12-25 用户定：自己访问自己的主页不显示关注按钮，改为「分享」（原生 `open-type="share"`）；
    访问别人的主页仍然是「关注 / 已关注」。
  · 只有本人主页显示分享按钮、开放分享菜单（`showShareMenu` / `hideShareMenu` 按 isSelf 切换）；
    分享落地到 `/pages/profile/profile?u=<id>`，`onShareAppMessage` / `onShareTimeline` 用主页地址。
  **做完的标志**：本人主页出现「分享」按钮且按钮能拉起转发，访客主页仍只有关注按钮、无分享入口；测试 / typecheck 通过。

- [x] **B441** **测评维度展示文案：「韵律」→「标准」、「精准」→「精确」**（2026-12-25 用户）
  · 用户：「帮我把现在所有分维度评分的地方的那个“韵律”修改为“标准”，然后精准修改为“精确”」；确认时把最高维点评定为「👍 很标准！」。
  · 只改展示文案：确认 / 结果、最佳战绩、排行榜 / 听读邀请、战绩分享卡、我的挑战的维度标签都走 `lib/score-parts.ts` 的 `PART_META`；`partHint` 与 confirm 最高维点评同步（「👍 很标准！」「👍 很精确！」）。
  · 内部 `standard/accuracy/fluency` 字段、颜色、权重、顺序、旧数据回退口径都不动；注释 / 测试与 prd 现行口径同步，调研文档里讲 prosody 的「韵律」保留。
  **做完的标志**：所有界面不再出现「韵律 / 精准」维度标签或点评；「👍 很标准！」「👍 很精确！」生效；相关单测、typecheck、check:docs 与小程序构建通过（`pnpm check` 末段 `plan:status --strict` 的既有告警与本任务无关）。

- [x] **B443** **个人主页尾部展示个人简介（有内容才显示）**
  · 用户 2026-12-25：个人简介（个性）放到个人主页最底部；有内容才显示，没填 / 全空白时整块不渲染。
  · 公开主页响应补 `bio`（取自 `users.bio`，不新增字段）；端侧 `trim()` 后做 `wx:if`，为空不占空行。
  **做完的标志**：有简介的主页在 CEFR 参与统计之后显示「个人简介」+ 正文；没有简介的主页不渲染该块；接口 / shared 类型 / OpenAPI 对齐，测试 / typecheck / build 通过。

- [x] **B444** **全站排行榜改为用户积分榜：周榜 / 月榜 / 总榜**（用户 2026-12-25）
  · 用户 2026-12-25：句子里的金句榜仍按该句最佳成绩排、不动；分类面板「排行榜」进入的全站榜改成通用**用户积分榜**——按用户积分总数排序，分**周榜**（北京时间本周一 00:00 起）、**月榜**（北京时间本月 1 日 00:00 起）、**总榜**（全部时间累计）；原来的连战 / 参与次数 / 饼干三榜不要了。
  · 唯一真相是积分账本 `point_ledger`：周 / 月榜按「积分归属时刻」圈时间窗——朗读归 `submissions.created_at`、背单词归 `point_ledger.created_at`（与「近 7 日表现」同口径）；只列正常账号且该榜积分 > 0 的用户，并列 userId 升序；三榜同一响应形状（`points`），一个公开接口 `GET /api/leaderboards/points?period=week|month|total`（缺省 total）。
  · 删除旧三接口（streak / participation / cookies）及 shared 类型 / OpenAPI schema / 客户端包装；页面顶部切周榜 / 月榜 / 总榜（默认周榜），每行显示名次 / 头像 / 昵称 / 积分 + 箭头；空态 / 失败可重试 / 行点进用户主页保留。
  **做完的标志**：页面三榜均可切换并按用户积分排序；旧三榜及其接口没有残留；OpenAPI 与 shared 类型对齐；单测（含周 / 月边界）、typecheck、check:docs、小程序 build 与 `pnpm check` 通过；PRD §7.4a 同步。

- [x] **B445** **全工程 CSS 数值改用设计 token：宽高 / 字号 / 间距 / 行高 / 圆角 / 透明度**
  · 用户 2026-12-25：「现在很多地方的 CSS 都是直接用的数值变量…在 token 里面已经定义好的原子内的 CSS，就要直接用 token 里面的，而不是自己又去写一堆自定义的数值」。
  · 以 `apps/miniprogram/uno.config.mjs` 的 `rawTheme` 为唯一刻度，扫 `apps/miniprogram/src` 的 WXML / TS / WXSS：值正好落在刻度上的字号（`text-24rpx` / `text-[24rpx]` → `text-xs` 等）、宽高（`w-64` / `w-[128rpx]` → `w-2n` 等）、行高（`leading-[32rpx]` → `leading-tight` 等）、圆角（`rounded-1` / `rounded-[16rpx]` → `rounded-xs` / `rounded-sm` 等）、透明度（静态 `opacity:.35` 归到最近整十档）与可 token 化的内联样式 / WXSS 数值统一走 token；不在刻度上的值保持不动，动态几何 / 动画中间帧保留。
  · `styles-token-guard` 增加宽高 / 字号 / 行高 / 圆角 / 透明度守门；`docs/research/styling-decision.md` 同步为「有 token 必须用 token」的现行口径，并修正已过时的字号 / 宽高写法。
  **做完的标志**：源码里能精确命中 token 的自定义数值类清零；相关单测、typecheck、小程序 build 与 `pnpm check` 通过。

- [x] **B446** **句子知识点 v2：先做 jupin skill 的读法判断与老师讲解生成（不推送）**
  · 用户 2026-12-26 定：正文确认后，先让英语老师 LLM 把意群、停顿、重读、弱读、连读、失爆用通用行内标记写进 `reading`（`**…**`、`~~…~~`、`‿`、`(t)`、` / `），冻结后再基于它写 `pronunciation`（只讲 how 的普通文字，可空）、`grammar`（`text`/`pattern`/`quote`/`note`，`pattern` 只允许五大句型）、`lexis`（`kind`/`text`/`quote`/`note`）；有就写，没有不要硬编。
  · 先只改 skill：`prepare` 不再写旧 `tips`；`build`（用户确认后）两步生成并校验 `study`；`preview` 展示 `reading` / `pronunciation` / `grammar` / `lexis`。`study` 先放 pending record 自己的 `study` 字段，admin 字段 / 推送 / 前端留给 B447 / B448。
  **做完的标志**：skill 构建安装后能对一句真实生成 `study`（不推送）；`reading` 去掉标记后与原句逐字一致；preview 能看全四块；相关测试与 typecheck 通过。

- [x] **B447** **admin 句库接入 study v2：字段对齐、生成与校验**
  · admin 批量生草稿也走“定读法 → 写讲解 → 审校”：`words` 只写 `text / stress / pauseAfter / after / startMs / endMs`，讲解写 `articles.tips` 的 `schemaVersion: 2` 三块 `string[]`；旧形状只读兼容。
  · 服务端 / admin 校验：study 形状、`stress / pauseAfter / after` 合法、逐词时间与 words 对齐；skill 的 `push` 解开，`study` 作为 tips 写进 admin。admin 详情能读 / 改新字段。
  **做完的标志**：admin 批量生成与 skill push 都能写 study v2；admin 详情能看新三块与词上的读法；非法 study / 读法被拒；typecheck / tests / skill build 通过。

- [x] **B448** **小程序句子详情 / 录音态 / 点词原声接 study v2 字段**
  · 详情页：读法由 `words[].stress / pauseAfter / after` 渲染（重读加粗、弱读变淡、词后停顿竖线、词间音变标签）；`pronunciation / grammar / lexis` 三个 `string[]` 编号展示，空块不显示；旧 v1 / 旧数组 / 字符串兼容。
  · 录音态：同一套 words 读法画在句子上；浏览态点词：有 `words[].startMs / endMs` 时直接播标准音那一段，没有才回退词典发音。
  **做完的标志**：详情页、录音态、点词原声都走新字段；旧数据仍可读；小程序 build / 相关测试 / typecheck 通过。

- [x] **B449** **句子知识点 v2：朗读标注并入 `words`，去掉 `reading` / `links` / `chunks`**
  · 用户 2026-12-26：意群、弱读、重读等与词表重复，全部融合进词表 —— `stress`（1 重读 / -1 弱读 / 0 普通）、`pauseAfter`（意群边界 + 停顿）、`after`（词间连读 / 失爆等）都挂在 `words` 的每个词上；`study` 不再存 `reading`，`links` 不再为这些新句写；`words[].ipa / syllables / meaning` 原样保留。
  · 第一步仍可让模型用行内标记判断，代码校验后解析进 `words`；preview 从 `words` 直接画读法（不再读 `study.reading`）。
  **做完的标志**：skill 新生成的 pending record 不再有 `reading` / `links` 读法数组，`words` 带 `stress` / `pauseAfter` / `after`；preview 展示一致；旧草稿仍可读；测试 / typecheck / skill build 通过。

- [x] **B450** **句子知识点 v2 按最终确认的字段收口：加审校；`words` 去掉 ipa 等旧字段、加逐词起止；三块讲解改 `string[]`**
  · 用户 2026-12-26 测出模型生成有幻觉：在 `buildLesson` 后再加一次“审校老师”调用 —— 原句 + 词表音标 + 已定读法 + 三块讲解，逐条删/改无依据内容（不新增）；校验后进 preview。
  · 用户 2026-12-26 确认最终字段：`words[i]` 只要 `text`、`stress`、`pauseAfter`、`after`、`startMs`、`endMs`（不要 `ipa` / `syllables` / `meaning` / `tip`）；`pronunciation` / `grammar` / `lexis` 都是 `string[]`，一条一句老师话，不套模板、不规定条数、可为空。`startMs` / `endMs` 取默认音色（Donna，美音）的逐词时间，供点词播原声。
  **做完的标志**：skill build 走“读法→讲解→审校”三步；新 pending record 的 `words` 只有上述字段、三块讲解是字符串数组；预览能展示（标注 + 三条知识点）；typecheck / tests / skill build 通过。

- [x] **B451** **jupin skill 的数据根随 skill 目录走：生产资料放 skill 根下的 `.jupin/`**
  · 用户 2026-12-27：skill 和临时生产资料目录不在同一个 workspace，每次都要确认；skill 装到全局目录时，就在全局 skill 目录下建 `.jupin/`。
  · `common.sh` 的 `JUPIN_HOME` 从 `$SKILL_DIR/workspace` 收到 `$SKILL_DIR`；`build.sh` 默认 draft 改 `.jupin/draft.json`；安装时建 `$SKILL_DIR/.jupin`；文档同步。旧 `workspace/` 不主动删（怕丢东西）。
  **做完的标志**：已安装 skill 的 `preview.sh` 把 `preview.html` 写进 `~/.agents/skills/jupin/.jupin/`，不再是 `workspace/.jupin`；源码与文档没有旧 `workspace/` 路径。

- [x] **B452** **jupin skill 的音频缓存也收进 `.jupin/content/audio`**
  · 用户 2026-12-27：为什么不是直接 `.jupin/content/audio`？—— 上一笔只把草稿/预览放进了 `.jupin`，`audio-assets.ts` 的 OUT 等仍写 skill 根的 `content/audio`。
  · 把 `.jupin/content/audio`、`.jupin/content/articles` 以及 push 后删缓存的两处路径统一收进 `.jupin`；文档同步。
  **做完的标志**：skill 内所有 content 缓存路径都在 `$SKILL_DIR/.jupin/content/` 下；构建后的 engine 中有 `.jupin/content/audio`；文档没有旧的 `content/audio` 路径。

- [x] **B453** **全局通知中心：点赞 / 新关注 / 关注的人读了新句子**
  · 用户 2026-12-27：现在还是缺少一个全局的通知系统 —— 给某个用户点赞、关注某个用户、这个用户读了新句子，都没办法通知到另一个人。
  · 站内通知表 `notifications`（recipient_id / actor_id / kind / target_key / article_id / participation_id / read_at / created_at），
    唯一键 `(recipient_id, kind, actor_id, target_key)` 去重；三类触发：参与点赞 → 参与记录主人；新关注 → 被关注者；
    首次读完一句（`article_views.read_count` 0→1 的首次出分）→ 当时的所有粉丝（批量、幂等）。自赞 / 自关不通知，取赞 / 取关不撤回。
  · `GET /api/user/notifications`（列表 + unreadCount + 游标）、`GET /api/user/notifications/unread-count`、
    `POST /api/user/notifications/read`（`{ids}` 或 `{all:true}`）；只给收件人自己看。
  · 小程序：全局用户面板菜单新增「通知」（铃铛图标 + `N 条未读`）；二级页 `pages/me/notifications/notifications`
    倒序列表（头像 / 文案 / 相对时间 / 未读点）、点击标已读并跳转（like → 本句排行榜、read → 本句详情、follow → 对方主页）、
    全部已读、上拉续页、空态 / 错误重试。只做站内，不接微信订阅消息。
  **做完的标志**：迁移 / shared 类型 / OpenAPI schema / 路由与触发点对齐；三类通知幂等去重且排除自己；
    用户面板入口未读数与通知页未读状态一致；端侧 page 测试 + 服务端契约测试通过；全量 `pnpm check` 绿。

- [x] **B454** **饼干接入微信虚拟货币充值 + 补能量改成 0.5 饼干 / 1%**
  · 微信侧虚拟货币「饼干」1 元 = 100 饼干；饼干页提供购买入口：¥1 买 100 饼干，走 `short_series_coin` 代币充值，服务端查单确认后入本地饼干账本（`reason='purchase'`，累计获得计入）。
  · 吃饼干补能量从 10 饼干 / 1% 改为 **0.5 饼干 / 1%**：缺 20% = 10 块、缺 10% = 5 块、0→100% = 50 块；缺的百分点出现零头时向上取整到整块。
  **做完的标志**：饼干页可 ¥1 购买 100 饼干（mock 可走通，真实走微信代币充值 + 服务端确认）；补能量扣费按 0.5 饼干 / 1% 计算，文案 / PRD 同步；typecheck、test、check:docs 通过。

- [x] **B455** **重做饼干下发：按难度 + 连战加成、单次封顶 20**
  · 基础 = `round(得分 ÷ 10 × 难度系数)`（A1 0.5 → C2 1.0）；不再按单词数，也不再按名次/分位。
  · 连战额外叠加：满 7 天 +20%、满 30 天 +50%、满 360 天 +100%（按最高档取，不逐档相加；天数取这次确认之后的值）。
  · 最终 = `min(20, round(基础 × (1 + 连战加成)))`；取消「连战每满 7 天发 200 块」的一次性里程碑。
  · 仍只在确认后的「新句首次 / 重读严格超过自己前高」时发；追平、退步不发。`cookie_meta` 留 base / difficultyFactor / streakDays / streakBonus。
  **做完的标志**：shared 纯函数、服务端结算与接口快照、结果页文案/PRD 全部同步；7/30/360 天档位、封顶 20、破前高边界测试通过；typecheck / test / check:docs 通过。

- [x] **B456** **饼干充值改为自定义数量：100 起、按 100 递增，输入框带 ± 按钮**
  · 饼干页功能名改为「充值」：数量输入框 + 减少 / 增加按钮（每次 ±100，最小 100，单次上限 10000），实时显示应付 ¥N；输入失焦时把非法值收成合法档（向上取整 / 夹到上下限）。
  · 下单接口收 `quantity`：服务端校验「100 的整数倍、100–10000」并按 goods 锚点算金额；`payments.goods_amount` 快照 = 充值数量、`amount` = 总价；微信 `buyQuantity` = 数量。到账仍走查单 → `currency_pay` → 本地 `purchase` 流水。
  **做完的标志**：100/200/300/400 均可下单；非法数量被服务端拒绝；输入框与 ± 按钮联动、失焦自动收整；mock 充值到账数量正确；typecheck / test / check:docs 通过。

- [x] **B457** **通知系统可扩展/可配置化：类型目录 + 统一派发 + 响应自带展示元数据**
  · 用户 2026-12-27：这个通知系统最好是可扩展、可配置的，未来我要新增会比较方便。
  · shared 新增 `NOTIFICATION_TYPES` 目录（唯一配置：kind / actionText / target / quote / dedupe / enabled）与 `notificationTypeOf`；
    `NotificationKind` 由目录推导，OpenAPI 的 kind 枚举也由目录生成。
  · 服务端删掉 `notifyParticipationLike` / `notifyFollow` / `notifyFollowersOfRead` 三个专属 helper，
    统一 `dispatchNotification({ kind, actorId, recipientIds, articleId?, participationId?, tx? })`：查目录、关停 / 未知不写、
    过滤自己与无效收件人、按 dedupe 生成 targetKey、批量 insert ignore；点赞 / 关注 / 首次读完三个触发点改调它（仍同事务）。
  · 列表响应补 `actionText` + `link { type, articleId }`（服务端按目录解析，`quote:false` 不下发原文）；
    小程序视图删掉 ACTION_TEXT / 按 kind 的去向分支，只认通用 `link.type`。现有三类行为不变。
  **做完的标志**：新增一种通知只需「目录加一条 + 事件源调一次 dispatchNotification」，不改路由 / 端侧视图；
    shared 目录单测、服务端契约测试、端侧视图测试与全量 typecheck/test/check:docs 通过；PRD 同步。

- [x] **B458** **首页跟读推荐：关注的人 30 天内首次跟读作召回 + 并列加权；player 改「跟读」并点名关注者**
  · 用户 2026-12-27 定：不做 activities；关注的人的动态 = 他们新跟读的句子，是首页推荐信号。player 文案 `N人读` → `N人跟读`，关注者跟读时点名（最多两位）：
    `飞跟读过` / `飞和其他 8 人跟读` / `飞、云和其他 10 人跟读`；`其他 N 人 = 总参与人数 − 点名人数`。
  · 服务端 `playlist.ts`：加第四路召回（关注的人最近 30 天 `firstAt` 的已确认 participation，≤100，按最近首次跟读）；候选批量聚合 `followeeCount` / `followeeNewestAt`（窗口内，3 人封顶 / 14 天半衰期）；
    只给没参与过的候选加 `fitScore` 权重 0.1（不改主排序）；匿名 / 无关注 = 原逻辑。加 `(user_id, first_at)` 索引；不逐句查。
  · 新鉴权批量接口 `GET /api/user/followee-readers?ids=`（≤100）：按观看者返回最多两位关注者昵称（最近首次跟读在前、同 name 去重），全时段已确认 participation；公开 `/api/stats` 不掺观看者字段。
  · 小程序：`lib/stats.ts` 随参与统计并行拉该接口（仅已加入；并发去重、不落盘、失败保留旧值）；`PlayItemStats` 加 followeeNames，player 用 `lib/reader-label` 纯函数生成文案；
    旧 `N人读` 的所有位置与注释改成 `N人跟读`；没有关注者时仍走原总人数。
  **做完的标志**：`followeeNames` 接口 / shared 类型 / OpenAPI / 索引对齐；召回 + 轻量加权有单测；点名文案四态单测；没有按句 N+1；typecheck / test / check:docs 与服务端、小程序 build 通过。

- [x] **B459** **朗读态停顿 / 词间音变标记改浮动，不占词块位置**
  · 用户 2026-12-27：停顿符号当前作为单独词块占一个位置，破坏句子排版；应该和连读弧一样浮在两个词块中间。
  · `sentence.wxml` 不再用行内 `<text>` 插 `｜` 与词间音变文案；改由 `sentence-item` 的 `pause` / `after` 分支绝对定位在词界（`absolute left-full -translate-x-1/2`，不参与 flex），与连读弧同一层。
  **做完的标志**：停顿和失爆等词间标签均为绝对定位、不占布局；相关守门测试 / 小程序 build 通过。

- [x] **B460** **有标点的停顿不重复标：生产不写 `pauseAfter`，显示不画竖线；停顿竖线与连读同透明度并居中词隙**
  · 用户 2026-12-27：pauseAfter 都落在已有标点的词界（如 `us:`、`work;`），重复无意义；有意义的只是原句无标点的长句内部分拆。
  · 共享：`endsWithPausePunctuation()`，`readingWordMarks` 标点词界丢弃 pauseAfter；reading 提示词改成“只在无标点的换气/长句拆分处写 /，标点后不写”。显示：详情页 readingWords / 播放控制器 wordPauseAfter 过滤已有标点的旧 pauseAfter。
  · 样式：pause 竖线 `opacity-50`（与连读弧一致），并用 `ml-[0.14em]` 把 link / pause / after 都居中到两词块之间的空白间隙。
  **做完的标志**：同样的标点词界不再生成也不显示 pauseAfter；无标点词界仍可用；相关单测 / 小程序 build 通过。

- [x] **B461** **首页浏览点词播原声：词尾留 120ms 缓冲，别硬掐最后一个音节**
  · 用户 2026-12-27：点词到 endMs 就结束得很急促；尾音可能没读完。
  · `onWordPlay` 调 `playAudioUrl` 的 segment 改为 `{ startMs, endMs: min(endMs + 120, audio.durationMs) }`（时长缺失不封顶）；旧无时间戳仍回退词典链路。
  **做完的标志**：浏览态点词播原声尾部多留 120ms；测试守门常量与封顶；typecheck / 小程序 build 通过。

- [x] **B462** **朗读态标注收成三种：弱读 + 失爆用 50% 透明、重读不加粗；不显示“失爆”文字；修真机弱读透明度**
  · 用户 2026-12-27：朗读页所有字体不要加粗（影响浏览→录音的尺寸布局）；失爆文字标注不要；弱读/失爆用透明度，重读不透明。
  · `sentence-item` 的 opacity 改单一条件 `dim || stress === -1 || after === 'unreleased'`（去掉 `opacity-100` 与 `font-bold` 共存造成的真机 class 顺序冲突），新增 `after` prop；`sentence` / `player` 传 `wordAfter`；详情页 “怎么读” 的失爆等非连读 afterLabel 不再显示（连读文本保留）。仍只有三种：透明（弱读/失爆）、连读弧、无标点停顿竖线。
  **做完的标志**：朗读态无 font-bold / 无“失爆”文字；弱读/失爆统一 opacity-50、重读不透明；测试 / build 通过。

- [x] **B463** **句屏 0 人跟读文案：`暂无人跟读`**
  · 用户 2026-12-27：如果一个句子没有人读过，就缺少文案 → 没有人跟读时显示「暂无人跟读」。
  · `reader-label`：人数未知（null / undefined）仍留空；确认 `participantCount = 0` → `暂无人跟读`；1 人及以上的普通 / 点名关注者文案不变。
  · PRD §7.1c 同步（未知 ≠ 0，不把还没拉到人数画成「暂无人跟读」）。
  **做完的标志**：0 人显示 `暂无人跟读`；未知仍留空；1+ 人四态不变；单测 / typecheck / 小程序 build 通过。

- [x] **B464** **句屏人数加载中：末尾箭头改 spinner**
  · 用户 2026-12-27：在加载中的情况下，把后面的箭头符号显示成 spinner。
  · `player-people`：`peopleText` 为空（人数未拉到）时显示旋转的 loading 图标；人数确认后（含 0 人「暂无人跟读」）恢复 `›`。
  **做完的标志**：加载中箭头是 spinner，确认人数后是原箭头；相关视图测试 / 小程序 build 通过。

- [x] **B465** **首页浏览态底部：未读通知入口（note + N 条未读）替换旧操作提示**
  · 用户 2026-12-28：通知入口放到首页浏览态「立即跟读」下面；有未读显示「N 条未读」，没有显示「0 条未读」；
    直接替换「滑动切句，点词听发音，长按看释义」。无未读 = note 图标 + 灰色小字；有未读 = 强调色 + 闪烁；点击进通知中心。
  · `player`：新 prop `unreadCount`；底部提示行改为 `mdi:note-text-outline` 图标 + `{{unreadCount}} 条未读`；
    0 条 `opacity-50`，>0 `text-accent animate-uv-blink`；`catchtap` 抛 `opennotifications` 事件，页面 `onOpenNotifications` → `openNotificationsPage()`。
  · 图标目录：40 个预算内腾掉未使用的 `mdi:share-variant`，新增 `mdi:note-text-outline` 并重生成 `icons.wxss` / `icon-names.ts`。
  · 首页 `onShow` / 身份变为已加入时调 `fetchNotificationUnreadCount`（仅已加入；序号防旧回包覆盖；失败保留旧值，不轮询）；
    通过 `unread-count` 传入 player。PRD §7.13 同步。
  **做完的标志**：首页浏览态底部显示 note + `N 条未读`；0 灰字、>0 强调色闪烁；点击进通知中心；从通知页返回后未读数刷新；
    typecheck / 测试 / 文档检查 / 小程序 build 通过。

- [x] **B466** **首页未读通知入口图标改用 `alert`**
  · 用户 2026-12-28：图标要用 alert。
  · player 未读入口从 `mdi:note-text-outline` 换成 `local:alert`（`.icons.json` 的 alert 图标）；图标子集仍 40 个，
    清掉刚缓存的 `mdi/note-text-outline`（`tools/iconfont/icons.json`）；重生成 `icons.wxss` / `icon-names.ts`；测试与 PRD 同步。
  **做完的标志**：入口用 `local:alert`；不再引用 `note-text-outline`；图标预算测试 / 小程序 build 通过。

- [x] **B467** **移除用户面板里的「通知」入口（通知只留首页底部入口）**
  · 用户 2026-12-28：把用户列表里面的通知去掉。
  · `user-sheet`：删 `MENU` 的 `notifications` 项、`notificationUnreadCount` 数据与未读数拉取（不再 `fetchNotificationUnreadCount` / `openNotificationsPage`）、菜单标签分支、`onTapItem` 分支与过期注释。
  · 图标子集：`mdi:bell-outline` 不再有 UI 使用 → 从发布子集移除（40 → 39 个），重生成 `icons.wxss` / `icon-names.ts`。
  · PRD §7.13 / 相关注释同步：通知中心入口只在首页浏览态底部（`alert` + `N 条未读`）；用户面板菜单不再有通知。
  **做完的标志**：用户面板菜单与代码里没有 `notifications` 入口 / 未读数请求 / 通知页跳转；首页底部入口与通知页仍可用；测试 / typecheck / 文档检查 / 小程序 build 通过。

- [x] **B468** **用户面板：能量环与积分位置互换**
  · 用户 2026-12-28：能量环放到用户头像右侧，分别展示百分比和一个比较小的能量环；积分放到能量环原来的位置（统计卡第一格），标题「积分」+ 数量 + 右侧积分星星（⭐）。
  · `user-sheet`：头部右侧改能量入口（`energyText` + 32rpx 小环 / 无限能量 ∞，点击进能量页）；三张卡第一张改积分（`label="积分"`、`pointsText`、⭐，点击进积分页）；`energyZero` 改作用于头部百分比，新增 `pointsZero` 控制积分卡 0 值透明度。
  · 同步 PRD §7.6a / §7.7、组件与积分页相关注释、守卫测试（`user-sheet-stats` / `user-sheet-energy` / `user-sheet-points` / `user-sheet-notifications`）。
  **做完的标志**：用户面板头部头像右侧显示百分比 + 小能量环（无限能量为 ∞），第一张卡是积分（标题 + 数量 + ⭐）；点击各自进入能量 / 积分页；测试 / typecheck / 文档检查 / 小程序 build 通过。

- [x] **B469** **小程序包体积优化：分包归位 + 构建压缩 + 重复依赖裁剪**
  · 用户 2026-12-28：「执行」包体积盘点方案。不改业务功能，主包与总量都要显著下降。
  · 构建：`charset=utf8`；发布构建统一压缩 WXSS；共享 vendor 按真实 import 裁剪（不再 `export *`）并加守卫；
    只 emit 可达的 `.ts` entry；拷贝静态资源排除 `*.test.mjs` / `*.md`（保留 THREE 许可证）。
  · 图标：`icons.wxss` 每条 data URI 只写一次（CSS 变量复用 `-webkit-mask-image` / `mask-image`），SVG 改 URL 编码，重生成并更新守卫。
  · 分包：flashies 专用 5 个音效移入 `subpackages/flashies` 并转 MP3；能量页 3 张 PNG 移入 `pages/me`；
    单归属分包组件/lib 移入对应分包；构建后的体积只按每个文件一次计入对应包。
  **做完的标志**：小程序构建 `[size]` 主包明显下降且所有单包 ≤ 2 MiB；对比旧基线（主包 1180.3 KiB / 总计 1934.3 KiB）
    有可核对的分项数字；typecheck / test / build / check:docs / plan:status 全绿；真机相关项（音频时序）单列说明。
  · **结果（2026-12-28）**：主包 **1180.3 → 794.8 KiB（0.776 MiB）**，总计 **1934.3 → 1658.1 KiB（1.619 MiB）**；
    最大分包 flashies 622.5 KiB。共享 vendor 66.8 → 16.9 KiB；图标 52.8 → 27.8 KiB（构建期再压缩）；
    flashies 5 个提示音 WAV 151.9 KiB → 分包内 MP3 31.2 KiB；能量 PNG 59.6 KiB 移入 pages/me；
    5 个单归属组件 + 11 个 lib 模块移入对应分包；`shared-vendor.test.ts` / 图标守卫测试同步。
    未做：删 `share-card-export` 里的 44 KiB 字体副本（prod 字体 URL 当前为空，直接删会让线上分享卡退回系统 serif，
    需要先配好 `MP_SHARE_FONT_URL_PROD` 再单独收）；首屏 flashies preloadRule 未改（会影响出分动效等待，另行评估）。
    ⚠️ 真机待验：flashies 场景音效（trophy/match/cookie-land/liquid-glass-flow/collapse）换成 64kbps MP3 后的
    起播时序与听感（组件 attached 时已预解码）。

- [x] **B470** **连战补签与整段修复（前后端 + 设计稿已确认）**
  · 补签入口：首页点录音时检测当前断档（1–3 天且今天未读）→ 微信原生 `wx.showModal`（标题「补签提醒」，内容「你有 N 天没有打卡，可用饼干补签保持连战记录」，按钮「取消 / 补签」）→ 补签页；100 饼干/天，支付后回首页；补签补回的天计入连战，今天仍要再读一句。
  · 修复：连战日历下方「快速修复」按整段遗漏聚合（200 饼干/天，固定单价不做日期梯度）；点日历漏读日选中整段；不存在单日修复。修复结算页展示当前 → 修复后连战、待修复日期与余额；支付后回日历，更新连战与历史最长。示例：8 天 + 补 12/18–19（2 天，400 饼干）→ 30 天；再补 11/25–27（共 5 天，1,000 饼干）→ 60 天。
  · 旧「连战记录页里的补签卡」移除，补签与修复拆成两个独立页面；连战日历显示连战日 / 修复日 / 漏读·可点，接口返回修复方案。
  **做完的标志**：共享纯函数与单测覆盖补签新价与整段修复方案；`/api/user/makeup` 结清新价并计入连战；新增整段修复接口与迁移；小程序录音前弹窗、补签页、日历快速修复、修复结算页打通；`pnpm check` 通过并提交 `plan B470`。

- [x] **B471** **修复可回溯窗口限制为 60 天**
  · 不能无止境修复历史：`repairPlansOf` 只回溯服务端今天起最近 60 天（`REPAIR_LOOKBACK_DAYS = 60`），服务端生成方案与校验都带 today；小程序快速修复区提示「仅可修复最近 60 天内的遗漏」。多邻国的即时断签修复窗口约 48 小时，但句拼修复是补历史遗漏段，48 小时会作废 30/60 天示例，故取 60 天为上限。
  **做完的标志**：共享纯函数单测覆盖窗口边界；服务端读写方案均按 today 过滤；prd §7.8 与前端提示同步；typecheck / test / build 通过并提交 `plan B471`。

- [x] **B472** **统一页面数据加载：页面居中一颗 spinner**
  · 用户 2026-12-29：「整体盘点一下所有二级页面的数据加载，统一为同样的加载方式：页面居中的一个 spinner。现在首页初次加载的时候会显示两个风格的 spinner，我觉得这个没必要吧。」
  · 所有二级页面的首屏数据加载（列表、详情、余额 / 流水 / 记录、编辑表单前的身份等待）统一显示页面正中的同一颗 spinner；移除文字占位、卡片占位与骨架屏。翻页 / 加载更多仍留在列表底部，不改成整页 spinner。
  · 首页首次加载的身份遮罩与句屏 loading 使用同一颗 spinner（同尺寸、同位置、无额外文案），不再出现两种风格。
  **做完的标志**：所有二级页面数据加载只显示页面居中的 spinner；首页初次加载视觉上只有一种 spinner；相关测试、typecheck 与小程序 build 通过。

- [x] **B473** **关注的人读了新句子：通知点击回首页并锁定该句**
  · 用户 2026-12-29：「如果我关注的好友新读了某个句子，点击通知后，它居然跳转到那个句子的详情页。这不合理，应该直接跳转到首页，并锁定到那个句子上。」
  · 通知目录给 `read` 改用新的通用目标类型 `home`（首页并锁定到关联句子）；端侧看到 `home` 走 `backToHome(articleId)` 重建首页并锁定，不再走句子详情页。历史通知按当前目录解析，无需迁数据。
  **做完的标志**：`read` 通知点击后落在首页且首屏就是那一句；`like` / `follow` / 其他 `article` 目标行为不变；shared / server / miniprogram 相关测试与 typecheck 通过。

- [x] **B474** **通知页未读态收口：去掉空页头，红点移到日期后**
  · 用户 2026-12-29：「为什么一直在顶部显示一个『没有未读通知』呢？没有未读，这个显示它干嘛呢。通知是这样的：如果未读，就用一个红点标示；已读的就没有那个红点，就好了。把这个红点放到那个日期的后边。」
  · 通知页没有未读时不显示页头（有未读时保留 `N 条未读` + `全部已读`）；列表行不再用浅底色区分未读，也不在头像上挂红点；未读红点统一放在相对时间后，已读不显示红点。
  **做完的标志**：0 条未读时通知页顶部没有任何未读提示；未读行仅在日期后有红点、已读行没有红点且无整行底色差异；小程序测试、typecheck 与 build 通过。

- [x] **B475** **放慢通知闪烁与呼吸动画**
  · 用户 2026-12-29：「有新的通知时，那个闪烁动画动得太快了，变慢一点，呼吸动画也变慢一点。」
  · 通知未读闪烁 `uv-blink` 从 0.9s 放慢到 2.4s；底部渐变光呼吸 `np-glow-breathe` 从 2.8s 放慢到 4.2s；待确认胶囊 AI 图标呼吸 `dock-ai-breathe` 从 1.6s 放慢到 2.4s。
  **做完的标志**：三处动画周期按新时长生效；小程序测试、typecheck 与 build 通过。

- [x] **B476** **小程序界面文案集中到 TS 语言包（中文单语言）**
  · 用户 2026-12-29：界面文案散落在各页面，参考语言包策略全部写入一个语言包文件集中管理；当前只支持中文；文案统一在 TS 侧管理，WXML 不直接写文案，以动态值插入。术语要单点定义 ——「积分」等词不要到处直接写，改一处（如统一成「经验」）全站生效。
  · 文案表：`apps/miniprogram/src/copy/zh-CN.ts`；页面 / 组件把各自切片放进**初始 data** 的 `copy`（`{{copy.xxx}}`），不整包注入、不进高频 setData、不复制进 wx:for 单项；带变量的句子在 TS 侧拼好。小程序端自有文案之外仍是例外：静态 JSON 页面标题、开发用 ui-kit、注释 / 日志、shared 的领域常量 / 计算文案（知识点标签、能量包到期文案、品牌定位等）、服务端返回的错误文案。
  **做完的标志**：小程序端自有用户可见中文文案（WXML 文本 / 属性 + `apps/miniprogram` 内 TS 侧提示 / 标签 / 弹窗）都来自 `zh-CN.ts`（shared 领域常量 / 服务端返回文案不在本次范围）；WXML 无硬编码中文文案；新增守卫测试拦住回散；构建、测试、`pnpm check` 通过并提交 `plan B476`。

- [x] **B477** **`dev:mp` 被包体守卫误拦：watch 的 sourcemap / 未压缩产物不应按发布包计入 2 MiB**
  · 用户 2026-12-29：运行 `npm run dev:mp` 报主包 2.990 MiB、分包 `subpackages/flashies` 3.186 MiB 超限。
  · 根因：`--watch` 为断点保留未压缩 JS 并输出 `.map`；体积守卫把 `.map` 一起按微信单包上限拦截。发布构建实际主包 842.5 KiB、`flashies` 623.3 KiB、总计 1.692 MiB。
  **做完的标志**：`pnpm dev:mp` 初始构建成功并保持 watch；体积统计排除调试 sourcemap，只有发布构建会因真实超限退出；生产构建与测试通过。

- [x] **B478** **用户录音播放钮：整块（图标 + 时长）可点；远程加载期显示 spinner**
  · 用户 2026-12-29：「点击可点击区域应该包含它的时长，点整块儿就可以播放」「用户的录音有时候需要一个加载期，加载期把图标变成 spinner，加载完成之后再变成黄色的闪烁图标」。
  · 现有 `user-voice` 已把图标与时长放在同一个 `catchtap` 区域里，本次补测试守住「时长在可点区域内」；远程取址 / 下载 / 解码期间（`state === 'loading'`）用全站同款 spinner 替换波形图标，只有 `playing` 才显示强调色闪烁的波形图标；失败回落可重试。
  **做完的标志**：加载态 WXML 用 spinner 且时长仍可见；加载完成才切播放态闪烁图标；整块（含时长）点击触发播放；组件单测 / 小程序 typecheck、test、build 与 `pnpm check` 通过，并提交 `plan B478`。

- [x] **B479** **二级页面首屏加载统一为整页 spinner（隐藏页面主体 + 清除页面级 toast 转圈）**
  · 用户 2026-12-29：「现在打开所有的二级页面，我认为页面加载期间的呈现方式还是不统一：有的地方是用一个 toast 的转圈儿，有的地方是用我们自己的整页 spinner。你再整体盘点一下，有哪些不统一的地方？我现在需要全部统一为：打开二级页面，在数据没加载完之前，整页显示整页的 spinner。」
  · 盘点：多数二级页已直接用 `page-loading`（句子详情 / 个人主页 / 榜单 / 最新参与 / 全站榜 / 最佳战绩 / 参与场次 / 生词本三页 / 连战 / 补签 / 修复 / 能量 / 流水 / 通知等）；收藏 / 标签 / 搜索走 `sentence-list` 的 `page-loading`；加入 / 修改资料的身份等待走 `boot-overlay`（内部也是 `page-loading`）。
  · 不统一：`cookies` / `points` / `energy/ledger` / `notifications` 的余额卡、流水标题或页头仍在 spinner 后面显示；`topplayer` 的三榜 tab 与口径文案在 spinner 后面显示；`leaderboard` 长按词块取明细用 `wx.showLoading` toast。
  · 操作型等待不在页面首屏加载范围：分享图生成（`share-best` / `share-quote-run`）、首页待确认战绩（`player-controller`）仍有标题 + 遮罩的 toast；词卡面板（`word-sheet`）用面板内 spinner。
  **做完的标志**：所有二级页面首屏数据未回来时页面主体只显示导航栏 + 居中 spinner（不再露出余额卡 / 榜单 tab / 流水标题等内容）；二级页面数据加载不再调用 `wx.showLoading`；`page-loading` 守卫测试覆盖直接、列表组件与身份遮罩三条路径；小程序测试 / typecheck / build 通过并提交 `plan B479`。

- [x] **B480** **用户面板「我的跟读」图标改为 `coolicons:chat-circle-quote-sharp`（统一 iconify 组件）**
  · 用户 2026-12-29：「用户面板中：『我的跟读』前面的图标换成 `coolicons:chat-circle-quote-sharp`，图标要采用统一的 iconify 的组件。」
  · `user-sheet` 菜单项 `participations` 的 icon 改为该 iconify 名；`menu-item` 继续用统一 `<ui-icon name="{{icon}}" />` 渲染；发布图标清单 `tools/iconfont/build.mjs` 用新图标替换不再使用的 `mdi:book-open-outline`，重新生成 `icons.wxss` / `lib/icon-names.ts` 与图标缓存。
  **做完的标志**：用户面板「我的跟读」左侧显示新图标；图标走 `ui-icon` / iconify 名而不是图片或手写字体类；图标预算与生成物守卫测试、小程序 typecheck / test / build 通过并提交 `plan B480`。

- [x] **B481** **用户面板「经验」统计卡右侧的 ⭐ emoji 改为用户提供的彩色星形 SVG**
  · 用户 2026-12-29：把用户面板经验统计右侧的 emoji 换成提供的 SVG；经验就是以前的积分。
  · 设计源加入根目录 `.icons.json`（`points-star`，128×128 viewBox、多色路径原样保留）；因三色 SVG 不能套单色 mask 的 `<ui-icon>`，按 cookie / fire 的既有做法落成本地资源 `/assets/points-star.svg` 并用 `<image>` 渲染，`user-sheet` 第一张统计卡不再用 ⭐ 字符。
  **做完的标志**：用户面板经验卡右侧显示用户提供的彩色星形（三色与 viewBox 原样保留）；图标源在 `.icons.json`、页面走本地 SVG 资源；相关测试、小程序 typecheck / build 通过并提交 `plan B481`。

- [x] **B482** **个人主页统计三卡与用户面板一致：复用 `stats-block`，展示经验 / 饼干 / 连战**
  · 用户 2026-12-29：「把用户个人主页里面的统计那三块和用户面板这三块的内容保持一致，包括它们的组件都是一样的。」
  · 端侧：个人主页概要区不再手写 `听读 / 经验 / 连战` 三块，改用共享 `stats-block`；标签、值格式（`compactNumber` / `streakDaysText` + 单位 / 0 值透明）、图标（`points-star.svg` / `cookie.svg` / `fire.svg`）全部与用户面板一致；删除只为主页旧三卡服务的 `compactParts`、`listenRead`、`dayUnit`。
  · 服务端：`UserProfileResponse` / OpenAPI 增加 `cookies: CookieView`，`GET /api/profile/:id` 读取 `readCookies(u.id)`；公开主页不再把饼干列为不展示字段，能量 / 账号状态 / openid 仍不公开；PRD §7.10 同步。
  **做完的标志**：个人主页三张统计卡复用 `stats-block`，内容 / 图标 / 格式与用户面板一致（经验、饼干、连战）；公开主页接口返回 cookies 且共享类型 / OpenAPI 对齐；相关页面 / 接口测试、typecheck、小程序 build 通过并提交 `plan B482`。

- [x] **B483** **单词统计：跨句累计每个单词的次数与平均分 + 用户面板入口 + 二级页**
  · 用户面板原「学习统计（敬请期待）」菜单改为「单词统计」入口，新增二级页 `/pages/me/word-stats/word-stats`：列出所有读过的单词、累计次数、平均分；按平均分从低到高（薄弱词优先），点词打开词典。
  · 后端只统计**已确认**的朗读：按原句词位对齐引擎逐词分，词形归一后聚合；漏读/多读不计入，纯标点/无字母 token 不算；新增派生表 `user_word_stats`（`(user_id, word)` 唯一），确认时增量更新，接口 `GET /api/user/word-stats` 返回全部词（不分页）。
  · 历史数据用 `pnpm db:word-stats`（默认只看，`--apply` 回填/覆盖为精确累计）补齐；积分 / 饼干 / 生词本 / 单句薄弱词口径都不变。
  **做完的标志**：用户面板出现「单词统计」入口并可进入二级页；接口返回 `{ totalWords, totalReads, items: [{ word, count, averageScore }] }`；历史已确认提交回填后单词次数与平均分正确；空态 / 加载 / 重试 / 下拉刷新齐全；相关单测、小程序构建与 `pnpm check` 通过；commit 带 `plan B483`。

- [x] **B484** **首页句子屏收藏与用户面板「我喜欢的金句」改用桃心图标**
  · 首页浏览句子时译文下方的收藏按钮：未收藏用空心桃心（`local:heart-outline`）、已收藏用实心桃心（`local:heart-fill`），不再用星形 `clarity:favorite-*`。
  · 用户面板「我喜欢的金句」前面的图标改为空心桃心；清理不再被引用的 `clarity:favorite-line` / `clarity:favorite-solid` 发布项并重新生成图标产物。
  **做完的标志**：句子屏收藏按钮按收藏状态切换空心 / 实心桃心、用户面板对应菜单为空心桃心；图标预算、单测、类型检查、小程序构建与文档检查通过；commit 带 `plan B484`。

- [x] **B485** **改版朗读积分与跟读上榜饼干口径（按词/音节计分，去掉难度与连战加成）**
  · 积分：每次确认的朗读积分 = `round(Σ 单词得分/10 × 音节数)`；按原句词位对齐引擎逐词分，漏读/未匹配不计、插入词忽略；音节数优先用引擎逐词 `sylls.length`，缺失时退回内容词表 `syllables.length`，再缺省 1；按整句合计后取整一次；去掉句子难度系数。背单词积分不变。
  · 跟读上榜奖励（饼干）：`round(本次句子得分 × 0.1) × (本次是最佳战绩 ? 1 : 0)`；新句首次确认或重读严格超过前高才算最佳战绩（追平不发）；去掉难度系数、连战加成与单次封顶 20；只有确认过的提交才发。
  · 连战奖励不实现（另行设计）；打卡提醒里「饼干奖励系数越高」的文案同步改为不带奖励承诺的说法。
  **做完的标志**：shared 纯函数 + 服务端结算 / 快照 / OpenAPI / 类型与测试同步；积分与饼干单测覆盖公式、音节 fallback、最佳战绩门槛、0 分与脏数据；typecheck / 单测 / 文档检查 / 小程序构建通过；commit 带 `plan B485`。

- [x] **B486** **生词复习去掉小考周期 / 时长限制，首页改为单一「复习生词」入口**
  · 生词本首页：去掉小考两态、24h 倒计时与随机抽查；中间显示当前到期数（`dueCount`）+ 一个「复习生词」按钮，点击直接进入复习。
  · 复习：去掉 24h 小考冷却，但保留 SM-2 到期筛选；取已到期的未掌握生词（按 `dueAt` 最早优先，一次最多 20 个）；SM-2 照常更新，复习完按答对词数 × 2 结算积分（不发饼干）。
  · 去掉 `due` / `extra` 模式和 `vocab_exams` 写入；历史表保留不动；同步 PRD §7.12、shared 类型 / 常量、OpenAPI、接口、文案与测试。
  **做完的标志**：首页只有一个「复习生词」按钮（数字 = 当前到期数 `dueCount`）；服务端保留 SM-2 到期筛选但不再有 24h 冷却 / `nextExamAt` / `mode=due|extra`；没有到期词时给出空态与返回；相关单测、类型检查、文档检查、小程序构建通过；commit 带 `plan B486`。

- [x] **B487** **用户面板「生词复习」右侧始终显示到期待复习数（0 也显示）**
  · 菜单右侧数字取 `fetchVocabSummary().dueCount`（SM-2 当前到期未掌握词数）；显示为纯数字，0 也显示 `0`，不再显示「今天 N」或隐藏空值。
  **做完的标志**：用户面板「生词复习」右侧在有到期数时显示 N、为 0 时显示 0；相关单测 / 类型检查通过；commit 带 `plan B487`。

- [x] **B488** **确认链路原子化与幂等恢复（P0）**
  · 把确认的数据库副作用收进同一事务或等价的可恢复状态机：写 `confirmed_at`、结算积分/饼干快照、领饼干、合并薄弱词、`syncParticipation`、`applyConfirmation`、`recordConfirmationStats`、`user_word_stats`、等级刷新。对象存储删文件等外部操作放事务提交后做；失败只记录并等待补偿，不能反过来留下半确认状态。
  · 不再只用“本次是否第一次写 `confirmed_at`”决定是否清待确认指针和写派生统计；按当前真实的 `pendingSubmissionId` / 确认状态补跑，保证同一提交重试恰好生效一次。对同一用户+句子的确认加行锁或等价的串行保护；并发确认不同提交不能互相覆盖薄弱词、统计或待确认指针。
  · 同步 `prd.md` 的确认顺序、OpenAPI 与代码注释；故障注入测试覆盖每一步失败后重试、重复确认、同一提交并发确认、同句不同提交并发确认，断言不重复发积分/饼干、不丢统计、不遗留 pending。
  **做完的标志**：任一步失败后，用户重试（或后台恢复）能得到完整且仅一次的结果，不再出现“已确认但永久待确认”；相关单测/并发测试、文档检查通过；commit 带 `plan B488`。

- [x] **B489** **`sweep` 补结算后补领饼干（P0）**
  · 用 `cookie_ledger` 的 conquer 流水同时识别“未结算”和“已结算但没领”的已确认提交；每一条在同一个用户锁事务里复用 `settleIn` + `claimCookiesIn`，任一步失败整条回滚、下一轮重试；命中一条不阻塞批次其它行。
  · 增加测试覆盖“确认在结算后、领取前中断”：`sweep` 补偿后余额与流水到账；重复运行不多发；领取失败下一次可继续恢复。结果与 cron 响应明确区分补结算条数与补领条数。
  **做完的标志**：中断路径能被 `sweep` 完整补齐，幂等测试通过；相关文档与注释同步；commit 带 `plan B489`。

- [x] **B490** **生词复习改为服务端签发场次并限制重复计分（P1）**
  · 服务端取卡时创建 `vocab_review_sessions` + `vocab_session_cards`（最多 20 个已到期未掌握词），返回服务端生成的 `sessionId`；答题必须命中本人、未结算、未过期（24h）场次的卡，且该词在作答瞬间仍到期、卡片未答过。同一 `attemptId` 重试只回放；不同场次并发答同一词只有先拿到生词行锁的一次成功。
  · 结算按 `vocab_session_cards` 里已作答的卡片计分，不聚合任意 `vocabReviews.sessionId`；结算后置 `settled_at` 封场。跨用户/伪造 session、预先发多场、重复答题、结算后再答都不能多拿分。
  · 客户端改用响应里的 `sessionId`；OpenAPI、共享类型、PRD、迁移与回归测试同步（含真实 MySQL 攻击用例）。
  **做完的标志**：直接 POST 单词与自造 `sessionId` 无法获得积分，正常复习流程与前 20 个到期词口径不变；迁移/并发/刷分回归测试、相关类型检查与文档检查通过；commit 带 `plan B490`。

- [x] **B491** **统一参与统计口径：未确认的成绩不算挑战（P1）**
  · 用户 2026-12-29 定：未确认的成绩不算挑战，也不算已攻克。`conqueredCount`、`challengedCount`、`challengedRounds` 及所有展示为“挑战过几句 / 挑战次数 / 参与次数”的计数字段（包括 `participations.attempts`）统一只统计已确认的提交/参与（`confirmed_at IS NOT NULL` / `confirmedParticipation`）；`challengedRounds` 仍按“重录每次都算一回”计数，但同样只算已确认的。待确认卡片只保留待确认状态，不增加挑战统计。
  · 覆盖 `/api/users` 的聚合 SQL、`/api/profile/:id`、`/api/user/me` 以及个人主页 / 用户面板 / 参与列表等消费端；不再保留含未确认的对外挑战数字。同步 PRD 中“attempts 含未确认”“挑战回合”等旧描述、OpenAPI、`@jushuo/shared` 类型与代码注释，删除“完全一致”等与事实不符的说明。
  · 补跨接口口径测试：同一用户只有未确认成绩时三个接口的挑战/参与计数都不增加；确认后才增加；同一句多次确认按“句子去重 / 回合计次”各自正确。并检查 `pnpm db:participations --apply` 重建与 `sweep` 补偿仍能得到同一口径。
  **做完的标志**：未确认提交不会增加任何对外挑战/参与计数（含 `attempts`、`conqueredCount`、`challengedCount`、`challengedRounds`），确认后一次且按去重/计次规则增加；接口、PRD、类型与测试一致；commit 带 `plan B491`。

- [x] **B492** **英语缩写按语法展开为多个词，并修正单词统计与加生词（P1）**
  · **先纠正模型**：`it's` 是两个词 `it` + `is`，`I'm` 是 `I` + `am`，不是一个词，也不能把撇号删掉后归到 `its` / `im`。当前 `plainWordsOf` 只是按空白切音频单元，`wordStatKeyOf` 直接拿这个单元归一化，词数、均分与生词本从根上算错。
  · 新增共享的英语缩写展开层（纯函数，输出“原发音单元 → 语法词列表”的映射，并保留原 token 下标）：`'m` → `am`、`'re` → `are`、`'ve` → `have`、`'ll` → `will`、`'s` 按上下文 `is` / `has`、`'d` 按上下文 `would` / `had`、`n't` → `not`，并处理 `can't` → `can` + `not`、`won't` → `will` + `not`、`shan't` → `shall` + `not`、`let's` → `let` + `us`。`its` 是独立词，不展开；`O'Brien`、引号、连字符等非缩写撇号不能误拆。统一弯 / 直撇号。
  · **音频与评分单元不动**：`plainWordsOf` 的 token 数、音频切片、时间戳、点词播放、引擎逐词对齐仍按原 token，否则会把一个发音切成不存在的两个词并让时间戳/评分下标错位。语法词展开层给统计、单词数和生词添加使用；只有单元级词分时，由同一个原 token 展开出的语法词共享该单元的词分/出现次数（文档写清）。`wordCountOf` 作为评分参考词数仍按原发音单元，新增的面向用户的语法词计数走展开层。
  · 改用语法词结果回填 `user_word_stats`（默认 dry-run，使用 `pnpm db:word-stats --apply`，不清库）。统计页的“加生词”从展开后的语法词发起（如 `it's` 统计到 `it` / `is`，点 `is` 查的是 `is`），不再把含撇号的原文归并成 `its` / `im` 或把错误词形传给词典。
  · 更新 `prd.md`、`shared` 类型、OpenAPI、页面展示和测试；覆盖 `it's` / `it is` 同样贡献 `it` + `is`、`I'm` → `i` + `am`、`we're`、`they've`、`don't`、`won't`、`'s`/`'d` 上下文、`its` 不展开、弯撇号、`O'Brien` 不误拆、重复提交/回填幂等；确认音频下标、时间戳与点词不回归。
  **做完的标志**：`it's` 与 `it is` 都按 `it` + `is` 统计，`I'm` 按 `I` + `am` 统计，`its` 不并入；音频与逐词评分下标保持不变；统计回填、加生词、类型与文档一致；相关测试通过；commit 带 `plan B492`。

- [x] **B493** **连战 `recordRead` 改为并发安全**
  · `recordRead` 在同一事务里锁定用户行（或使用带旧值条件的原子更新并重试），保证多个确认/补偿同时写入时不会基于旧 `lastReadDate` 互相覆盖；保持同一天只计一次、补签与异常日期保护不变。
  · 增加并发测试：同一天重复读、不同日期交错、与 `makeUpStreak` / `repair` 并发；测试允许用独立测试用户和可控事务交错，不清理共享库。
  **做完的标志**：并发确认后连战天数、`lastReadDate`、`streakBest` 不丢更新；相关测试与文档通过；commit 带 `plan B493`。

- [x] **B494** **朗读积分的音节数改为内容侧唯一权威数据**
  · 保持 `round(Σ 单词得分/10 × 音节数)` 公式不变；把每个词的发音音节数固化在内容数据中，word 级积分与“无逐词分”的整句兜底都读同一份数据，不再优先信任引擎 `sylls.length`、退回拼写分拍的 `syllables.length`、再缺省成 1。
  · 内容编辑/生成/回填流程补齐该字段；历史积分快照不追溯，除非另行拍板。增加测试证明同一句在不同评分引擎或缺少引擎音节明细时得到相同积分；旧数据缺失时采用可审计的确定性兜底并标出数据缺口。
  **做完的标志**：积分不再依赖具体引擎是否返回音节数组或拼写分拍；公式、内容字段、回填/生成和测试全部对齐；commit 带 `plan B494`。

- [x] **B495** **文章曝光/阅读与事件统计改为原子写入**
  · `recordArticleViews` 改为原子增量 upsert，不用“无锁读出旧行 → JS 算绝对值 → 写回”；先把同批重复的 articleId 合并，不能因重复项把 `impressions` 重置为 1 或丢掉 `readCount/bestScore`。首次读完通知以真正发生的首次读为准，与统计在同一事务。
  · `recordArticleEvents` 的事件插入、`articleViews` 聚合与 `articles.playCount` 更新放进同一事务（或可重放的补偿方案），部分失败不能只写一半。
  · 补并发、同批重复、失败回滚测试；更新注释与接口文档。
  **做完的标志**：并发/重复上报后曝光、阅读、播放与停留统计无丢失，首次读完只由真实的 0→1 触发；测试通过；commit 带 `plan B495`。

- [x] **B496** **公开词典接口加输入约束、限流与负缓存**
  · 校验词形长度（与词典字段上限一致）和字符集，超限返回 400；对匿名/按 IP 请求做速率限制与合理的成本预算，避免随机词刷爆有道调用。
  · 对“词典确认没有这个词”做短 TTL 的负缓存；上游超时/限流/网络错误不能写成永久未命中。补伪造超长词、随机词连打、并发未命中、上游失败恢复测试及运维文档。
  **做完的标志**：公开匿名请求不能无限触发外部词典调用，超长/非法输入被拒，临时上游错误可恢复；相关测试与文档通过；commit 带 `plan B496`。

- [x] **B497** **所有支付商品统一核对实付金额**
  · 主动查单与支付推送两条路径都从平台回包取实付 `order_fee` 交给 `deliverOrder`；能量、无限能量包、饼干一律要求实付金额等于订单金额，缺失或不等时拒绝发货、告警并保留待人工核对，不能因为不是饼干订单就跳过对账。
  · 补 mock 查单/推送测试：各商品金额相等、少付、多付、缺少金额字段、重复回调都验证不会错发货或重复发货；同步支付设计与代码注释。
  **做完的标志**：非饼干订单不再存在金额对账缺口，缺金额不会静默发货；测试与文档通过；commit 带 `plan B497`。

- [x] **B498** **清理死接口 / 死调用，并修正接口守卫与路由归属**
  · 删除无人调用的 `GET /api/auth/session` 路由、其服务/测试夹具和契约测试中的错误豁免；商店下单继续用请求体 `code` 刷新 `session_key`。删除 `GET /api/articles/latest`、客户端 `fetchLatestCards`、`LatestCardsResponse` 及其无实际消费者的夹具/注释。
  · `/api/users`、管理端手工运维接口（如 `/api/admin/articles/{id}/envelope`）、cron、支付回调分别按真实理由登记，不删除有明确运维用途的接口；把 `/api/user/article-events` 从公开的 `playlistRoutes` 移到 `userPlaylistRoutes`（或独立的已鉴权路由），不再依赖全局中间件兜底。
  · 加强 `api-contract-guard`：一个未调用的客户端导出函数不能靠函数体内的路径字符串让接口误判“有人用”；内部复用 helper 单独显式豁免。相关 OpenAPI、docs、测试同步。
  **做完的标志**：死接口/死调用无残留，运维专用接口理由准确，article-events 的注册位置与鉴权命名空间一致；契约测试能抓住“路由仅被未调用函数引用”的情况；commit 带 `plan B498`。

- [x] **B499** **清理遗留前端 helper、无消费类型与错误注释**
  · 删除 `pages/me/lib/vocab-view.ts` 旧的复习小考文案/helper 及其测试和对应文案项；删除无消费者的 `MyStats` / `isMember`、`QuotaExhaustedError`、`SubmitResponse.isConquered`（连同 `submission-view` 与 OpenAPI 字段）。
  · 修正 `ad-energy.ts` 的“+10%”注释（实现、页面、PRD 均为 +20%，应直接引用共享常量避免再次漂移）；清理相关旧口径注释和测试夹具。历史 `plan.md` 记录不改。
  **做完的标志**：上述遗留符号在业务源码与 OpenAPI 中没有残留引用，注释与实现/PRD 一致；类型检查、测试、小程序构建通过；commit 带 `plan B499`。

- [x] **B500** **删除零引用旧表与字段（带备份/迁移）**
  · 删除 `subscriptions`（及 `users.memberUntil`、相关旧会员类型）、`users.unionid`、`reviews`；`vocab_exams` 已随 B486 停止使用，先导出/归档有价值的历史数据或明确记录无需保留，再删除。同步 `schema.ts`、迁移、测试与文档。
  · 生成正式 schema 迁移，不做清库/整表 DELETE；删除前记录行数与保留决定，迁移后确认无类型/服务/路由引用。
  **做完的标志**：旧表/列归档或确认可弃后已通过迁移移除，业务代码与 schema 无残留；相关检查通过；commit 带 `plan B500`。

- [x] **B501** **治理只写不读字段：删除重复状态，保留项必须有读出口**
  · 逐项处置盘点出的只写字段：`participations.wordStats` / `errorStats` / `lastRankCount` / `audioKey` / `status`，`submissions.pointsMeta` / `energyState` / `audioBytes`，`cookie_ledger.participationId`，`vocab_reviews.wasDue` / `reward`。与 B488 后的确认状态机统一：待确认以 `pendingSubmissionId` 为准、已确认以 `bestSubmissionId` / `confirmed_at` 为准，不再维护无人读取的 `participations.status`。
  · 默认删除无消费者的重复/派生字段；确有审计价值的字段必须列出保留理由、读取/导出入口和测试，并停止继续制造无人读的副本。同步迁移、写入路径、类型、OpenAPI 与注释。
  **做完的标志**：除显式保留清单外，生产代码不存在只写不读字段；保留项有可执行的读取验证；相关迁移与测试通过；commit 带 `plan B501`。

- [x] **B502** **删除休眠的奖励系统（P2）**
  · 用户 2026-12-29 定：删除。移除 `settle` 对 `evaluateRewards` 的调用与相关导入、`services/rewards.ts`、规则种子/启动初始化、`reward_rules` / `reward_grants` 表与迁移、共享常量/类型/文档/测试中的残留引用。
  · 迁移前记录 `reward_rules` / `reward_grants` 行数，确有历史账务需要时先归档；不做清库或整表覆盖。删除后确认没有仍引用奖励规则的脚本、后台入口或调度任务。
  **做完的标志**：结算链路不再存在奖励规则求值与无消费者的奖励发放；旧表、服务、种子、类型和文档无残留；相关迁移、测试和文档检查通过；commit 带 `plan B502`。

- [x] **B503** **存量数据一致性审计与幂等修复工具**
  · 新增只读优先的审计命令（默认 dry-run、按用户/精确 id 修复，禁止清库或整表覆盖）：找出并报告已确认但未入账饼干、已确认却仍有待确认指针/状态、`user_word_stats` 缺失或旧词形、`users.cookies` 与流水不一致、错误/重复的单词统计等问题。
  · 对有问题的数据复用 `claimCookies` / 回填/重建等幂等业务入口做定向修复，先本地用专用测试用户验证，再输出 dev/prod 的只读报告与人工执行 runbook；不在脚本内默认写生产库。测试覆盖每一项检测与修复重复执行不改变结果。
  **做完的标志**：可以在不动无关数据的前提下发现并修复本次盘点涉及的历史不一致；dry-run 报告、定向修复、测试与运维说明齐全；commit 带 `plan B503`。

- [x] **B504** **前端只读取数并发合并与统计请求等待**
  · `lib/stats.ts` 的统计 in-flight 从 id 集合改为共享 Promise：并发请求必须等待在飞结果并返回真实成败，不再因“都在飞”直接返回成功；同一 tick 的多批 id 合并成一次批量统计请求，保留三块统计各自独立失败、失败不写 0 的口径。
  · `fetchArticleContent` 与 `refreshMe` 增加 in-flight 合并，不引入跨请求 TTL；`refreshMe` 的三态与显式刷新行为不变。
  **做完的标志**：并发统计、跨批合并、失败等待有单测；内容与 `/me` 并发只发一次请求；typecheck / 全量 test 通过；commit 带 `plan B504`。

- [x] **B505** **单句加载拆分、次要数据超时与首页/句子详情去重**
  · 单句加载把详情/音频/封面与参与/统计按依赖并行发起；次要数据最多等 1.2s，超时只保持未就绪且原请求继续写入 store，不再拖成整句失败；预取行为与注释口径一致。
  · 首页首次展示刚拉过统计时，`refreshSecondary` 在非 force 路径复用本次结果，不重复请求；`force`（确认/回到页面）仍重新拉取。收藏成功只刷新收藏总数，不重拉参与统计。
  · 句子详情页不拉不使用的关注者点名、不复用后再次 `ensureStats`，播放统计与统计/详情并行；保持三态与未知/0 区分。
  **做完的标志**：单句并发与 1.2s 超时、首页去重、句子详情页请求缩减均有测试或守门；既有首页/句子页行为不回归；typecheck / 全量 test 通过；commit 带 `plan B505`。

- [x] **B506** **Mac 微信小程序虚拟支付错误明确说明平台与支付环境限制**
  · 微信小程序虚拟支付支持 Android / iOS / 鸿蒙 / Windows，Mac 微信客户端不在官方支持列表；dev 沙箱也不支持 iOS。Mac 端购买能量包或饼干时弹窗提示用户在自己的手机微信打开句拼并自行下单，不创建无效订单；其他不支持组合也在请求前拦截。
  **做完的标志**：Mac 端两个购买入口均显示手机端下单提示且不发起订单；未知平台和 iOS 沙箱组合被拒绝；受支持平台原流程不变；测试通过。

- [x] **B506** **收藏页、用户面板与饼干页加载编排**
  · 收藏页卡片不展示个人战绩，不再对整页收藏 id 逐条预取参与记录；保留列表刷新与取消收藏的本地更新语义。
  · 用户面板把 `/me` 与收藏数、生词摘要、单词统计并行发起，先显示 store 快照；任一附属请求失败仍不影响面板。
  · 饼干页余额流水与商品配置并行请求，商品失败仍不影响余额/流水；不引入跨动作价格缓存。
  **做完的标志**：收藏页零参与预取；用户面板并发行数减少；饼干页两路并发且失败隔离；相关测试与全量检查通过；commit 带 `plan B506`。

- [x] **B507** **能量/饼干动作后的权威余额复用与并发防覆盖**
  · store 增加由服务端响应更新能量/饼干的局部入口；能量页加载、看广告、兑换、补发、购买后复用响应或页面拉到的权威余额，去掉重复 `/me` 读取；饼干充值成功后的全局余额也由页面已拉到的权威值回写。
  · 能量页/饼干页加载增加请求序号或有效期校验，只允许最新一次加载写页面，避免旧响应覆盖新余额；服务端仍保留最终校验。
  **做完的标志**：动作成功后不再多发只为余额的 `/me`；能量/饼干并发旧响应不会覆盖新值；相关测试通过；commit 带 `plan B507`。

- [x] **B508** **本地 item-cache 内存镜像与合并落盘**
  · `lib/item-cache.ts` 的 meta/stats/participation 缓存改为模块级内存镜像，读取不再每次同步解析整张 storage map，写入按批/延时落盘；保持 TTL、条数上限、按账号隔离和清空入口语义。
  · 退出或页面隐藏前的落盘入口保持可靠；失败不影响内存使用与页面加载。
  **做完的标志**：缓存读写不再逐次全量读写 storage；TTL/淘汰/清空/账号隔离测试通过；全量检查通过；commit 带 `plan B508`。

- [x] **B509** **修复云托管构建缺少内容流水线源码导致的 TS2307**
  · `apps/server/scripts/backfill-word-syllables.ts` 会被服务端 `tsc --noEmit` 检查，并引用 `tools/pipeline/src/lib/word-info.ts`；云托管 Docker 构建阶段只复制了 workspace manifest，没有复制这份源码，导致 dev/prod 构建失败。
  · 在 Docker 构建阶段补齐该纯函数源码（不把工具链带入运行镜像），并用构建上下文测试防止本地能找到、容器里找不到的回归。
  **做完的标志**：Docker 构建阶段的 `pnpm --filter @jushuo/server build` 通过；本地 typecheck / test 与文档检查通过；commit 带 `plan B509`。

- [x] **B510** **让服务端镜像构建只检查运行时代码，彻底解除对内容流水线源码的依赖**
  · B509 逐文件复制 `word-info.ts` 后仍会被其中动态导入的 `tools/env.mjs` 卡住；镜像构建本不该检查不随镜像发布的运维脚本。
  · 增加服务端 `tsconfig.build.json`：只包含 `src/**/*.ts`、排除测试与 `scripts/**`；`apps/server` 的 `build` 用它做类型检查后再 esbuild；全仓 `pnpm typecheck` 继续检查全部脚本。Dockerfile 移除为构建临时复制的 `tools/pipeline` 文件。
  **做完的标志**：`pnpm --filter @jushuo/server build` 不再依赖 `tools/pipeline`；Docker 构建所需上下文仅包含 workspace 服务端/共享包；构建阶段守门测试与全仓检查通过；commit 带 `plan B510`。

- [x] **B511** **收窄云托管上传包的本地忽略目录**
  · 首次部署在客户端体积闸门被拦下：仓库根的 `.tools/` 1.2GB、`.venv-align/` 0.9GB、`.agents/` 等本机目录没有写进 `.dockerignore`，CLI 会把整个仓库根打包上传（`.deploy-stage` 仍是云端构建目录，不能排除）。
  · 补 `.dockerignore` 的目录及 `dir/**` 规则；运行镜像不需要的 `content/`、`skills/`、`reports/`、`tools/pipeline/data/` 一并排除；保留 `.deploy-stage` 与 Dockerfile 所需文件。
  **做完的标志**：上传包体积闸门通过（<80MB，尽量 <40MB）；Docker 构建上下文仍包含 Dockerfile 所需文件；守门测试与 `pnpm deploy:prod` 通过；commit 带 `plan B511`。

- [x] **B512** **修复首次空库启动时商品目录初始化早于建表**
  · `initDatabase()` 在迁移前调用 `ensureDefaultGoods()`：全新 prod 首启时表还不存在，商品目录初始化静默失败，健康检查 `goodsCount=0`、购买页无商品。
  · 把 `ensureDefaultGoods()` 放到迁移/种子之后、最终健康统计之前；无 `AUTO_MIGRATE` 的本地库仍在早退路径执行商品目录初始化。补启动顺序守门测试。
  **做完的标志**：首次空库启动后商品目录自动补齐、`/health` 的 `goodsCount` / `prices` 正确；本地与云端启动顺序测试通过；commit 带 `plan B512`。

- [x] **B513** **体验版改连新 Prod，开发版连 Dev，模拟器连 local**
  · 用户 2026-12-29 定：体验版（trial）与正式版（release）都使用新的 prod 环境；开发版（develop，真机调试/预览）使用 dev；模拟器（devtools）使用 local。
  · 抽出纯函数分流规则并补测试，更新 config 注释、AGENTS、部署文档中的旧口径和旧 prod 环境 ID/域名。
  **做完的标志**：platform/envVersion 组合测试覆盖模拟器、开发版、体验版、正式版；全仓 typecheck/test/docs 通过；commit 带 `plan B513`。

- [x] **B514** **运行环境切换时自动清理本地缓存**
  · 体验版此前连 dev 留下的 token、`me_state_v3`、`me.day` / `streak.syncDay`、item-cache 统计/参与、未确认录音、`next-batch`、词典/封面/订阅/广告待补等 key 都没有环境前缀；正式版切到新 prod 后会读到旧缓存。
  · 在 `app.onLaunch` 用运行环境标记检测 `local/dev/prod` 切换：首次发现环境变化时清空全部本地 storage 与内存缓存（保留环境标记），同一环境内不再重复清；旧版本没有标记的用户首次升级也会清一次。
  **做完的标志**：环境切换检测测试覆盖首次运行/同环境不重复/跨环境清空；旧 token 和用户状态、参与缓存、未确认录音、next-batch 等不会跨环境生效；全仓检查通过；commit 带 `plan B514`。

- [x] **B515** **jupin skill 的生产资料根目录移回当前工作区，添句不再触发工作区外写授权**
  · 用户 2026-12-29：每次添加句子都要确认环境授权；怀疑草稿目录放到全局目录（`~/.jupin` / `~/.agents`）导致；可放到 workspace 根目录。
  · `common.sh` 的 `JUPIN_DATA_DIR` 默认改为当前工作区根（`git rev-parse --show-toplevel`，回退 cwd）下的 `.jupin/`，仍支持外部显式覆盖；`build.sh` / CLI 默认 draft 走同一个数据根；Qwen / Fish TTS 缓存也改到 `JUPIN_DIR/cache/`（原先固定写 `~/.agents/skills/jupin/tools/pipeline/data/cache/`）。
  · 安装器不再创建 `~/.jupin`；SKILL.md / README 的路径说明同步；已安装 skill 重新构建安装，旧 Qwen 缓存复制到新数据根。
  **做完的标志**：已安装 skill 的 `preview.sh` 从当前工作区运行时只写 `<workspace>/.jupin/preview.html`，不弹工作区外授权；默认 `build.sh` 能找到同一 draft；源码 / 文档 / 构建产物里没有运行时写 `~/.jupin` 或全局 skill 目录缓存的路径；skill 构建与 `pnpm check` 通过。

- [x] **B516** **jupin skill 单条金句 50 词硬上限：超限优先摘录，其次改写**
  · 用户 2026-12-29：按 50 词硬上限做浓缩，优先摘录，其次改写；先按 50 词，不做 60 词，担心单词多了前端出毛病。
  · PRD §8.4 写入规则；shared 加 `MAX_ARTICLE_WORDS = 50`；`gradeArticles` 对 >50 词英文先让 LLM 压缩（先逐字连续摘录，无合格摘录才改写），候选表标「摘录 / 改写」，最终正文 ≤50 词代码硬校验；`pendingProblems` / build 再守一道。
  **做完的标志**：>50 词英文原文进 prepare 后候选 ≤50 词并带摘录/改写标记；≤50 词只纠错；超过 50 词的候选 build 被拦；单测与 `pnpm check` 通过；`node skills/jupin/build.mjs --install` 更新已安装 skill。

- [x] **B517** **jupin 难度判定加硬特征约束（方案 A）：代码算区间，模型区间内选择并校验证据**
  · 用户 2026-12-30：句拼 skill 在句子难度判断上容易幻觉、不够精准，需要加硬逻辑；选 A（硬特征给出允许区间，模型只在区间内判断）。
  · 修复已装 skill 缺 ECDICT：构建/安装把 `.cache/ecdict.json` 打进 skill；新增 `difficulty-guard.ts` 用 ECDICT 词频/Oxford/tag + CMU 发音 + 句法长度算硬特征与允许区间；`gradeArticles` 把硬特征写进 prompt，只接受区间内标签并要求 `difficultyBasis` 引用原文可校验词，越界/证据不实复核一次否则报错；PRD §7.5 同步。
  **做完的标志**：英文输入带硬区间且标签不越界；越界/假引用被重判或报错；ECDICT 随 skill 安装可用；单测与类型检查通过；skill 重新构建安装并实测一条。

- [x] **B517** **积分与饼干统一融入句子难度系数**
  · 用户 2026-12-30 定：难度系数 A1=0.55 / A2=0.6 / B1=0.75 / B2=0.8 / C1=0.95 / C2=1，难度缺失或无法识别按 A1=0.55。
  · 朗读积分 = `round(Σ 单词得分/10 × 音节数 × 难度系数)`；饼干基础 = `round(本次句子得分 × 0.1 × 难度系数)`，仍只在新句首次或严格破前高时发放。历史已入账积分/饼干不追溯。
  **做完的标志**：共享难度系数表与纯函数、结算取数、BFF/共享单测、PRD/注释同步；全仓 typecheck / test / docs 通过；commit 带 `plan B517`。

- [x] **B518** **单词复习干扰项改为正确词的近形错拼**
  · 用户 2026-12-30 定：复习选项不再从词库挑无关真词（如 difficulty 旁的 factor）；除正确词外，其他选项由正确词替换 1–2 个字母得到，保留首字母（单字母词除外），仍随机打乱。
  · 避开本人词库 / 词典缓存中已有的真实单词；生成不足时才回退旧候选池；更新 PRD 与近形规则单测。
  **做完的标志**：长词如 difficulty 的干扰项均与正确词同长度、首字母相同、仅差 1–2 个字母且不取自旧词库；测试与文档检查通过；commit 带 `plan B518`。

- [x] **B519** **用户面板底部小字：生产环境 / 体验版显示「句拼 + 版本号」**
  · 用户 2026-12-30 定：生产环境和体验版直接显示「句拼」并显示线上版本号；本地与开发版保留「构建 + 构建时间戳」用于排查旧包。
  · 版本号取 `wx.getAccountInfoSync().miniProgram.version`（正式版 / 体验版由平台返回），品牌名取 `BRAND.name`；环境判断复用现有 `ENV` / `ENV_VERSION`。
  **做完的标志**：生产环境（正式版 / 体验版）显示 `句拼 <版本号>`，local/dev 显示 `构建 <BUILD_TIME>`；版本号缺失时退回构建标记；纯函数单测、PRD 与注释同步；typecheck / test / build / docs 通过；commit 带 `plan B519`。

- [x] **B520** **未加入用户首页底部入口稳定显示；未读入口改为操作提示**
  · 用户 2026-12-30 反馈：未加入时首页浏览态底部「跟读金句，挑战上榜」与通知入口有时显示、有时不显示；未加入时底部「0 条未读」应替换为提示文字「滑动切换金句，点击单词发音，长按词典」。
  · 根因：冷启动身份仍是 pending 时句子先加载，逐句参与状态没有结论（`participationReady=false`）让整个底部隐藏；身份变成「未加入」后没有重新计算当前句。未加入（session ready 且无 userInfo）应从账号状态直接判定「这一句未参与」，并在身份解析完成时刷新当前句。
  · 组件接收账号是否已加入：已加入用户保留未读通知入口（含 `0 条未读`）；未加入用户显示操作提示，不显示通知入口。
  **做完的标志**：未加入用户无论身份解析与句子加载的先后，底部「跟读金句，挑战上榜」和操作提示都稳定显示；已加入用户仍显示未读通知入口；相关单测、PRD 与注释同步，typecheck / test / build 通过；commit 带 `plan B520`。

- [x] **B521** **浏览屏词块字号范围改为 32–80rpx**
  · 用户 2026-12-30 定：句子屏字号自适应范围由 40–64rpx 调整为 32–80rpx。
  · 同步字号预算里依赖最大字号的常量：词块顶部留白按 80×0.8=64rpx、译文缩进按 round(80×0.15)=12rpx 估算；注释、PRD 与测试同步。
  **做完的标志**：短句最大 80rpx、极端长文案最小 32rpx；顶部留白 / 译文预算按新上限计算；单测 / typecheck / build / docs 通过；commit 带 `plan B521`。

- [x] **B522** **未加入时导航栏「加入」改为圆形 glass 图标按钮**
  · 用户 2026-12-30 定：顶部条左侧的「加入」按钮改为宽高一致的全圆 glass 图标按钮，中间图标用给定 SVG（`material-symbols:login`）；「重新连接」仍保留文字按钮。
  · 发布图标名单新增 `material-symbols:login` 并重新生成图标产物；`nav-bar` 注册 `ui-button`，用 `variant="glass"` + `onlyIcon` + `roundness="full"` + `size="sm"`，加载时保持转圈。
  **做完的标志**：未加入用户的「加入」入口是 64×64rpx 圆形 glass 图标按钮，图标与给定 SVG 一致，加载态转圈；图标预算、单测、typecheck、build 与 docs 通过；commit 带 `plan B522`。

- [x] **B523** **浏览屏词块字号：超过 5 个单词时上限 64rpx**
  · 用户 2026-12-30 定：超过 5 个单词的句子词块字号不能超过 64rpx；5 个单词及以内仍允许 32–80rpx。
  · 词数复用 shared `wordCountOf`（不另写切词规则），`articleFontRpx` 按词数选择字号上限；注释、PRD 与单测同步。
  **做完的标志**：超过 5 个单词的句子最大 64rpx，5 个及以内最大 80rpx，最小仍 32rpx；单测、typecheck、build 与 docs 通过；commit 带 `plan B523`。

- [x] **B524** **未加入用户不请求「我是否收藏」接口**
  · 用户 2026-12-30 报：未加入用户打开首页仍请求 `/api/user/favorited?articleId=...` 并 403；该接口要身份，未加入时本应跳过。
  · `/api/user/me` 是启动时判断「是否已加入」的权威检查，403 `NOT_REGISTERED` 属于正常分支，保留；只把 `fetchFavorited` 收在 `me.hasJoined()` 之后，身份确认已加入时再补拉当前句收藏态，并在身份切换时清掉上一位的收藏缓存。
  **做完的标志**：未加入用户不再请求 `/api/user/favorited`（含预取/刷新/身份解析完成各路径）；已加入用户仍能正确显示收藏态；单测、typecheck、build 与 docs 通过；commit 带 `plan B524`。

- [x] **B525** **未加入用户点收藏走统一身份拦截弹窗**
  · 用户 2026-12-30 定：未加入用户点收藏时采用与提交检测相同的 `ensureAuthed()` 拦截：弹「请加入后继续」，确认跳加入页，取消停在当前界面且不改变收藏态。
  · `toggleFav` 必须在乐观更新与 `setFavorite` 之前过门禁；`unknown`（问不到）提示重试；已加入用户直接放行。
  **做完的标志**：未加入点收藏（含双击收藏）弹统一加入弹窗、不会发收藏请求或改变心形；已加入用户收藏 / 取消收藏行为不变；单测、typecheck、build 与 docs 通过；commit 带 `plan B525`。

- [x] **B526** **修复 auth ↔ route 循环依赖导致顶栏「加入」跳转崩溃**
  · 用户 2026-12-30 报：点顶栏「加入」报 `(0, f.goPublic) is not a function`。
  · 根因：`auth.ts` 从 `route.ts` 引 `goPublic`，而 `route.ts` 又从 `auth.ts` 引 `ensureAuthed`；小程序 CJS 打包在 route 先加载时，auth 拿到的是被替换前的旧空导出对象。
  · 拆出无 auth 依赖的 `lib/app-routes.ts`（ROUTES / JOIN_URL / HOME_URL / currentRoute / goPublic）；`route.ts` 与 `auth.ts` 都从它取，`route.ts` 原样 re-export 保持所有调用方不变。
  **做完的标志**：auth / route 之间无直接或间接循环；构建产物中 `goPublic` 可正常调用，顶栏「加入」可跳加入页；增加循环依赖守卫测试；typecheck / test / build / docs 通过；commit 带 `plan B526`。

- [x] **B527** **生产提交检测失败定位：补齐 DASHSCOPE_API_KEY 并在健康检查暴露**
  · 用户 2026-12-30 报生产环境提交检测口语失败：提交链路先走 Qwen ASR 内容门槛，缺 `DASHSCOPE_API_KEY` 时 `judgeReadingContent` 返回 unknown → 服务端 500「提交失败，请重试」→ 端侧只显示通用失败 toast。
  · 生产云环境 env 里确实缺该键（dev 云端有；本地 `.env.prod` / `.env.dev` 也缺）；已在本地两份 env 补上并从本地 `.env.local` 复制同 key（不提交）。`/health` 增加 `contentAsr.configured`，部署脚本在没配时告警。
  · 云端生产环境配置与重新部署见 C22（agent 不执行部署）。
  **做完的标志**：定位与诊断代码落地；`/health` 可直接看出内容门槛是否就绪，部署脚本缺 key 时告警；本地 `.env.prod` 已补齐；typecheck / test / docs 通过；commit 带 `plan B527`。

- [x] **B528** **prod 审核账号密码登录（test_wp / jula）**
  · 用户 2026-12-30 定：为微信审核提供 `test_wp` / `test_wp_123456`、昵称 `jula` 的账号；仅在服务端配置 `REVIEW_LOGIN_USER/PASSWORD/NICKNAME` 时提供 `/api/auth/review-login`。
  · 账号映射固定合成 openid 的普通 users 行；加入页在 prod 显示审核登录入口，独立登录页成功后回首页或订单中心；token 与普通鉴权复用，限流 + timingSafeEqual。
  **做完的标志**：配置后可用测试账号登录并进入已加入态；未配置时接口 404；入口只在 prod 显示；单测 / typecheck / build / docs 通过；commit 带 `plan B528`。

- [x] **B529** **新增订单中心页 `/pages/me/orders/orders`（微信审核要求）**
  · 用户 2026-12-30 定：按微信《关于小程序订单中心页设置的公告》补订单中心；主 path 无参数、无中文，直达不自动跳首页，未加入/未登录时页内引导登录后停留/返回订单中心。
  · 服务端新增 `GET /api/user/orders` 读当前用户 payments（全部状态、游标分页）；端侧新增订单列表页，按 code 映射商品标题、展示金额 / 状态 / 时间 / 订单号；生产后台登记 path `/pages/me/orders/orders`。
  **做完的标志**：订单中心可直达且覆盖全部支付订单，空态/加载/重试齐全；未加入用户页内引导审核登录或加入；接口契约与测试通过；commit 带 `plan B529`。

- [x] **B530** **清理词内 dash：skill 生产规范 + 前端兜底拆分 + 校正 prod 错句**
  · 用户 2026-12-30：`gracefully—and` / `gracefully-and` 被当成一个词，前端点词播放、长按查词典都按整块查；要求拆词不把标点算进单词、前端兜底拆两词，并校正 prod 全部此类句子。
  · pipeline 定稿前 `normalizeInlineDashes`：em/en dash 变空格；ASCII hyphen 仅 ECDICT/CMU 认识的合法复合词保留，否则变空格；`plainWordsOf` 不改。前端 shared 加 `splitWordBlocks`，sentence 展示层拆子块共用原 token index（点词/长按用子词，原声段不乱播），player 取 `e.detail.text`；share-card 同步拆块。prod 仅 `c9664905ee1212e9` 有 2 个错 token；重建新 id `4a29e82344fac46c`（新音频/时间戳/原封面），验证后移除旧句。
  **做完的标志**：单测全过；skill 重新构建安装；prod 新句 active、旧句已下架/删除、prod 所有 active 句无词内 dash token。

- [x] **B531** **首页转发缩略图 / 金句分享卡底部文案与字号对齐**
  （用户 2026-12-30：转发缩略图左下角改为「英文金句，跟读上榜 →」；分享卡底部两行分别为
  `句拼 JUPIN` 26px、`英文金句，跟读上榜` 20px，两行间距 12px）
  · **转发缩略图**：`lib/share-thumb.ts` 左下文案改走 `BRAND.shareTagline + ' →'`，不再用旧「金句听读，挑战上榜 →」。
  · **金句分享卡**：`BRAND.shareCardFooter` 收为两行（`句拼 JUPIN` / `英文金句，跟读上榜`），
    `drawQuoteCard` 按 26px / 20px 绘制、两行文本框间距 12px，底部整体与右侧小程序码纵向居中；去掉原三行文案。
  **做完的标志**：缩略图与分享卡文案 / 字号 / 间距符合；相关单测、PRD 与注释同步；
  `pnpm typecheck / test / build / check:docs` 通过；commit 带 `plan B531`。

- [x] **B532** **首页分类面板：点分类直接在首页刷新该分类推荐流**
  （用户 2026-12-30：分类点击不再跳二级页；关闭面板后重新刷新浏览列表，只推荐该分类内容，
  排序规则与不加筛选时一致，只是限定范围）
  · `pages/index/index.ts` 的 `onPickCategory` 关面板、同步分类标题并调用控制器 `setCategory(tag)`；
    不再 `navigateTo(pages/tag)`、不再走 EventChannel 选句回传。
  · `player-controller.ts` 切换分类清空队列、换新 seed 并按 `tag` 重新拉 `/api/playlist`；
    全页翻页 / 预取继续带同一个 `tag`。
  **做完的标志**：点分类不跳页、首页仅出现该分类句子、标题同步；排序与未筛选一致；
  相关单测 / 类型检查 / build / 文档检查通过；commit 带 `plan B532`。

- [x] **B533** **空分类不显示空页：自动回退全部推荐并 toast 提示**
  （用户 2026-12-30：例如选「扎心」但该分类没有句子，直接回到所有句子页面，
  toast「扎心这个类别没有句子」）
  · `player-controller.ts` 首屏按 `tag` 拉到 0 条 ⇒ toast `<分类名>这个类别没有句子`，
    立即 `setCategory('')` 清掉分类、同步标题回「句拼」并重新拉全部推荐；
    全部推荐本身为空时仍走原「句库里还没有句子」错误态。
  · 首屏请求加序号守卫，切分类 / 回退 / 重试只认最后一次回包。
  **做完的标志**：空分类选择后自动回「全部」推荐、标题与分类高亮复位、toast 文案正确；
  单测 / 类型检查 / build / 文档检查通过；commit 带 `plan B533`。

- [x] **B534** **我的跟读列表改成听读排行榜同款横向 swiper 参与卡**
  （用户 2026-12-30：复刻听读排行榜的组件和排版结构，做成横向滑动）
  · `pages/me/participations/participations.wxml` 改为整屏固定高度 + 顶部当前序号 / 左右箭头 +
    横向 `swiper` + `leaderboard-card` 参与卡 + 底部最佳战绩状态 / 重读按钮；
    不再用原来的纵向列表和 `score-card`。
  · `participations.ts` 用 `leaderboardCardOf` / `leaderboardSentenceOf` / `myStandingOf`
    把参与记录映射成排行榜同形卡片；复用 word-score-sheet / word-speak-toast 的点词与点赞交互；
    当前句由 `backToHome` 回首页锁定，状态行进最佳战绩页。
  **做完的标志**：我的跟读页与排行榜同款横向滑动卡片、组件复用和跳转交互正常；
  typecheck / test / build / check:docs 通过；commit 带 `plan B534`。

- [x] **B535** **我的跟读页加载态统一：首屏加载不露出「还没有参与过」空态**
  （用户 2026-12-30：列表加载会闪一下「我还没参与过的」信息，所有数据加载参照其他二级页统一）
  · `participations.wxml` 改为 `page-loading wx:if="{{loading && rows.length === 0}}"` + 主体
    `block wx:else`，与通知 / 饼干等二级页同一结构；词级明细加载仍用同一颗整页 spinner。
  **做完的标志**：首屏加载只显示导航栏 + spinner，不出现空态闪烁；相关守卫 / 单测 / build 通过；
  commit 带 `plan B535`。

- [x] **B536** **精简内容生产：去掉逐词释义，建议压成一段，标签与难度改走 System One**
  · 用户 2026-12-30：逐词中文释义没有必要，直接去掉；所有朗读 / 语法 / 词汇建议浓缩为一段，用 `1. 2. 3.` 罗列，最多 5 条，有就写、没有就空，只写有效知识点；分类判断与句子难度判断用火山 System One，不再让聊天大模型判断；分类支持多选，一个句子可以有多个分类。
  · 读法 / 意群拆分保留在 `words[]`（`stress` / `pauseAfter` / `after`）；知识点生成从 3 次聊天调用降为 1 次（`reading` + `tips`），删除审校调用；`tips` 存单段字符串，前端沿用 `adviceText` 渲染；旧 `study v2` / 旧数组只读兼容。
  · `prepare` 不再生成逐词释义、难度、标签；System One 用代码算出的难度允许区间做 `choice`，每个共鸣标签做一个 4 档贴合度 `score` 判断，多选最多 3 个，无标签则拒收。
  · admin 批量候选 / 详情标签编辑同步支持多选（最多 3 个），重归类脚本也改走 System One。
  **做完的标志**：新候选 / 新草稿 / admin 批量新增均输出单段建议且无逐词释义；难度 / 标签来自 System One 且标签可多选；相关单测、typecheck、docs 检查通过；skill 重新构建安装；commit 带 `plan B536`。

- [x] **B537** **排行榜参与卡句子区字号动态计算，去掉卡片内滚动条**
  （用户 2026-12-30 截图：中间词块超出后被滚动容器截断并出现滚动条）
  · `leaderboard-card.wxml` 去掉句子区 `scroll-view`，改普通容器 + `fontRpx / lineHeight` 绑定；
    `leaderboard-card.ts` 在 ready / parts / dims 变化 / resize 后实测 `#lb-sentence` 宽高，
    调用纯函数 `fitSentenceFontRpx` 取能完整放下整句的最大字号（20–56rpx，行高 1.35 倍）。
  **做完的标志**：短句字号可放大、长句自动缩小且完整显示，所有使用该卡片的页面/弹层均无滚动条；
  typecheck / test / build 通过；commit 带 `plan B537`。

- [x] **B538** **我的跟读列表改成分页加载：每页 20 条，滑动接近末尾自动续页**
  （用户 2026-12-30：一次性加载全部肯定不行，读了几百句要滑动逐步加载）
  · `GET /api/user/participations` 增加 `limit`（默认 20、上限 50）+ `offset` 查询参数，
    SQL 加 `limit/offset` 与稳定次序（lastAt desc, id desc），响应增加分页前 `total`。
  · 小程序 `fetchParticipations({ limit, offset })`；我的跟读页首屏拉 20 张，滑动到已加载末尾
    3 张以内 / 右箭头到边界时调用 `loadMore` 追加下一页（防重入、按 articleId 去重、失败 toast 保留已加载）。
  **做完的标志**：首屏与每次续页只请求 20 条，几百句时无需一次拉全；接口契约与 OpenAPI / shared 对齐；
  typecheck / test / build / check:docs 通过；commit 带 `plan B538`。

- [x] **B539** **我的跟读横向 swiper 加滑动窗口裁剪，避免几百张卡片堆积**
  （用户 2026-12-30：已经陆续划到 200 条时前面的历史数据要清理，否则会卡死）
  · 新增 `lib/participation-window.ts`：窗口超过 80 张时围绕当前卡裁到 60 张（当前卡前保留 20 张），
    返回新的局部下标与头尾裁剪数量；`windowOffset` 记录窗口第一张在全部记录中的绝对 offset。
  · 我的跟读页前向加载后裁剪头部、滑回窗口头部且前面还有历史时 `loadPrev` 按 offset 补回上一页并裁尾部；
    顶部序号改用绝对 `position`，左右箭头按绝对首尾判断。
  **做完的标志**：继续滑动到几百条时内存中卡片数不超过 80（稳定在 60 左右），可向前补回历史；
  单测 / typecheck / build 通过；commit 带 `plan B539`。

- [x] **B540** **首页推荐置顶：全局 / 某天置顶，未刷到的用户默认流第一句是置顶句**
  （用户 2026-12-30：支持全局最高权重与某一天权重；把 `60748a1fa8a9fcc1` 设为全局最高）
  · 新增 `services/playlist-pins.ts`：`PLAYLIST_PINS.global` 当前配置 `60748a1fa8a9fcc1`，
    `daily` 按北京时间 `YYYY-MM-DD` 配置某天置顶（当天优先于全局）；`activePinIdsOf` 输出生效的置顶顺序。
  · `playlist.ts`：置顶 id 强制进入召回候选池；`orderPlaylist` 在无 `tag` 的默认流中，把
    未刷到过（`article_views` 无行）且未参与的置顶句按配置顺序移到队首；刷到 / 参与后不再置顶。
  **做完的标志**：未刷到的匿名 / 已加入用户默认流首句为 `60748a1fa8a9fcc1`；已刷到或已参与不强制置顶；
  分类范围不插队；支持按日期配置当天置顶；单测 / typecheck / docs 通过；commit 带 `plan B540`。

- [x] **B541** **推荐置顶改为统一推荐权重加成（并入主排序权重，不另做置顶规则）**
  （用户 2026-12-30：多出一种新规则，应该统一升高它的权重值）
  · 删除 `playlist-pins.ts` 的置顶移位逻辑，改 `playlist-weights.ts`：
    `PLAYLIST_WEIGHT_BOOSTS.global['60748a1fa8a9fcc1'] = 1_000_000`，`daily` 支持按北京时间日期配权重加成；
  · `playlist.ts` 候选统一字段 `weight = 参与人数 + 有效加成`（未刷到 / 未参与才吃加成），
    `orderPlaylist` 的主排序直接用 `weight`，不再在排序后单独把某句挪到队首；
  · 仅在默认无范围推荐流读取加成；加成句仍补进召回候选池。
  **做完的标志**：`60748a1fa8a9fcc1` 在未刷到用户默认流仍排第一，但走统一权重排序；
  已刷到 / 参与 / 分类范围下不加成；单测 / typecheck / docs 通过；commit 带 `plan B541`。

- [x] **B542** **权重加成句下发即记曝光，避免每次打开都还是同一句**
  （用户 2026-12-30：刷完之后本质上已经回收，为什么每次打开还是那一句）
  · 服务端 `buildPlaylist` 第一页（offset=0、登录用户）把实际下发且带有效加成的候选立即
    `recordArticleViews` 记曝光；下次请求 `seen=1`，加成归零（失败不阻塞推荐）。
  · 客户端 `trackSeen` 停留 700ms 记本地 seen 后立刻 `flushViews`，不再等攒满 8 条或页面隐藏。
  **做完的标志**：带权重加成句首屏下发后下一次打开不再置顶；首屏停留 700ms 即上报；
  单测 / typecheck / build 通过；commit 带 `plan B542`。

- [x] **B543** **曝光上报去掉 700ms 停留计时：打开即记已刷到并立即上报**
  （用户 2026-12-30：不要 700 毫秒停留；打开一个句子要么参与要么划开，划开 / 参与那一刻就该回收）
  · `player-controller.ts` 的 `trackSeen` 改为同步 `markArticleSeen` + `pendingViews.push` + `flushViews()`
    并删掉 `viewTimer` 与 700ms 延时；首屏一显示就上报，参与 / 划走时已回收。
  **做完的标志**：首页首句显示时即记本地 seen 并上报；无停留计时 / 攒批条件；
  单测 / typecheck / build 通过；commit 带 `plan B543`。

- [x] **B545** **整体曝光回收：未参与候选里上一轮刷到过的排到未刷到过之后**
  （用户 2026-12-30：整体句子回收对下一次没生效；新上线高权重新句每次打开都还是它）
  · `orderPlaylist` 的未参与组排序改为：`seen`（0 未刷到 / 1 已刷到）→ 统一主权重（参与人数 + 加成）→
    个人适配度 → seed；已参与组的老句强化不变；
  · 未曝光池用完后已刷到的句子按原权重正常排序，不额外降权。
  **做完的标志**：看过的新句下一次打开让位给未刷到的句子；没刷到过的池用完恢复正常排序；
  加成句同样遵守；单测 / typecheck / docs 通过；commit 带 `plan B545`。

- [x] **B546** **打卡订阅消息 PROD 不弹：修失败吞掉 + 调用前就记今天已问**
  （用户 2026-12-30：一次性订阅消息在正式环境 PROD 无法弹出）
  · 已核实模板 ID 在生产 AppID 下有效（打卡提醒）；
  · `lib/checkin-subscribe.ts` 改为只在 `success`（成功弹出并完成选择）后 `markCheckinSubscribeAsked`；
    `fail` / 异常不再静默：打日志、不记今天已问、允许下一次确认重试；保留 in-flight 防连点；
  · `pages/index/index.ts` 的 confirm 分支把 `requestCheckinSubscribe()` 放到点击同步栈最前
    （先于 cancelWordSpeak），满足微信「仅点击行为同步调用」限制。
  **做完的标志**：模板有效前提下 PROD 点击确认能弹订阅授权；接口失败可重试并留下日志；
  typecheck / test / build 通过；commit 带 `plan B546`。

- [x] **B547** **金句详情去掉词汇表，学习建议标题改「知识点」**
  （用户 2026-12-30：新生成的句子又把词汇表显示出来了；去掉词汇表；二级标题改知识点）
  · 根因：新句 `tips` 是字符串、`isStudyV2=false`，模板 `!isStudyV2 && words.length` 又露出旧词汇表；
  · 删除详情页词汇表整块（模板折叠条 / words / wordsExpanded / onToggleWords / stressSummary /
    SentenceWordView / stressLabelOf）；新老句子都不再显示；
  · `sentenceIndex.studyAdvice` 文案改为「知识点」，清理不再使用的 vocabulary / stress 摘要素文案。
  **做完的标志**：金句详情无词汇表入口与内容；新句知识点标题显示「知识点」；旧句兼容内容仍在；
  单测 / typecheck / build / check:docs 通过；commit 带 `plan B547`。

- [x] **B548** **微信同声传译插件从 0.3.5 升级到 0.3.10**
  （用户 2026-12-30：开发版提示 WechatSI 有新版本，要求确认并更新）
  · `apps/miniprogram/src/app.json` 的 `plugins.WechatSI.version` 改为官方最新 `0.3.10`
    （2026-08-20 发布，修复网络耗时过久问题；provider 不变 `wx069ba97219f66d99`）。
  **做完的标志**：app.json 与构建产物均为 0.3.10；typecheck / test / build 通过；
  commit 带 `plan B548`。

- [x] **B548** **tips 编号建议逐条换行**
  · 用户 2026-12-30：生成句子 `tips` 时，`1.`、`2.` 这些编号建议之间增加换行符。
  · `normalizeStudyTips` 保留并输出每条一行：`1. ...\n2. ...`；仍合并每条内部的多余空白，条数 / 长度校验不变；前端已有 `whitespace-pre-wrap` 直接按行展示；提示词同步要求每条单独一行。
  **做完的标志**：新生成 tips 的条目间是 `\n`；单测覆盖单行输入与多行输入都归一为逐行；skill 重新构建安装；typecheck / 相关测试通过；commit 带 `plan B548`。

- [x] **B549** **公开句页与句库目录支持微信搜一搜收录（原句 / 译文 / 英文跟读等关键词）**
  （用户 2026-12-31：目标是能在微信中搜索英文原句和译文内容本身；优化「英文跟读 / 影子跟读 / 英文口语」等英文学习者关键词。）
  · 公开句页 `/pages/sentence/index?articleId=`：可见的「英文原句 / 中文译文」标签、练习提示（含英文跟读 / 影子跟读 / 英文口语）、「去跟读这一句」回首页锁句；动态导航标题与分享标题含原句和译文；
  · 同一路由不带 `articleId` 时成为分页公开句库目录（每页 50 句、按上线倒序、`<navigator>` 直达句页与上一页 / 下一页）；移除微信已下线的 `sitemap.json` / `sitemapLocation`；
  · 不伪造索引、不做隐藏关键词；「影子跟读」只作为练习方法描述，不新增模式。PRD §7.11c 与顶部句页口径同步。
  **做完的标志**：公开句页标题包含「英文跟读」+ 原句 + 译文；句库目录可从公开页直达且每条可打开对应句页；去跟读能回首页锁定该句；相关单测、typecheck、build、check 通过并提交 `plan B549`。

- [x] **B550** **收藏 / 点赞鉴权补齐：取消收藏动作门禁 + 点赞态读取只在已加入时请求**
  （用户 2026-12-31：执行盘点发现的缺口）
  · `pages/me/collection/collection.ts` 的 `onRemove` 先 `ensureAuthed()`，未加入 / 未知不写、
    不改列表，未知提示重试；
  · 排行榜、我的跟读、分享回流的 `fetchMyParticipationLikes` 读取改为 `me.hasJoined()` 才发，
    未加入 / 访客只展示公开 likeCount；主动点赞仍走 `ensureAuthed()`；
  · PRD 收藏与金句榜口径同步；相关静态守卫测试补齐。
  **做完的标志**：未加入 / 访客不产生无谓鉴权点赞读取；收藏取消动作有统一拦截；
  单测 / typecheck / build / check:docs 通过；commit 带 `plan B550`。

- [x] **B551** **未加入用户录音后提测被拦截，加入返回后保留录音与已录态**
  （用户 2026-12-31：未注册用户录音后点提测弹出加入提示，加入完成从加入页返回后录音被抹掉、界面回浏览态）
  · 加入页 `onSaved` 在上一页是首页时改用 `navigateBack` 返回原首页，保留首页控制器现场与
    `participate-cache` 中未提交录音；上一页不是首页或返回失败才 `reLaunch` 回首页；
  · 首页 `onShow` 照常刷新参与数据，不重置已录态；用户可直接再点 ✓ 继续提测；真正离开 / 冷启动仍按原规则清未提交录音；
  · PRD 加入成功返回与已录态口径同步，相关单测补齐。
  **做完的标志**：未加入用户录完 → 提测被拦 → 完成加入返回，首页仍为已录态且本地录音缓存存在、可继续提测；
  非首页来源仍回首页；单测 / typecheck / build / check:docs 通过；commit 带 `plan B551`。

- [x] **B552** **声纹授权协议：独立二级页 + 加入页同意 + 首次录音前门禁**
  （2026-12-31 微信提审未通过：需独立《声纹授权协议》，明确收集 / 使用 / 存储的目的、方式、用途，并在采集声音信息前取得同意。）
  · 新增公开二级页 `/pages/legal/voice`（《声纹授权协议》）：写清收集范围、评分用途、录音上传与存储、第三方、权利与撤回方式；协议版本号与本地同意记录共用一份；
  · 加入页的勾选从空的服务条款改为「我已阅读并同意《声纹授权协议》」，标题可点开全文；注册成功写当前版本同意；修改资料页不显示；
  · 所有录音入口（首次 / 重录 / 重读）在请求麦克风权限和开始录音前检查当前版本同意；没有记录（含老用户 / 审核账号 / 协议升级）先弹独立授权半屏（勾选默认不选中，不同意可继续浏览，不请求麦克风、不录音）；同意后继续原流程，不自动跳过；
  · 不把声纹授权混进其他条款，不做默认勾选；同时同步 PRD 加入口径与 §7.16。
  **做完的标志**：加入页显示并可打开《声纹授权协议》；无当前版本同意时点录音先弹授权、未同意不请求麦克风且不进入录音态、同意后能继续；老账号也会被要求同意；文档、相关测试、typecheck、build、check:docs 通过并提交 `plan B552`。

- [x] **B553** **协议改为《录音采集协议》并更新运营者为成都如晤科技有限公司**
  （用户 2026-12-31：产品不采集声纹，协议应是录音采集协议；运营者为成都如晤科技有限公司。）
  · 加入页、首次录音授权半屏、协议页三处用户可见名称统一为《录音采集协议》；
  · 协议正文明确只采集朗读录音，不采集、不提取声纹，也不进行声纹识别或身份认证；运营者改为成都如晤科技有限公司；
  · 因协议内容与主体变更，同意记录版本从 `2026-12-31` 升到 `2026-12-31.2`（展示日期仍为 2026-12-31）；旧同意全部重新询问。
  **做完的标志**：三处名称 / 协议正文 / 运营者 / 版本同步；相关测试、typecheck、build、check:docs 通过并提交 `plan B553`。

- [x] **B554** **最佳战绩页「展示我的录音」开关（默认开启）+ 服务端公开可见性拦截**
  （用户 2026-12-31：最佳战绩页加是否展示录音的选项，默认开启、可关闭；协议补充用户可开放或隐藏录音。）
  · `users.showRecording` 默认 `true`；`MeResponse` 带出，新增鉴权接口 `POST /api/user/recording-visibility`，成功后更新全局态；最佳战绩页增加「展示我的录音」开关（失败回滚）；
  · 关闭后：公开参与详情即使带 `audio=true` 也不下发音频，`/api/participation/{id}/audio` 不返回音频，带语音小程序码退化为普通码；榜单 / 分享回流卡片隐藏录音按钮；带语音分享选项隐藏；本人仍可回听；重新开启恢复。
  · 《录音采集协议》补充「可以开放或隐藏自己的录音」及真实效果，同意版本升至 `2026-12-31.3`；PRD §7.17 与隐私口径同步。
  **做完的标志**：开关默认开、切换落库并可撤销；关闭后任何公开入口都拿不到音频、页面无播放按钮、分享无带语音选项；本人可听；协议与测试同步；typecheck / build / check:docs 通过并提交 `plan B554`。

- [x] **B555** **录音展示开关改为单条参与记录 + 仅作用于榜单 + 原生 switch**
  （用户 2026-12-31：去掉说明废话；标签「允许别人收听这条录音」用开关组件、默认开；只控制单条、不全局；带语音分享回流不受影响；关闭后榜单点击提示「用户未开放这条语音」。）
  · 开关从 `users.showRecording` 迁到 `participations.showRecording`（默认 true，重算不覆盖）；`MeResponse` 去掉全局字段；新接口 `POST /api/user/participation/{articleId}/recording-visibility`；
  · 最佳战绩页用原生 `<switch>`，去掉 hint；读写该参与记录自己的开关；移除首页全局开关与 `best-share` 的 allowVoice 限制；
  · 榜单卡片保留录音按钮但覆盖点击层，关闭时抛 `recordinghidden` → 页面 toast「用户未开放这条语音」；`/api/participation/{id}/audio` 返回空；`GET /api/participation/{id}?audio=true`、带语音码与分享回流不受影响；
  · 《录音采集协议》改为「每条被采纳录音可在最佳战绩页选择是否允许别人在榜单收听」；版本升至 `2026-12-31.4`；同步 PRD §7.17 与相关隐私口径。
  **做完的标志**：A 句关闭不影响 B 句 / 账号其它录音；榜单点击出现指定提示；分享带语音卡片仍可听；协议与测试同步；typecheck / build / check:docs 通过并提交 `plan B555`。

- [x] **B556** **去掉录音前的录音采集授权半屏，只保留加入页勾选 + 系统麦克风权限**
  （用户 2026-12-31：一直说的是只保留加入页勾选和系统麦克风权限。）
  · 删除录音前授权半屏、首页授权状态与续跑逻辑、播放控制器里的本地同意版本门禁；所有录音入口只走系统麦克风授权；
  · 加入页继续要求勾选《录音采集协议》，协议独立页与本地版本记录保留；`components/voice-consent` 与相关文案 / 测试移除；
  · 同步 PRD §7.16：不再有首次录音前门禁，不因协议版本在录音前弹窗。
  **做完的标志**：点录音不再出现录音采集授权半屏；加入页仍可勾选并打开协议、注册记录同意；系统麦克风权限照常；文档与测试同步；typecheck / test / build / check:docs 通过并提交 `plan B556`。

- [x] **B557** **微信搜一搜内容接入：金句公开页数据推送与发布同步**
  （用户 2027-01-01：目标是在微信搜索里搜到金句；当前内容接入后台页面收录量为 0。）
  · 按官方 `search.submitPages` 协议构造 `pages`（path=`pages/sentence/index`、query=`articleId=...`、`data_list` 含标题/摘要/正文/发布时间，支持 `wxsearch_testcpdata` 与 `wxsearch_cpdata`）；
  · 新增管理端同步接口与 `pnpm wx:search:push` 工具：默认只报告，`--apply` 才推送；`--mode test` 用于审核数据，`--mode live` 推送正式数据；返回明确错误（如 108003=未获内容接入资格/未审核通过）；
  · 新增 `WX_SEARCH_PUSH_MODE=off|test|live`（默认 off），开启后管理台发布/更新已上线金句会自动增量推送，下架/删除推送删除信号；失败只记日志，不影响内容写入；
  · 同步 PRD §7.11c、运维文档与测试。**外部前置**：内容接入资格、类目/DAU/上架时间要求、300 条测试数据与后台审核只能由运营者在微信后台完成，代码不能绕过。
  **做完的标志**：dry-run 能生成完整推送载荷；test/live 调用与错误提示有测试；管理端可批量同步且发布可自动推送；测试、typecheck、build、check:docs 通过并提交 `plan B557`。

- [x] **B557** **浏览态点词发音改为直接走词典音源，不再用句子原生时间锚点**
  （用户 2026-12-31：浏览页点词直接调词典的语音拉取接口；句子点击后直接调句子原生时间锚点总是定位不准。）
  · 首页浏览态短按单词固定走 `playWordPronunciation`（静态词典音频 → 有道直连 → 微信 TTS），删掉 `onWordPlay` 里按 `words[].startMs / endMs` 切标准音的分支与 120ms 尾缓冲；
  · `wordplay` 事件不再携带 `startMs / endMs`；player / 控制器 / `PlayItemInfo` 的 `wordStartMs / wordEndMs` 透传一并移除（`articles.words` 里的时间戳数据仍保留）；
  · 同步 PRD §7.2 与 `words[].startMs / endMs` 说明；守卫测试改为断言点词不读锚点、只走词典链路。
  **做完的标志**：浏览态点词只走词典音源且提示条 / 原声让路 / 同词防连点不回归；相关测试、typecheck、build、check:docs 通过并提交 `plan B557`。

- [x] **B558** **看广告补能量：具体失败原因、状态恢复、低版本隐藏、服务端待补发 + 到账通知**（prd §7.7 / §7.13）
  · 端侧：按微信错误码 / 网络 / 超时分别展示具体原因（说明位 + toast），不再统一「加载失败」；展示中 `onError` / 无 `onClose`（90 秒看门狗）恢复按钮；基础库不支持时隐藏整个「看广告」区块；失败按阶段 + 错误码上报服务端。
  · 服务端：最小间隔内受理为待补（`pending`），cron 自动补发并用原 requestId 幂等；到账后发站内系统通知 `energy`（通知中心无头像 / 昵称，点击去能量页）；失败事件按分类落库并提供 `/api/admin/ad-events/summary`。
  · 本地待补在回前台 / 回到能量页继续投递；服务端待补由 cron 负责，不依赖用户回到能量页。
  **做完的标志**：错误码 / 网络 / 超时有各自文案；展示中异常能恢复；低版本不显示广告区块；服务端待补与通知落库；`pnpm check` 绿灯；commit 带 `plan B558`。

- [x] **B559** **打卡提醒订阅消息：number2 用用户真实连战天数，thing3 显示未读通知数 / 固定文案**
  （用户 2026-12-31：thing3 有未读通知显示「你有 N 条新通知」，没有则固定「好英语的起点就是开口说」；number2 应为用户自己已经连战的天数，实际收到的是 24。）
  · `checkinReminderData(streakDays, unreadCount)`：number2 取用户当前仍成立的连战天数（`currentStreakDaysOf`：断档超过一天 = 0，不再发断档前的旧值）；thing3 = 未读通知数 > 0 ? `你有 N 条新通知` : `好英语的起点就是开口说`；文案收进 shared 常量；
  · 服务端发送前批量取收件人的未读数（只数未读且目录认识的 kind），逐用户传给 `checkinReminderData`；
  · 同步 PRD §7.8.1 模板字段说明；测试补 number2 真实连战天数与 thing3 两种分支 + 20 字上限。
  **做完的标志**：number2 传用户真实当前连战天数（断档旧值不再当成当前连战，不再出现固定 24）；thing3 无未读时显示「好英语的起点就是开口说」、有未读时显示「你有 N 条新通知」；相关测试、typecheck、check:docs 通过并提交 `plan B559`。

- [x] **B560** **推荐权重配置入库 + admin 管理接口 + jupin skill 快捷增删改查**
  （用户 2026-12-31：不能写死到代码；增加推荐权重配置的管理接口，以后通过 jupin skill 直接增删改查。）
  · 新增 `playlist_weight_boosts` 表（scope=global/daily、day、articleId、boost，唯一键 scope+day+articleId），迁移只把原先写死的全局 `60748a1fa8a9fcc1: 1_000_000` 带入库；2027-01-01 的 `4f59b30ebfd0bf52` 在接口上线后通过管理接口设置，不写进代码 / 迁移；
  · `services/playlist-weights.ts` 改为从库读取当前生效加成；`playlist.ts` 调 `await loadActiveWeightBoosts(...)`；移除代码里的 `PLAYLIST_WEIGHT_BOOSTS` 常量；
  · `GET/PUT/DELETE /api/admin/playlist-weights`：按 scope/date/articleId 查询、按唯一键 upsert、按唯一键删除；校验 scope、北京时间日期、正数 boost、句子存在；OpenAPI schema + guard 登记；
  · jupin skill 新增 `scripts/weights.sh <env> list|get|set|delete`，安装后的 SKILL.md 说明用法，后续可不改代码直接配置；
  **做完的标志**：admin API 可增删改查权重；playlist 每次从库读取且同日同句取最大值；旧硬编码已删除；jupin skill 支持 4 个操作；测试、typecheck、check:docs 通过并提交 `plan B560`。

- [x] **B561** **首页切换分类：列表加载走 wx.showLoading，列表非空后句子加载锁定 loading；空分类 toast 并保留旧列表**
  （用户 2026-12-31：切换分类后关闭面板仍停在老句子上，应锁定 loading；列表加载用 wx.showLoading，列表已加载出来后再把句子切到 loading；列表 0 条直接 toast、列表维持旧列表。）
  · `player-controller.ts` 的 `setCategory` 先 `wx.showLoading` 拉目标分类首屏，不先清旧 feed（旧句留在遮罩下）；
  · 列表非空才提交切换：更新分类 / 标题、回卷句子容器并锁定 loading，等首句数据返回再 browsing；
  · 列表 0 条：toast「<分类名>这个类别没有句子」，隐藏 loading，分类 / 标题 / 旧列表 / 旧句子原样保留，不再回退全部推荐；请求失败同样保留旧列表并 toast；
  **做完的标志**：列表阶段 `wx.showLoading`、非空后句子 loading、空列表 toast + 旧列表不动；相关单测与 typecheck / build 通过；提交 `plan B561`。

- [x] **B562** **反超通知：确认成绩顶掉某一名次时，向被顶掉的原名次持有者下发通知**
  （用户 2027-01-01：同一句提交成绩反超后，向原第 2 名（现第 3 名）通知“谁谁谁打败了他”，点击回该句。）
  · 通知目录新增 `overtake`（去句子详情、带原文、`custom` 去重、文案带 `{rank}` 占位）；`notifications` 加 `rank_snapshot` 列存事件时名次；
  · `confirmSubmission` 确认后若本人名次变好，取新名次后一位（被顶掉者）发通知，`targetKey` = 导致反超的 submissionId，每次新反超都能再发；只通知被顶掉该名次的那一位；
  **做完的标志**：目录 / 表 / 迁移 / 写入口 / 确认触发 / 展示文案（服务端渲染名次）与测试齐全；`pnpm check` 通过并提交 `plan B562`。

- [x] **B563** **用户录音播放钮整体重构：点击即 loading、整块可点、锁定状态与自动播放**
  （用户 2027-01-01：战绩卡 / 战绩确认 / 最佳战绩点一次不立即 loading、可点击区域太小；
  关闭收听的录音图标应为锁并点击 toast 原因；未参与只提示「需要参与后才能收听」且不变锁；
  战绩分享扫码回流半屏要立即加载并播放；单句排行榜允许收听时自动加载播放，滑屏立即停前一个并加载下一个。）
  · 重构 `user-voice` 属性 / 事件：音源优先级 `src > submissionId > participationId`（本机 / 分享授权地址不再绕服务端）；
    `autoplay` / `canListen` / `recordingHidden` 统一处理自动播放与收听限制；组件内统一 toast，页面不再叠透明拦截层；
  · 点击同步进入 loading，loading 中忽略重复点击；点击容器覆盖图标 + 时长及外围留白；锁定（主人关闭）显示锁图标，
    未参与保持波形图标；共享播放通道按请求代次只允许最后一个请求出声；
  · 排行榜当前卡允许收听时自动加载并播放，滑屏开始即停止上一张并作废在途取音；分享回流半屏弹出即自动加载播放，
    关闭半屏 / 离页立即停止；最佳战绩 / 我的跟读本人录音不受单条收听开关限制。
  **做完的标志**：上述交互与事件测试齐全；`pnpm typecheck / test / build / check:docs` 通过；提交带 `plan B563`。

- [x] **B564** **我的跟读横向刷卡切换自动播放**
  （用户 2027-01-01：单句排行榜以及我的跟读，战绩卡切换的时候要自动播放、切屏播放。）
  · 「我的跟读」复用排行榜同一套切卡规则：swiper 当前卡 `autoplay=true`，滑屏开始即停止上一张并作废在途取音，
    新卡进入 loading → 加载完成自动播放；顶部左右箭头走同一路径；离页 / 隐藏立即停声。
  · 我的录音继续走本人 `submissionId` 通道（不受单条榜单收听开关影响）。
  **做完的标志**：我的跟读切卡自动播放与停旧、箭头切换、离页停声测试齐全；`pnpm typecheck / test / build / check:docs` 通过；提交带 `plan B564`。

- [x] **B565** **经验排行榜增加日榜，页面标题与入口统一为「经验排行榜」**
  （用户 2027-01-01：积分经验榜还要增加一个日榜；这个榜单的页面标题应该叫经验排行榜，入口也叫经验排行榜。）
  · 服务端 `GET /api/leaderboards/points?period=` 增加 `day`：按北京时间今天 00:00 起的积分归属时刻统计；
    排行榜页面增加「日榜」Tab（日榜 / 周榜 / 月榜 / 总榜），保留切榜缓存与在飞请求作废。
  · 页面导航标题与分类面板入口文案都改为「经验排行榜」；空态 / 口径提示按「经验」术语展示。
  **做完的标志**：日榜时间窗（含跨日边界）、接口枚举、页面 Tab 与标题 / 入口测试齐全；`pnpm check` 通过；提交带 `plan B565`。

- [x] **B566** **单句听读排行榜取消「未参与不能收听」限制**
  （用户 2027-01-01：直接去掉听读排行里「用户没有参与就不让听」的限制，直接放出来。）
  · 单句听读排行榜的录音按钮不再按 `participated` 限制收听：未参与用户也能直接听上榜录音；
    单击词块 / 词级面板「听我这一遍」同步取消参与门槛；录音主人关闭收听时的锁与提示保留。
  · 服务端公开录音接口不变（本来就只受 `showRecording` 控制）；分享回流未授权音频的口径不变。
  **做完的标志**：排行榜页面不再传参与态作收听门槛；相关测试、typecheck / build / check:docs 通过；提交带 `plan B566`。

- [x] **B567** **未加入用户不能收听用户录音：点击弹加入面板，确认后跳加入页**
  （用户 2027-01-01：未登录的用户不能收听；点击用户录音按钮直接弹出需要加入之后才能收听的面板，点击确认加入后跳转加入页。）
  · 复用 `ensureAuthed()` 的统一拦截弹窗，新增收听专用文案（标题「需要加入后才能收听」/ 按钮「确认加入」）；
    未加入用户点击公开录音按钮、排行榜词块、词级面板「听我这一遍」时先弹窗，确认后跳加入页，取消停留原页；
    网络问不到时提示重试、不跳页。未加入用户不自动播放公开录音（不弹窗）。
  · 本人本机录音与加入页/修改资料等已有身份场景不受影响；服务端公开录音接口不变。
  **做完的标志**：收听门禁覆盖录音按钮 / 词块 / 词级面板；加入弹窗与跳页测试、typecheck / build / check:docs 通过；提交带 `plan B567`。

- [x] **B568** **带语音分享回流半屏不受未加入收听门禁限制**
  （用户 2027-01-01：这个门禁不包含用户分享带语音分享出去回流的那个半屏弹窗。）
  · 分享链接带 `audio=true` 时，回流的 `shared-invite` 半屏卡片与词级试听设置 `requireAuth=false`：
    未加入用户也能自动加载并播放分享人显式授权的语音；非语音分享的半屏仍保持原门禁。
  **做完的标志**：分享回流卡片 / 词级试听按 `audioSrc` 决定免门禁；相关测试、typecheck / build / check:docs 通过；提交带 `plan B568`。

- [x] **B569** **加入成功后返回来源页面（不再非首页一律回首页）**
  （用户 2027-01-01：从句子浏览二级页点声音触发加入，加入完成后直接回首页了，应返回刚才的二级页面。）
  · `joinSuccessReturnMode` 改为：页面栈有上一页就 `navigateBack` 返回来源页（保留现场与未提交录音）；
    只有页面栈没有上一页或 `navigateBack` 失败时才 `reLaunch` 回首页兜底。
  **做完的标志**：首页 / 句子详情 / 个人主页等来源页加入成功都返回来源页；无上一页时回首页；测试、typecheck / build / check:docs 通过；提交带 `plan B569`。

- [x] **B570** **加入页填完必填项并勾选协议后，加入按钮仍 disabled**
  （用户 2027-01-01：加入页填了必填字段、也勾选了同意声音采集条款之后，加入按钮一直 disable 不变化。）
  · `profile-form` 不再只依赖各 handler 的 `setData` 回调手动刷新校验：改为观察昵称 / 协议 / 年龄等字段自动重算
    `canSubmit`，避免回调丢失或嵌套 setData 导致按钮状态停在旧值；
  · `ui-input` / `ui-textarea` 除原生同名 `input` 事件外，再抛独立命名的 `valuechange`，表单改绑它获取输入值。
  **做完的标志**：填昵称 + 勾选协议后 `canSubmit` 变为 true、按钮可点；修改资料页 dirty 逻辑不回归；测试、typecheck / build / check:docs 通过；提交带 `plan B570`。

- [x] **B571** **句屏关注者参与文案精简为「最后参与好友名 + 等N人参与」**
  （用户 2027-01-01：关注了 2 个好友时默认只拿最后参与的那个好友名字（仅 1 个），加「等N人参与」；N = 总参与人数，不排除好友。）
  · 服务端 `followee-readers` 每句只返回 1 个昵称，按最近一次参与（`participations.lastAt`）倒序；
    端侧 store / play-item-info 同步只保留 1 个，reader-label 只点名最后参与的那位；
  · 文案：`{name}等{N}人参与`（N 为总参与人数，含被点名好友）；无关注者跟读保持 `N人跟读`，
    总人数为 1 时保持 `{name}跟读过`，0 人保持 `暂无人跟读`。
  **做完的标志**：服务端排序 / 单人返回、播放器契约、文案单测与文档同步；typecheck / test / build / check:docs 通过；提交带 `plan B571`。

- [x] **B572** **我的跟读列表状态行改为「你累计挑战N次」+ 箭头**
  （用户 2027-01-01：「我读过的金句」列表灰色卡片下方的勾 +「你的最佳得分 X，位列第 N」，
  应展示为「你累计挑战N次」+ 箭头。）
  · 只改 `pages/me/participations` 的当前卡状态行：去掉勾图标，文案用当前参与记录的
    `attempts`（该句已确认累计挑战次数）拼成 `你累计挑战N次`，右侧箭头保留并仍进最佳战绩页；
  · 不改排行榜 / 首页 / 分享回流等其它位置的最佳得分与名次文案。
  **做完的标志**：状态行显示「你累计挑战N次」+ 箭头、无勾图标；次数取当前卡 `attempts` 且切卡更新；
  相关单测、typecheck、小程序 test / build、check:docs 通过；提交带 `plan B572`。

- [x] **B573** **句屏关注者点名文案后缀改为「等N人跟读」**
  （用户 2027-01-01：`飞等12人参与` 改为 `飞等12人跟读`。）
  · 只改 `reader-label` 的点名后缀文案模板（`readerLabelOf5`）及相关注释 / 测试 / PRD；
    `N` 仍为总跟读人数（包含被点名好友），其他场景的「人参与」文案不动。
  **做完的标志**：有关注者参与时显示 `飞等12人跟读`；`reader-label` 与文案守卫单测、
  typecheck、小程序 test / build、check:docs 通过；提交带 `plan B573`。

- [x] **B574** **单句排行榜首屏布局完成前保持隐藏，完成后整屏一起显示**
  （用户 2027-01-01：进入单句排行榜列表，loading 结束后底部按钮会先闪一下，然后中间 swiper 才出来；
  底部按钮不应先出现，位置没算好之前底部都隐藏，位置算好了才整体显示。）
  · 排行榜页在数据到达后仍保持 loading 与主内容隐藏，等 `leaderboard-card` 完成句子区实测布局并抛
    `layoutready`（带本轮 `layoutKey`）后，用一次 `setData` 同时结束 loading、显示整屏；
   期间底部状态行 / 主按钮 / 最新参与都随主内容隐藏；空榜直接显示空态，测量异常用兜底超时揭示；
  · 卡片事件带布局令牌，页面忽略上一轮迟到的测量回包；不影响「我的跟读」与分享回流的既有行为。
  **做完的标志**：布局完成前底部按钮不单独出现，完成后 swiper 与底部一起显示；相关单测、typecheck、
  小程序 test / build、check:docs 通过；提交带 `plan B574`。

- [x] **B575** **卡片词块逐词上色改为 CSS transition，并在滑屏切卡结束后重播**
  （用户 2027-01-01：滑屏切卡片时词块逐步显示动画应在切过去之后才显示；现在只有第一屏能播，
  切到第二屏就没有了；本质要用 CSS transition，不要用 `wx:if` 重建词块。）
  · `sentence` / `sentence-item`：去掉 `animate-word-fill` keyframes，评分词块的底色由 `reveal` 控制，
    常驻 DOM 用 `transition-duration` / `transition-delay`（index × 60ms）从透明过渡到分值色；
    `reveal=false` 时保持透明并可复位，`reveal=true` 时下一拍打开。
  · `leaderboard-card` 透传 `reveal`；单句排行榜与我的跟读的 swiper 只在滑屏动画结束
    （`animationfinish`）后把当前卡 `reveal` 打开，切走关闭，首屏显示完成后同样从头播放；
    确认页 / 最佳战绩 / 分享回流沿用同一组件，在进入评分态或挂载后自动揭示。
  **做完的标志**：首屏、切到第二张、切回第一张都按词序重新过渡上色；词块 DOM 不因动画重建；
  相关单测、typecheck、小程序 test / build、check:docs 通过；提交带 `plan B575`。

- [x] **B576** **反超通知点击改为回首页并锁定到该句**
  （用户 2027-01-01：排名超越通知直接链到句子详情页很奇怪，不要链接到句子详情页，
  直接到首页锁定到那个句子。）
  · 通知目录 `overtake.target` 从 `article` 改为 `home`；服务端列表按目录实时解析 `link`，
    历史反超通知也统一走 `home`；
  · 端侧继续只认通用 `link.type`：`home` → `backToHome(articleId)` 回首页锁定该句，不新增 kind 分支。
  **做完的标志**：反超通知行视图给出首页锁定地址且 `homeArticleId` 正确；共享目录、服务端集成测试、
  小程序通知测试同步；typecheck、相关 test / build、check:docs 通过；提交带 `plan B576`。

- [x] **B577** **全站内容音频互斥：点词/试听前立即停掉用户录音等其它声音**
  （用户 2027-01-01：跟读 / 单句跟读 / 个人跟读的战绩卡点词播放时，下面的用户录音还在播、
  词音又叠上来；任何时候不要出现两个声音重叠，要整体盘点。）
  · 新增统一内容停声入口：停用户录音通道（同时作废在途请求）、停词/词典 InnerAudioContext、
    停提示音；标准音 WebAudio 由播放器暂停/开始播放链路处理；
  · 卡片点词（单句排行榜 / 我的跟读 / 首页确认态）点击当下立即停用户录音，异步取音/分段回来
    真正起播前再停一次；词级面板 / 词典面板打开即停背景录音，面板内「听我这一遍」/「听标准」/
    词典发音起播前也统一先停；用户录音开始播放前停标准音、词音与提示音；标准音重新播放 /
    恢复也先停用户录音；录音开始沿用全停。
  **做完的标志**：所有内容播放入口在起播前完成互斥停声，词块试听不会被用户录音叠音；
  相关单测、typecheck、小程序 test / build、check:docs 通过；提交带 `plan B577`。

- [x] **B578** **首页从二级页返回不再无条件重拉参与/统计/未读数**
  （用户 2027-01-01：从句子浏览页进参与者列表再返回，底部条会晃一下、消失、再显示；
  调用日志显示返回时又拉 API，这个请求很无厘头。）
  · 根因：`pages/index` 的 `onShow` 每次返回都调 `refreshParticipationAuthoritative`（先清 store
    当前句参与记录 ⇒ `dockReady=false` ⇒ 底部条 opacity 0）和 `refreshSecondary(force=true)`；
    生产接口慢所以先隐藏再恢复，本地快看不到。删除返回时的无条件刷新，保留真实变更入口
    （确认成绩 / 身份变化 / 定位新句 / 滑动到新句）后的按需刷新；
  · 通知未读数不再 onShow 无条件拉：新增返回刷新脏标记，通知页实际标已读才标脏；
    首页首次 / 身份变化 / 通知页标脏后才拉未读数；
  · 盘点其它页面 onShow：仅保留有真实变更回归的页面刷新，不把首页问题扩大成盲目删刷新。
  **做完的标志**：从参与者列表返回首页不产生参与 / 统计 / 未读 API、底部条不闪；通知页标已读后
  返回仍能刷新未读数；相关单测、typecheck、小程序 test / build、check:docs 通过；提交带 `plan B578`。

- [x] **B579** **战绩分享卡顶部文案改为「用户名 + 的句拼:」**
  （用户 2027-01-01：把战绩分享卡顶部「飞的金句听读」修改为：`fei的句拼:`。）
  · 只改战绩分享卡头像旁文案后缀（`shareCardCanvas.drawShareCard`）：`<username>的句拼:`，
    用户名为空仍兜底「句拼用户」；金句卡 / 其他听读文案不动。
  **做完的标志**：分享卡单测断言 `fei的句拼:`，旧「金句听读」不再出现；
  小程序 test / typecheck / build、check:docs 通过；提交带 `plan B579`。

- [x] **B580** **战绩分享卡底色改为 #F5F5F5**
  （用户 2027-01-01：战绩分享卡背景用 `#F5F5F5`。）
  · 只改战绩卡 `SHARE_CARD_BG` 为 `#F5F5F5`，同步注释 / PRD / 画布与模型单测；
    金句卡 `SHARE_QUOTE_BG` 保持 `#F1F1F1` 不变。
  **做完的标志**：战绩卡模型与画布首笔底色均为 `#F5F5F5`；
  小程序 test / typecheck / build、check:docs 通过；提交带 `plan B580`。

- [x] **B581** **我的跟读页主按钮下方增加「累计N人跟读」入口**
  （用户 2027-01-01：读过的金句页底部、重读按钮下面增加「累计N人跟读」文案；
  点击跳转首页并锁定对应句子。）
  · 文案 N 取当前参与记录的 `participantCount`（该句总跟读人数，含自己）；
    放在主按钮「重读一次，再次冲榜」下方，点击与主按钮同样走 `backToHome(row.articleId)`；
  · 切卡 / 翻页 / 窗口裁剪时同步更新当前卡的累计跟读人数。
  **做完的标志**：底部主按钮下显示 `累计N人跟读`、随当前卡变化、点击回首页锁定当前句；
  相关单测、typecheck、小程序 test / build、check:docs 通过；提交带 `plan B581`。

- [x] **B582** **我的跟读「累计N人跟读」入口对齐单句排行榜按钮下方入口行**
  （用户 2027-01-01：参照单句排行榜列表里按钮文案的位置，别自己重新发明一套。）
  · 复用单句排行榜主按钮下方「最新参与」行的同一套行位 / 间距 / 文字 / 箭头：
    `flex-none mt-[46rpx] flex items-center justify-center gap-1` + `text-xs leading-tight text-page-on/50`
    + `mdi:chevron-right`；去掉自造的 `mt-[28rpx]` 间距；
  · 点击仍为回首页并锁定当前句。
  **做完的标志**：我的跟读主按钮下方入口行与单句排行榜对应行样式一致；
  相关单测、typecheck、小程序 test / build、check:docs 通过；提交带 `plan B582`。

- [x] **C7** **dev 重新部署**（2026-09-29 完成）：云托管 dev 最新版本是
  `jupin-072`（创建 2026-09-28 20:43，备注「本机手发：补上 CI #64 失败的 dev 部署」），
  而本会话的后端改动都在这之后 —— 用时序 + **线上响应形状**两条独立证据确认过：
  ① `POST /api/auth/session` + 只有 `userId`（无 openid）的老 token 仍然 **200**
  （B32 把这条件改成了必须 401）；② `/api/user/today` 仍然返回 `reason`
  （B34 已把这条字段整根删掉，值还是那句工程备注「同一档的人今天读的是同一句」）。
  ⇒ 后端 **B32（凭据≠身份）/ B34（删 reason、入口冷启动预算）都还没上 dev**。
  ⚠️⚠️ **真正的拦路石不是 CI，是本机仓库被 pnpm 缓存撑胖了**（2026-09-29 00:30 查明）：
  `.pnpm-home` 487M + `.npm-cache` 43M + `.cache` 24M + `apps/*/.pnpm-home` 各 39M
  —— 这些**没进 .dockerignore 的"上传包"**（`.dockerignore` 只管 Docker 构建上下文），
  于是上传包被撑到解压/建镜像阶段**静默失败**（`create_failed`，构建日志里连一行报错都没有）。
  删掉这 612M 后一次就过：**`jupin-076` normal / 流量 100%**。
  验证（线上响应形状）：老 token（无 openid）→ **401**；`/api/user/today` **不再有 reason**；
  `/api/arenas/:id` 已带 `lowestScore` 与 `audio.durationMs`。
  ⚠️ 教训写下来：**跑 `pnpm`/`npx` 别把 store 落在仓库里**（本机被沙箱挡住
  `~/Library/pnpm` 时最容易发生）；部署前先 `du -sh .` 看一眼。
  ⚠️ 仍未解决：CI 那条路（push 到 dev 没有产出新版本）—— 要查 GitHub Actions 得先 `gh auth login`。

- [x] **C8** **缺陷整改批次（用户 2026-09 批准 1–7 步）**：① 收藏列表漏 `userId` ⇒ 把**别人**的成绩当我的显示（P0 隐私，附机器守卫 `participation-scope.test.ts`）；② **提交幂等键改成稳定 `attemptId`**（原来用上传时间戳 ⇒ 用户按提示重试就**多扣一次能量**，而界面承诺"不会重复计费"）—— 新列 + 唯一索引 + 上传路径第三段 + 两端协议，老客户端会拿到 400（**故意的**）；③ **prod 禁止 `--reset`**（会 DROP 生产库且无二次确认）+ **`SEED_ON_START` 真读环境变量**（原来 workflow 传的 Variable 从没被读过 ⇒ prod 首灌种子是假的）；④ **上传包体积根因**：`.dockerignore` 里带点目录不会被展开成 `dir/**`（CLI 用 readdir-glob，只过滤条目不剪枝目录）⇒ `.git` 4263→0、`.uploads` 332→0、`.tmp-ecdict` 88M→0，实测 90.91MB→**8.9MB**；并给部署脚本加**体积闸门**（>40MB 警告 / >80MB 拦下）；⑤ **兜底清扫** `services/sweep.ts`：悬空的 `scoring` 判失败并**退能量**、`scored` 但没结算的**补跑 settle**（启动一次 + 读 `/api/user/*` 惰性一次，带节流）；⑥ **身份传递三处**：分享页把拥有者当观众 ⇒ 访客看到别人被标「你」、成长榜读公开前缀拿不到 userId ⇒ `isMe` 恒 false、401 两端都没有 code ⇒ "明确认不出我"是死代码；⑦ **减法**：删 8 个零引用导出 + 统一跑偏的错误色 `text-red-800`→`text-bad` + 收藏页补回**缺失的重试入口**。新增守卫测试 3 份（11 条）。

- [x] **C11** **正文搬进库（内容以库为真相 · 阶段 C1）**：⚠️ 部署时踩过一次真实事故窗口 —— 读取切换与回填兜底分属两个提交、CI 先发了**前者**（`jupin-081`），dev 立刻全线 404（`这条句子的正文还没入库`），手发 `jupin-082` 才恢复。**教训：这类"读取口径切换"必须把兜底放在同一个提交里**，否则 CI 可能只发到半套。：新列 `articles.content`（整份 JSON，迁移 0042）· `loadArticleContent()` 与轮转池判据切到库 · `pnpm --filter @jushuo/server content:import` 一次性导入（默认只填 NULL、不覆盖库里的改动）· 删掉 `contentExists` 那个"stat 文件"的间接层。✅ 验证：直接改库里的译文（仓库文件一字未动）→ `/api/articles/:id` 立刻返回新值。⚠️ 实测教训：`mysql` 命令行写中文会按 latin1 存（库里出乱码），涉及中文的写库要用 `mysql2` + utf8mb4。

- [x] **C12** **内容以库为真相 · 阶段 C2–C4**（部分已做）：**已做** —— 标签做成 `articles.tags` 一列（与 `difficulty` 同源同规矩，由 `syncArticleIndex` 物化；那张零查询方的 `article_tags` 关联表删除，迁移 0043 **推迟到下一次部署**，见 `.deferred/README.md`）；顺手修掉一个静默错误：原先"先物化索引、后回填正文"，导致 `difficulty`/`tags` 被写成空而日志一切正常，现在收成 `reindexFromContent()`（先补正文、再物化全表）。**待做** —— C2 admin 改成只写库（现在仍写文件 + 写库两处）；C3 去掉 Dockerfile 的 `COPY content` 与启动期灌库；C4 删遗留脚本 `build-content-audio.ts` · `rename-content-to-hash.mjs` · `regrade-content.ts` · `backfill-article-theme.mjs` · `seed-cloud.mjs`，并把文档里"加一句 = 丢文件 + 跑 pipeline"改成走 admin。⚠️ 另：15 张表里 `likes` / `reviews` / `subscriptions` 三张**零读零写**，等用户拍板是否删（不可逆）。

- [x] **C13** **句子拆成列 + 内容管理走服务端接口**（用户 2026-09 定）：`articles` 加 7 列（text / translation / scores / challenge / advice / words / links，迁移 0045）；`loadArticleContent()` 与轮转判据切到列；服务端新增 `/api/admin/*`（列表 / 详情 / 按列写入 / 上传标准音 → 对象存储），鉴权用 `ADMIN_TOKEN`（**没配 503 / 配错 401**）；admin 不再直连库、不再写本机 json，写入全走接口（"两套写入逻辑"从此消失）；"内容 → 列"的映射与写入收进 `services/article-content.ts`（唯一写入方，机器守着）。⚠️ 部署链的两个坑都补了：`.env.dev`/`.env.prod` 各配一份令牌 · workflow 两个 job 都传 · `gh-secrets` 的 ENV_LEVEL 登记 · **`deploy-cloud.mjs` 显式转发**（它不是全量转发，漏了就是"本机配好、云上 503"）。**dev 端到端已验**（写入 → 音频进对象存储 → 公开接口读到）。

- [x] **C14** **删除 schedules 表与接口，统一用 today**（用户 2026-09 定的，我之前一直没做）：`schedules` 表 `DROP`（迁移 0046）· `GET /api/schedules/:date` 删除 · `services/schedules.ts` 与单测删除 · `/api/schedules` 只剩"最新上线"（不再返回 `today`）· admin 的排期面板与接口删除 · `submissions` 不再给提交日补排期行 · `challenge.ts` 打开竞技场改成按句子寻址。**保留**：`submissions.schedule_date`（它记"这次提交归到哪一天"，归属信息 ≠ 排期）与 `schedule-date.ts` 的日期校验。⚠️ 遗留：`/api/schedules` 这个**路径名**已经名不副实（它只给"最新上线"），改名待做。

- [x] **C15** **文档跟上**（用户指出"AGENTS.md 里连 admin 都没写"）：核实后是**写了但整节过时** —— 按事实重写 AGENTS.md §1.4（admin 是唯一人工入口 / 写入走接口 / ADMIN_TOKEN 口径 / "改服务端环境变量必须同时改 deploy-cloud 的 params"）、新增 §1.5（句子的数据模型：一列一个事实、逐列标源/派生、音频放哪、日期不是内容的一部分）、改写 §1.3（流水线 9 步只有 ④ 是真的、⑨ 入库从未建过）与"正文路径由 id 推导"那节；`docs/domain-model.md` 5 处（含难度那一行**源写反**的修正）· `spec.md` · `reading/SPEC.md` 同步。

## 已完成 · 无 commit（手写）

> 只有**真机实验 / 外部配置 / 决定**这类天生没有 commit 的完成项写在这里。

- **2026-12-29** ⭐ **后端盘点 A24 定稿：未确认的成绩不算挑战**。
  · `/api/users`、`/api/profile/:id`、`/api/user/me` 及所有展示为挑战/参与次数的统计，只有已确认的成绩才算；`challengedRounds` 含重录但同样只算已确认，`participations.attempts` 一并按此口径修正。实施见 B491。
- **2026-12-29** **后端盘点 A25 定稿：删除休眠的可配置奖励系统**。
  · 删除 `services/rewards.ts`、`settle` 里的奖励求值、规则种子、`reward_rules` / `reward_grants` 表及相关类型/文档；迁移前按需归档历史记录。实施见 B502。
- **2026-12-29** **后端盘点 A26 定稿：英语缩写按语法展开为多个词**。
  · `it's` 是 `it` + `is`，`I'm` 是 `I` + `am`，不能当一个词，也不能删撇号后归成 `its` / `im`；`its` 是独立词不展开。发音/时间戳/点词的原始 audio token 保持不变，统计与生词使用派生的语法词层。实施见 B492。

- **2026-12-18** ⭐ **dev 暂时切现网支付（`XPAY_LIVE=1`）给体验版做「支付 → 到账」真机联调**（用户要测）。
  · `.env.dev` 写 `XPAY_LIVE=1`（deploy 脚本据此把服务 `XPAY_ENV` 设为 0、现网 AppKey、真实扣款），
    部署出 `jupin-099`；`/health` 显示 `pay.env=0 / envName=现网`。本地 `.env` 仍是 `PAY=mock`。
  · 旧 Android 沙箱单 `JPMXRNT3SO50BB85` 用修好的 `/check` 补发成功（`delivered:true, amount:1`）：
    微信侧 3 → 4（已发货），用户 `energyInfiniteUntil` 到 2026-12-19 11:45（北京时间）。
  · ⚠️ **测完要撤**：删 `.env.dev` 的 `XPAY_LIVE=1` 再 `pnpm deploy:dev`（或控制台把 `XPAY_ENV` 改回 1）；
    不撤的话 dev / 体验版上每一笔都是真钱。
- **2026-12-16** **新四维权重最终确认**：用户把母语近似度从 0.15 提到 0.20，精准度从 0.35 降到 0.30，
  所以是 `精准度 0.30 + 流利度 0.30 + 词汇熟悉度 0.20 + 母语近似度 0.20 = 1.00`。B219 可以开工。
- **2026-12-16** **A23 客户端初审口径确认**：用户确认沿用现有 `precheck` 的时长 / 静音占比 / 峰值三项，
  “波形差异大”不指与标准音做波形或能量包络比较；B223 不新增标准音对比算法。
- **2026-10** **B41 ✅ 真机验证通过：微信同声传译插件可用**（用户实测）。
  · **插件在真机能正常识别**（英文）；
  · ⭐ `onRecognize` **确实有流式中间结果，而且字段解析对得上** —— 这是"按住说话 + 边读边变色"能成立的前提；
  · 按住录音可用。
  ⚠️ **没量到具体数字**（词错率 / `finalizeMs` / 假阳性率）—— 但**决策已经不需要它们了**：
  形态从"读完才标色"（B42，需要卡延迟）变成了"**边读边标**"（B44，延迟被摊在过程中），
  而假阳性率由 B44 的**门禁出口**在上线后持续量（每被点一次 = 一条已知误报）。
  ⇒ 这三条数字不再阻塞任何决定，B41 关闭。
  ⚠️ 探针页（`pages/dev/asr-probe`）已随 B44 删除。

- **2026-10-06** ⭐ **决定：`s3` 逐词标色先用微信同声传译插件，不折腾端侧**（用户拍板）。
  三条理由（用户原话）：① **可以申请配额**（官方给 wetranslate@tencent.com 的配额申请模板）；② **实在不行未来做服务端兜底即可** —— 兜底方案已经验过（`tiny.en-q5_1`，185ms / 假阳性 0-9 / 31MB）；③ 插件**零额外开发、已经真机验证过能识别**。
  **被否掉的两条路（记下理由，免得以后重新论证一遍）**：
  · **端侧模型**（`createInferenceSession` + ONNX Whisper）—— ⚠️ 不是技术不行，是**麻烦**：① 模型**打包进小程序不可能**（主包/单分包 ≤2MB、总包 ≤20MB，而模型 31MB+，差一个数量级）⇒ 只能**运行时下载到 `USER_DATA_PATH`**（重 31–45MB，首次等 10–30 秒）；② 要核**算子支持列表** + **真机实测**（Beta、社区报过闪退、`allowNPU` 仅 iOS）。判据留给未来：**只有当"配额撞顶"或"插件质量压不住"真的发生了，才值得花那 1–2 天**。
  · **原生 App 调系统自带 ASR**（iOS `SFSpeechRecognizer`/`SpeechAnalyzer` 给**离线 + 词级时间戳 + 模型零体积**；`SFVoiceAnalytics` 给词级韵律）—— ⚠️ **小程序里调不到**（微信容器没有这个桥），而项目已定"不为端侧能力放弃小程序的传播效率"（[platform-decision.md](docs/research/platform-decision.md)）。**但记一条**：如果哪天"边际成本 = 0 + 并发无上限"变成压倒性优先级，**这是唯一能做到的形态**。

- **2026-10-06** ⭐⭐ **选型依据变了：目标是「并发 + 边际成本」，不是「质量」，也不是「免费包」**（用户原话）。这条把剩下的路**直接定死**了，记在最前面：
  · **免费赠送包一律不考虑** —— 它们全是"一次性"或"每月小额"，解决不了"练一次标一次"的量（讯飞 50 万次是**一次性不续**；腾讯云 5000 次/月只够十几人）。
  · **质量不用追高** —— 只要"哪些词读到了"的实时反馈，不需要发音准确度。
  · **要的是并发 + 边际成本** ⇒ ⭐ **只有自建**：云端 API 的边际成本**永远是线性的**（¥0.003–0.005/次，随量无限增长），而自建是**固定成本换边际成本≈0**，并发不够就**加机器**（线性、可预算），没有按次计费的天花板。
- **2026-10-06** **自建 Whisper spike 结论：成立，模型选 `tiny.en-q5_1`**（本机 whisper.cpp + 9 段真人录音 + 合成剪除；代码与模型在 `.tmp/b39/`，未提交）。
  实测（Mac M 系列 · 2 线程 · CPU-only，模型走 hf-mirror 下载）：
  | 模型 | 大小 | 端到端 | 假阳性（9 段真人） | 剪 3 词检出 | 剪 1 词检出 |
  |---|---|---|---|---|---|
  | **tiny.en-q5_1** | **31MB** | **185ms** | **0/9** | **8/9** | **5/9** |
  | tiny.en | 74MB | 193ms | 0/9 | 5/9 | — |
  | base.en-q5_1 | 57MB | 352ms | 0/9 | 8/9 | — |
  | base.en | 141MB | 360ms | 1/9 | 7/9 | — |
  | （对照）讯飞 IAT | — | 653ms | 0/8 | 5/5 | **0/5** |
  ⇒ ⭐ **`tiny.en-q5_1` 够用且最省**：31MB（2GB 内存绰绰有余）、185ms、零假阳性，单字漏读 5/9 还**明显强于讯飞 IAT 的 0/5**（后者会把缺的词脑补上）。
  ⭐ **反直觉但可复现**：**量化反而提升漏读检出**（tiny 5/9→8/9、base 7/9→8/9）—— 量化让模型不那么"平滑地脑补"。
  **服务器折算（2 核 2GB）**：Mac 单核约强 2–3 倍 ⇒ `tiny.en-q5_1` 预计 **~460ms**（在 1 秒预算内 ✅）。
  ⚠️ **保留**：① 只有 1 个句子、9 段录音，样本小；② 合成剪除是人工造的；③ Whisper 的**幻觉**风险在噪声/极短/含混音频上仍在；④ 剪 1 词那 5 次里有 2 次**定位错了词**。
  ⚠️ **⚠️ 但 2 核 2GB 只能做验证，撑不了并发**：自建的**并发上限≈核数**（2 核≈2 并发，第 10 个人要等 ~4 秒）⇒ 真上线要按并发加机器。
  ⚠️ **部署前必须解决**：那台机器是**公网 IP**，而 `whisper-server` **默认无鉴权** ⇒ 必须加共享密钥 + HTTPS（**音频是个人信息**，不能明文走公网）。

- **2026-10-06** **B40 spike 结论：ASR 转写 → 序列对齐找「缺位」，这条路成立**（本机验证，ASR 用**讯飞 IAT 替代**微信同声传译插件，因为插件只能在端上跑；代码在 `.tmp/b39/`，未提交）。
  数据：`.uploads/audio/06ef2b193b83b3d7/315/` 的 9 段真实录音 + 5 组**合成剪除**用例；真值 = 讯飞 ISE 的 `dp='omission'`。
  **①② 两版判据的对比（这是本轮最重要的一条）**：
  · **v1 字符串比对（LCS）**：**假阳性 4/8 = 50%** —— 因为 ASR 把 `simpler` 听成 `similar` / `as simple` / `by the seminar`，全被判成「没读到」。⇒ **不可用**。
  · **v2 序列对齐、只报「缺位」**（替换便宜=1、缺位贵=3，**读错不算漏读**）：**假阳性 0/8 = 0%**。
  ⇒ ⭐ **「读错」和「没读到」必须分开**：ASR 听错一个词是**替换**（那一位有东西），漏读是**缺位**（那一位是空的）。用身份比对就会把前者当成后者。
  **③ 能抓到什么、抓不到什么（合成剪除，5 组）**：
  · 剪掉**连续 3 个词** → **5/5 全部检出**；
  · 剪掉**单个词** → **0/5** —— ASR 会自动"脑补"补上（实测补成 `as soon` / `as long` / `as as`）。
  ⇒ 门禁只对**连续多词缺失**生效；**单个词的漏读抓不到**（那是可接受的漏放：照常提交、由讯飞判，代价只是那 ¥0.00387）。
  **④ 延迟**：讯飞 IAT **一次性灌帧 653ms**；⚠️ 但按 40ms 实时速率喂帧是 **7.3s**（等于把音频重放一遍）—— **不要那样用**。生产用插件的 `onRecognize` 时要在真机上重新量（见 B41）。
  **⑤ 未验证**：微信同声传译插件的**真实英文质量与延迟**（只能真机测 ⇒ B41）、隐私声明、兜底方案。⚠️ 样本只有 9 段录音，上线前要用更多真人录音复验假阳性率。
- **2026-10-06** **B39 spike 结论：纯 DSP 的「逐词漏读检测」不成立**（全程本机、纯 JS、零依赖；代码在 `.tmp/b39/`，属临时区未提交）。
  口径：只判「**读到了没**」（不是发音准不准）⇒ 不比对音色、只比对节奏。数据 = `content/audio` 的标准音 + `.uploads/audio/` 里 9 段真实录音（用户 315），**真值直接用讯飞的词级 `startMs/endMs` 与 `dp` 码**（顺带确认：**讯飞本来就返回词级时间戳**，所以「离线拿标准音词边界」这件事用现有 API 就解决了，全站 16 句 ≈ ¥0.06）。
  **实测（逐词召回 / 段落误报）**：
  · 同一条录音自比对（剪掉它自己的一段）：**95% / 0%** —— ⚠️ 但这是**不现实的乐观场景**（同一次发声，特征完全自洽）；
  · **跨录音、同一个人**（用「上一次的录音」当模板，这才是生产场景）：**50–69% / 54–79%**；裁掉首尾静音后误报仍 **24–50%**；
  · 对标准音（不同说话人）：**38–43% / 22%**。
  特征消融（CMN / CMVN / 只留低阶倒谱 / 加能量）：**CMN 已是最优**，其余把跨说话人检出打到 2–9% ⇒ **换特征补不上**。
  **根因**：没有声学模型时，**自然的句内语速起伏与「漏读」在时间域上不可分**；误报有 **53% 落在句首 20%**，是 DTW 的边缘效应，裁静音只能缓解不能消除。
  **性能不是问题**：MFCC + DTW 全流程 **18ms**（讯飞实测 9.8s，差两个数量级）。
  ⇒ **结论：这条路做「硬门禁」不可行**（误报 >20% 会让读对的人交不上去）；它顶多能做「弱提示」，不值得为此投工程量。**方向修正见 B40**（改用免费 ASR 转写再和参考文本比对）。
- **2026-09-15** **端侧脚手架技术验证 T1–T6 真机通过**（iPhone 15 + Redmi K30）：
  `onFrameRecorded` 两端稳定回帧 ⇒ **端侧架构成立**。
  两条必须记住的实测结论：① `frameSize` **只是建议**（请求 2KB，iOS 实际给 4096、Android 2560）；
  ② iOS 的 JS 比 Android 慢约 13 倍（YIN 单帧 7.2ms vs 0.55ms），**性能预算按 iOS 定**。
  详见 docs/experiments/validation-experiment.md 表 5；`frameSize` 那条已进 recorder.ts 的注释。
- **（早于本次记录）** 脚手架跑通（全仓 typecheck + 单测 + 端到端接口 + 本地 Docker）；
  dev 环境部署打通（`/health` 可达、`db: ready`）；云端数据库迁移与种子完成；
  `WxCloudStorage.get/remove` 已实现（提交链路按 fileID 取回音频）

---

## 已废弃 / 明确不做

- **B442 System One 直接替换讯飞评分 pilot** —— 2026-12-25 用户：「放弃 system one吧，感觉实现失败」。已停，不接线上；pilot 测试工程与产物已按用户要求删除。

- **首页背景乐电台（radio，B306 / B308 / B309）** —— 2026-12-18 用户：「算了，把背景音乐功能关掉，没多大意义，回退到这个功能之前」。已整条回退（B310）；不要再当待办捡起来。

- **B42「录完才标色」（形态 A）** —— ⛔ **被 B44 取代**：B43 验出插件支持流式之后，
  形态改成「按住说话 + 边读边变色」（边读边标），不再需要「读完 → 出标色」那段延迟。
  ⚠️ 原条目里那条最关键的推导**仍然成立、已被 B44 继承**：
  「漏了」与「还没读到」必须分开（以最后一个匹配上的词为界切一刀），
  实现见 `shared/word-align.ts` 的 `wordProgressOf`。

- **等级徽章阶梯（8 档）** —— 已整体废除，换成三个成长值指标
- **端侧评分分析 / 实时逐词跟随 / 自检页（v1）** —— 按 prd 已下线
- **管理台「能量」页** —— 你明确「能量线别做」；只留占位入口
- **分类 category / 积分 / 关卡** —— 产品做减法时下线
- **包月订阅** —— 自动续费门槛（DAU≥1000、发布≥90 天、主体非个人）一条都不满足
- **`spec.md` 里的 DDL / 表结构 / 静态资源布局** —— 与 `schema.ts`、`services/content.ts` 是同一事实两处，已删（改为指向代码）
- **「竞技场 / 场次 / 场」这组用户词** —— 假概念；用户词只有「金句 · 挑战 · 难度 · 今日挑战」，不要再加回来（prd 第二节）
- **全局排期 / 每天一句** —— 首页那一句由**每用户 24 小时窗口**决定；不要加回按天分配（删除任务见 B24）
- **短文 ⊃ 多个竞技场 的两层结构** —— 内容单位与比较单位都是「一句」
- **练习模式 / 竞技模式** —— 产品只有「录音重录」与「提交检测」两个动作
- **85 分攻克线** —— 改成出分即攻克（判据 = `status='scored'`）
- **能力分 P / 经验分 E / 质量分 Q（对外）/ 难度系数 D（对外）/ v1 难度分级（1–5 星）** —— 都比不过「一个 0–3 档 + 分数 + 名次」
- **CEFR 等级 / 6 个称号** —— 与产品语言不一致
- **能力分曲线 / 三条曲线 / 能力边界图 / 平均击败百分位 / 总积分** —— 由「单句刷新 + 难度档位」取代；总积分类累加值不做排行榜
- **每句额度（免费 1 次 + 2 分钟间隔）** —— 已整体换成能量（跨天留存）
