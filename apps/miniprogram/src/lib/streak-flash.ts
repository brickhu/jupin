import type { StreakView } from '@jushuo/shared'

/**
 * ⭐ **确认之后要不要弹「连战」屏**（确认流程的 streak 步骤）。
 *
 * 只有这一笔属于「**今天已计入的首次连战**」才弹：
 *   · 服务端 `streak.readToday === true` —— 今天（北京时间自然日）有计入；
 *   · 前端快照 `streakDone === false` —— 今天此前还没弹过 / 没显示已参与。
 *
 * ⚠️ 不能只看 `!streakDone`：隔天确认**昨天**的待确认成绩时，今天确实还没读
 *    （快照 false），但那一笔的连战已在昨天出分时按 `submissions.created_at` 计入，
 *    服务端 last_read_date 还是昨天、`readToday=false`。这时再弹「连战」= 把昨天算成今天。
 */
export function shouldFlashStreak(
  streak: Pick<StreakView, 'readToday'> | null | undefined,
  streakDone: boolean,
): boolean {
  return !!streak && streak.readToday === true && !streakDone
}
