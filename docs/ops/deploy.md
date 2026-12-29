# 部署与云托管 runbook

> 2026-12-11 建。本文件是 [AGENTS.md](../../AGENTS.md)「部署」一节的展开，只记**平台事实与操作**。
> 业务规则以代码注释 / prd.md 为准，接口以 `/api/docs` 为准，任务以 plan.md 为准。
> 主入口只看 AGENTS.md；只有真要动部署时再来读这里。

## 1. 目标环境

| 项 | 值 |
|---|---|
| AppID | `wxc0418392e9116a01` |
| 环境 | dev = `dev-d9gwooc6u41c18bd0` ／ prod = `prod-d9gx0cjeb98e28b2d` |
| 服务名 | **`jupin`**（`MP_CLOUD_SERVICE`；写错报 `-601031`） |
| 公网域名(dev) | `https://jupin-357392-12-1258596499.sh.run.tcloudbase.com`（前缀跟服务名走；旧的 `jushuo-…` / `jupin-219743-…` 已 404） |
| 公网域名(prod) | `https://jupin-375569-11-1258596499.sh.run.tcloudbase.com` |
| 数据库 | 云托管 MySQL，内网 `MYSQL_ADDRESS`（`10.x.x.x:3306`） |

## 2. 发布通道（先认清哪条路是活的）

| 通道 | 现状 | 说明 |
|---|---|---|
| **云托管控制台流水线** | ⭐ 正式发布走这条 | 绑定 GitHub 仓库 + 勾「推送触发」⇒ push 到 `dev` / `main` 自动构建部署（国内构建）。 |
| **GitHub Actions** | ⭐ 只做检查，**不部署** | `.github/workflows/` 里只有 `ci.yml`：typecheck + test + check:docs。⚠️ **没有 `deploy.yml`**。 |
| **手动脚本** | 备用 | `pnpm deploy:dev` / `pnpm deploy:prod`（`tools/deploy-cloud.mjs`，读本地 `.env`，打当前工作区）。 |

⚠️⚠️ **手动脚本的已知限制**（写在 `.github/workflows/ci.yml` 顶部，别重新踩）：
- `wxcloud run:deploy --targetDir` 走的是控制台「手动上传代码包」，**上限 2 MiB** —— 本仓库装不下，会 400；
- `--image` 是另一条路（本机在国内时可用），也不是常规发布路径；
- ⇒ **能走控制台流水线就走流水线**，手动脚本只在排查/应急时用。

⚠️ **手动部署取「当前工作区」，与 git / commit 状态无关**：脚本把仓库根当场打包上传，要线上是某个分支，先切过去、工作区干净，再部署。

⚠️ **部署不灌库**（2026-12 定）：`SEED_ON_START` 在部署脚本里显式写 `false`，句库只由**管理台 / 后台接口**写入。
理由：容器冷启动时偷偷灌一批老句子，会把运营改过的内容顶掉，且部署日志里看不出来。本地开发不受影响（本机容器 entrypoint 的 `pnpm seed` 是开发动作）。

⚠️ **`service:config read/update` 与部署日志会把整套 `envParams` 明文回显**（含 `MYSQL_PASSWORD` / `TOKEN_SECRET`）：
- CI 里有 `::add-mask::` 兜住（见 `tools/deploy-cloud.mjs` 的 `addGithubMasks()`）；**本机没有这层**；
- 本机重定向出来的部署日志（`.tmp/*.log`）等于一份明文密钥副本，**用完就删**；
- 只想看配置时自己过滤（只打印 cpu/mem/minNum/maxNum 与 env 的键名，绝不打值）。

## 3. 真机体验前置清单

模拟器连本机 Docker，真机连云托管 dev —— **是两套东西**；跑不通先照此核对，别改客户端。

| # | 条件 | 怎么查（云托管没有日志可看，都看 `/health`） | 谁来做 |
|---|---|---|---|
| 1 | dev 服务已部署且在跑 | `curl <dev域名>/health` 返回 200 | 云托管流水线 / 手动部署 |
| 2 | 表结构是新版 | `existingTables` 里有 **`articles`**；还是 `arenas` / `arena_entries` 即停在旧 schema | 重新部署 |
| 3 | 句库不为空 | `articleCount` 不为 0 / null | **部署不灌库** ⇒ 先跑 `pnpm admin` 建内容 |
| 4 | 对象存储可用 | `/health?deep=1` 的 `storage.auth` = `ok`（需控制台开启「开放接口服务」，见下） | ⛔ 控制台点 |
| 5 | 标准音分发得出去 | 阅读页有声音 / `articles.audios` 有记录 | 管理台生成并上传 |

