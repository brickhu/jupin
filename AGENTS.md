# 句拼 · 项目入口

> **每次开始任务前先读本文件。**
> 本文件只回答「**去哪看**」（索引）与「**怎么跑起来**」（操作手册）。业务规则、字段定义、产品行为不写在这里 —— 重复即错误。

## 一句话

**句拼 —— 每日英语朗读竞技场。** 英文朗读大比拼，AI 评分冲排名。

三条核心：**AI 反馈的得分 · 排名 · Streak**；难度 / 分类 / 积分 / 关卡刻意不做。

> ⚠️⚠️ **成长体系已经换代两次，别再按旧口径写**：
> ① 等级徽章 —— 整体废除；
> ② **三维成长值（自我超越 / 坚持不懈 / 人中翘楚）—— 整体废除**（`users` 表那三列已删、
>   `SubmitResponse` 不再下发；不要在任何响应里找 `growth`）；
> ③ **解冻卡 —— 整体作废**（2026-10：改成**花能量补签**，见 prd §7.8，`freeze_count` 那列同批删除）。
>
> ⭐ **现行的三样**：**能量**（额度）· **饼干**（货币）· **连战天数**（习惯）。
> 「我积累了什么」就是这些，**没有第三个成长维度**。
> 字段与规则以代码为准（[schema.ts](apps/server/src/db/schema.ts) · [types/api.ts](packages/shared/src/types/api.ts)）；
> ⚠️ [docs/archive/design/growth-and-energy.md](docs/archive/design/growth-and-energy.md) **是旧设计稿，记的是上面 ② 那套已废除的口径** —— 读它之前先对代码。

> ⚠️ 定位文案的唯一来源是 [packages/shared/src/brand.ts](packages/shared/src/brand.ts)。

---

## 文档与真相来源（先读这一节）

| 来源 | 角色 | 权威范围 |
|---|---|---|
| **代码及其注释** | **真相** | 业务规则与逻辑的唯一来源；变更 = 改注释 |
| **`/api/docs` + `/api/openapi.json`** | ⭐⭐ **接口的事实来源（API 以它为准）** | 方法 / 路径 / 鉴权 / 参数 / 响应形状 / 状态码**一律以它为准**（由各路由的 `createRoute()` 生成，见 `apps/server/src/openapi.ts`）。⚠️ 不是手写清单：**改接口 = 改 `createRoute` 声明 + schema**，spec 随之更新。**别在别处另写一份接口表**（端侧类型由 40 项双向比对 + `api-contract-guard.test.ts` 盯着） |
| [plan.md](plan.md) | **唯一的目标与任务来源** | 哪些做了、哪些没做；状态只有 在做/待办/已完成/已废弃 |
| [prd.md](prd.md) | **唯一的业务与需求来源** | 业务名词、概念、需求 |
| **AGENTS.md**（本文件） | 工程**架构索引 + 上下文索引** | 只回答「去哪看」与「怎么跑起来」 |
| [spec.md](spec.md) | 技术决策记录（已降级） | 为什么这样选型；不再承载表结构（指向 `schema.ts`） |
| [docs/](docs/README.md) | 调研 · 实验 · 设计稿 · 归档 | 需要依据与背景时 |

### ⭐⭐ 设计稿（Figma）**已经配好了** —— 别再回答"读不到"

> ⚠️⚠️ 这一节是**为了一个反复犯的错**加的：多次被问"读一下设计稿"，我每次都答
>    「Figma 要登录、是 SPA、读不到」，然后去要截图 —— 而**权限早就配好了**。
>    配置只在 `docs/archive/design/reading/SPEC.md` 里（那份文档后来还被标成"已废弃"），
>    等于把它埋了。**先看这里，再去要图。**

| 项 | 值 |
|---|---|
| file key | `nCFxH5FXIQFiaPKKdtudqO`（句拼 / jupin） |
| token | `.env.local` 的 **`FIGMA_TOKEN`**（只读；`.env.*` 已 gitignore） |
| 认证头 | `X-Figma-Token: $FIGMA_TOKEN` |

⭐ **"读完整 DOM 结构" = 拉节点树**（不是截图、更不是普通 web fetch —— 那个只会拿到 SPA 空壳）：

```bash
TOKEN=$(grep '^FIGMA_TOKEN=' .env.local | cut -d= -f2)
# ① 节点树：每层的名字/类型/尺寸/自动布局/填充/描边/圆角/字号字重/文案，全在里面
curl -sS -H "X-Figma-Token: $TOKEN" \
  "https://api.figma.com/v1/files/nCFxH5FXIQFiaPKKdtudqO/nodes?ids=<node-id>" -o /tmp/node.json
# ② 出图（PNG，人眼看）—— ⚠️ 这个接口**会 429 限流**，失败就等一会儿再试
curl -sS -H "X-Figma-Token: $TOKEN" \
  "https://api.figma.com/v1/images/nCFxH5FXIQFiaPKKdtudqO?ids=<node-id>&format=png&scale=3" -o /tmp/img.json
```

⚠️ node-id 从设计稿链接里取：`...?node-id=539-871` ⇒ 请求里写成 **`539:871`**（连字符换成冒号）。
⚠️ 节点树里的**颜色是固定色**（如 `#2b132c` 深紫），不是我们的主题变量 ——
   组件落到卡片上时才由 `--btn-bg` / `--btn-fg` 覆盖（见 prd §7.2）。
⚠️ 设计稿会有**笔误和不严谨**（例如 `state=scolled`、某态的图标与底色同色导致看不见、
   某个状态漏画逐词高亮）—— **发现就指出来，别照抄**。

**元规则：重复即错误。** 同一事实出现在第二个地方，即使当下一致，也已经是 bug 的种子；改一处必须删掉/改掉别处。
所以本文件已删除一切复述业务规则 / 数据模型字段 / 产品行为的段落，只留指向代码或 prd.md 的指针。

**开工顺序**：先读 AGENTS.md（工程怎么跑）→ 任务看 **plan.md** → 业务看 **prd.md** → 现状看代码与注释 →
**碰接口先看 `/api/docs`**（它是接口的事实来源）。

**接口相关的三条铁律**（用户 2026-09 定）：
1. **接口的事实来源是 OpenAPI**（`/api/docs` / `/api/openapi.json`）—— 与它冲突的说法一律以它为准；
2. **改接口只改一处**：路由里的 `createRoute` 声明 + `openapi/schemas.ts` 的 schema。spec 是生成的，
   **不要手写接口清单/字段表**（手写必然漂移，`/api/schedules` 那次就是活例子）；
3. **两端由机器对齐**：schema 与 `@jushuo/shared` 的 TS 类型做 `Equal<>` 双向比对（改歪则 `tsc` 报），
   客户端调用的路径由 `api-contract-guard.test.ts` 断言必须存在于 spec（删路由不再静默打断端侧）。

**身份与注册——注册不能做成自动的**（用户 2026-09 定）：
1. **唯一建行点**是 `POST /api/auth/register` —— 用户在「加入句拼」页按下「确认加入」那一次
   （端侧 `lib/api/client.ts` 的 `register()`）。`services/user.ts` 的 `getOrCreateUserByOpenid`
   **已删除**，只剩 `findUserByOpenid`（只查）/ `createUserByOpenid`（只建，仅注册接口调用）；
2. `authMiddleware` 认得出凭据、但 `users` 里没有行时回 **403 `NOT_REGISTERED`**（**不是 401**：
   凭据是好的，只是还没加入）。端侧据此画「加入」，而不是走"重新登录"那条死路；
3. 未注册 = **只读**：公开内容（首页 / 句库 / 榜单 / 竞技场 / 成绩墙）照常看；
   挑战 / 能量 / 参与记录 / 收藏一律先过 `ensureAuthed()` → 跳加入页。
   ⚠️ 端侧 `login()` **不再取 uid、更不建号**；uid 只可能来自一次成功的 `/me` 或注册响应。

**小程序首屏数据流**（用户 2026-09 定）：
1. `app.onLaunch`：`hydrate()` 读缓存 → `login()`（wx.login → code → 服务端换 openid；
   云托管通道由网关注入）→ `refreshMe()` 查回用户信息并写进全局 store（`lib/store.ts`）；
2. 身份解析出结果之前，`components/boot-overlay` 在**每个页面**整页盖住
   （判据是 `store.session === 'pending'`）。有本机缓存时 session 一开始就是 ready ⇒ 不出现遮罩；
3. 首页四块**各自异步、各自骨架**（`components/skeleton`）：
   ① 状态卡（读 store 的 userInfo，不单独发请求）② 今日卡 `GET /api/articles/today`
   ③ 最新卡片 `GET /api/articles/latest` ④ 荣誉榜 `GET /api/leaderboards/growth`。
   失败**只影响自己那一块**（不再有整页 loading / 整页错误页）；
4. 状态卡四态：`data` / `unjoined`（服务端说库里没有我）/ `unknown`（问不到 ⇒「重新连接」）/
   `loading`（骨架）。⚠️ `unknown` 与 `unjoined` 绝不能画成同一个样子；
5. 「一句的参与状态」**所有句子列表 / 详情都走同一条**：
   `lib/participation.ts` 的 `ensureParticipation(ids)`（列表批量，并发上限 4、同 id 去重、
   一次 commit 写完整批）与 `loadParticipation(id)`（详情单句），
   取数接口是 `GET /api/user/participation/{articleId}`，结果写进 store 的 `participation` 分片
   （三态：没拉过 / null=明确没参与 / 记录）。已接入：首页今日卡 + 最新上线列表、
   竞技场详情、收藏列表、朗读页详情；「参与场次」列表本身就是参与记录，直接批量回填 store。
   ⚠️ 未加入句拼时**不发请求**、整批按"没参与过"落库；"问不到"保持未知（**绝不写成 null**）。

**句子 / 统计的分层**（用户 2026-09 定，替代了原来那条 `/api/arenas/{articleId}`；
⚠️ 路由形状在 2026-09 又收拢过一次，见下面两条"根"）：

- **单数根 `/api/article/*` = 一条句子及其子资源**（公开）：
  · **句子内容** `GET /api/article/{id}` —— 纯内容（正文 / 词表 / 难度 / 标签 / 主题 / 标准音），
    端侧做**会话级缓存**（`store.articleDetail`，不落 storage）；
  · **参与者 / 榜单** `GET /api/article/{id}/participations?sort=time|score&limit=&offset=` ——
    每行带 `rank`（按最高分算的**全局**名次，与 sort 无关）、`userId`、昵称、头像、次数、
    最高分、最新参与时间；`total` 用于分页与"共 N 人参与"；
  · ⚠️ 这两条**从来不校验句子是否存在**（只查 `participations`，`article_id` 不挂外键）——
    句子下架 / 内容换版之后照样读得到（记录自带 words/links 快照）。
- **复数根 `/api/articles/*` = 句库的集合查询**（公开）：查询 / `latest` / `today`。
  ⚠️ 详情**不在**这里（谁把 `/{id}` 挪回复数根，`articles-today-route.test.ts` 会红）。
- **标签名录 `/api/tags`**（公开）= 句库里所有标签 + 各有多少篇：
  · 排序**服务端定死**（文章数降序 → 标签升序），端侧不要再排；
  · `count` 与 `GET /api/articles` **同一口径**（只算已上线且正文读得到的），
    所以"标签说 7 篇、点进去就是 7 篇"（本地实测对过）；
  · 搜索**不在服务端做**：标签只有几十个，tags 页本地过滤（省一次往返）。
- ⭐ **标准音（`articles.audios`）在本机怎么挂上**：
  · 判据只有一条：**盘上有没有 `content/audio` 里那条同名 mp3**（唯一实现
    `services/standard-audio.ts` 的 `localStandardAudioKey` / `attachLocalStandardAudio`）；
  · **两个触发点**：管理台写入接口（发布那一刻顺手挂，仅 `STORAGE=local`）+ 种子兜底（批量补历史）；
  · ⚠️ 只在 `STORAGE=local` 写。记录的含义是「音频**分发得出去**」——
    云端要等上传到对象存储成功才写（提前写 ⇒「按钮在、点了没声音」）。
- **句库查询 `GET /api/articles` 支持翻页**：`?offset=` + 响应里的 `total`
  （`offset + items.length < total` 就还有下一页）。服务端是**先全局排序、再切页**，
  所以翻页不会串页 —— 见 services/article-list.ts 的 queryArticleCards。
- **统计根 `/api/stats/*` = 按 ids 批量的聚合**（公开，与句子内容分开）：
  · `GET /api/stats/participation?ids=a,b,c` —— 人数 / 最高 / 最低（零值补齐），
    客户端 `lib/stats.ts` 取数、写 `store.articleStats`；
  · `GET /api/stats/favorite-count?ids=a,b,c` —— 每句被多少人收藏（同形、零值补齐）。
  ⚠️ 统计是**聚合派生值**，**不挂在 ArticleCard / ArticleDetail 上**：挂上去会出现
  "会话缓存把人数冻住"与"句子一删统计跟着没"。
  ⚠️⚠️ **两块统计都进全局 store、都是响应式的**（用户 2026-09 定）：取数统一走
  `lib/stats.ts`（`ensureStats(ids)` 两条接口并发拉、各自独立成败），
  存 `store.articleStats` / `store.articleFavoriteCounts`（**都不落 storage**：值会变），
  页面从 store 读（`statsOf(articleId)`）、靠 `me.subscribe` 广播重画 ——
  **页面不许在本地再存一份**（那就是两份真相的起点）。
  ⚠️ `null`（还没拉到）与 `0`（确实是 0）必须分开：把"没问到"画成 0 是在下结论。
  ⚠️⚠️ 加第三种统计就**照这两条再来一条**（`/api/stats/xxx`），**不要**做成 `?type=` 分发器 ——
  那会让响应形状变成 oneOf，而 `openapi/schemas.ts` 的 parity 检查要求"schema 与 TS 类型逐字段相等"。
