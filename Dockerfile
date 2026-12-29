# 生产镜像 —— 同时用于本地构建与**微信云托管**部署。
#
# ⭐ 构建上下文必须是**仓库根目录**：
#    云托管里对应「部署发布 → 目标目录」留空（等价于根目录），
#    对应 CLI 的 --targetDir=. ，对应 debug.config.json 的 buildDir: ""。
#    因为 pnpm workspace 必须能看到 pnpm-workspace.yaml / pnpm-lock.yaml / packages/shared。
#    云托管控制台的「Dockerfile 路径」填：Dockerfile（相对代码包根目录；
#    CLI 部署时由 --dockerfile Dockerfile + --targetDir 代码包根 决定）
#
# ⚠️ 运行阶段**没有 node_modules**：产物是 esbuild 打的单文件 bundle
#    （见 apps/server/build.mjs）。镜像小、冷启动快，
#    也绕开了「shared 的 main 指向 TS 源码、Node 加载不了」这个坑。

# ---- 构建阶段 ----
FROM node:20-alpine AS build
WORKDIR /app
#
# ⭐⭐ **全部换成国内镜像源** —— 2026-10-09 用户问「增量部署 3 分钟+ 合理吗」
#
# ⚠️ 从平台构建日志量出来的真实耗时（⭐ 而且**平台完全没有层缓存** ✗，
# 所以这些步骤【每次构建都重跑】✗）：
# apk add ffmpeg      39.4s  ← 从 dl-cdn.alpinelinux.org 拉 134MB ✗
# pnpm install        27.7s  ← 从 registry.npmjs.org 拉 596 个包 ✗
# npm i -g pnpm@9      3.1s  ← 同上 ✗
# pnpm build          14.3s  ← ⭐ 这一步是必要成本 ✓（改不掉 ✓）
# ⇒ ⭐ 三处慢的共同原因都是【从国外拉】✗ ⇒ 换国内源 ✓
#
# ⚠️ alpine 源要**按实际版本**写（⭐ 写死 v3.20 之类的会在基础镜像升级后 404 ✗）
# ⇒ ⭐ 从 /etc/alpine-release 现取 ✓
# ⚠️ 保留原源当兜底（⭐ 阿里云偶尔抖 ✓）—— 用 `--repository` 叠加而不是替换 ✓
#
# ⭐ 只换 npm registry（⭐ 实测 27.7s → 22.8s ✓ 有净收益 ✓）
# ⚠️⚠️ **apk 源必须换国内**（2026-12-04 改，见运行阶段那条注释）：
#    云上构建实测「`apk add ffmpeg` 跑 33 分钟只装到 44/102 个包就被超时杀掉」——
#    全部耗在从 dl-cdn.alpinelinux.org 拉 119 个包上。
#    ⚠️ 换之前必须确认**该 alpine 版本在镜像站上存在**（否则 apk 会先试镜像再等超时，
#       比不换还慢 —— 2026-10-09 就踩过：当时阿里云还没有 v3.23）。
#    ⇒ 现在改成**按构建时的 alpine 版本现拼**，并保留官方源兜底，见运行阶段。
RUN set -eux; \
    npm config set registry https://registry.npmmirror.com; \
    echo "registry=https://registry.npmmirror.com" > /root/.npmrc; \
    npm i -g pnpm@9

# ⚠️ 必须把**所有** workspace 成员的 package.json 都拷进来：
#    pnpm 按 pnpm-workspace.yaml 的 glob 找项目，少一个就会和 pnpm-lock.yaml 对不上，
#    --frozen-lockfile 会直接失败。
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/server/package.json ./apps/server/
COPY apps/miniprogram/package.json ./apps/miniprogram/
COPY tools/pipeline/package.json ./tools/pipeline/
RUN pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/server ./apps/server

# ⚠️ 服务端 scripts 会被 `tsc --noEmit` 检查：音节回填脚本引用了内容流水线的
#   `word-info.ts`（只依赖 @jushuo/shared 与已安装的 cmu/hyphen 数据包）。
#   Docker 构建上下文只带 apps/server，因此这里必须补上该源码，否则本地能找到、
#   云上报 TS2307 Cannot find module。只复制这个纯函数文件，不把整条工具链带进构建/运行镜像。
COPY tools/pipeline/src/lib/word-info.ts ./tools/pipeline/src/lib/word-info.ts
# ⚠️⚠️ **不再 COPY content，也不 mkdir** ✗ —— 它已经从 git 里移除
#    （用户明确要求 ✓ 内容是**产物**不是源码 ✓）
#    ⚠️ mkdir 一个空目录**没有意义**：`resolveStaticRoot()` 认的是"content 里有没有东西"，
#       而空目录里当然没有标准音 ⇒ 时长照样算不出来 ✓（见运行阶段那段"已知代价"✓）
# ⭐⭐ KWS 模型（端侧逐词标注用）—— **不进 git** ✗（4.4MB 的第三方预训练产物）
#    ⚠️⚠️ **先建目录**：抓取允许失败（下面 `|| echo` ✓）而失败时 assets/ 不存在 ✗
#       —— 那会让运行阶段那条 COPY **匹配不到路径 ⇒ 整个构建失败** ✗✗
#       等于把这里的"允许失败"完全废掉 ✓ 必须先 mkdir ✓
# ⚠️⚠️ **这一步失败不许把整个部署弄挂** ✗
#    模型只是个**可选资源**：没有它，只有「逐词标注」这一个功能降级 ✓
#    （路由会回 404「模型未就绪」✓ 端侧探针会明确报出来 ✓）
#    而它要从 GitHub releases 拉 31MB ✗ —— 构建机网络抽风是常事 ✓
#    ⇒ 用 `|| echo` 兜住：**构建照常成功**，只是 KWS 功能没就绪 ✓
#    ⚠️ 反过来（让它 fatal）的代价是：一次网络抖动 = **整个 dev 部署失败** ✗
#       而部署一挂，**所有别的改动也一起上不去** ✗ —— 那个代价大得多 ✓