⚠️⚠️ **旧的第 4 条「镜像里有正文」已经作废**：正文是 `articles` 表上的列，镜像**不再 `COPY content`**。
所以云端 `/health?deep=1` 里 `content.ok` 很可能为 false、`missingCount` 非 0 —— 那是探针在找一份镜像里本来就没有的旧文件，**不是故障**，别照它去补 `content/articles`。
判据只看 `db` / `storage`。

**「开放接口服务」是唯一纯人工步骤，且有三件事**（官方四步里前三步缺一不可）：

| 步 | 做什么 | 踩过的坑 |
|---|---|---|
| ① | 控制台-云调用-**微信令牌权限配置**加接口白名单 | ⭐ 最容易漏；格式是**路径**不是完整 URL，要加 **`/_/cos/getauth`** |
| ② | 打开「开放接口服务」开关 | 要开在**本环境**上（dev / prod 各有一个） |
| ③ | **重新构建一次版本** | 官方：「实例扩缩容时不遵循当前开关，而遵循版本创建时的开关状态」 |
| ④ | 镜像里要有 shell | 官方：「依赖 shell，无 `sh/bash` 无法正常部署」。我们用 `node:20-alpine` ✓ |

生效判据（都做进了 `/health?deep=1`）：
- `storage.openapiDns` / `openapiActive`：解析到**公网 IP** 说明旁加载 sidecar 不在本实例；
- `storage.authError` 里有没有 `x-openapi-seqid`：没有即请求没被平台接管。
- 两个易混失败：**404 + 空 body + 无 seqid + DNS 是公网 IP** = 完全没被接管；`errcode: 85107` = 走通了但**路径不在白名单**。

## 4. 平台侧七条坑

1. **必须先监听，再做数据库初始化。** `serve()` 立刻执行，`void initDatabase()` 异步；否则存活探针（`initialDelaySeconds` 2 秒）会在端口监听前狂敲 → `connection refused` → 反复重启。
2. **CLI 没有查看容器日志的命令**（子命令只有 env / function / run / service / storage / version）。所以 `/health` 刻意**始终返回 200** 并回显 `db` / `dbError` / `dbAttempts` / `migrated` / `existingTables`。它是**存活探针**不是就绪探针。
3. **配置错误也不能 `process.exit(1)`**（进程退出 = `connection refused` = 部署失败且看不到原因）。`env.ts` 校验失败时降级为「带错误启动」，把哪个变量错了写进 `/health`。
4. **`tsc` 产物在 Node 跑不起来**：`moduleResolution: bundler` + 相对导入不带 `.js`（`ERR_MODULE_NOT_FOUND`），`@jushuo/shared` 的 `main` 又指向 `.ts`。⇒ 服务端用 **esbuild 打成单文件**（`apps/server/build.mjs`），运行镜像不需要 `node_modules`。
5. **`.dockerignore` 的硬规矩**（`@wxcloud/cli` 按它裁剪上传包）：
   - **凡是目录，一律连 `/**` 一起写**（`.git` 和 `.git/**` 都要有）。CLI 把含 `.` 的模式当文件，不会补 `/**`，而 readdir-glob 只过滤条目不剪枝 ⇒ 只写 `.git` 时 `.git/config` 匹配不到，目录里的东西全传上去。
   - 通配不会自动补：`.tmp` 匹配不到 `.tmp-ecdict`，要写 `.tmp-*`。
   - **不要写 `!` 否定规则**。
   - 后果不是「包大一点」：上传包撑到 ~100MB 时云端以 **`create_failed` 静默失败**（日志里一行报错都没有）。`tools/deploy-cloud.mjs` 部署前会量文件数/体积，>40MB 警告、**>80MB 拦下**；健康值 ~9MB / 540 文件。
6. **不要用 `execFileSync` 直接跑 wxcloud 并抛异常**：`error.message` 会拼进完整命令行（含 `MYSQL_PASSWORD` / `TOKEN_SECRET`）落到终端和日志。脚本自己 catch 并只输出脱敏尾部。
7. **接口信封只有一种**：除音频字节流外，一律 `{ ok: true, data }`。`/health` 曾经直接返回扁平对象，导致客户端每次健康检查都判失败。
   > 教训：当「服务端日志正常 + 前端报失败」同时出现，**先怀疑契约不一致，再怀疑网络**。