- **我的** `GET /api/user/participation/{articleId}`、`GET /api/user/favorited` —— 按用户寻址，要身份。
- **别人的** `GET /api/participation/{id}`（公开）—— 一条参与记录的详情，从榜单点某一行进去看
  （落点是独立的**竞技档案页** `pages/participation?id=` —— ⚠️ 不是个人主页：
    主页回答"这个人积累了什么"，档案回答"他在这**一句**上表现如何"）。
  ⚠️⚠️ `{id}` 就是 **`participations.id`**，而它是**派生地址**：
  `sha256(userId + ':' + articleId)` 的前 24 位十六进制（`services/participation-id.ts`，
  回填见迁移 0057）。**为什么不能自增**：这张表是重算式派生索引，`rebuildParticipations`
  会整表重写 —— 自增 id 一重建就换号，发出去的链接会指到别人；哈希值重建前后逐行相等。
  ⚠️ 表的主键仍然是 `(user_id, article_id)`（领域身份）；`id` 是唯一索引上的对外地址。
  ⚠️ 这一行**曾经**还累计三维成长值（`growth_self/diligence/standout`）——
  那套已整体废除，现在只累计 `attempts`（见 `services/participations.ts`）；
  `submissions.participation_id` 是同一件事的反向链接（**刻意无外键**：提交先于参与行存在）。
- 竞技场页五块**各自异步 + 各自骨架**：句子卡 / 参与概要 / 我的参与 / 排行榜 / 收藏。

**句子不可修改**（用户 2026-09 定）：
`articleId = sha256(正文) 前 16 位` ⇒ **改文案就是另一句**（新 id、新成绩、新历史），
所以"原地改正文"不是"不允许"，而是**没有意义**。写入层已经把这条钉死：
`services/article-content.ts` 的 `saveArticleContent()` 在**更新分支**比较正文，
变了就抛 `ArticleTextImmutableError` → admin 写接口回 400（提示"请新建新句子，把旧的下架或删除"）。
✅ 允许原地更新的只有**派生 / 附属列**：译文 / 难度 / 标签 / 挑战语 / 建议 / 标准音 / 发布状态。
⚠️ 别把这条判据只写在路由里：admin 那条 id 校验只对**规范 id** 生效，历史脏 id 的行会绕过；
判据必须待在**唯一写入函数**里。
⚠️ 推论：内容"换版" = 新句子，它的参与统计**从零开始**（这是对的，不是缺陷）；
旧的那条有用户数据时删不掉（409），用**下架**。


docs/ 子目录：[research/](docs/README.md)（引擎横评 · ISE 实测 · 端侧能力 · 内容生产 · 平台选型 · 样式选型）·
[design/](docs/README.md)（尚未实施 / 外部未完成的设计 —— 现行只有支付）·
[experiments/](docs/experiments/validation-experiment.md)（合并验证实验）·
[probes/](docs/probes/probe-ise-stream.cjs) · archive/（v1 废弃）。

**数据模型 ↔ 业务概念对照 / 越界写入清单**见 [docs/domain-model.md](docs/domain-model.md)（只读审计，描述现状，不是真相来源）。

> ⚠️ **任务清单不在本文件**：历史的「当前状态 / 下一步」表已收编进 plan.md。

---

## 统一开发流程（每次任务都走这五步）

> 前两步是**文档先于代码**：先在 plan 里落任务 → 再在 prd 里对齐概念 → 然后才写代码。
> 反过来（先写代码后补文档）等于让代码当真相、文档当注释 —— 文档必然追不上。

| 步 | 做什么 | 判据 |
|---|---|---|
| **① 落任务** | 需求如果是明确的 plan/todo，**先写进 [plan.md](plan.md)**（带 ID + 做完的标志），再动手 | plan.md 里有这一条 |
| **② 对齐文档** | 如果是**新需求 / 新概念**，先改 [prd.md](prd.md)（名词、概念、应该是什么）；涉及「为什么这么选」再动 [spec.md](spec.md) | 文档没对齐不写代码 |
| **③ 编码 + 注释** | 写代码，**同时**把规则变更写进注释（代码是真相，注释是它的一部分） | 改代码不改注释 = bug |
| **④ 提交时闭环** | commit 信息带 `plan <ID>`；提交前跑 `pnpm check`；然后 `pnpm plan:sync` 按 git 把 `- [ ]` 勾成 `- [x]` 并归档进「已完成」 | `pnpm plan:status` 认得出这条，且没有 🔲 |
| **⑤ 无 commit 的完成项** | 真机实验 / 外部配置 / 决定这类做完也没有 commit 的，在 plan.md 手写一行并标 `[无 commit]` | 这类条目要少 |

### ⚠️⚠️ 注释与文档写「**现在是什么**」，不写「**我的改动史**」

> 用户 2026-10-15 指出：「你这些文档习惯很不好！**你不应该无限制的叠加注释，而是更新**」。
> 这是**流程纪律**，与「重复即错误」是同一条元规则的两种表现。

| ✅ 写 | ❌ 不写 |
|---|---|
| **规则**：这里必须 / 不许怎么做 | 「我原来写成了 X，后来改成 Y」 |
| **为什么**：不这样会出什么错（判据 / 平台事实 / 实测陷阱） | 「我一度以为…」「我第一版…」「我错在哪」「我把它读错了」 |
| **当前口径**（一处，**替换**旧说法） | 叠加「口径改过一次 / 以这条为准 / 别再退回 / 我上一轮…」 |

⚠️ **改口径 = 改那段注释**，不是**在它后面再加一段**。叠着的"历史层"会让下一个人读到三份互相矛盾的规则，
而分不清哪份是现行 —— 那正是"重复即错误"要防的东西。
⚠️ **用户的抱怨原话可以留在 [plan.md](plan.md) 的任务描述里**（那是需求来源），**不进代码注释**。
⚠️ 平台/实测**陷阱**要留（「`insert().ignore()` 的 affectedRows 恒为 0」那种）——
那类是**判据**，不是我的弯路；判据不会过期，弯路会。

⚠️ **commit 里的 `plan <ID>` 表示「这条任务完成」** —— 只是**记录**一条任务、或改计划本身的提交
**不要挂那个 ID**（写成 `chore(plan): 新增 B14`）。否则 `plan:sync` 会把刚记下的任务立刻勾成完成。

### ⚠️⚠️ 验证脚本不许清库（一次真实事故，写在这里不许再犯）

**本机 dev 库（容器 `jushuo-db`）与开发者工具 / 真机联调是同一个库** ——
你在脚本里删的**不是「你的测试数据」，是用户的参与记录**。

真实发生过：验证脚本为了「跑完清干净」执行了 `DELETE FROM participations`
加「按 user 循环删 submissions」（等于全表删），把本机所有参与记录、挑战记录、
榜单、连战一次清光 —— 首页数字全变 0，而那是数据真的没了，不是显示问题。

**规矩**：

1. 临时数据必须**能精确定位**：专用 id 前缀（本仓库约定 `z…`）或专用测试用户；
2. 清理时**只删自己造的那些行**：`WHERE id IN (…)` / `WHERE user_id = <测试用户>`；
3. **绝不允许** `DELETE FROM <表>`、`TRUNCATE`、或按 user 循环删全量；
4. 要看「空库」效果就**另起一个库/容器**，别拿共用库开刀。

⚠️ 万一真删了：MySQL 侧 `binlog_format=ROW` + `binlog_row_image=FULL` 是可以救的 ——
DELETE 事件带完整 before-image，用 `mysqlbinlog --base64-output=DECODE-ROWS -v` 还原成 INSERT；
`participations` **不用救**（派生索引）：`pnpm db:participations --apply` 重建即可。
**提交信息格式**（scope 里挂任务 ID）：

```
feat(plan B1): 清掉旧额度时代的残留
fix(plan C3): prod 建库后迁移 0031 才跑得通
```

**⚠️ 提交 ≠ 推送 —— 这两个动作性质不同**（`plan:status` 会分别标出来）

| 动作 | 是什么 | 影响 |
|---|---|---|
| 改工作区 | 草稿 | 无 |
| `git commit` | **记账** | 幂等、可回滚；**不影响远程、不影响部署** |
| `git push` | **发布** | ⚠️ push 到 `dev` / `main` 会触发 `.github/workflows/deploy.yml` **真的部署**到对应云环境（只有纯 `**.md` / `docs/**` / `apps/miniprogram/**` 的改动不触发） |

⇒ **记账用 commit，发布才 push。**
**权限边界（明确写死）**：AI agent 的操作权限**到 `git commit` 为止**；
`git push` **只能由人来决定** —— 因为 push 就是发布（见上表），
不能让一次「整理记录」的动作顺手把线上改了。
`pnpm plan:status` 读的是**本地** git 历史，但它会把「已推送 / 仅本地」分开标 ——
因为仅本地的 commit 只在**这台机器**上成立，换一台机器或 CI 就是另一个答案。

**「已完成」由 git 派生，不手写。** plan.md 里 `- [ ]` = 未完成、`- [x]` = 已完成；
`pnpm plan:status` 扫提交信息里的 `plan <ID>`，把每个任务对上它的 commit（时间 + sha + 推送状态），
`pnpm plan:sync` 再据此**回写** checkbox 并把整行搬进「## 已完成」段。
⇒ `[x]` 是 git 的**投影**，不是第二份真相；人只写 `- [ ]`，机器只写 `[x]`。
天生没有 commit 的完成项（真机实验 / 外部配置 / 决定）手写进「已完成 · 无 commit」段。

---

**人怎么派活（你不需要维护任何格式）**

你只要说清**要什么**和**做完的标志**；其余（任务 ID、分支、commit 消息、计划勾选）都是 agent 的事。

| 你说 | 我做什么 |
|---|---|
| 「**加任务**：…」 | 只落进 [plan.md](plan.md)（`- [ ]` + ID + 做完的标志），**不马上开工** |
| 「**做 B1**」/「把 B1 做了」 | 移到「在做」→ 编码 + 注释 → 提交带 `plan B1` → `pnpm plan:sync` |
| 「**新需求**：…」 | **先对齐 [prd.md](prd.md)**（名词 / 概念 / 应该是什么），回来跟你确认，再落任务、再动代码 |
| 「**问**：…」/「看看…」 | 只回答 —— **不落任务、不动代码** |
| 「**并行**：A 和 B 一起做」 | 按下面「多任务并行」开 worktree；碰公共面（`shared` / 迁移）的仍然串行 |

**你要决定的只有三件**：① 优先级（先做哪条）② **push（什么时候发布）** ③ 产品判断（plan.md 的 A 组）。

**每次任务的固定回路**（你能看到的）：

1. 我回一句「已记 B10 …」—— 任务落进 plan.md；
2. 我做完给你结论 + 改了哪些文件；
3. 我 `git commit`（带 `plan <ID>`）→ `pnpm plan:sync` 勾选并归档；
4. 你随时 `pnpm plan:status` 看全局（任务 × git 证据 × 有没有推），`git log --grep 'plan B1'` 看细节；
5. 你说「发」我才 `git push`。

> ⚠️ **不要顺手塞「顺便也把…」**：按流程每条任务都要落一行 + 一次提交，
> 「顺手做的」会成为没记账的改动（历史上那 120 个没挂 ID 的 commit 就是这么来的）。
> 要带就单独说一条，我拆成两条任务。

---

## 多任务并行（冲突只在四个地方）

> 并行的难点不是「合并冲突」，而是**互相覆盖**：两个任务在同一个目录改文件，
> 后保存的赢，而且**当场没有任何报错**。所以先隔离工作区，再谈合并。

| # | 冲突面 | 为什么 | 怎么消 |
|---|---|---|---|
| ① | **工作区**（文件互相覆盖） | 同一目录两个任务同时改 | **一个任务一个 worktree**：`pnpm task:start B9` → `.worktrees/wt-B9`，分支 `feature/B9` |
| ② | **迁移**（序号 + journal + snapshot） | drizzle 的迁移**全局有序**：两个分支各 `db:generate` 一次会抢同一个序号，`_journal.json` 与 snapshot 必冲突 | **串行资源**：同一时刻只允许一条在飞；后合并的那条**删掉自己那份重新 generate** |
| ③ | **单一真相文件**（`shared` 的公共类型 / 函数、`plan.md`） | 它们被设计成「只有一处」，天生是热点 | 改公共面的任务**不与任何任务并行**（先合它，别人再 rebase）；`plan.md` 只**追加**自己那一段 |
| ④ | **运行时资源**（MySQL `:5544`、API `:8899`、容器名 `jushuo-*`） | 两个 worktree 都跑 `pnpm dev:docker` → 端口 / 容器名撞车 | **只有一条任务线跑 Docker**；其余只跑 `pnpm check` |

**一条规则**：并行度 = **互不相交的写入面**。分不清两个任务的写入面是否相交，就别并行。

### `plan.md` 是最容易撞的文件

