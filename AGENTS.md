# 句拼 · 项目入口

> 每次开工先读本文件。它只回答两件事：**去哪看**、**怎么跑起来**。
> 业务规则以**代码及注释** / [prd.md](prd.md) 为准；接口以 `/api/docs` 为准；任务以 [plan.md](plan.md) 为准。
> ⚠️ 本文件刻意保持短：细节一律给指针，不复述（**重复即错误**）。长文与运维细节在 [docs/](docs/README.md)。

## 一句话

**句拼 —— 每日英语朗读竞技场。** 英文朗读、AI 评分、冲排名。
核心三样：**得分 · 排名 · 连战**；不做分类 / 关卡 / 难度选择。

现行积累只有四样：**能量**（额度）· **饼干**（货币）· **连战天数**（习惯）· **积分**（参与累积：只增不减、不可花）。
⚠️ 等级徽章、三维成长值、解冻卡都已废除 —— **别按旧口径写**；现行规则看代码与 [prd.md](prd.md)。
⚠️ [docs/design/growth-and-energy.md](docs/design/growth-and-energy.md) 是已废除口径的旧稿，读前先对代码。
⚠️ 定位文案的唯一来源是 `packages/shared/src/brand.ts`。

## 先看哪里（真相来源）

| 来源 | 角色 |
|---|---|
| **代码及注释** | **真相**：业务规则与逻辑的唯一来源；变更 = 改注释 |
| **`/api/docs` + `/api/openapi.json`** | ⭐ 接口事实来源（由路由 `createRoute()` 生成，见 [openapi.ts](apps/server/src/openapi.ts)） |
| [plan.md](plan.md) | 唯一任务来源（在做 / 待办 / 已完成 / 废弃） |
| [prd.md](prd.md) | 唯一业务与需求来源 |
| [spec.md](spec.md) | 技术决策记录（已降级；不再承载表结构） |
| [docs/](docs/README.md) | 调研 / 实验 / 设计稿 / 归档 / 运维（[deploy](docs/ops/deploy.md)） |
| 本文件 | 工程索引 + 操作手册；**不复述业务** |

**开工顺序**：本文件 → plan.md（做什么）→ prd.md（业务口径）→ 代码与注释（现状）→ 碰接口先看 `/api/docs`。

**接口三条铁律**：
1. 接口事实来源是 OpenAPI，冲突时以它为准；
2. 改接口只改一处：路由的 `createRoute` + `openapi/schemas.ts`；spec 是生成的，**不要手写接口表**；
3. 两端由机器对齐：schema 与 `@jushuo/shared` 的 TS 类型双向 `Equal<>` 比对，客户端调用的路径由 `api-contract-guard.test.ts` 守着。

**Figma 设计稿（权限已配好，别再答"读不到"）**：

| 项 | 值 |
|---|---|
| file key | `nCFxH5FXIQFiaPKKdtudqO` |
| token | `.env.local` 的 `FIGMA_TOKEN`（只读） |
| 认证头 | `X-Figma-Token: $FIGMA_TOKEN` |

```bash
TOKEN=$(grep '^FIGMA_TOKEN=' .env.local | cut -d= -f2)
# 节点树（读完整 DOM）：node-id 从链接取，连字符换成冒号（539-871 ⇒ 539:871）
curl -sS -H "X-Figma-Token: $TOKEN" \
  "https://api.figma.com/v1/files/nCFxH5FXIQFiaPKKdtudqO/nodes?ids=<node-id>" -o /tmp/node.json
# 出图（会 429 限流，失败等一会儿）
curl -sS -H "X-Figma-Token: $TOKEN" \
  "https://api.figma.com/v1/images/nCFxH5FXIQFiaPKKdtudqO?ids=<node-id>&format=png&scale=3" -o /tmp/img.json
```
⚠️ 节点树里是固定色，不是主题变量；设计稿会有笔误（`state=scolled`、漏画状态）—— **发现就指出，别照抄**。

## 工程规矩

**五步流程**（文档先于代码）：

| 步 | 做什么 | 判据 |
|---|---|---|
| ① 落任务 | 明确的 plan/todo 先写进 [plan.md](plan.md)（ID + 做完的标志） | plan 里有这条 |
| ② 对齐文档 | 新需求 / 新概念先改 [prd.md](prd.md)；选型问题改 [spec.md](spec.md) | 文档没对齐不写代码 |
| ③ 编码 + 注释 | 改代码**同时**改注释（代码是真相） | 改代码不改注释 = bug |
| ④ 提交闭环 | commit 带 `plan <ID>`；提交前 `pnpm check`；`pnpm plan:sync` | `pnpm plan:status` 认得出 |
| ⑤ 无 commit 项 | 真机 / 外部配置 / 决定，手写进「已完成 · 无 commit」 | 这类条目要少 |