## 5. 三条硬约束与音频通道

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

⚠️⚠️ **本地与线上的音频通道是两条路**：本地 Docker 拿不到 COS 凭证（临时密钥要调 `/_/cos/getauth`，那是云托管**内网**接口），所以 `POST /api/users/uploads` 这类本地上传**只在 `STORAGE=local` 时开放**（云端 404）。不分叉的话，小程序把音频传到微信云、本地服务端却在 `.uploads/` 找不到，提交必然 400「读取音频失败」。

⚠️ **两个只有「换服务」才暴露的坑**：
- 旁加载是**服务级**的，只对创建于开关打开之后的实例生效；判据是容器内 `api.weixin.qq.com` 解析到 `169.254.x.x` / `10.x`。
- 旁加载用自签证书，Node 不认 ⇒ 必须设 `NODE_EXTRA_CA_CERTS=/app/cert/certificate.crt`（只能由服务环境变量给，`deploy-cloud.mjs` 已自动带上），否则报 `fetch failed ← self-signed certificate`。

## 6. 冷启动与超时

`minNum=0` 时闲置 30 分钟缩容到 0，下次要等 ~30 秒，而 `callContainer` 的 `timeout` 上限只有 15 秒 ⇒ **真机预览第一个请求会超时**。

⚠️⚠️ 这条**已经在前端解决**，别拿「把最小副本设成 1」来绕（那是 ≈2.86 元/天，见 §12）：
- `apps/miniprogram/src/lib/api/client.ts` 的 `LAUNCH_BUDGET_MS = 50_000`（15s + 退避 + 15s + 退避 + 15s）覆盖 30 秒级冷启动；
- **只给入口类请求**（首屏那几个 + 从首页进朗读页时的正文那一拉）；会话中的请求仍是 12 秒快速失败；
- ⇒ **dev 与 prod 现在都是 `minNum=0`**；「dev 常驻以便避开冷启动」这个旧口径作废。

## 7. 分支、Secrets、流水线

| 分支 | 后端 | 小程序 | 数据库 |
|---|---|---|---|
| `feature/*` | 不部署 | 仅构建检查 | — |
| **`dev`** | **dev 环境**（push 触发云托管流水线） | 仅构建检查 | 容器启动时自动迁移 |
| **`main`** | **prod 环境**（合并即部署） | 仅构建检查 | 容器启动时自动迁移 |

⚠️ 小程序**不按分支分环境**：三种模式在构建期一起烘进包，由 `config.ts` 运行时按平台与版本分流（模拟器→本机、开发版→dev、体验版/正式版→prod），所以小程序只上传一次，只有后端分环境部署。

| Secrets | 级别 | 从哪来 |
|---|---|---|
| `WXCLOUD_APPID` · `WXCLOUD_CLI_SECRET` | 账号级 | 控制台 → 全局设置 → CLI 密钥 |
| `XFYUN_APP_ID` · `XFYUN_API_KEY` · `XFYUN_API_SECRET` | 账号级 | 讯飞 ISE |
| `WX_APPID` · `WX_SECRET` | 账号级 | 小程序 AppID / AppSecret（服务端用：`/tcb/*` 与 `code2session`） |
| `WXCLOUD_ENV_ID` | 环境级 | dev / prod 各一份 |
| `MYSQL_ADDRESS` · `MYSQL_USERNAME` · `MYSQL_PASSWORD` · `MYSQL_DATABASE` | 环境级 | 云托管 MySQL（手动开通时自己填） |
| `TOKEN_SECRET` | 环境级 | ⚠️ 各环境必须不同且不能省（省了脚本现生成一个，runner 一换代登录态全掉） |
| `XPAY_*` | 环境级 | 虚拟支付（`XPAY_ENV` 不进 Secrets，由 deploy 脚本按环境写死：dev=沙箱 / prod=现网） |

不用手抄：`node tools/gh-secrets.mjs dev`（只列）· `… dev --apply` · `… prod --apply`（需先 `gh auth login`）。环境级建议用 GitHub **Environment**（`dev` / `prod`），可给 `prod` 配 **Required reviewers**。

`SEED_ON_START` 这个 Variable **已作废**（部署不灌库，脚本里写死 `false`）。