`pnpm plan:sync` 会**整段重建**「已完成」段（把 `[x]` 行搬进去）。两个分支各跑一次 ⇒ 合并必冲突，还可能丢改动。

- 任务分支：**只追加**自己的 `- [ ]` 行，**不要**跑 `plan:sync`。
- 合并进 `dev` 之后，**在 dev 上跑一次** `pnpm plan:sync`，单独提交。

### 合并与发布

`dev` / `main` 是 **push 即部署**（带 `AUTO_MIGRATE`；**部署不灌库**，见 §4.5）—— 所以**合并即发布**。
> ⚠️ 2026-09 实况：**CI 那条路当时产不出版本**（push 到 dev 没有新版本），
> 期间一直用 `pnpm deploy:dev` 手动发布；这条待查（见 plan C9）。
> ⚠️ 另外 `pnpm deploy:prod --reset` 已被**硬拦**（它会 DROP 生产库，而部署带 `--noConfirm`）。
多个任务并行完成时：

1. 先合「碰公共面」的那条（`shared` / 迁移）。
2. 其余依次 `git rebase dev` 再合并（每次合并触发一次部署，`concurrency` 保证串行）。
3. 想**一次发多个任务**：先合到 `integration/<批次>` 分支跑 `pnpm check`，绿了再一次合进 `dev`。

> ⚠️ `feature/*` 分支 push **不部署**（见 §4.2）—— 所以任务分支推到远端备份是安全的；
> 但按规矩 **push 由人决定**，agent 只 commit。

---
## 仓库与分支（开工前第一件事）

远端：<https://github.com/brickhu/jupin>（public）

| 分支 | 用途 |
|---|---|
| **`dev`** | **日常开发都提交在这里**。开工前先 `git switch dev` |
| **`main`** | 只从 `dev` 合并，不直接在上面提交。它是 GitHub 默认分支 |

```bash
git switch dev                      # 开工
# …改动…
git add -A && git commit -m "feat: …"
git push                            # 推到 origin/dev
git switch main && git merge dev && git push && git switch dev   # 合主线
```

> ⚠️⚠️ **部署取「当前工作区」，跟 git 与提交状态完全无关**：`pnpm deploy:dev` 把仓库根当场打包上传
> （`run:deploy --targetDir .`），小程序上传读本地 `dist/`。要线上是某分支，先切过去、工作区干净，再部署。

---

## 常用命令（都在仓库根执行）

| 命令 | 作用 |
|---|---|
| `pnpm install` | 装依赖（pnpm workspace） |
| `pnpm typecheck` / `pnpm test` / `pnpm build` | 全仓类型检查 / 测试 / 构建（`pnpm -r …`） |
| `pnpm check` | 上面三样 + **文档检查**（`pnpm check:docs`）+ **plan 闭环检查**（`plan:status --strict`） |
| `pnpm plan:status` / `pnpm plan:sync` | 打印任务 vs git 证据 / 按 git 回写 plan.md 的 checkbox（**唯一会改 plan.md 的模式**） |
| `pnpm dev:docker` | 起 db + api（`docker compose --profile full up -d --build`，自动迁移 + 种子） |
| `pnpm audio:envelope --env dev`（`--apply` 才写） | 给**已经有标准音**的句子补**响度包络**：逐句调 `POST /api/admin/articles/{id}/envelope`，服务端从对象存储重算（不重新合成、不花钱）。⚠️ 新音频不用跑 —— 收音频时已经自动算，见 prd §8.3。 |
| `pnpm covers:fetch --env local`（`--apply` 才写） | 给句子补**封面**（B154）：LLM 按句义出检索词 → Pixabay/Pexels 搜索 → **下载到本地** → 上传静态存储 → 写 `articles.cover`。需要 `PIXABAY_API_KEY` 或 `PEXELS_API_KEY`；dry-run 只打印检索词。 |
| `pnpm tags:reclassify --env dev`（`--apply` 才写） | 给**存量句子**按 12 个共鸣标签重新归类：只把新标签**追加**到旧标签后面；一个都不符合就**不补**（旧标签原样保留）。dry-run 先看分布/拒收名单。⚠️ 新内容由管理台生成时自带，不用跑。见 prd §7.5a 与 B139。 |
| `pnpm tips:backfill --env dev`（`--apply` 才写） | 给**已有句子**补**语法建议**（`tips` 里 `kind='grammar'` 的条目）：只为缺的句子调 LLM（每批 8 句），每句一条、中文 ≤60 字、只讲一个结构；已有 grammar 的跳过（`--force` 才重写）。⚠️ 新内容由管理台生成时自带，不用跑；见 §1.4 与 B136。 |
| `pnpm audio:timing --env dev`（`--apply` 才写） | 给**已经有标准音**的句子补**逐词时间戳**：只读本机 TTS 缓存（Qwen / Fish 两代），先按缓存键、没命中再按**词序列**匹配（合成参数变过但音频同源的情况），**绝不调引擎**。核对用"条数 = 词数"。见 prd §8.3 与 B134。 |
| `pnpm docker:timing` | ⚠️ **老内容专用**：在 api 容器里用 **Fish** 的对齐把逐词时间戳落成 `content/audio/<id>.json` —— 只对**Fish 生成的那批音频**成立。⭐ 新句子不用它：管理台生成时已把 Qwen 的对齐写进 `articles.timing`（见 §1.4）。 |
| `pnpm docker:audio` / `:apply` | 在 **api 容器里**对账标准音：`docker compose exec` 跑 `tools/generate-standard-audio.ts`（默认只报告，`--apply` 才调用 FishAudio 生成，**按量计费**）。⚠️ 内容工具链的依赖已经装进开发镜像（`Dockerfile.development` 多了 `tools/pipeline/package.json`），宿主机不需要 node_modules / macOS `say`。 |
| `pnpm dev:docker:logs` / `:ps` / `:down` / `:reset` | 跟日志 / 看状态 / 停 / 推倒重来（删卷重建） |
| `pnpm dev:mp` / `pnpm dev` | 小程序 esbuild --watch / 本机直跑后端（配合 `pnpm db:up`） |
| `pnpm --filter @jushuo/miniprogram build` | 构建小程序产物 → `dist/`。⚠️⚠️ **必须走 `build-atomic.mjs`**（先建到 `dist.tmp`，成功才同步进 `dist/`）——
| | 它同时守住两件事：① 失败时 `dist/` 原样保留（**不留半成品**，否则工具会报 `path ./uno.wxss not found` 这种指向源码的假错）；
| | ② **原地逐文件同步，不换目录**（先建后换目录会让开发者工具的监听绑到一个已被删除的 inode 上 ⇒ **改了源码、重新编译，界面一模一样**，2026-09 查了很久）。 |
| | 平时**根本不用手动构建**：工具点「编译」会自动跑 `beforeCompile: node build-atomic.mjs`。 |
| `pnpm db:up` / `pnpm db:down` | 只起 / 停 MySQL 容器 |
| `pnpm db:generate` / `db:migrate` / `seed` / `seed:arena` | 生成迁移 / 跑迁移 / 灌种子 / 灌开发竞技场 |
| `pnpm pipeline`（`… run --from 04 --to 09`） / `pnpm content:audio` | 内容流水线 / 本地补标准音 |
| `pnpm admin` | **内容管理台**（唯一的人工内容入口）→ `http://127.0.0.1:4983` |
| `pnpm db:info` / `db:info:prod` | 查云库真实地址 / 版本 / 状态 |
| `pnpm deploy:dev` / `deploy:prod` | 部署到云托管 dev / prod |
| `pnpm seed:cloud` / `seed:cloud:prod` | 给云库灌种子（走外网地址，见 `4.6） |
| `pnpm dev:unlock` / `dev:unlock:status` | 本地账号置会员 / 只看状态（见 `3.6） |

---

## 架构为什么这样切

**云端只买「一个分数」**（`score(audio, refText) → number`，其余端侧自建）、**高频动作边际成本为 0**（录音/重录本地无限，提交检测是唯一花钱处）、**榜单用云端分、个人参考用端侧分**。
完整论证在 spec.md 第一节与 prd.md，实现见 `apps/server/src/engines/` 与 `packages/shared/src/`。

---

# 一、仓库结构

pnpm workspace monorepo。**正文与音频的真相是 `content/`（不在库里）**。

```
jupin/
├── AGENTS.md  plan.md  prd.md  spec.md
├── package.json  pnpm-workspace.yaml  tsconfig.base.json
├── docker-compose.yml        # ⭐ 本地 MySQL + API
├── .dockerignore             # ⚠️ 云托管按它裁剪上传；目录要写 dir/**（带点目录不会被自动展开）、绝不写 ! 否定规则
├── content/                  # 静态内容：articles/<id>.json · audio/<id>.mp3 + <id>/wN.mp3 · misc/
├── packages/shared/          # 唯一共享包：类型 / 常量 / 纯函数（含端侧音频算法）
├── apps/{miniprogram,server}/
└── tools/
    ├── pipeline/             # 内容生产流水线（离线）
    ├── admin/                # 本地内容管理台（句库管理 · 127.0.0.1:4983）
    ├── deploy-cloud.mjs  cloud-db-info.mjs  seed-cloud.mjs  gh-secrets.mjs  dev-unlock.mjs  wipe-history.mjs
    ├── env.mjs               # ⭐ 环境变量分层加载（唯一入口）
    └── iconfont/              # 图标生成器（Iconify → CSS mask 图标，产物 src/icons.wxss）
```

## 1.1 小程序端 `apps/miniprogram/`

```
apps/miniprogram/
├── project.config.json          # miniprogramRoot: "dist/"
├── build.mjs                    # esbuild 打包 + UnoCSS 生成 + 静态拷贝 + es2017 守卫
├── uno.config.mjs  wxss-lint.mjs  wxml-handlers.mjs
└── src/
    ├── app.ts / app.json / app.wxss / icons.wxss   # icons.wxss 由 tools/iconfont/build.mjs 生成
    ├── pages/                   # index · reading · arena · challenge · join · profile
    │                            #   me/{streak,energy,challenges,participations,edit-user}
    ├── pages/tags · pages/browse # 标签名录 / 浏览句库（公开：标签+难度切换 + 无限滚动）
    ├── components/              # nav-bar · user-sheet · arena-card · submission-card · audio-button · profile-form
    ├── lib/                     # api/ · audio/ · content/ · store.ts · join.ts · nav.ts …
    └── typings/
```

| 摩擦点 | 后果 |
|---|---|
| 小程序不解析 `node_modules` 依赖树 | workspace symlink 会让「构建 npm」失灵 |
| 无打包器 | WXML/WXSS/JSON 需单独拷贝 |
| 真机引擎不保证支持新语法 | 产物必须降到 ES2017，见下 |
| 有状态模块必须**外置** | 内联会被每个页面各求值一次 →「全局 store 不全局」 |

**⚠️⚠️ `build.mjs` 的 `target` 绝不能高于 `es2017`**：`project.config.json` 里 `es6` / `enhance` 虽然开着，
但那只是**开发者工具的降级**，不能当真机的保证；`??` / `?.` 一旦漏进产物，**真机解析直接抛 `SyntaxError: Unexpected token ?`，而模拟器完全正常**。
不更低是因为 esbuild 无法把 `async/await` 降到 ES5。`assertNoModernSyntax()` 构建后复查，残留即**退出码 1**，别绕过。
（不用 Taro/uni-app：核心是音频处理与高频上色动画，跨端框架恰在这里最易出坑，且不做多端。）

**⚠️ 平台侧的**一次性**配置（不在代码里）**：点词发音走**微信同声传译插件**（`WechatSI`，免费，
实现见 `src/lib/audio/tts.ts`）。要它能用，必须先在
**微信公众平台 → 设置 → 第三方设置 → 插件管理 → 添加插件** 里搜「微信同声传译」并添加；
`app.json` 的 `plugins` 只是**声明**，不等于已授权。没添加时 `requirePlugin` 会抛错 ——
界面会把这句话直接显示出来（"插件没生效：请…"），而不是静默无声。

**样式方案 UnoCSS（已接入）**：WXML 不能调用 JS，所以「在 JS 里算类名」的方案（StyleX / CSS-in-JS）都要多搭一层 `data` 桥接；
UnoCSS 走「构建期扫源码 → 静态 WXSS」，运行时零开销。`uno.config.mjs` 配 `downgradeColorSyntax` + `assertWxssSafe`；
`build.mjs` 的 `buildUnoCss()` 扫 `src/**/*.{wxml,ts}` → `dist/uno.wxss`；`src/app.wxss` 顶部 `@import "./uno.wxss"`。
⚠️ 两个静默失效的坑：① 变体分隔符是 `__`（写 `hover__bg-gray-100`，**不是** `hover:bg-gray-100`，也别用 BEM 的 `block__element`）；
② UnoCSS 66 输出 CSS Color 4，产物必须过 `downgradeColorSyntax()`，否则老 WebView 整条颜色声明丢弃。
间距刻度：1 单位 = 8rpx（`p-4` → `32rpx`）。
**⭐ 标准是「原子优先」**：新写 / 改动的 UI 一律用工具类，WXSS 只留五类原子类表达不了的例外
（`ui-button` 的变量机 / `color-mix` 同属性降级 / `:host` / safe-area 双声明 / 平台默认皮肤重置）——
规则与取值换算见 [docs/research/styling-decision.md](docs/research/styling-decision.md) 的「用法定调」。
⚠️ 存量组件仍是手写语义类（**本轮不重写**，改到哪块换哪块）；
⚠️ 组件模板用工具类时，它的 `.json` 必须有 `styleIsolation: "apply-shared"`，否则工具类**静默不生效**。