**注释与文档写「现在是什么」，不写「我的改动史」**：改口径 = 改那段注释，不是追加一段。
平台/实测**陷阱**要留（那类是判据）；「我第一版…」「我错在哪」不要留。用户抱怨原话进 plan.md，不进代码。

**⚠️⚠️ 验证脚本不许清库**：本机 `jushuo-db` 同时是开发者工具 / 真机联调库，你删的不是「你的测试数据」。

1. 临时数据用专用前缀（`z…`）或专用测试用户；
2. 清理只删自己造的行（`WHERE id IN (…)` / `WHERE user_id = …`）；
3. **禁止** `DELETE FROM <表>` / `TRUNCATE` / 按 user 循环删全量；
4. 要看空库效果就另起一个库，别拿共享库开刀。

⚠️ 万一删了：MySQL `binlog_format=ROW` 可还原 DELETE；`participations` 是派生索引，`pnpm db:participations --apply` 重建。

**commit ≠ push**：

| 动作 | 性质 | 影响 |
|---|---|---|
| 改工作区 | 草稿 | 无 |
| `git commit` | 记账 | 可回滚，不影响远程 |
| `git push` | **发布** | `dev` / `main` 会被云托管流水线构建部署（见 [deploy](docs/ops/deploy.md)） |

⇒ **agent 的权限到 `git commit` 为止；push 只能由人决定。**

**「已完成」由 git 派生**：人只写 `- [ ]`，`pnpm plan:sync` 按带 `plan <ID>` 的 commit 回写 `[x]` 并归档；`pnpm plan:status` 看任务 × git 证据。
⚠️ 只是**记录**任务、或改计划本身的提交，**不要挂任务 ID**（会被立刻勾成完成）。

**人怎么派活**：说清**要什么** + **做完的标志**即可。

| 你说 | 我做什么 |
|---|---|
| 「加任务：…」 | 只落进 plan.md，不马上开工 |
| 「做 B1」 | 移到在做 → 编码 + 注释 → commit → plan:sync |
| 「新需求：…」 | 先对齐 prd.md，确认后再落任务 |
| 「问 / 看看…」 | 只回答，不落任务、不动代码 |
| 「并行：A 和 B」 | 开 worktree；碰 `shared` / 迁移的仍串行 |

**多任务并行**（冲突只在四处）：① 工作区 → 一任务一 worktree（`pnpm task:start B9`）；② 迁移 → 串行，后合并的重新 generate；③ 单一真相文件（`shared` / plan.md）→ 不并行，plan.md 只追加；④ 运行时（端口 5544/8899、容器名）→ 只有一条线跑 Docker。
**一条规则**：并行度 = 互不相交的写入面。

## 仓库结构

pnpm workspace monorepo。**句子内容在数据库**（`articles` 表），**不在仓库文件里**。

```
jupin/
├── AGENTS.md  plan.md  prd.md  spec.md
├── docker-compose.yml          # 本地 MySQL + API
├── content/                    # 内容产物（不进 git）：audio/ 是本机标准音源
├── packages/shared/            # 唯一共享包：类型 / 常量 / 纯函数（含端侧音频算法）
├── apps/{miniprogram,server}/
├── skills/jupin/               # jupin skill 独立源码工程（自带管线/脚本/配置，构建到 ~/.agents/skills/jupin）
└── tools/
    ├── pipeline/               # 内容生产库（真正在用的是 lib/，由 admin 调用）
    ├── admin/                  # 内容管理台（唯一人工入口）
    ├── iconfont/               # 图标生成器（.icons.json → icons.wxss）
    └── deploy-cloud.mjs · env.mjs · gh-secrets.mjs …
```

### 小程序端 `apps/miniprogram/`