**流水线现状**：`.github/workflows/ci.yml` = 类型检查 + 测试 + 文档检查；云托管控制台流水线负责构建部署。小程序体验版目前人工用开发者工具上传（`miniprogram-ci` 是自建流水线时的替代）。

## 8. 数据库迁移

迁移**不能跟着部署自动跑**（不可逆、多实例滚动发布可能并发、出问题需人工判断）。用 expand-contract：

```
部署新代码（兼容新旧 schema）→ 手动 / 单独 job 跑迁移 → 观察无误 → 清理旧字段
```

- 容器侧 `AUTO_MIGRATE=true` 只用于本地/测试；线上迁移由人确认。
- 推迟到下一次部署的迁移放 `.deferred/`（当前：`0043_misty_mathemanic.sql`，见该目录 README 的放回步骤）。

## 9. MySQL 5.7 → 8.0：只能注销重建

> 官方：「不支持从 MySQL 5.7 原地升级到 8.0，需要注销后重新开通」「选定版本后不可修改」。

三个不可逆决策点：**版本**（开通后不可改）、**`lower_case_table_names`**（8.0 开通后不支持改；本项目表/列/索引/约束名全小写，选默认即可）、**新密码**（重开要重设）。

```bash
pnpm db:info                                   # 0. 看清当前真实地址与版本
# 1. 控制台 → dev → MySQL →「销毁数据库」；2.「重新开通」选 8.0 并设新密码
# 3. 改 .env.dev 的 MYSQL_ADDRESS / MYSQL_PASSWORD（deploy 会覆盖服务配置）
pnpm db:info                                   # 校验 .env.dev 与真实地址一致
pnpm deploy:dev                                # 4. AUTO_MIGRATE=true 容器启动自动建表
curl https://jupin-357392-12-1258596499.sh.run.tcloudbase.com/health
```

⚠️ 判断能否**直接销毁**：库里只有可重建的种子数据 → 可以；有真实成绩 / 支付记录 → ⛔ 必须先导出（DMC 导出 SQL → 销毁 → 重开 → 导入）。

## 10. 三环境：local / dev / prod

| 环境 | 谁在用 | API 通道 | 云托管环境 | 服务 |
|---|---|---|---|---|
| **local** | 模拟器 | `wx.request` → `http://localhost:8899` | dev（仅对象存储） | 本机 Docker |
| **dev** | 真机调试 / 预览（开发版） | `wx.cloud.callContainer` | `dev-d9gwooc6u41c18bd0` | `jupin` |
| **prod** | 体验版（trial）/ 正式版（release） | `wx.cloud.callContainer` | `prod-d9gx0cjeb98e28b2d` | `jupin` |

分流不用手改：`wx.getDeviceInfo().platform`（`devtools`/`ios`/`android`）+ `wx.getAccountInfoSync().miniProgram.envVersion`（`develop`/`trial`/`release`）→ `devtools→local`；`develop→dev`；`trial/release→prod`。模拟器优先：在开发者工具里打开体验版/正式版也走 local。

⚠️ **体验版与正式版共用 prod 数据库**：体验版的测试成绩会进入正式榜单，不要用体验版跑批量脏数据。临时强制环境用 `ENV_OVERRIDE`（验完改回 `null`）。

⚠️ **跨环境本地缓存**：客户端在 `app.onLaunch` 检测到运行环境（local/dev/prod）变化时，会先清空一次本机 storage 与相关内存缓存（token、用户状态、参与/统计、未确认录音、队列、词典/封面等），再写入当前环境标记；同一环境内不重复清。旧版本没有该环境标记，升级后的首次启动也会清一次，避免体验版从 dev 切到 prod 时带着旧身份或旧战绩缓存。

**小程序配置是构建期注入的**（小程序没有 `process.env`）：根目录 `.env` 的 `MP_*` → `build.mjs`（经 `tools/env.mjs`）→ esbuild `define` → `config.ts` 的 `__MP_*__` 常量。

| 变量 | 用途 |
|---|---|
| `MP_LOCAL_API_URL` | 模拟器打的本机地址 |
| `MP_LAN_API_URL` | 真机走局域网的逃生通道（留空即禁用） |
| `MP_DEV_ENV_ID` / `MP_PROD_ENV_ID` | dev / prod 环境 ID |
| `MP_CLOUD_SERVICE` | 云托管服务名 |

**改环境只改 `.env`，不改代码**。⚠️ 前四项缺失时构建**直接失败**（否则会产出静默连不上的坏包）。