**⭐ 图标与包体积（硬规则，别只靠记忆）**：
- **全站图标的唯一设计源是根目录 `.icons.json`**（通过 icon 工具读写）。发布产物
  `src/icons.wxss` / `src/lib/icon-names.ts` 由 `tools/iconfont/build.mjs` 生成，**不许手写
  `<svg>` / iconfont / 第三方图标库**，也不许把同一个图标在别处再抄一份。
- **`tools/iconfont/build.mjs` 的 `ICONS` 是发布子集（唯一名单）**：新增图标先在 `.icons.json`
  找到（缺失就通过 icon 工具补），再在 `ICONS` 加一行（iconify 名 / local 文件 / `use` 备注），
  跑 `node tools/iconfont/build.mjs`；WXML 里只写 `<ui-icon name="…">` / `<ui-button icon="…">`
  的 **iconify 原名**（不是类名/别名）。删功能时**同步删 `ICONS`** 并重跑生成。
- **每次新增界面都要先过这一条**：有没有现成图标可复用？加进去会让 `icons.wxss` 涨多少？
  当前预算守卫在 `icons-wxss.test.ts`（≤ 40 个 / ≤ 55KB），超了先说明理由；
  页面里手写 `<svg>` / `data:image/svg+xml` 会被同文件的守卫直接拦下（`lib/ring.ts` 进度环除外）。
- **分包**：二级页优先放 `app.json` 的 `subpackages`，主包只留首屏必需页（首页 / 句子详情 / 加入）。
  新增页面必须同时更新 `pages` 或 `subpackages`；`app-config.test.ts` 会核对声明与源码文件。
- **发布构建必须压缩**：`build.mjs` 的 `minify: !WATCH` 不能关掉（watch 才保留可读产物）；
  否则主包会从 ~0.9MB 回到 ~1.7MB。

**⚠️⚠️ WXML 注释只活在源码里，产物里一条不剩**：小程序编译器对 WXML 注释的处理**不是删掉**——
它可能留成文本节点/空白节点，于是注释里写给工程自己的话（「本轮先不做」「别加回来」）会有机会**显示在页面上**。
所以 `build.mjs` 的 `stripWxmlComments()` 在拷贝之后把 `dist/**/*.wxml` 的注释全删掉；
`src/**/*.wxml` 照旧保留注释（改代码的人要看它），`src/wxml-comments.test.ts` 盯着产物那条。
⇒ 写注释照旧写，但**别把任何"界面上的字"依赖注释承载**。
⚠️ WXML 注释里还有两条硬规矩（构建期检查会拦，见 `wxss-lint.mjs`）：
① **不许出现反引号**（WXSS/WXML 编译器不认这个字符，报错且整份样式不生效）—— 用「」代替；
② 写给工程自己的说明**统一用 `<!-- -- 给改代码的人 -- … -->` 起头**：
   这类说明最容易误读成"界面上要显示的一句话"，起头标记让它一眼可辨（产物里反正会被删掉）。

## 1.2 后端 `apps/server/`