- 构建：`build.mjs`（esbuild + UnoCSS + 静态拷贝 + 语法守卫）。**`target` 不得高于 `es2017`**：`??` / `?.` 漏进产物会让真机直接 `SyntaxError`，模拟器却正常；`assertNoModernSyntax()` 残留即退出码 1。
- 产物：`miniprogramRoot: dist/`；必须走 `build-atomic.mjs`（先 `dist.tmp`，成功才**原地**同步；失败保留旧产物，不换 inode）。**开发时保持 `pnpm dev:mp`**（开发者工具只监听 `dist/`，改 `src/` 不会触发它的自动编译），或手动 `pnpm --filter @jushuo/miniprogram build`；`project.config.json` 的 `beforeCompile` 已改成从任意工作目录向上找 `build-atomic.mjs`；若开发者工具仍不触发，必须开 watch 或手动 build。
- 样式：**新界面一律 WXML + UnoCSS，不新建 WXSS**；先取 theme token（`p-4` / `w-1n` / `text-sm` / `leading-tight` / `rounded-md` / `opacity-50` / `bg-primary` / `text-primary/50`），命中刻度必须用 token 类，没有才写最终值（`mb-[20rpx]`）。变体分隔符 `__`；必须过 `downgradeColorSyntax()`；组件用工具类时 `.json` 要 `styleIsolation: "apply-shared"`。平台例外见 [styling-decision.md](docs/research/styling-decision.md)。
- 图标：唯一设计源是根目录 `.icons.json`；发布子集在 [tools/iconfont/build.mjs](tools/iconfont/build.mjs) 的 `ICONS`（唯一名单）；产物 `src/icons.wxss` / `src/lib/icon-names.ts` **不许手写**；预算 ≤ 40 个 / ≤ 55KB（`icons-wxss.test.ts`）。
- 分包：二级页放 [app.json](apps/miniprogram/src/app.json) 的 `subpackages`，主包只留首屏（首页 / 句子详情 / 加入）；`app-config.test.ts` 核对声明与源码。
- WXML 注释：产物里会被 `stripWxmlComments()` 删掉，**别把界面文案放在注释里**；注释不许有反引号；写给工程的说明用 `<!-- -- 给改代码的人 -- … -->` 起头。
- 界面文案：小程序端**自有**界面文案全部收在 `apps/miniprogram/src/copy/zh-CN.ts`（当前只中文）；WXML 只写 `{{copy.xxx}}` 动态绑定，页面 / 组件把各自切片放进**初始 data** 的 `copy`（不整包注入、不进 setData、不复制进 `wx:for` 单项）；`apps/miniprogram` 内 TS 侧也引用同一张表。领域术语（prd §12）在 `copy/zh-CN.ts` 的 `TERMS` 定义一次，其余文案用 `${TERMS.xxx}` 引用；改一个术语即全站生效，守卫测试 `copy-guard.test.ts`。例外（shared 领域常量 / 计算文案、JSON 标题、ui-kit、注释 / 日志、服务端返回文案）见 [spec](spec.md) 第十二节。
- 发布构建必须压缩（`minify: !WATCH`）。

### 后端 `apps/server/`

- `routes/`（OpenAPI `createRoute`）· `services/`（业务）· `engines/`（评测适配层，唯一花钱处；本地 `ENGINE=mock` 不烧额度）· `storage/`（对象存储接口：local / wxcloud）。
- 服务端用 esbuild 打成**单文件**（`build.mjs`）：`tsc` 产物在 Node 跑不起来（bundler + 相对导入无 `.js` + shared 指向 `.ts`）。
- `/health` 是**存活探针**，必须始终 200，把错误写进响应（云托管看不到容器日志；详见 [deploy](docs/ops/deploy.md)）。

### 内容管理台 `tools/admin/` —— 内容的唯一人工入口

- 列表 / 搜索 / 批量新增（LLM + TTS）/ 编辑 / 发布 / 下架；环境在登录页选（local / dev / prod）。
- ⚠️ **admin 不直连数据库**：写入只有一条路 —— 调服务端 `/api/admin/*`（`PUT articles/:id`、`POST audio`、`POST timing`、`POST envelope`）；读可以走库。
- 鉴权是 `ADMIN_TOKEN`（Bearer；没配 = 503，配错 = 401），不是用户身份那套。
- ⚠️ 改服务端环境变量**必须同时改 `tools/deploy-cloud.mjs` 的 `params`**（漏了 = 本机好、云上 503）。
- 批量新增三步：拆分纠错 → 勾选/就地改 → 生成草稿（TTS 是唯一按量花钱的一步）→ 批量发布。详见 [tools/admin/README.md](tools/admin/README.md)。

### `content/` 与句子数据