⚠️ **三环境数据完全隔离**：dev / prod 各有自己的 MySQL 与对象存储桶。**不要在 prod 灌种子做验证**；正式榜单数据只能来自真实用户。

## 11. 服务端怎么读小程序直传的音频

小程序 `wx.cloud.uploadFile` 直传后，服务端按 `fileID` 取回音频送评测。采用官方做法：**COS-SDK +「开放接口服务」取临时密钥**：

```js
GET http://api.weixin.qq.com/_/cos/getauth   // ① 取临时密钥（容器内，零长期密钥）
// ② 用 getAuthorization 回调初始化 COS-SDK（自动续期）  ③ cos.getObject / cos.deleteObject
```

`fileID` → COS Key 的转换在 `storage/types.ts` 的 `normalizeKey()`（形体：`cloud://<env>.<bucket>/audio/xxx.pcm`）。

⚠️ 未开启「开放接口服务」时 `/_/cos/getauth` 返回 **HTTP 404**。为此做了 `GET /health?deep=1`（仅 `DIAG_ENABLED=true`）：把「取临时密钥 → 读一个不存在的 key」跑一遍，期望拿到 `NoSuchKey` —— 它证明鉴权/桶/地域全对。

两条不选的路：客户端取临时链接再让服务端 fetch（**SSRF 面** + 域名白名单）；`tcb/batchdownloadfile`（需要 `access_token`，多一层令牌生命周期）。

## 12. 云托管怎么计费 —— 没有「免费版」

**按量付费，每日结算、次日扣费**（控制台 → 费用中心 → 充值与账单）。
免费额度只有**账号下第一个环境**有，**有效期 3 个月**且有上限；过期/超出即按刊例价扣。⚠️ **静态资源存储没有任何免费额度**（开通即计费）。

**本项目实测**：

| | prod | dev |
|---|---|---|
| 创建时间 | 2026-01-21 10:45:01 ← 首个环境（免费额度在它头上） | 2026-01-21 10:48:12 ← 多建的那个 ⇒ 从建好就在计费 |
| 服务规格 | 1 核 2 G · 最小副本 0 · 最大 5 | 1 核 2 G · 最小副本 0 · 最大 1 |

- 两份额度都在 **2026-04-21** 到期 ⇒ 现在没有「免费」档位可切，只能**别让实例常驻**。
- 单价：1 核 2 G = 0.119 元/小时 ⇒ 常驻 ≈2.86 元/天 ≈ 86 元/月。
- 实测 dev 曾每天 ~5.8 元，主体是容器常驻 + MySQL 跟着不睡；`minNum=0`（2026-10-09）后这笔消失。
- **部署本身先起 1 个实例、约 30 分钟才缩容** ⇒ 每次部署 ≈0.06 元实例费。
- 官方写着「构建 0.05 元/分钟」，但 2026-10-10 拿 L3 账单核对：两次 source 构建**一分钱没扣**；配置变更走 `UploadType: image` 复用镜像，也不产生构建。别再用「每次部署 0.1–0.2 元」估算。
- 仍会每天产生、无法归零的：MySQL 存储（≈0.005 元/天）、对象存储容量；`DELETE_AUDIO_AFTER_SCORE` 两端都是 `false`（音频永久保留，刻意的产品决定）。
- **欠费红线**：12 小时内继续扣费；12 小时～7 天所有环境停服但存储继续扣；**超过 7 天资源销毁，账号下所有环境被删除，无法找回**。

**改规格 / 副本数**：

```bash
# ⚠️⚠️ 别裸跑：service:config read/update 会把整套 envParams 明文回显（2026-10-09 实际漏过）
./node_modules/.bin/wxcloud service:config update -e dev-d9gwooc6u41c18bd0 -s jupin \
  -c 1 -m 2 -n 0 -x 5 --cpuThreshold 60 -l stdout --noConfirm
```

- 改配置会**自动发布一个新版本**（沿用最后一次版本的代码）；发布中再改会得到 `ResourceInUse`。
- 规格只能按官方搭配：0.25/0.5 · 0.5/1 · 1/2 · 2/4 · 4/8 · 8/16 · 16/32。
- ⚠️ 顺带实测：`service:config read` 显示的 `envParams` 可能**滞后** —— 判据要**打接口**，不要只看回显。

## 13. 排错

### `connect ETIMEDOUT` 通常是地址过期

