/**
 * ⭐ **句屏「N人跟读」文案的唯一生成处**（prd §7.1c，2026-12-27 定；文案模板在 `copy/zh-CN.ts`）。
 *
 *   · 没有关注的人跟读：`12人跟读`
 *   · 确实还没有人跟读（人数 = 0）：`暂无人跟读`
 *   · 只有一位关注的人、全句只有他：`飞跟读过`
 *   · 有关注的人、总 N 人：`飞等N人参与`（只取最后参与的那一位，N 含被点名好友）
 *
 * ⚠️ 服务端最多给 1 个昵称，按最近一次参与（lastAt）排序；这里仍做兜底（只取第一个 / 过滤空名），
 *    即使调用方传了多个名字，也只点名最后参与的那一位。
 * ⚠️ `等 N 人参与` 的 N 是**总跟读人数**（包含被点名好友），不做减法。
 * ⚠️ 人数未知（null / undefined）= 不画文案（与原来 `N人读` 的"还不知道就留空"同一条口径）；
 *    确认 0 人 = `暂无人跟读` —— 「还不知道」与「确实没人」是两件事。
 * ⚠️ 总人数包含「我」吗？包含 —— 它是全句已确认跟读人数；文案不需要特判自己。
 */
import { COPY } from '../copy/zh-CN'
export function readerLabelOf(
  participantCount: number | null | undefined,
  followeeNames?: readonly string[] | null,
): string {
  if (typeof participantCount !== 'number' || !Number.isFinite(participantCount) || participantCount < 0) {
    return ''
  }
  const total = Math.floor(participantCount)
  if (total === 0) return COPY.messages.lib.readerLabel.readerLabelOf
  const names = Array.from(
    new Set(
      (followeeNames ?? [])
        .map((name) => String(name ?? '').trim())
        .filter((name) => name.length > 0),
    ),
  ).slice(0, 1)
  if (names.length === 0) return total + COPY.messages.lib.readerLabel.readerLabelOf2

  if (total === 1) return names[0] + COPY.messages.lib.readerLabel.readerLabelOf3
  return names[0] + COPY.messages.lib.readerLabel.readerLabelOf4 + total + COPY.messages.lib.readerLabel.readerLabelOf5
}
