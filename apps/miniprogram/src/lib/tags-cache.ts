/**
 * 标签目录是全局数据：整个小程序会话只请求一次。
 * 分类面板 / 句子列表 / 其他入口都从这里取，不各自重复拉。
 */
import { fetchTags } from './api/client'

export interface TagItem {
  tag: string
  emoji: string
  count: number
}

let cache: TagItem[] | null = null
let pending: Promise<TagItem[]> | null = null

export function cachedTags(): TagItem[] | null {
  return cache
}

export function loadTags(): Promise<TagItem[]> {
  if (cache) return Promise.resolve(cache)
  if (pending) return pending
  pending = fetchTags()
    .then((res) => {
      cache = res.items.map((t) => ({ tag: t.tag, emoji: t.emoji, count: t.count }))
      return cache
    })
    .finally(() => {
      pending = null
    })
  return pending
}

/** 仅测试/后台刷新用 */
export function invalidateTags(): void {
  cache = null
  pending = null
}