云托管 MySQL 是 serverless，实例重建/迁移后内网 IP 会变，而服务环境变量不会自动跟着变，于是容器连一个不存在的地址。

- `ETIMEDOUT` = 完全没有应答（包进黑洞）；`ECONNREFUSED` = 主机可达、端口没开（有 RST）。
- 查法：`pnpm db:info`（打印集群 ID / 版本 / 状态 / 内外网地址，并比对 `.env.<env>`）。
- 修正：改 `.env.dev` 的 `MYSQL_ADDRESS` 再 `pnpm deploy:dev`（本地文件的 `MYSQL_*` 覆盖服务配置；控制台改配置要求「没有部署任务在跑」，否则 `ResourceInUse`）。

### 本地 dev 容器的 `ECONNREFUSED …:3306`

先看 `docker compose ps`：`jushuo-db` 是不是 healthy。Docker 重启后会并行拉起容器
（compose 的 `depends_on` 只在 `compose up` 时生效），`jushuo-api` 可能比数据库早 ~1 秒起来，
`drizzle-kit migrate` 立刻 ECONNREFUSED。entrypoint 现在会等 `DATABASE_URL` 的 host:port
（1 秒一次、最多 60 秒）再迁移；还不行看 `docker compose logs api`。
云托管上报这个错才按上一节查地址（本地报错先别改 `.env.dev`）。

### 常用核查

```bash
pnpm db:info                 # 云库真实地址 / 版本 / 状态
curl -s <dev域名>/health     # 存活 + db + migrated + existingTables
curl -s '<dev域名>/health?deep=1'   # 需 DIAG_ENABLED=true；storage / content 探针
pnpm deploy:dev              # 手动发布（注意 §2 的限制）
```

## 14. 公开词典接口的防滥用边界

- `GET /api/dict/:word` 是公开只读接口：词形必须 ≤64 字符、只含英文词字符（字母 / 词内撇号 / 连字符）
  —— 超长或非法字符直接 400，不会触发有道查询。
- 速率限制在 `apps/server/src/routes/dict.ts` 的进程内固定窗口里：
  **每客户端地址 60 次/分钟**，超限回 `429 { code: 'RATE_LIMITED' }` + `Retry-After`（秒）。
  客户端地址取 Node socket 的 remote address；只有 remote 是本机 / 私网（也就是自己的反向代理）时
  才采信 `X-Forwarded-For` 的第一个地址，公网直连伪造的转发头不参与限流桶。
- “确认词典查不到”在 `services/dict.ts` 的进程内负缓存保留 5 分钟（最多 5000 个词）；
  同一词并发查词会单飞成一次上游请求。上游超时 / HTTP 错 / JSON 解析失败**不写负缓存**，后续请求可立即重试。
- ⚠️ 限流桶、负缓存和单飞都在**单进程内存**里：重启清零；当前云托管副本数为 1，够用。
  如果以后扩容到多副本，必须把它换成共享限流 / 共享缓存（或网关限流），不能假设各副本共享额度。
- 排查时看服务日志里的 `[dict] 有道查词失败` / `[dict] 有道没有这个词`；前者是上游故障、后者才会写负缓存。

## 15. B500 旧表 / 旧列删除前的归档

迁移 `0107_drop_legacy_tables.sql` 会删除 `subscriptions`、`reviews`、`vocab_exams` 三张废弃表，
以及 `users.unionid`、`users.member_until` 两列。业务代码与 schema 已不再引用它们。

- **dev / prod 执行迁移前必须先归档**（`AUTO_MIGRATE` 只用于本地/测试；线上迁移由人确认）：
  ```bash
  APP_ENV=dev pnpm db:archive-legacy
  APP_ENV=dev pnpm db:archive-legacy --apply --out=/secure/jushuo-legacy-dev-20261229.json
  APP_ENV=dev pnpm db:migrate
  ```
  `--apply` 只写本地归档文件（0600），脚本只执行 `SELECT`、不改库；dry-run 打印每张表 / 每列行数。
  归档文件含用户历史数据和旧 `unionid`，必须放受控位置，绝不能提交；本地默认目录 `.db-archives/` 已在 `.gitignore`。
- **保留决定**：`subscriptions`（旧会员订阅）与 `reviews`（旧 AI 点评任务）整表导出留档后删除；
  `vocab_exams`（旧生词小考完成记录）整表导出后删除；`users.unionid` 只导出非空行（历史微信凭据，
  仅供受控审计）后删列，`users.member_until` 导出非空行（旧会员到期冗余）后删列。
  这些归档只用于审计/追溯，不恢复、不被应用读取。
