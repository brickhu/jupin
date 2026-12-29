/**
 * ⭐ 生词小考的显示文案（纯函数）。
 * 倒计时来自服务端 `nextExamAt` 与 `serverNow` 的差值，端上只负责每秒重算；
 * 不拿手机时区/时钟直接算「几点」—— 只显示剩余多久。
 */
import { COPY } from '../../../copy/zh-CN'
export function examCountdownTextOf(ms: number): string {
  const left = Number(ms)
  if (!Number.isFinite(left) || left <= 0) return COPY.messages.common.zeroScore
  /** 向上取到分钟边界：还剩 30 秒也别显示 0 分 */
  const minutes = Math.max(1, Math.floor(left / 60_000))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? hours + COPY.messages.pages.meLibVocabExam.examCountdownTextOf + rest + COPY.messages.common.minutesUnit : rest + COPY.messages.common.minutesUnit
}
