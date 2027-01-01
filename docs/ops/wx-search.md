# 微信搜一搜 · 内容接入推送

> 角色：运维 runbook（2027-01-01）。产品口径见 [prd.md](../../prd.md) §7.11c；
> 任务见 [plan.md](../../plan.md) B557。本文只写**怎么在微信后台和本仓库里操作**，
> 不重复产品规则。

## 先确认：这是两种不同的流量路径

| 路径 | 微信侧入口 | 代码侧 |
|---|---|---|
| 自然抓取 | 搜一搜爬虫按小程序页面和页面内链接发现公开页 | 公开句页 + 句库目录（B549）；`sitemap.json` 已下线，不需要配置 |
| **内容接入（推送）** | 小程序后台「推广与搜索 → 微信搜一搜 → 运营中心 → 内容接入」 | 管理端 `/api/admin/wx-search/sync` + `pnpm wx:search:push` + 自动同步开关 |

后台「内容接入 → 接入概况」里的「总页面收录数」统计的是**内容接入 / 数据推送**链路；
没申请资格、没推测试数据或审核未通过时，这里显示 0 或空并不能说明自然抓取的情况。

## 内容接入的外部前置

以下全部由微信后台审核决定，**代码不能绕过**（官方文档
https://developers.weixin.qq.com/miniprogram/introduction/widget/we-search/WXAPAGES.html ）：

- 主体和开放类目符合要求，账号已完成备案且未被限制搜索；
- 月均 DAU ≥ 5000、已发布上架超过 30 天、以图文资讯内容为主营业务；
- 在后台「内容接入」提交申请，并先推送 **300 条测试数据**；
- 测试数据审核通过后提交正式数据，正式数据审核通过后才能在搜索中展示。

⚠️ **类目提醒**：仓库现有资料记录我们的服务类目是「工具」，而官方内容接入的 6 个开放一级类目
（政务服务 / 商业服务 / 医疗服务 / 金融业 / 文娱 / 社交）里**没有「工具」**。
如果小程序后台当前仍是「工具」类目，这个申请大概率无法通过；需要先在后台确认实际类目，
按官方清单调整 / 增加符合条件且与主营一致的类目，或等平台开放。运营者需自行处理类目资质，
代码和推送工具不能改变账号类目或准入状态。

截至 2027-01-01 线上公开句库只有约 152 条已上线句子，少于开通流程要求的 300 条测试数据。
微信不允许把未上线 / 重复页面拿来充数（内容质量规范），所以**先把公开句库补到 300 条以上**
再提交测试。若后台申请入口无法使用或审核不通过，需要按微信后台提示处理类目 / DAU / 主体问题。

## 本仓库的操作

所有命令默认只报告，**不加 `--apply` 不会调用微信**。

`--mode test` 推送审核数据（`wxsearch_testcpdata`，不会出现在搜索结果）；
`--mode live` 推送正式数据（`wxsearch_cpdata`，必须先通过内容接入审核）。

```bash
# 1) 只检查：线上有多少已上线金句、是否满足 ≥ 300 条
node tools/push-wx-search.mjs --env prod --mode test

# 2) 提交测试数据（需先在小程序后台提交内容接入申请并在审核流程中）
node tools/push-wx-search.mjs --env prod --mode test --apply

# 3) 正式数据审核通过后，推送正式数据
node tools/push-wx-search.mjs --env prod --mode live --apply

# 只推指定句子（调试 / 增量）
node tools/push-wx-search.mjs --env prod --mode live --ids 4dbc00b50fdefff2,<另一个id> --apply
```

工具调用服务端的 `POST /api/admin/wx-search/sync`（与其它 admin 接口同用 `ADMIN_TOKEN`），
服务端用 `WX_APPID` / `WX_SECRET` 换 access_token 后调用官方
`search.submitPages`。接口返回 `108003` 时脚本会直接显示「内容接入未获权限」及原始错误码，
不会假装成功。推送内容取自**已上线且有正文**的 `articles`，路径固定为
`pages/sentence/index?articleId=<id>`；草稿不推。

> ⚠️ **平台实测坑（2027-01-01）**：AppID 没有内容接入权限时，微信可能返回
> `{"errcode":0,"errmsg":"ok","scope_data_errmsg":"该 appid 暂不允许推送数据"}`。
> 此时 errcode 是 0 但实际被拒；我们的服务端/工具会把非空的 `scope_data_errmsg` 当失败并显示
> 「当前 AppID 暂未获得内容接入推送权限」，不会误报推送成功。

## 自动增量同步（可选）

内容上线后微信要求持续更新（至少每周一次；下架的页面要推删除信号），否则会形成死链并影响排序。
开启后在管理台每次写入句子时自动增量同步：

1. 在对应环境的 `.env.<env>` 里设置 `WX_SEARCH_PUSH_MODE=live`（审核阶段可先 `test`；默认 `off`）；
2. 重新部署服务（`tools/deploy-cloud.mjs` 会把该变量带进云托管环境变量）；
3. 管理台发布 / 更新已上线句子会推送 `update=1`；下架 / 删除会推送 `update=3`。

推送失败只写服务端日志，不会让内容发布失败。首次上线或改了标题 / 正文后，建议再用上面的批量工具
推一次，并在小程序后台确认正式数据审核状态。

## 常见返回

| 错误码 | 含义与处理 |
|---|---|
| `errcode=0` 但 `scope_data_errmsg=该 appid 暂不允许推送数据` | AppID 暂未获得内容接入推送权限，先申请 / 等审核；不要按成功处理 |
| `108003` | 没有内容接入权限：未申请、测试数据未过审或正式数据未过审；先去后台完成申请 / 审核 |
| `85091` | 小程序后台的搜索开关被关闭，到设置页打开 |
| `85083` | 小程序搜索功能被禁用 |
| `40066` | 页面被索引规则禁止；检查后台页面索引 / sitemap 设置（本仓库已不保留 sitemap） |
| `47006` | 今日推送页面数达到微信限额（50 万） |
| `47004` | 单次推送页面超过 1000；本工具按 100 条自动分批 |
| `40211` | `data_list` 结构校验失败；看服务端日志里的原始 errmsg 和发送 body |

## 推送载荷

`data_list` 的字段由 `packages/shared/src/wx-search.ts` 的 `wxSearchPageOf` 统一构造：

- `path`: `pages/sentence/index`
- `query`: `articleId=<16 位文章 id>`
- `@type`: `wxsearch_testcpdata` / `wxsearch_cpdata`
- `update`: `1` 新增 / 覆盖，`3` 删除
- `content_id`: 文章 id
- `page_type`: 固定 `2`
- `title`: `英文跟读｜原句｜译文`（与小程序公开页标题一致）
- `abstract`: 原句、译文
- `mainbody`: 原句 + 译文（纯文本、无 HTML）
- `time_publish`: 已上线时间（无则 createdAt），unix 秒
- `time_modify`: 本次推送时间，unix 秒
