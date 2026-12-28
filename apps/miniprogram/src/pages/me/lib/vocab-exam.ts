/**
 * ⭐ 生词小考的显示文案（纯函数）。
 * 倒计时来自服务端 `nextExamAt` 与 `serverNow` 的差值，端上只负责每秒重算；
 * 不拿手机时区/时钟直接算「几点」—— 只显示剩余多久。
 */
export function examCountdownTextOf(ms: number): string {
  const left = Number(ms)
  if (!Number.isFinite(left) || left <= 0) return '0分'
  /** 向上取到分钟边界：还剩 30 秒也别显示 0 分 */
  const minutes = Math.max(1, Math.floor(left / 60_000))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? hours + '小时' + rest + '分' : rest + '分'
}