```
apps/server/
├── src/
│   ├── index.ts  env.ts
│   ├── routes/              # auth · articles · submissions · uploads · leaderboards · participations · user · pay · shop · media · public
│   ├── engines/             # ⭐ ScoreEngine 薄适配层（types · xfyun · mock）
│   ├── services/            # submission · scoring · streak · cookies · energy · content … 的业务逻辑
│   │                        # ⚠️ growth.ts / growth-rank.ts 已随三维成长值删除
│   ├── storage/             # local / wxcloud（可替换接口）
│   ├── db/                  # Drizzle schema + migrations + seed
│   └── lib/
├── build.mjs                # esbuild 打成单文件（原因见 `4.0 坑 ④）
├── Dockerfile               # 正式构建
├── Dockerfile.development   # ⭐ 实时开发用
└── docker-entrypoint.dev.sh # 迁移 → 种子 → tsx watch
```

⭐ `engines/` 是唯一花钱的地方：`score(audio, refText)` 的适配层，可整体替换。本地把 `ENGINE=mock`（见 [.env.local.example](.env.local.example)），不烧额度。

## 1.3 内容流水线 `tools/pipeline/` —— ⚠️ **只有第 ④ 步（标准音）是真的**

```
tools/pipeline/src/   cli.ts · steps/（一步一文件） · lib/（fishaudio · ecdict · llm · article-id · article-meta · audio-assets）
```

⚠️⚠️ **现状要说清，别被"9 步流水线"这个说法误导**：`listSteps()` 里 ①–③ 与 ⑤–⑨
**全是 `stub()`**（只 `console.log('TODO')`），真正有实现的只有 **④ 标准音**。
而且第 ⑨ 步"入库"从来没建过 —— 这也是为什么历史上"入库"只能靠扫 `content/articles/*.json`。

- **lib/ 才是这套东西的价值所在**，而它现在是 **admin 在用**：
  `article-meta.ts`（LLM 出难度标签/tips/两句文案）· `word-info.ts`（词表）· `fishaudio.ts`（TTS）
  · `audio-assets.ts`（生成整句标准音）。
- ⇒ 所以内容生产的入口是 **`pnpm admin`**（见 §1.4），不是这个 CLI。
  这个 CLI 里剩下的部分属于"待清理"（见 [plan.md](plan.md) 的 C12/C4）。

## 1.4 本地内容管理台 `tools/admin/` —— **内容的唯一人工入口**

```
tools/admin/   server.ts（node:http：生成任务 + 静态文件 + 登录） · web/（无构建） · .state.json（会话密钥，gitignore）
```

句库管理：列表 / 搜索 / **批量新增（LLM + TTS）** / 编辑 / 发布 / 下架。
环境**在登录页选**（`local` / `dev` / `prod`），选的是**服务端地址**，不是数据库地址。

### ⭐⭐ 它怎么写入（2026-09 定的分工，别改回去）

```
admin（本机那台）把活干完：LLM 出内容字段 + TTS 出整句标准音（英/美两条）+ 转码
        │
        └──▶ 调服务端接口：PUT  /api/admin/articles/:id         写句子各列
                          POST /api/admin/articles/:id/audio   传 mp3 + `voice` → 对象存储 + audios 条目
                                                               **并算该条目的响度包络**（prd §8.3）
                          POST /api/admin/articles/:id/timing  写某音色的逐词时间戳（对齐只在合成那一刻有）
                          POST /api/admin/articles/:id/envelope 重算某音色的包络（回填 / 修复，幂等）
```

⚠️⚠️ **admin 不直连数据库**，两个理由，第二个更硬：
1. **连不上**：dev/prod 的库没开外网地址（实测 `IsOpenPubNetAccess=false`），本机只有 local 能连 ——
   而"这个库在不在公网"是运维决定，不该是管理台的前置条件；
2. **两套写入逻辑**：它原来自己写 `insert/update(articles)`、还写本机 `content/articles/*.json`，
   而服务端也写同一批表 —— 两份必然分叉（真实案例：标签顺序，admin 读关联表拿到字母序，
   保存时把正文里的顺序改掉了）。

⇒ **写入只有一条路：服务端**。admin 只是它的一个客户端。
⚠️ 读（列表 / 详情）**仍走库**：那是"看"不是"改"，而分叉只发生在写入侧。
   ⚠️ 排期那一处写入也已经随 `schedules` 表一起删掉了（见 §1.5）。

### 鉴权：`ADMIN_TOKEN`（一把共享口令）

- 服务端：`/api/admin/*` 用 `ADMIN_TOKEN` 做 Bearer 校验，**没配 = 503、配错 = 401**
  （绝不"没配就放行"）；常数时间比较（`timingSafeEqual`）。
- ⚠️ 它**不是**用户身份那套，也不进 `authMiddleware`：那是"某个用户"，这是"运营侧的一把口令"——
  混在一起会让"谁能改全站内容"取决于某个用户的登录状态。
- 令牌放 `.env.local` / `.env.dev` / `.env.prod`（**各用各的**，共用一个等于把本机口径带上去）。
- 管理台还要知道自己去哪找服务端：**`ADMIN_API_URL`**（同一个键名，值由 `.env.<env>` 决定）。
  ⚠️ 这里踩过一次"命名"的坑：原来是 `ADMIN_SERVER_URL` / `ADMIN_DEV_URL` / `ADMIN_PROD_URL`
  **三个名字**——而环境明明已经由**文件**区分了 ⇒ 加一个环境就要多一个键名，
  且"该配哪个"得先读代码才知道。**一个概念一个键名**（用户 2026-09 指出）。
  ⚠️ 只有 `local` 有兜底（`127.0.0.1:<API_PORT>`）；dev/prod **必须显式配** ——
  猜地址的失败方式是"连到别的环境去改了内容"。
- ⚠️⚠️ **改动服务端环境变量时，必须同时改 `tools/deploy-cloud.mjs` 的 `params`** ——
  那个脚本不是"把 .env 全量传给服务"（只显式列关键键）。漏掉的症状是"本机配好了、云上却是 503"
  （`ADMIN_TOKEN` 与 `SEED_ON_START` 各踩过一次）。

### 批量新增（三步，刻意分开 —— 理由见 [spec.md](spec.md) 第九节）

① **拆分并纠错** —— 拆段是**代码按空行**做的（`shared/paragraphs.ts`，一段 = 一条，接受超长句），
   LLM 只负责**纠错 + 译文 + 难度标签（A1..C2，按四条思路定）+ 挑战宣言 challenge + 学习建议 tips + 标签**
→ ② 候选列表**勾选 / 就地改**（库里已有正文的条目默认跳过）→ **生成入库（草稿）**（fish 出整句标准音）
→ ③ 入库列表（id + 链接 + 状态）**勾选后批量发布**。
⚠️ **TTS 是唯一按量花钱的一步**，所以放在人看过「拆得对不对」之后。
⚠️ 生成出来的永远是**草稿**（`is_active=false`）：上线是另一个动作，要人点。

详见 [tools/admin/README.md](tools/admin/README.md)。

## 1.5 句子的数据模型 —— **它是 `articles` 表上的一组列**

⚠️ 这一节是 2026-09 拆列之后的事实。**拆之前**正文是一份 JSON
（先在仓库的 `content/articles/*.json`，后来搬进 `articles.content` 一列）——
那种"一份 JSON 混着源数据、派生值、甚至重复的 id"的形状已经取消。

| 列 | 是源还是派生 | 说明 |
|---|---|---|
| `id` | — | 内容 hash（`sha256(text)` 前 16 位）。**不在别处重复存** |
| `text` | **源** | 句子原文 —— 这道题的根，一切派生值的源头 |
| `translation` | 源 | 译文 |
| `lang` | **源** | ISO 639-1（`en`；将来 `ja`）。入库后不可改 |
| `tags` | **受控多值** | 内容侧词表里选（后续单独定）；顺序有意义 |
| `challenge` | 源 | 挑战宣言（兼分享卡标题，≤18 字）|
| `tips` | **派生** | 学习建议 `[{kind:'reading'|'grammar', text}]`（朗读 / 语法…）|
| `words` / `links` | 源（结构化）| 词表（逐词音标/重音/音节/技巧）与词间连读标注，与正文逐词对齐 |
| `difficulty` | **源（LLM 直出）** | CEFR 标签 `A1`..`C2`。⚠️ 不再由三个判据分算（`scores` 已删）|
| `is_active` | **源** | 上线状态。⚠️ **全仓库唯一一个"列才是真相"的字段** |
| `theme` | 派生 | `themeFromHash(id)` 纯函数；存列只为省一次计算 |
| `audios` | **派生** | `[{voice, key, durationMs, timing}]` —— 一个音色一条；timing（逐词时间戳 + 响度包络）挂在条目上 |

写入方只有一处：`services/article-content.ts`（`contentColumnsOf` / `saveArticleContent`），
由 `/api/admin/*` 与部署灌库共用 —— 由 `domain-write-guard` 机器守着。

### 音频放哪

- **标准音（参考音频）**：由 admin 在本机生成 → 经 `/api/admin/articles/:id/audio`
  进**对象存储**；key 记在 `articles.audios[].key`，服务端按它给 fileID。
  ⚠️ 运行时**不再依赖仓库里的 `content/audio/`**（那只是历史内容的来源）。
- **用户录音**：小程序直传对象存储（dev/prod）或 `/api/uploads`（local）。

### 日期不是内容的一部分

⚠️⚠️ `schedules` 表与**接口**（"哪一天读哪一句"）**2026-09 全部删除**：
`GET /api/schedules/:date`、admin 的排期面板、以及 `GET /api/schedules` 这个**路径**都删了。
替代关系只有两条，别再往回长：

- **"今天读哪一句"** → `GET /api/articles/today?uid=<id>`（**公开**，uid **可省略 = 匿名**）：
  以 **24 小时**为单位（`users.today_article_id` + `users.today_assigned_at`）、
  **按这个用户的难度档**推荐一句（`services/recommend.ts`），返回 `{ date, item }` ——
  `item` 是**纯句子数据**（标准 ArticleCard）；`date` 是服务端的今天，**只用于端侧按天缓存**。
  ⚠️ 匿名（不带 uid / uid=0）：**A1 档里随机 + 按参与人数加权**挑一条，且**不写任何用户行**。
  ⚠️ 它**不在 `/api/user/*` 下**（2026-09 改）：公开可读，所以游客首页也有今日卡。
  ⭐ 「我今天在这句上的战绩」是**另一件事** → `GET /api/user/participation/{articleId}`
  （鉴权，返回 ParticipationRecord；**没参与过 data 为 null**）。
- **"最近上线了哪几句"** → `GET /api/articles/latest?limit=N`（**公开**，数据源一直是 `articles` 句库，
  与排期无关）。返回 `{ date, items }`（date 同样只用于端侧按天缓存）。
  ⚠️ 2026-09 从 `/api/articles?latest=N` **独立成一条地址**。
- **"句库里有哪些句子 / 按标签难度筛"** → `GET /api/articles`（**公开**，通用查询）：
  `tags` / `difficulty` 逗号分隔**任一命中**、`sort=date|participants`、`limit` 默认 50（1..100）。
  返回 `{ items }` —— **不带 date**（这条与"今天"无关，没有按天缓存的需求）。
  ⚠️ 它原来就是「最新上线」，改名独立后 `/api/articles` 空出来做通用查询。
  ⚠️ 它原来就叫 `/api/schedules` —— 名字与内容不符，已随排期一起改名。
- ⭐⭐ **成绩归属不由这些 `date` 决定**：那由服务端在 **`POST /api/user/submissions`** 受理时算
  —— 它**只收它自己的今天**（2026-09 删掉了客户端声明的 `scheduleDate`；
  连战天数本来也不看它，用的是 `dayKey(createdAt)`）。
  ⇒ 端侧不再需要、也不允许拿手机时钟算日期；`today` / `latest` 的 `date` 只喂缓存。
- **"有哪些用户"** → `GET /api/users`（**公开**，用户目录）：
  `sort=joined`（默认，加入时间倒序）| `energy`（能量倒序）、`limit` 1..100 默认 50；
  返回 `{ items: [{ id, nickname, avatarUrl, energy, createdAt, conqueredCount, challengedRounds, streakDays, cookies }] }`，
  只列 `status='normal'`。
  ⚠️ **两查一页**：主查询从 `users` 一行拿齐身份 + 能量 + 连战天数 + 饼干，
  再用**一条** `GROUP BY user_id` 的聚合拿这一页所有人的参与次数 / 挑战回合 ——
  别退化成每行调一次 `challengeStats`（50 行就是 100+ 次查询）。
  ⚠️⚠️ 前缀是**复数** `/api/users`，与鉴权的 `/api/user/*`（单数）**不是一回事**
  （Hono 的 `/api/user/*` 不会兜住它 ⇒ 它在 auth.test.ts 里显式登记为公开）。
  ⚠️⚠️ 它是**唯一一个公开返回 `energy` 的接口**（2026-09 用户明确要求）——
  `/api/profile/{id}` 与 `/api/user/me`「能量只给本人」的边界**没变**，别当先例。
- **"我在哪些句子上参与过"** → `GET /api/user/participations`（一人一句一行）：
  每行带 **`words` + `links` 两个快照**（`ArticleWordItem[]` / `string[]`，见 `participations` 表）——
  ⚠️ **没有 `text` 字段**：句子由端侧 `words.map(w => w.text).join(' ')` 拼出来
  （`words[].text` 含标点，拼起来就是原句）。原文不再是单独一列（2026-09 删掉 `participations.text`）。
  ⚠️ 例外：快照为空（内容缺口，有几篇 `articles.words` 是空的）时才会多一个 `text` 兜底字段，
  端侧判据是 `text ?? 拼 words`。
- ⭐⭐ **「我的」这一族接口 2026-09 收敛成"从 participation 进去"**（别再加并行的入口）：
  · `GET /api/user/participations` —— 我参与过的句子（列表，一人一句一行）；
  · `GET /api/user/participation/{articleId}` —— **这一句**的参与记录（没参与过 = `data: null`）；
  · `GET /api/user/participation/{articleId}/submissions` —— 这一句的**逐次提交**
    （原 `/api/user/article-records?article=`，已删/改名）；
  · `GET /api/user/favorited?articleId=` —— **这一句我收藏了吗**，独立一条。
  · `GET /api/stats/favorite-count?ids=`（**公开**，不带身份）—— **这一句被多少人收藏**。
    ⚠️ 前缀与 `/api/user/favorites`（我的收藏，鉴权）只差一个 `user/`，别混。
    ⚠️ 它是 `favorites` 的**现算 COUNT**（不是冗余计数列，所以不需要 ±1 与对账）；
    靠 `favorites.article_id` 上那个**遗留索引**才快（0039 建外键时自动建、0047 删外键没删索引，
    且**没登记进 schema.ts** —— 见 `services/favorites.ts` 的说明，清索引前先看那里）。
  ⚠️⚠️ **收藏刻意不掺进参与记录**：收藏与"参与"是两件事（**没读过也能收藏**，
    那时 participation 是 null）；混在一起就会出现"按钮变空心、用户以为收藏丢了"。
  ⚠️ 已删 `/api/user/arena-records`（批量「我在这几句上的战绩」）：战绩按句子走
    `participation/{articleId}`，端侧存 store（`lib/participation.ts`），**不再端侧累加**
    （`store.arena` 那套影子已删）。`beatenCount` 端侧现推 = `participantCount − rank`。

⚠️ `submissions.schedule_date` 那一列**留着**：它记的是"这次提交**归到哪一天**"
（历史挑战必须归到那一天，否则昨天那张卡的数字会变）—— 归属信息 ≠ 排期。

## ⭐ 推荐路径：一条命令起全套（Docker / OrbStack）

```bash
pnpm install          # 1. 装依赖
pnpm dev:docker       # 2. 起 db + api（自动迁移 + 自动种子）
pnpm dev:mp           # 3. 小程序 esbuild --watch
```
之后用**微信开发者工具**打开 `apps/miniprogram`（`miniprogramRoot` 指向 `dist/`）。容器自动完成迁移 → 种子（幂等）→ 启动，无需单独跑 `db:migrate` / `seed`。
`pnpm dev:docker:logs` / `:ps` / `:down` / `:reset` 跟日志 / 看状态 / 停 / 推倒重来。


⭐ **本地对象存储是一个命名卷 `jushuo_uploads`**（挂到容器的 `/app/.uploads`）：
标准音、用户录音都在卷里，`pnpm dev:docker:reset` 会把它一起删掉。
⚠️ 从"宿主机目录"切过来的环境要灌一次（一次性）：

```bash
docker volume create jushuo_uploads
docker run --rm -v jushuo_uploads:/to -v "$PWD/.uploads:/from:ro" alpine sh -c "cp -a /from/. /to/"
```

**宿主机直跑**（要打断点调后端时，容器化牺牲的正是 attach 调试）：`pnpm db:up && pnpm dev`。

## ⚠️ 小程序连后端的三个坑

**0. 系统代理 —— 最难查，因为它会骗过 curl。** `curl http://localhost:8899/health` 回 200，但开发者工具请求失败：
macOS 系统代理链到一个「能转发外网、但拒绝转发本地地址」的代理（Clash 类常见），Chromium 内核的开发者工具会走它，`wx.request` 绕不过。

```bash
scutil --proxy                                               # → SOCKSProxy: 127.0.0.1, SOCKSPort: 1081
curl -x socks5h://127.0.0.1:1081 http://example.com          # 200 ✅ 代理本身活着
curl -x socks5h://127.0.0.1:1081 http://localhost:8899       # Empty reply ❌
curl -x socks5h://127.0.0.1:1081 http://192.168.31.131:8899  # Empty reply ❌
```
所有本地 / 局域网地址都被拒答 —— 换地址救不了。修法：① ⭐ 开发者工具 → 设置 → 代理设置 → **不使用代理**；② 系统代理「忽略这些主机与域名」加 `localhost, 127.0.0.1, 192.168.0.0/16`；③ 关系统代理。
⚠️ `curl` 不读 macOS 系统代理，所以「curl 能通」不能证明开发者工具能通 —— 必须用 `curl -x <代理> …` 显式走一遍。

**1. 改用本机局域网 IP。** 地址来自构建期注入（`4.7），配在根目录 `.env.local`：
```
MP_LOCAL_API_URL=http://localhost:8899
# MP_LAN_API_URL=http://192.168.x.x:8899   ← 真机逃生通道，留空即禁用
```
查法 `ipconfig getifaddr en0`；端口取根目录 `.env` 的 `API_PORT`。**真机上 `localhost` 指向手机自己**，必须走局域网 IP。

**2. 开发者工具勾选「不校验合法域名」**（详情 → 本地设置）。⚠️ 开发者工具拿不到麦克风，音频相关一律必须真机。

## ⚠️ 端口冲突

`docker-compose.yml` 的宿主机端口可配，根目录 `.env` 里改：
```bash
DB_PORT=5544    # 容器内 MySQL 始终 3306；本机 3306 被占时改这里
API_PORT=8899   # 容器内服务始终 3000；本机 3000 被占时改这里
```
**两个都改，并让 `.env.local` 的 `DATABASE_URL` 跟着一致**：容器里走服务名 `db:3306`，`.env.local` 那份是给宿主机（`127.0.0.1:5544`）的。

**已验证**：`pnpm -r typecheck` 4 包通过 · `pnpm --filter @jushuo/shared test` · 登录→提交→排名→门禁被拦跑通 · `pnpm --filter @jushuo/miniprogram build` 单文件、无 require 残留、语法降到 ES2017。

---

# 三、本地调试

## 3.1 ⭐ 四层策略（大部分时间不需要全栈环境）

```
阶段 1  纯 UI（零 Docker）：小程序 + MockEngine + 本地 mock —— 日常 80% 时间
阶段 2  `pnpm dev:docker`：真 db + 真 api，验证接口契约、榜单、门禁
阶段 3  真机预览 + 局域网 IP：验证音频分析、播放精度
阶段 4  云托管测试环境：端到端，环境与线上一致
```

## 3.2 ⭐ 音频算法必须是纯函数

`packages/shared/src/audio/` 里只有**零平台依赖**的纯函数（FFT / 重采样 / WAV 编解码；入口注释写明不得 import 小程序 / Node / 浏览器 API）。
⚠️ 实时逐词跟随已下线，DTW / MFCC / VAD / 基频全部删除 —— **改动时别再把它们加回来**。
好处：可在 Node 用 vitest 单测、可在 CI 跑、反馈循环从「改代码→上传→真机扫码→读日志」缩短到 `pnpm test`。小程序里调音频是地狱，能搬出来的全搬出来。

## 3.3 ⭐ Docker + OrbStack（已实测通过）

| 层 | Docker 化 | 说明 |
|---|---|---|
| MySQL / 后端服务 | ✅ 推荐 / ✅ 已实测 | 一键起、可重置；本地与线上同一 MySQL 方言 |
| 内容流水线 | ✅ 能 | 批处理天然适合，交互调试略麻烦 |
| ⚠️ 小程序端 | ❌ **绝对不行** | 微信开发者工具必须跑在宿主机 |

命令见 `二。OrbStack 里能看到 `jushuo-db` / `jushuo-api`。实测：容器构建 ✅ · 连 `db:3306` ✅ · **挂载卷热重载 ✅**（`[tsx] change… Restarting...`，这是方案分水岭）· 端口映射 `0.0.0.0:8899->3000` ✅。
两个细节：① 容器内加载挂载进来的 `.env` + `.env.local`，但**真实环境变量优先级最高**（见 [tools/env.mjs](tools/env.mjs)），故 compose 注入的 `db:3306` 生效；② 宿主机 `API_PORT`(8899) → 容器 3000。
⚠️ compose 里**刻意不设 `ENGINE` / `STORAGE`**（由 `.env.local` 决定）—— 两边都写就是两份真相。

## 3.4 本地调试三条路 —— 以及为什么**不用**官方 VSCode 插件

| 方案 | 模拟器怎么连 | 需要什么 | 结论 |
|---|---|---|---|
| **A. `wx.request` 打 localhost**（本项目采用） | `http://localhost:8899` | 只要 Docker | ✅ 默认 |
| B. 官方 VSCode 插件 | `callContainer` 打本地容器 | VSCode + `weixin-cloudbase` + **Nightly** 开发者工具 + 每服务一个 Dockerfile | ⚠️ 不采用 |
| C. 模拟器直接打云环境 | `callContainer` 打**真实 dev 环境** | 什么都不用，改一行 `MODE` | ✅ 验生产链路用 |

不用 B 的理由：① 它解决的问题我们没有（我们本来就打本地容器）；② ⚠️ **官方明说不支持 WebSocket 调试**，而**讯飞 ISE 流式评测走的就是 WebSocket**；③ 它要求「服务根目录下有 Dockerfile」，与我们「构建上下文必须是仓库根」的 monorepo 结构对不上；④ 代价是 VSCode + 插件 + Nightly 工具。
替代（验生产链路）：把 `apps/miniprogram/src/config.ts` 的 `MODE` 设成 `'cloud'` —— `MODE='auto'`（默认）模拟器→本机、真机→dev；`MODE='cloud'` 模拟器也 `callContainer` 到**真实 dev**（零配置）。

⚠️ **必须记住：本地调试拿到的 `x-wx-openid` 不是真实身份**（官方原文：「和线上获取的用户真实 OpenID 不一致」）。
**这直接决定支付方案**：支付强依赖真实 openid，所以**支付联调必须在真实环境做**（真机 `callContainer`，openid 由微信网关注入）；本地 `wx.request` 只能测逻辑。
> 官方文档第六节「本地打通线上 VPC」（Proxy node 让本地容器访问线上内网资源）在「线上才复现」的数据问题时值得回头看。

## 3.5 ⚠️ 真机调试的网络

手机访问不到 `localhost`（指向手机自己）。开发者工具勾「不校验合法域名」；小程序请求地址写 `http://192.168.x.x:8899`（宿主机局域网 IP）。
Docker 端口映射后局域网设备可正常访问。现实的坑：换 WiFi/网络隔离 → IP 变（内网穿透 frp / cloudflared，或固定 IP）；真机不在同一局域网（内网穿透，或直接部署到云托管测试环境）；**音频必须真机**（无法回避）。
⭐ 更省心：把 dev 后端部署到云托管测试环境，免所有网络问题，环境还与线上一致（`dev` 分支自动部署）。

## 3.6 测试时被门禁卡住 → `pnpm dev:unlock`

```bash
pnpm dev:unlock          # 把本地账号置为会员（会员 = 每天 50 次挑战）
pnpm dev:unlock:status   # 只看状态，不改
node tools/dev-unlock.mjs --user <id>   # 只解锁某一个
```
**置为会员，而不是改额度判断** —— 会员是产品真实机制，用一个已存在的产品路径解锁，好过在生产代码里开 if 口子。
⭐ 正常不需要跑：服务端已把「非生产环境一律给会员」做成不变量（`services/user.ts` 的 `withLocalDevPrivilege`）。本脚本是手动兜底。
⚠️ 安全边界：只连本机 docker 容器里的 `jushuo` 库。容器名 / 账号密码可用 `DEV_DB_CONTAINER` 等环境变量覆盖，默认值只指向本地开发库。

---

# 四、部署与 CI/CD

## 4.0 部署目标：微信云托管（已接通）

| 项 | 值 |
|---|---|
| AppID | `wxc0418392e9116a01` |
| 环境 | dev = `dev-d9gwooc6u41c18bd0` ／ prod = `prod-9gjwc01kcd98d6d1` |
| 服务名 | **`jupin`**（`MP_CLOUD_SERVICE`；写错报 `-601031`） |
| 公网域名(dev) | `https://jupin-219743-12-1258596499.sh.run.tcloudbase.com`（前缀跟服务名走，旧的 `jushuo-…` 已 404） |
| 数据库 | 云托管 MySQL，内网 `MYSQL_ADDRESS`（`10.x.x.x:3306`） |

部署：`pnpm deploy:dev`（= `node tools/deploy-cloud.mjs dev`）。

### ⭐ 真机体验前置清单（模拟器连本机 Docker，真机连云托管 dev，是两套东西；跑不通先照此核对，别改客户端）

| # | 条件 | 怎么查（都看 `/health`，云托管没有日志可看） | 谁来做 |
|---|---|---|---|
| 1 | dev 服务已部署且在跑 | `curl <dev域名>/health` 返回 200 | `pnpm deploy:dev` |
| 2 | 表结构是新版 | `existingTables` 里有 **`articles`**；还是 `arenas`/`arena_entries` 即停在旧 schema | `pnpm deploy:dev --reset` |
| 3 | 句库不为空 | `articleCount` 不为 0 / null | **部署不灌库**（2026-12 定）：句库只由管理台写入 → 先跑 `pnpm admin` 建内容 |
| 4 | 正文文件在镜像里 | `/health?deep=1` 的 `content.ok` = true 且 **`missingCount` 为空** | Dockerfile 已 `COPY content` |
| 5 | ⚠️「开放接口服务」已开启 | `/health?deep=1` 的 `storage.auth` = `ok` | ⛔ 只能在控制台点（见下） |

> 3 与 4 是**两个独立**失败点但客户端表现一样（朗读页「正文加载失败」），故拆成两个字段。
> 4 还会报**差集** `missingCount` / `missingContent`：「库里有这行、镜像里没有它的正文」。非 0 几乎只因内容刚发布进库、镜像没重新部署。
> 客户端读的是镜像里的正文与音频，库里那行只是索引 ⇒ 被轮转抽中的那天全站都会「正文加载失败」。为此 `services/schedules.ts` 的轮转池会跳过读不到正文的句子；
> ⚠️ 但**已明确排期的那天不会自动换题**，所以发布到云环境后要么马上部署，要么盯着 `missingCount`。

**第 5 条是唯一纯人工步骤，且有三件事**（官方四步里前三步缺一不可）：

| 步 | 做什么 | 我们踩的坑 |
|---|---|---|
| ① | 控制台-云调用-**微信令牌权限配置**加接口白名单 | ⭐ 最容易漏；格式是**路径**不是完整 URL，我们要加 **`/_/cos/getauth`** |
| ② | 打开「开放接口服务」开关 | 要开在**本环境**上（有 dev / prod 两个） |
| ③ | **重新构建一次版本** | 官方：「实例扩缩容时**不遵循当前开关，而遵循版本创建时的开关状态**」 |
| ④ | 镜像里要有 shell | 官方：「依赖 shell，无 `sh/bash` 无法正常部署」。我们用 `node:20-alpine` ✓ |

生效判据（官方两个，都做进了 `/health?deep=1`）：① `storage.openapiDns` / `openapiActive` —— 解析到**公网 IP** 说明旁加载 sidecar 不在本实例；② `storage.authError` 里有没有 `x-openapi-seqid` —— 没有即请求没被平台接管。
⭐ 判据 ① 更有信息量（区分「sidecar 不在」与「sidecar 在但请求没匹配」）。两个易混失败：**404 + 空 body + 无 seqid + DNS 是公网 IP** = 完全没被接管；`errcode: 85107` = 走通了但**路径不在白名单**。
`@wxcloud/cli` 没有任何云调用命令，这一步没有命令行途径。

**部署不灌库**（2026-12 用户定）：`SEED_ON_START` 在部署脚本里**显式写成 `false`**，句库只由**管理台 / 后台接口**写入。理由：容器冷启动时偷偷灌一批老句子，会把运营改过的内容顶掉，而且部署日志里看不出来。本地开发不受影响（本机容器走 entrypoint 的 `pnpm seed`，那是开发动作）。

### ⚠️ 七条实测踩出来的坑

**① 必须先监听，再做数据库初始化。** 把 `await waitForDatabase()` 放在 `serve()` 之前是部署失败头号原因：存活探针 `initialDelaySeconds` 只有 2 秒，MySQL 冷启动几十秒，探针在端口监听前狂敲 → `connection refused` → 判失败反复重启。正确：`serve()` 立刻执行，`void initDatabase()` 异步。

**② CLI 没有查看容器日志的命令**（子命令只有 env / function / run / service / storage / version）。所以 `/health` 刻意**始终返回 200** 并回显 `db` / `dbError` / `dbAttempts` / `migrated` / `existingTables`。
它是**存活探针**不是就绪探针：数据库挂了也不能 5xx，否则 Pod 被判不健康反复重启，而你又看不到日志。

**③ 配置错误也不能 `process.exit(1)`**（同理：进程退出 = `connection refused` = 部署失败且看不到原因）。`env.ts` 校验失败时降级为「带错误启动」，把哪个变量错了写进 `/health`。

**④ `tsc` 产物在 Node 跑不起来**：`tsconfig.base.json` 是 `moduleResolution: bundler`，相对导入不带 `.js`（`ERR_MODULE_NOT_FOUND`）；`@jushuo/shared` 的 `main` 指向 `./src/index.ts`，Node 无法加载 `.ts`。→ 服务端用 **esbuild 打成单文件**（`apps/server/build.mjs`），两个问题一并解决，运行镜像也不需要 `node_modules`。

**⑤ `.dockerignore` 的两条硬规矩（2026-09 实测 + 读 CLI 源码重写）**：

**(a) 凡是目录，一律连 `/**` 一起写**（`.git` **和** `.git/**` 都要有）。
`@wxcloud/cli` 打上传包走 `archiver.glob('**/*', {ignore})` → `readdir-glob`，
而 ignore 数组由 `getDockerIgnore()`（gitignore-globs）生成：它把**含 `.` 的模式当文件**、
**不会**补 `/**`（`node_modules` 这种无点的才会被展开成 `**/node_modules/**`），
而 readdir-glob **只过滤条目、不剪枝目录** ⇒ 只写 `.git` 时 `.git/config` 匹配不到，
**目录里的东西全都会被传上去**。实测差距：`.git` 4263 项 → 0、`.uploads` 332 → 0。
**(b) 通配不会自动补**：`.tmp` 匹配不到 `.tmp-ecdict`（`.tmp-*` 这种要显式写）。
**(c) 仍然不要写 `!` 否定规则**（结论保留；但要知道真正让"加了还照样传"的是 (a)，
       不是 `minimatchWithList` —— 那个只在云函数上传路径里用）。

