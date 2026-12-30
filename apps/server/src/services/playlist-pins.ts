import { dayKey } from '@jushuo/shared'

/**
 * ⭐ **首页推荐置顶规则**（运营配置）—— 唯一来源。
 *
 * - `global`：全局置顶；默认无范围限制、且用户还没刷到过（无曝光 / 没参与）时排在最前。
 * - `daily`：某一天（北京时间 `YYYY-MM-DD`）置顶；当天优先于全局置顶，适合新年等节点。
 *
 * ⚠️ 置顶不是普通加分：它只调整「用户还没刷到过」的候选顺序，用户刷到 / 参与后不再置顶。
 * ⚠️ 只在默认推荐流生效；分类 / 关注范围等限定范围下不插队（避免破坏筛选语义）。
 */
export interface PlaylistPinConfig {
  global: readonly string[]
  daily: Readonly<Record<string, readonly string[]>>
}

export const PLAYLIST_PINS: PlaylistPinConfig = {
  /** 当前全局最高推荐权重：未刷到的用户打开默认推荐流时第一句就是它 */
  global: ['60748a1fa8a9fcc1'],
  /** 例：`'2027-01-01': ['<articleId>']`（按北京时间自然日） */
  daily: {},
}

/** 某个时刻生效的置顶 id（当天置顶在前、全局置顶在后，去重） */
export function activePinIdsOf(at: Date, config: PlaylistPinConfig = PLAYLIST_PINS): string[] {
  const date = dayKey(at)
  const ids = [...(config.daily[date] ?? []), ...config.global]
  const out: string[] = []
  for (const raw of ids) {
    const id = String(raw ?? '').trim()
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}