RUN pnpm --filter @jushuo/server build

# ---- 运行阶段 ----
FROM node:20-alpine
WORKDIR /app

# ⭐ ffmpeg —— 音频归一化用（services/audio.ts）。
# ⚠️ 为什么服务端必须能解码：小程序录出来的是 **mp3**（RECORD_SPEC），
#    而讯飞只吃 16k/16bit/单声道**裸 PCM** ⇒ 每次提交都要真转一次码。
#    （开发者工具还会给 WebM/Opus，所以解码器面要宽。）
#
# ⚠️⚠️ **这一层是云上构建最脆的地方**（两次真事故）：
#    · 官方源 `dl-cdn.alpinelinux.org`：国内构建机每包几十秒 ⇒ 33 分钟超时（jupin-030）；
#    · 只写阿里云：2026-12-05 云上构建直接 `exit code: 1`（连不到/缺包），**整次部署失败**。
#    ⇒ 现在**逐个源试**，任一成功即走：腾讯云（云托管就在腾讯云内，命中率最高）
#      → 阿里云 → 华为云 → 官方源。每个源单独 `apk update`，失败就换下一个。
# ⚠️ 版本号**现取** `/etc/alpine-release`，不要写死 —— 基础镜像升级后写死会 404。
RUN set -eux; \
    ver="$(cut -d. -f1,2 /etc/alpine-release)"; \
    ok=0; \
    for host in \
        "https://mirrors.cloud.tencent.com/alpine" \
        "https://mirrors.aliyun.com/alpine" \
        "https://repo.huaweicloud.com/alpine" \
        "https://dl-cdn.alpinelinux.org/alpine" \
    ; do \
      echo "== 尝试源: $host =="; \
      printf '%s\n' "$host/v${ver}/main" "$host/v${ver}/community" > /etc/apk/repositories; \
      if apk update && apk add --no-cache ffmpeg; then ok=1; break; fi; \
      echo "== 源失败，换下一个: $host =="; \
      rm -rf /var/cache/apk/*; \
    done; \
    test "$ok" = "1"

ENV NODE_ENV=production
ENV PORT=3000
ENV MIGRATIONS_DIR=drizzle

# 迁移 SQL —— 容器启动时 AUTO_MIGRATE=true 会用到
COPY --from=build /app/apps/server/drizzle ./drizzle
# ⚠️⚠️ **不再 COPY content** ✗ —— 它已经从 git 里移除（用户明确要求 ✓ 内容产物不是源码 ✓）
#    云端**用不到它**：句子在库 ✓ 标准音在对象存储 ✓（admin.ts 明说服务端读音频
#    只认 `standard_audio` 那一列 ✓）
#    ⭐ 曾经有一条代价：`standardAudioMs()` 从 `content/audio/*.mp3` **现算**时长 ✗
#       ⇒ 没有 content 就会让阅读页那个 `00:23` 变空 ✓
#       现在**已经修掉** ✓ —— 时长改成**写入时量一次、存进 `articles.standard_audio_ms`**
#       （见 0063 迁移 + services/standard-audio.ts ✓）
#       ⚠️ 老内容要先跑一次回填：`pnpm --filter @jushuo/server audio:backfill`
#          —— 它**从对象存储读音频** ✓ 不需要 content/ ✓
#
COPY --from=build /app/apps/server/dist/index.mjs ./index.mjs
COPY --from=build /app/apps/server/dist/index.mjs.map ./index.mjs.map

# ⭐⭐ **支付/清扫的定时兜底** —— 云托管没有外部的 cron，官方做法是容器内 crond。
#    `tools/cron-sweep.sh` 每分钟 POST 一次本机 /api/cron/sweep；它自己从 PID1 的 environ
#    读 CRON_SECRET（cron 子进程不保证继承容器 env）。
#    ⚠️ 必须**先起 crond，再 exec node**；alpine 自带 busybox 的 crond 与 wget。
COPY tools/cron-sweep.sh ./cron-sweep.sh
COPY tools/cron-sweep.crontab /etc/crontabs/root
RUN chmod 755 ./cron-sweep.sh && chmod 600 /etc/crontabs/root

EXPOSE 3000
CMD ["sh", "-c", "crond -b; exec node index.mjs"]