⚠️ 后果不是"包大一点"：上传包撑到 ~100MB 时云端会以 **`create_failed` 静默失败**
（构建日志里连一行报错都没有，排查时极易被带偏到 CI / 镜像 / 配置上）。
⇒ `tools/deploy-cloud.mjs` 现在部署前会按 CLI 真函数量一遍并打印
「文件数 / 体积 / 最大的几块」，>40MB 警告、**>80MB 直接拦下**。健康值是 **~9MB / 540 个文件**。

**⑥ 不要用 `execFileSync` 直接跑 wxcloud 并抛异常**：`error.message` 会拼进完整命令行，其中有 `MYSQL_PASSWORD` 与 `TOKEN_SECRET`，原样打印就把密钥落到终端和日志。`tools/deploy-cloud.mjs` 自己 catch 并只输出脱敏尾部。

**⑦ 接口信封只有一种，任何端点不许破例。** `/health` 曾直接返回扁平 `{ status, engine, ... }`，而其余接口都是 `{ ok: true, data }`；小程序 `request()` 统一按信封解包（`'ok' in body && body.ok`），于是**每次健康检查都被自己判成失败**。
> 教训：当「服务端日志正常 + 前端报失败」同时出现，**先怀疑契约不一致，再怀疑网络**（这个 bug 曾把我们引去查系统代理）。

### 三条硬约束与由此的架构

| # | 约束 | 后果 |
|---|---|---|
| 1 | ⚠️ **请求体上限 100KiB**（超限报 **`-606001`**，不是 HTTP 413） | 音频不能走请求体（20 秒约 640KB） |
| 2 | ⭐ CallContainer 免域名、免备案，openid 从 `x-wx-openid` header 直接拿 | 自建服务器要域名 + 备案 + 白名单 |
| 3 | 容器不支持持久化存储 | 音频/内容必须走对象存储 |

```
① 小程序 wx.cloud.uploadFile → 对象存储直传（无 100KiB 限制，有进度回调）
② CallContainer 提交 { arenaId, fileID }（极小请求）
③ 后端按 fileID 取回音频 → 调讯飞 → 返回
④ 评完分删除音频（隐私策略，DELETE_AUDIO_AFTER_SCORE）
```

存储是**可替换接口**（`apps/server/src/storage/`）：本地 `LocalStorage`（落盘 `.uploads/`），生产 `WxCloudStorage`。
⚠️⚠️ **本地与线上的音频通道是两条路**：本地 Docker 拿不到 COS 凭证（临时密钥要调 `/_/cos/getauth`，那是云托管**内网**接口），
所以 `POST /api/uploads` **只在 `STORAGE=local` 时开放**（云端 404）。不分叉的话，小程序把音频传到微信云、本地服务端却在 `.uploads/` 找不到，提交必然 400「读取音频失败」，而且看起来像提交逻辑写错了。

> ⚠️ **两个只有「换服务」才暴露的坑**：① 旁加载是**服务级**的，且只对创建于开关打开之后的实例生效（旧服务实例里从来没有，重建服务后立刻好）；判据是容器内 `api.weixin.qq.com` 解析到 `169.254.x.x` / `10.x`（`/health?deep=1` 的 `storage.dns` 给答案）。
> ② 旁加载用自签证书，Node 不认 → 必须设 `NODE_EXTRA_CA_CERTS=/app/cert/certificate.crt`，否则报 `fetch failed ← self-signed certificate`；该变量只能由服务环境变量给（Node 只在启动时读），`deploy-cloud.mjs` 已自动带上。

**冷启动 30s > callContainer 超时 15s**：`minNum=0`（默认）时闲置 30 分钟缩容到 0，下次要等 30 秒，而 `callContainer` 的 `timeout` 上限只有 15 秒 → **真机预览第一个请求会超时**。

⚠️⚠️ **这一条已经在前端解决了，别再拿"把最小副本设成 1"来绕**（那是 ≈2.86 元/天，见 §4.9）：
`apps/miniprogram/src/lib/api/client.ts` 的 `LAUNCH_BUDGET_MS = 50_000`（15s + 退避 + 15s + 退避 + 15s）覆盖 30 秒级冷启动，
且**只给入口类请求**（首屏那几个 + 从首页进朗读页时的正文那一拉）；会话中的请求仍是 12 秒快速失败（等 50 秒没有意义）。
⇒ **dev 与 prod 现在都是 `minNum=0`**（dev 是 2026-10-09 从常驻 1 改过来的）；"dev 常驻以便避开冷启动"这个旧口径作废。

