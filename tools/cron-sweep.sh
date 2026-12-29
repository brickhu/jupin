#!/bin/sh
# ⭐ 容器内 crond 每分钟调一次（Dockerfile 里 `crond -b`，见 tools/cron-sweep.crontab）。
#
# ⚠️ cron 的子进程**不保证继承**容器 env ⇒ 从 PID1 的 environ 里取 CRON_SECRET。
# ⚠️ 只打**本机** 127.0.0.1，走的是同一容器里的 Hono 路由：
#      · /api/cron/sweep      兜底清扫（判失败退能量 + 补结算 + 最近 1h 的支付查单）
#      · /api/cron/reminders  18:00–18:59 的打卡订阅消息（窗口外接口自己秒回 0）
# ⚠️ 输出丢 /dev/null：响应里有订单号/openid；只在失败时打一行（退出码）。
set -u

if [ -z "${CRON_SECRET:-}" ] && [ -r /proc/1/environ ]; then
  CRON_SECRET=$(tr '\0' '\n' < /proc/1/environ | sed -n 's/^CRON_SECRET=//p' | head -n 1)
fi
if [ -z "${CRON_SECRET:-}" ]; then
  echo "[cron-sweep] CRON_SECRET 未配置 —— 跳过（/api/cron/sweep 会 503）" >&2
  exit 0
fi

call_cron() {
  path=$1
  /usr/bin/wget -q -O /dev/null \
    --header="Authorization: Bearer $CRON_SECRET" \
    --header="content-type: application/json" \
    --post-data='{}' \
    -T 50 \
    "http://127.0.0.1:3000$path"
  rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "[cron-sweep] $(date -u +%Y-%m-%dT%H:%M:%SZ) $path 失败 rc=$rc" >&2
  fi
}

call_cron /api/cron/sweep
call_cron /api/cron/reminders
exit 0
