#!/bin/sh
# 开发容器启动脚本：迁移 → 种子 → 起服务
#
# ⭐ 为什么要放进容器：
#    迁移和种子若在宿主机跑，用的是 .env 里的 localhost:${DB_PORT}；
#    在容器里跑则用 compose 注入的 db:3306。
#    两条路径并存极易搞混（"明明迁移了怎么还报表不存在"）。
#    放进容器 = 只有一条路径。
set -e

echo "[dev] 等待数据库可连接…"
# ⚠️ compose 的 depends_on: service_healthy 只在 compose up 生效；Docker 重启后
#    并行的容器启动顺序不保证（实测 jushuo-api 比 jushuo-db 早 1.2s 起来 ⇒
#    drizzle-kit 立刻 ECONNREFUSED）。所以迁移前自己等 DATABASE_URL 的 host:port。
node - <<'NODE'
const net = require('node:net')
let host = 'db'
let port = 3306
try {
  const u = new URL(process.env.DATABASE_URL || '')
  if (u.hostname) host = u.hostname
  if (u.port) port = Number(u.port)
} catch {
  /* 没有 DATABASE_URL 就按 compose 的 db:3306 等 */
}
const deadline = Date.now() + 60000
function waitOnce() {
  const s = net.connect({ host, port })
  s.once('connect', () => {
    s.destroy()
    console.log('[dev] 数据库可连接：' + host + ':' + port)
    process.exit(0)
  })
  s.once('error', () => {
    s.destroy()
    if (Date.now() >= deadline) {
      console.error('[dev] 数据库 60 秒内连不上：' + host + ':' + port)
      process.exit(1)
    }
    setTimeout(waitOnce, 1000)
  })
}
waitOnce()
NODE

echo "[dev] 应用数据库迁移…"
pnpm --filter @jushuo/server db:migrate

echo "[dev] 写入种子数据（幂等）…"
if pnpm --filter @jushuo/server seed; then
  echo "[dev] 种子完成"
else
  echo "[dev] ⚠️ 种子失败，继续启动（不影响空库调试）"
fi

echo "[dev] 启动开发服务…"
exec pnpm --filter @jushuo/server dev