- **正文（text / 译文 / 词表 / 难度 / 标签 / tips / 音频元数据）是 `articles` 表上的列**；唯一写入函数是 [article-content.ts](apps/server/src/services/article-content.ts)（由 `domain-write-guard` 守着）。字段与源/派生看 [schema.ts](apps/server/src/db/schema.ts)。
- `content/articles/` **已不存在**（旧导入源，早已入库）；`content/audio/` 仍是**本机标准音源**：本机播放（`/media/articles/*.mp3`）、`localStandardAudioKey()`、管理台试听都读它。云端不依赖它（镜像不 `COPY`，音频在对象存储）。
- 标准音"挂上"的判据只有一条：**盘上有没有同名 mp3**（`STORAGE=local` 时由管理台写入 / 种子兜底挂载）；记录含义是「分发得出去」。
- **句子不可修改**：`articleId = sha256(text)[:16]` ⇒ 改文案 = 新句子；写入层抛 `ArticleTextImmutableError`（400）。有用户数据的旧句子删不掉（409），用**下架**。
- **日期归属由服务端定**：`POST /api/user/submissions` 只收服务端自己的今天；客户端不许拿手机时钟算日期。句子列表 / 播放列表的响应不带 `date`，端侧按 `articleId` 寻址。

### 接口分层（形状以 `/api/docs` 为准）

- 单数 `/api/article/*`：一条句子及其子资源（内容 / 参与者 / 榜单 / timing）。
- 复数 `/api/articles/*`：句库集合（通用查询）；详情**不在这里**，首页推荐走 `/api/playlist`。
- `/api/stats/*`：按 ids 批量聚合（参与人数、收藏数）；结果进 store，页面不另存。
- `/api/dict/*`：**公开**词典（音标 / 义项 / 例句 / 变体 / 助记 / AI 释义 / 英美发音）；
  词级缓存，未命中才拉有道并写库；发音也落我们自己的对象存储
  （见 `services/dict.ts` / `services/dict-audio.ts`）。
- `/api/user/*`：按用户寻址，要身份；`/api/users`（复数）是公开用户目录。
- `/api/user/vocab/*`：我的**生词本**（加入 / 移出 / 已掌握 / SM-2 到期复习）；
  复习**积分**整场结束后统一结算（不再发饼干，见 prd.md §7.6a / §7.12）。
- 收藏与参与**刻意分开**（没读过也能收藏）。
- 未注册 = **只读**：公开内容与词典照常看；挑战 / 能量 / 参与 / 收藏 / 生词本先过 `ensureAuthed()` 跳加入页。服务端对「凭据有效但 `users` 无行」回 **403 `NOT_REGISTERED`**（不是 401）。
- 统计的 `null`（没拉到）与 `0`（确实是 0）必须分开；"问不到"不许画成 0。

## 怎么跑起来

```bash
pnpm install
pnpm dev:docker      # db + api（自动迁移 + 种子）
pnpm dev:mp          # 小程序 esbuild --watch
```

之后用**微信开发者工具**打开 `apps/miniprogram`（`miniprogramRoot` 指向 `dist/`）。容器自动完成迁移 → 种子（幂等）→ 启动。

- ⭐ 本地对象存储是命名卷 `jushuo_uploads`（挂容器 `/app/.uploads`）；`dev:docker:reset` 会连它一起删。
  从宿主机目录切过来时灌一次：`docker run --rm -v jushuo_uploads:/to -v "$PWD/.uploads:/from:ro" alpine sh -c "cp -a /from/. /to/"`。
  ⚠️ 若容器内 `/app/.uploads` 为空/不存在，说明卷没真挂上（短语法 `uploads:/app/.uploads` 可能被 `./:/app` 盖住）——先 `dev:docker:down` 再起。
- 宿主机直跑（要打断点）：`pnpm db:up && pnpm dev`。
- 端口：根 `.env` 的 `DB_PORT` / `API_PORT` 可配；`.env.local` 的 `DATABASE_URL` 要跟着一致（容器内走 `db:3306`）。
- 小程序连后端三个坑：
  1. **系统代理**：macOS 代理会拒绝转发 localhost，`curl` 能通不代表开发者工具能通 → 开发者工具设「不使用代理」；
  2. **真机用局域网 IP**（`MP_LAN_API_URL`，`ipconfig getifaddr en0`）；`localhost` 在手机上指手机自己；
  3. 开发者工具勾「不校验合法域名」；**它拿不到麦克风，音频必须真机**。
- 本地能量不够反复测试：在 `.env.local` 显式设 `DEV_ENERGY_TOPUP=true`（默认关；不会自动对云环境生效）。

**常用命令**（其余看 `package.json` 的 `scripts`）：