**数据库环境变量不会自动注入**：云托管只定义 `MYSQL_ADDRESS` / `MYSQL_USERNAME` / `MYSQL_PASSWORD`，且只有走控制台「模板一键部署」才自动注入。
手动开通的 MySQL 要自己填进「服务设置 → 环境变量」；**没有 `MYSQL_DATABASE`**，库名自己建；`MYSQL_ADDRESS` 是 `"host:port"` 一个字段。

## 4.1 部署方式与官方 CLI

| 方式 | 适用 |
|---|---|
| **① 云托管自带流水线** ⭐ 推荐 | 关联 GitHub/GitLab/Gitee，push 自动构建部署 |
| **② 云托管 CLI**（`@wxcloud/cli`） | 自定义构建、非主流仓库 |
| ③ 镜像仓库 | 已有镜像体系，推 CCR 后拉取 |

```bash
npm install -g @wxcloud/cli
wxcloud login --appId ${WXCLI_APPID} --privateKey ${WXCLI_KEY}
wxcloud run:deploy --libraryImage ${IMAGE_TAG} --containerPort=3000 --envId=${WXRUN_ENVID} \
  --serviceName=jupin --releaseType FULL --detach --noConfirm
```
⚠️ 本项目不直接用裸命令：**服务环境变量是整份覆盖的**，少写一个键就冲掉数据库连接。`tools/deploy-cloud.mjs` 会先读回再合并，并自动补 `COS_BUCKET` / `COS_REGION` / `TOKEN_SECRET`。CLI 密钥在**控制台 → 全局设置 → CLI 密钥**生成，存 GitHub Secrets。

## 4.2 分支策略与 Secrets

| 分支 | 后端 | 小程序 | 数据库 |
|---|---|---|---|
| `feature/*` | 不部署 | 仅构建检查 | — |
| **`dev`** | **dev 环境**（push 即部署） | 仅构建检查 | 容器启动时自动迁移 |
| **`main`** | **prod 环境**（合并即部署） | 仅构建检查 | 容器启动时自动迁移 |

⭐ 小程序**不按分支分环境**：三种模式坐标构建期一起烘进包，由 `config.ts` 运行时按平台与版本分流（模拟器→本机、开发版/体验版→dev、正式版→prod），所以小程序只上传一次，只有后端分环境部署。

| Secrets | 级别 | 从哪来 |
|---|---|---|
| `WXCLOUD_APPID` · `WXCLOUD_CLI_SECRET` | 账号级 | 控制台 → 全局设置 → CLI 密钥 |
| `XFYUN_APP_ID` · `XFYUN_API_KEY` · `XFYUN_API_SECRET` | 账号级 | 讯飞 ISE |
| `WX_APPID` · `WX_SECRET` | 账号级 | 小程序 AppID / AppSecret（服务端用：`/tcb/*` 与 `code2session`） |
| `WXCLOUD_ENV_ID` | 环境级 | dev / prod 各一份 |
| `MYSQL_ADDRESS` · `MYSQL_USERNAME` · `MYSQL_PASSWORD` · `MYSQL_DATABASE` | 环境级 | 同上 |
| `TOKEN_SECRET` | 环境级 | ⚠️ 各环境必须不同且不能省（省了脚本现生成一个，而 runner 临时 → 每次部署换密钥、登录态全掉） |
| `XPAY_OFFER_ID` · `XPAY_APP_KEY` · `XPAY_SANDBOX_APP_KEY` · `XPAY_PRODUCT_ENERGY_{10,300,3000}` | 环境级 | 虚拟支付（⚠️ `XPAY_ENV` 刻意不在这里，由 deploy 脚本按环境写死：dev=沙箱 / prod=现网） |

不用手抄，一条命令搬上去：`node tools/gh-secrets.mjs dev`（只列，不打印值）· `… dev --apply` · `… prod --apply`（需先 `gh auth login`）。
环境级建议用 GitHub **Environment**（建 `dev` / `prod`）承载；可给 `prod` 配 **Required reviewers**，让「合并到 main」变成点一下确认。
另一个 **Variable**（不是 Secret）`SEED_ON_START`：**已作废**（2026-12 起部署不灌库，脚本里写死 `false`）。句库用管理台建。

> ⚠️ 2026-09 修：这个 Variable 原来**从来没被读过** —— `tools/deploy-cloud.mjs` 里硬编码
> `target === 'dev' ? 'true' : 'false'`，于是"prod 首灌"这条路其实是假的（会带空句库上线）。
> 现在改成 `process.env.SEED_ON_START ?? (dev 开 / prod 关)`：缺省行为不变，显式设置才生效。

## 4.3 四条流水线

| # | 产物 | 触发 | 方式 |
|---|---|---|---|
| 1 | 后端服务 | push | 云托管流水线 / CLI |
| 2 | 小程序体验版 | 人工 | 微信开发者工具上传（或自建 `miniprogram-ci`） |
| 3 | 内容 → COS/CDN | ⭐ 手动（审核驱动） | `workflow_dispatch` 或本地 `pnpm pipeline` |
| 4 | 数据库迁移 | 部署后 | ⚠️ 半自动，需人工确认 |

后端 `.github/workflows/deploy.yml` **已实装**：`push dev → deploy-dev（environment: dev）`、`push main → deploy-prod（environment: prod）` → `node tools/deploy-cloud.mjs <env>`。
部署前必过 `pnpm typecheck` + `pnpm test` 并检查 secrets 配齐。路径过滤：`**.md` / `docs/**` / `apps/miniprogram/**` 不触发后端部署；同分支部署**串行**（`concurrency`，不取消进行中的），避免 `ResourceInUse`。

```bash
# CLI 手动部署（脚本已封装，以下为等价命令，供排查用）
./node_modules/.bin/wxcloud login --appId "$WXCLOUD_APPID" --privateKey "$WXCLOUD_CLI_SECRET"
wxcloud run:deploy --envId="$WXCLOUD_ENV_ID" --serviceName=jupin --containerPort=3000 \
  --releaseType FULL --detach --noConfirm

# 小程序上传（miniprogram-ci，供自建流水线；上传密钥在公众平台→开发管理→开发设置→小程序代码上传 生成，配 IP 白名单后写 Secrets）
npx miniprogram-ci upload --pp ./apps/miniprogram --pkp ./private.key \
  --appid "$WX_APPID" --uv "1.0.${github.run_number}" --desc "<提交说明>"

# 内容人工发布（不做持续部署）
pnpm pipeline run --from 01 --to 09     # 本地跑流水线
pnpm admin                              # 或在本机管理台里发布
```

## 4.4 ⚠️ 数据库迁移必须单独处理

迁移**不能跟着部署自动跑**（不可逆、多实例滚动发布可能并发、出问题需人工判断）。用 expand-contract：
```
部署新代码（兼容新旧 schema）→ 手动 / 单独 job 跑迁移 → 观察无误 → 清理旧字段
```

## 4.5 自动化程度总览

| 环节 | 自动化 |
|---|---|
| 后端构建 + 部署 / 类型检查 + 测试 | ✅ push 即部署 / ✅ CI 卡口 |
| 小程序体验版 | ⚠️ 目前人工上传 |
| **小程序正式发布** | ❌ 必须人工（微信平台硬限制） |
| 数据库迁移 / 内容生产发布 | ⚠️ 半自动 / ⚠️ 手动触发 |

## 4.6 MySQL 5.7 → 8.0：只能注销重建，不能原地升级

> 官方：「不支持从 MySQL 5.7 原地升级到 8.0，需要注销后重新开通」「选定版本后不可修改」。

云托管 MySQL 是 serverless 实例，控制台没有版本升级入口，CLI 只暴露只读的 `DescribeWxCloudBaseRunDBClusterDetail`。三个不可逆决策点：**版本**（开通后不可改）、**`lower_case_table_names`**（8.0 开通后不支持改；本项目表/列/索引/约束名全小写，选默认即可）、**新密码**（重开要重设）。

```bash
pnpm db:info                                   # 0. 先看清当前真实地址与版本，记下备用
# 1. 控制台 → dev → MySQL →「销毁数据库」；2.「重新开通」选 8.0 并设新密码
# 3. 改 .env.dev 的 MYSQL_ADDRESS / MYSQL_PASSWORD（deploy 会覆盖服务配置，不用去控制台手改）
pnpm db:info                                   # 校验 .env.dev 与真实地址一致
pnpm deploy:dev                                # 4. AUTO_MIGRATE=true 容器启动自动建表
curl https://jupin-219743-12-1258596499.sh.run.tcloudbase.com/health   # 期望 db: ready / migrated: true
DATABASE_URL='mysql://root:<密码>@<外网地址>/jushuo' \
  node_modules/.bin/tsx apps/server/src/db/seed.ts    # 5. 灌种子（需临时开外网地址，灌完可关）
```
⚠️ 判断能否**直接销毁**：库里只有可重建的种子数据（`pnpm seed`）→ 可以；有真实成绩 / 支付记录 → ⛔ 必须先导出（DMC 导出 SQL → 销毁 → 重开 8.0 → 导入）。
现在做成本最低（未来有支付记录就得对账，导错一行是事故）。MySQL 5.7 已于 2023-10 EOL；本项目不用任何 8.0 独有特性，升级动机是维护性。

## 4.7 三环境架构：local / dev / prod

| 环境 | 谁在用 | API 通道 | 云托管环境 | 服务 |
|---|---|---|---|---|
| **local** | 模拟器 | `wx.request` → `http://localhost:8899` | dev（仅对象存储） | 本机 Docker |
| **dev** | 真机调试 / 预览 / 体验版 | `wx.cloud.callContainer` | `dev-d9gwooc6u41c18bd0` | `jupin` |
| **prod** | 正式版（release） | `wx.cloud.callContainer` | `prod-9gjwc01kcd98d6d1` | `jupin` |

分流不用手改：`wx.getDeviceInfo().platform`（`devtools`/`ios`/`android`）+ `wx.getAccountInfoSync().miniProgram.envVersion`（`develop`/`trial`/`release`）→
`devtools→local`；`release→prod`；其余（`develop`/`trial`）`→dev`。
⚠️ 体验版也指 dev：否则**测试成绩会写进正式榜单**。要改，把 `config.ts` 里 `resolveEnv()` 的 `trial` 分支挪一行即可。临时强制环境用 `ENV_OVERRIDE`（验完改回 `null`）。

**小程序配置是构建期注入的**（小程序没有 `process.env`）：根目录 `.env` 的 `MP_*` → `build.mjs`（经 [tools/env.mjs](tools/env.mjs)）→ esbuild `define` → `config.ts` 的 `__MP_*__` 常量。

| 变量 | 用途 |
|---|---|
| `MP_LOCAL_API_URL` | 模拟器打的本机地址 |
| `MP_LAN_API_URL` | 真机走局域网的逃生通道（留空即禁用） |
| `MP_DEV_ENV_ID` / `MP_PROD_ENV_ID` | dev / prod 环境 ID |
| `MP_CLOUD_SERVICE` | 云托管服务名 |

**改环境只改 `.env`，不改代码**；CI 用同名环境变量注入即可复用同一份代码。⚠️ 前四项缺失时构建**直接失败**（否则会产出静默连不上的坏包）。

## 4.8 服务端怎么读小程序直传的音频

小程序 `wx.cloud.uploadFile` 直传后，服务端按 `fileID` 取回音频送评测。采用官方做法：**COS-SDK +「开放接口服务」取临时密钥**（[官方文档](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/storage/service/cos-sdk.html)）。
```js
GET http://api.weixin.qq.com/_/cos/getauth   // ① 取临时密钥（容器内，零长期密钥）→ { TmpSecretId, TmpSecretKey, Token, ExpiredTime }
// ② 用 getAuthorization 回调初始化 COS-SDK（自动续期）  ③ cos.getObject / cos.deleteObject
```
`fileID` → COS Key 的转换在 `storage/types.ts` 的 `normalizeKey()`（形体：`cloud://<env>.<bucket>/audio/xxx.pcm`）。
⚠️ 未开启「开放接口服务」时 `/_/cos/getauth` 返回 **HTTP 404**（请求真的打到微信服务器，那里没这个路径）。为此做了 `GET /health?deep=1`（仅 `DIAG_ENABLED=true`）：把「取临时密钥 → 读一个不存在的 key」跑一遍，期望拿到 `NoSuchKey` —— 它证明鉴权/桶/地域全对；首次就是它把 404 抓出来的。
两条不选的路：客户端取临时链接再让服务端 fetch（**SSRF 面** + 域名白名单）；`tcb/batchdownloadfile`（需要 `access_token`，多一层令牌生命周期）。
代价与备注：`cos-nodejs-sdk-v5` 依赖已废弃的 `request`，bundle 从 3.16MB 涨到 6.45MB（镜像 141MB，可接受；手写 COS v5 签名可省掉）；`conf` 只在 `sdk/session.js` 断点续传里用到，我们只用 `getObject`/`deleteObject`，不写盘。

### ⚠️ 三环境数据完全隔离

dev / prod 各有自己的 MySQL 与对象存储桶，互不可见。**不要在 prod 灌种子做验证**；正式榜单数据只能来自真实用户。

## 4.9 ⚠️ 云托管怎么计费 —— **没有"免费版"**，只有「首个环境 + 3 个月」

> 起因：2026-10-09 用户问「dev 每天在扣钱，不是个人版免费使用吗」。这一节就是那次查出来的事实，别再重新发现一遍。