- **本地 2026-12-29 执行前记录**：`subscriptions` 0 行、`reviews` 0 行、`vocab_exams` 5 行、
  `users.unionid` 非空 0 行、`users.member_until` 非空 71 行；已生成受控归档文件（0600，未进 git），
  随后应用 `0107_drop_legacy_tables.sql`。
- ⚠️ 历史迁移 `0069_wipe_user_history.sql` 里的 `DELETE FROM reviews` 是历史记录，不修改；
  当前清库脚本 `wipe-history.ts` 已移除 `reviews`，避免表删除后执行失败。

## 16. B502 休眠奖励系统移除

迁移 `0109_drop_reward_system.sql` 删除 `reward_rules` 与 `reward_grants` 两张废弃表；
同时已移除结算里的奖励求值、启动时的默认规则种子、`services/rewards.ts` 及共享常量。

- **迁移前先记录行数**（只读）：
  ```sql
  SELECT COUNT(*) AS rules FROM reward_rules;
  SELECT COUNT(*) AS grants FROM reward_grants;
  ```
  若目标环境 `reward_grants` 非零，先导出该表留档再迁移；没有发放流水则无需保留配置规则。
- **本地 2026-12-29 执行前记录**：`reward_rules` 1 行（`sentence_top_record`，`enabled=0`，从未启用），
  `reward_grants` 0 行；没有历史奖励账务，故无需额外归档，直接应用 `0109_drop_reward_system.sql`。
- 奖励规则代码（`sentence_top_record` / `sentence_top_exceed`）和对应能量奖励已不再参与结算；
  现行结算只结算连战、饼干与积分。

## 17. B503 存量数据一致性审计与定向修复

命令入口：`pnpm db:audit`（服务实现 `apps/server/src/services/data-audit.ts`）。
默认**只读**，有异常时退出码为 1（与 `db:energy` / `db:participations` 同约定）。

- **只读报告**（任何环境都先跑这一步）：
  ```bash
  APP_ENV=dev pnpm db:audit
  APP_ENV=dev pnpm db:audit --user 123
  APP_ENV=dev pnpm db:audit --submission <submissionId>
  APP_ENV=dev pnpm --silent db:audit --json > audit-report.json
  ```
  检查项：`confirmed_unsettled`（已确认但未结算）、`confirmed_cookie_unclaimed`
  （已确认但没领饼干）、`stale_pending_pointer`（已确认却还挂着待确认指针）、
  `word_stats_mismatch`（`user_word_stats` 缺失/旧词形/错值/重复归一）、
  `cookie_balance_mismatch`（`users.cookies` 与 `cookie_ledger` 合计不一致）。
- **只做定向修复**：`--apply` 必须同时指定 `--user <id>` 或 `--submission <sid>`，
  无范围 `--apply` 直接拒绝（非 0 退出）；脚本没有清库、全表覆盖或批量跨用户修复入口。
  ```bash
  APP_ENV=dev pnpm db:audit --user 123 --apply
  APP_ENV=dev pnpm db:audit --submission <submissionId> --apply
  ```
  修复复用幂等业务入口：`confirmSubmission`（残留 pending 指针）、
  `repairConfirmedSubmission`（已确认未结算）、`claimCookies`（未领饼干）、
  `rebuildWordStatsForUser`（该用户单词统计）、`reconcileCookieBalance`（按流水合计校正余额缓存）。
  修完立即重新审计；重复执行无新差异时不做任何写入。
- **本机 2026-12-29 验证**：真实库专用 `zb503it-` 测试用户覆盖全部 5 类检测与定向修复，
  4 个集成用例通过（含重复执行不变、无关用户不变、`--submission` 不碰同用户另一条提交）；
  本地全量只读报告为 0 问题。
- **dev 2026-12-29 只读报告**（通过外网地址，仅 SELECT）：5 个用户存在
  `word_stats_mismatch`（用户 1–5），其余四项均为 0；没有执行任何修复。
- **prod 当前工作区无法出报告**：`db:info prod` 返回账号无该环境（`InvalidParameter`），
  且 `.env.prod` 内网地址本机不可达。请在可访问 prod 的受控环境按上面命令只读执行；
  确认报告并逐用户批准后，才执行带 `--user` 的定向修复。