| 命令 | 作用 |
|---|---|
| `pnpm check` | typecheck + test + check:docs + plan:status --strict |
| `pnpm typecheck` / `test` / `build` | 单项 |
| `pnpm plan:status` / `plan:sync` | 任务 × git 证据 / 回写勾选 |
| `pnpm dev:docker[:logs\|:ps\|:down\|:reset]` | 起 / 跟 / 停 / 推倒 |
| `pnpm dev:mp` / `pnpm dev` | 小程序 watch / 本机后端 |
| `pnpm admin` | 内容管理台（127.0.0.1:4983） |
| `pnpm db:up` / `db:down` / `db:migrate` / `seed` | 数据库 |
| `pnpm db:info` / `db:info:prod` | 云库真实地址 / 版本 |
| `pnpm deploy:dev` / `deploy:prod` | 手动部署（备用；见 [deploy](docs/ops/deploy.md)） |
| `node tools/iconfont/build.mjs` | 重新生成图标产物 |

内容 / 回填脚本（`audio:envelope` · `covers:fetch` · `tags:reclassify` · `tips:backfill` · `audio:timing` · `docker:audio` · `db:audit` …）都在 `package.json`；默认 dry-run，加 `--apply` 才写（`db:audit` 还必须指定 `--user` 或 `--submission`）。

## 部署（速查）

| 项 | 值 |
|---|---|
| AppID / 服务 | `wxc0418392e9116a01` / `jupin` |
| dev / prod 环境 | `dev-d9gwooc6u41c18bd0` / `prod-9gjwc01kcd98d6d1` |
| dev 域名 | `https://jupin-357392-12-1258596499.sh.run.tcloudbase.com` |

- **发布**：push 到 `dev` / `main` → **云托管控制台流水线**构建部署。
- **GitHub Actions 只做检查、不部署**：`.github/workflows/` 里只有 [ci.yml](.github/workflows/ci.yml)（typecheck + test + check:docs）。
- **部署不灌库**：句库只由管理台写入；`SEED_ON_START` 写死 `false`。
- 手动部署 `pnpm deploy:dev` 是备用路径，受 CLI 上传 2 MiB 限制。
- ⚠️ 平台侧七条坑、真机前置清单、计费、迁移、环境变量注入等**全部在 [docs/ops/deploy.md](docs/ops/deploy.md)**，别在这里重复。

**三环境**：`local`（模拟器 → 本机 Docker）· `dev`（真机 / 体验版）· `prod`（正式版）；分流在 `config.ts` 按平台 + 版本自动进行，体验版也指 dev。
**环境变量**：根目录四份 `.env`（`.env` 公用 / `.env.local` / `.env.dev` / `.env.prod`），优先级 `进程变量 > .env.<mode> > .env`（唯一加载入口 [tools/env.mjs](tools/env.mjs)）。模板见 [.env.example](.env.example) 等；除 `*.example` 外全部 gitignore，绝不提交。

## 排错

- **`connect ETIMEDOUT`**：通常是云库地址过期（serverless 重建后内网 IP 变），`pnpm db:info` 核对，改 `.env.dev` 再部署。详见 [deploy](docs/ops/deploy.md)。
- **「服务端日志正常 + 前端报失败」**：先怀疑接口信封不一致（除音频字节流外一律 `{ ok, data }`），再怀疑网络。
- **句子 / 音频读不到**：正文在 `articles` 表；标准音在本机 `content/audio/` 或对象存储。旧文档里「正文在 `content/articles/*.json`」已过时。

## 已废弃（不要参考）

| 内容 | 状态 |
|---|---|
| [docs/archive/](docs/archive/) 下的 v1 文档 | 仅历史参考（积分 / 能力分 / SolidJS / 阿里云） |
| 等级徽章、三维成长值、解冻卡 | 整体废除 / 作废（改成花饼干补签 + 整段修复） |
| 实时逐词跟随 / 端侧评分分析 / 自检页 | 下线；`packages/shared/src/audio/` 只留 FFT / 重采样 / WAV |
| 分类 / 旧积分 / 关卡 / 包月订阅 | 下线，见 prd.md「已删除的概念」与 plan.md「已废弃 / 明确不做」（2026-12-23 起的「积分」是新概念，见 prd.md §7.6a） |

> 完整清单在 [plan.md](plan.md)。

## 文档目录

[docs/README.md](docs/README.md)：`research/`（引擎 · 平台 · 样式 · 内容生产）· `design/`（未实施的设计）· `experiments/` · `probes/` · `ops/`（部署 runbook）· `archive/`（v1）。
数据模型 ↔ 业务概念对照见 [docs/domain-model.md](docs/domain-model.md)（只读审计，不是真相来源）。