**计费模式**：云托管下所有环境**按量付费**，系统**每日结算、次日扣费**（入口：控制台 → 费用中心 → 充值与账单）。
**免费额度**：只有**账号下第一个环境**有，**有效期 3 个月**且有上限，之后 / 超出即按刊例价扣（[产品定价](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/Billing/price.html)）：
- 额度：CPU 720 核·小时 · 内存 1440 GB·小时 · 构建 600 分钟 · 公网流量 5 GB · MySQL 算力 720 个·小时 · MySQL 存储 720 GB·小时 · 对象存储 5 GB / 下载 6000 万次 / 上传 3000 万次 / CDN 3 GB。
- ⚠️ **静态资源存储没有任何免费额度**（开通即计费）—— 官方 [FAQ](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/Billing/faq.html) 点名的三种「没到 3 个月也扣费」情形之一，另两种是「**多建了环境**」与「用量超额度」。

**本项目实测**（`wxcloud env:list` + `service:config read`，2026-10-09）：

| | prod | dev |
|---|---|---|
| 环境创建时间 | 2026-01-21 **10:45:01** ← 首个环境（免费额度在它头上） | 2026-01-21 **10:48:12** ← 多建的那个 ⇒ **从建好那天就在计费** |
| 服务 `jupin` 规格 | 1 核 2 G · 最小副本 **0** · 最大 5 | 1 核 2 G · 最小副本 **0** · **最大 1**（2026-10-10 由 5 降下来）|

⚠️ 两份额度都在 **2026-04-21** 到期 ⇒ 现在**没有"免费"这个档位可切**，能做的只有**别让实例常驻**。
单价：1 核 2 G = 0.119 元/小时 ⇒ **常驻 ≈2.86 元/天 ≈ 86 元/月**；0.25 核 0.5 G = 0.0298 元/小时（≈0.71 元/天）。
⇒ dev 之前"每天扣钱"就是它 `minNum=1` 常驻；**2026-10-09 已改成 `minNum=0`**（闲置 30 分钟缩容到 0，闲置期容器费用为 0）。

**仍会每天产生、无法归零的**：MySQL 存储（dev 已用 0.043 GB ⇒ ≈0.005 元/天；算力已开 600 s 自动暂停）、对象存储容量（0.0043 元/GB·天）。
⚠️ dev/prod 的 `DELETE_AUDIO_AFTER_SCORE` 都是 `false`（**音频永久保留**，`tools/deploy-cloud.mjs` 里写死）⇒ 桶会随使用量增长，这是刻意的产品决定。
**另外两笔按量花的钱不在云托管**：`ENGINE=xfyun`（每试读一次真计费；本机开发用 `ENGINE=mock`）、`XPAY_ENV=0`（dev 也走**现网**虚拟支付 —— 测试充值花真钱，见 `XPAY_LIVE`）。

### ⭐⭐ 「部署」的账：官方写着收构建费，**实测没扣**（2026-10-10 拿 L3 明细账单核过）

官方计费参数表：**「构建时长」0.05 元/分钟**，产生用量的条件是「发布服务时，采用了**本地代码 / 代码库拉取**方式」（备注：走**镜像拉取**方式**无构建用量**）。
⚠️⚠️ **但实测账单里没有"构建"这一行** —— 2026-10-10 08:07 结算的 10-09 用量（L3 明细共 6 行）里，那天有**两次 `repository` 源构建部署**，**一分构建费都没出**。
⇒ **别再用"每次部署要 0.1–0.2 元构建费"来估算**（我 10-10 就这么算错过一次，用户当场反问"流水线部署要收钱？？？"）。
⭐ 另一条实测：**配置变更版本走 `UploadType: image`（复用上一个镜像）** —— 例如 `jupin-173` 的备注就是 `server config change` ⇒ 改 CPU/内存/副本数**不产生任何构建**。

**真正花钱的是"部署后至少 30 分钟的运行"**（官方《服务设置》原文：「即便容器实例副本数最小值设置为 0，服务部署发布时都会**先产生 1 个容器实例**，部署成功后等待半小时再缩容至 0」）⇒ 每次部署 ≈0.06 元实例费（1 核 2 G）。

#### 📊 实测拆账：10-09 dev 扣 5.80 元 / prod 扣 0 元

| 计费项 | 用量 | 单价 | 金额（元） |
|---|---|---|---|
| 云托管 CPU | 31.43993 核时 | 0.055 元/核时 | 1.7292 |
| 云托管 内存 | 62.87986 GiB·小时 | 0.032 | 2.0122 |
| **MySQL-CCU** | **5.978 个·小时** | 0.342 | **2.0445** |
| MySQL 存储 | 1.03125 GB·小时 | 0.00485 | 0.0050 |
| 云托管 流量 | 0.010152 GB | 0.8 元/GB | 0.0081 |
| 月度精度差异 | — | — | 0.0010 |
| **合计** | | | **5.8000** |

- CPU 31.44 核时 ÷ 1 核 = 内存 62.88 GiB·小时 ÷ 2 GiB = **31.44 实例小时**（>24 ⇒ 常驻 24 h + 滚动发布/扩容 7.4 h）⇒ **这 3.74 元就是"没怎么用也在扣"的主体**，`minNum=0` 后消失。
- **MySQL CCU 5.978 ÷ 算力下限 0.25 ≈ 23.9 小时** ⇒ 那天库几乎没睡。⚠️ 根因是**容器不缩、库就不会暂停**（实例在跑时总有东西碰库，例如 `/health` 每次查一次）⇒ 这块钱是跟着容器走的，不是独立问题。
- **同一个账单里 prod 一行都没有**（它一直 `minNum=0`）——这是"改 minNum 有用"的对照实验。
- ⚠️ **`maxNum` 也得盯**：dev 原来是 5 + CPU 60% 阈值 ⇒ 测试时最多 5 × 1 核 2 G = **0.6 元/小时**；2026-10-10 已把 **dev 改成 1**（prod 保留 5）。

**改规格 / 副本数**：
```bash
# ⚠️⚠️ 别裸跑：`service:config read/update` 会把**整套 envParams 明文**回显出来（2026-10-09 实际漏过一次）
./node_modules/.bin/wxcloud service:config update -e dev-d9gwooc6u41c18bd0 -s jupin \
  -c 1 -m 2 -n 0 -x 5 --cpuThreshold 60 -l stdout --noConfirm
```
- 改配置会**自动发布一个新版本**（沿用最后一次版本的代码，不用手动重部）；发布中再改会得到 `ResourceInUse`。
- 规格只能按官方搭配：0.25/0.5 · 0.5/1 · 1/2 · 2/4 · 4/8 · 8/16 · 16/32。
- 部署本身也会先起 1 个实例、成功后再等半小时才可能缩容 ⇒ **每次部署都有约 30 分钟的容器消耗**。

⚠️⚠️ **本机任何走 CLI 的动作都会把整套 `envParams`（含明文密钥）打进 stdout** —— `service:config read/update` **和** `pnpm deploy:dev`（CLI 的"服务参数"表）都一样，2026-10-09 两次实际发生。
- CI 里由 `::add-mask::` 兜住（见 `tools/deploy-cloud.mjs` 的 `addGithubMasks()`），**本机没有这层** ⇒ 本机重定向出来的部署日志（`.tmp/*.log`）等于一份明文密钥副本，用完就删。
- 只想看配置时**自己过滤**（只打印 cpu/mem/minNum/maxNum 与 env 的**键名或哈希**，绝不打值）。
- ⚠️ 顺带一条实测：`service:config read` 显示的 `envParams` 可能是**滞后**的 —— 2026-10-09 改完密钥后它仍报旧值，而拿新 `ADMIN_TOKEN` 打 `/api/admin/articles` 已经 200（= 新值确实生效在**版本**上）。判据要**打接口**，不要只看这个回显。

⚠️ **欠费红线**（[官方](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/Billing/overdue.html)）：欠费 12 小时内继续扣费；12 小时 ~ 7 天**所有环境停服**但存储继续扣；**超过 7 天资源销毁 —— 账号下所有环境被删除，无法找回**。

---

# 五、环境变量与密钥

四份全在仓库根，绝不散在子包里（模板 `.env.example` / `.env.local.example` / `.env.dev.example` / `.env.prod.example`）：

| 文件 | 用于 |
|---|---|
| `.env` | 公用：账号级凭据 / 小程序构建注入（`MP_*`）/ 本机端口（`DB_PORT` `API_PORT`） |
| `.env.local` | 本地：DevTools 模拟器 + 本机 docker + 内容流水线 |
| `.env.dev` / `.env.prod` | 云托管 dev / prod |

优先级：`进程环境变量 > .env.<mode> > .env`，由 [tools/env.mjs](tools/env.mjs) 统一加载。⚠️ 同名键只在对应那份文件出现一次；除 `*.example` 外的 `.env*` 都已 gitignore，绝不提交；CI 直接用进程变量、不落文件。

常用键：
- 微信 `WXCLOUD_APPID` · `WXCLOUD_CLI_SECRET` · `WXCLOUD_ENV_ID` · `WX_APPID` · `WX_SECRET`
- 引擎 `XFYUN_APP_ID` · `XFYUN_API_KEY` · `XFYUN_API_SECRET`
- 数据库 `DATABASE_URL`（本机）· `MYSQL_ADDRESS` · `MYSQL_USERNAME` · `MYSQL_PASSWORD` · `MYSQL_DATABASE`
- 开关 `ENGINE`（`mock`/`xfyun`，配齐讯飞三键自动判 `xfyun`）· `STORAGE`（`local`/`wxcloud`）· `TOKEN_SECRET` · `DELETE_AUDIO_AFTER_SCORE` · `SEED_ON_START` · `AUTO_MIGRATE` · `DIAG_ENABLED` · `NODE_EXTRA_CA_CERTS`
- 内容 `FISH_API_KEY` · `FISH_PROXY_URL`（`socks5://127.0.0.1:1081`）· `FISH_MODEL` · `FISH_VOICE_ID`（仅试音色）· `LLM_API_KEY` · `LLM_BASE_URL`（写域名即可，不带 `/v1`）· `LLM_MODEL` · `LLM_TEMPERATURE` · `ADMIN_USER` · `ADMIN_PASSWORD`（留空首次启动随机生成并回写）
- 对象存储 `COS_BUCKET` · `COS_REGION` · `COS_SECRET_ID` · `COS_SECRET_KEY`
- 本地联调 `DEV_OPENID`（决定伪 openid；改它可开第二个测试账号）
- 支付 `XPAY_*`

`pnpm db:info` 查云库真实地址/版本/状态；`pnpm deploy:dev` 部署（本地 `.env` 的 `MYSQL_*` 覆盖服务配置）。

---

# 六、常见故障排查

> ⚠️ 「现在做到哪一步了」看 [plan.md](plan.md)，不在本文件。本节只留操作知识。

## ✅ `connect ETIMEDOUT` 的真正原因通常是地址过期

云托管 MySQL 是 serverless，实例重建/迁移后内网 IP 会变，而服务环境变量不会自动跟着变，于是容器连一个不存在的地址。
`ETIMEDOUT`（**完全没有应答**，包进黑洞）vs `ECONNREFUSED`（有东西发 RST，主机可达、端口没开）是很有用的区分。
查法：`pnpm db:info`（调 CLI 内部的 `DescribeWxCloudBaseRunDBClusterDetail`，打印集群 ID / 版本 / 状态 / 内外网地址，并比对 `.env.<env>`）。
修正只需改 `.env.dev` 的 `MYSQL_ADDRESS` 再 `pnpm deploy:dev`（本地文件的 `MYSQL_*` 覆盖服务配置；控制台改配置要求「没有部署任务在跑」，否则报 `ResourceInUse`）。

## ⚠️ 正文**不在文件里了** —— 它是 `articles` 表上的列

⚠️⚠️ 2026-09 拆列之后，正文（原文 / 译文 / 判据分 / 两句话 / 词表）**全部是表上的列**，
读取统一走 `services/content.ts` 的 `loadArticleContent()`（4 条路由都只经过它）。

> 演进经历（读老注释时会遇到这三个名字，别被绕）：
> ① 仓库里的 `content/articles/*.json`（文件名 = id，路径由 id 推导）→
> ② `articles.content` 一整列 JSON → ③ **拆成列**（现在）。
> `contentPathOf()` 现在只用于**音频**路径推导，与正文无关。
> `content/articles/*.json` 只剩"历史内容的导入源"这一个角色，待清理。

---

# 附：已废弃（不要参考）

| 内容 | 状态 |
|---|---|
| [docs/archive/](docs/archive/) 下的 v1 文档 | D/Q/E/P 积分、能力分曲线、SolidJS + Azure、阿里云部署，仅历史参考 |
| 等级徽章阶梯（8 档，原 `badges.ts` 已删） | **已整体废除** |
| **三维成长值**（自我超越 / 坚持不懈 / 人中翘楚） | **已整体废除**（`users` 三列已删、`SubmitResponse` 不再下发） |
| **解冻卡** | **已整体作废**（2026-10 改成花能量补签） |
| 实时逐词跟随 / 端侧评分分析 / 自检页（v1） | 产品下线；`packages/shared/src/audio/` 只保留 FFT / 重采样 / WAV |
| 分类 / 积分 / 关卡 / 包月订阅 | 下线，见 prd.md「已删除的概念」与 plan.md「已废弃 / 明确不做」 |

> 完整且持续更新的清单在 [plan.md](plan.md)。
