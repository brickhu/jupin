/**
 * 标签目录：固定 12 个，但 counts / emoji 以服务端为权威。
 * 页面启动即预取；分类面板先用本地词表渲染，接口到了再原地更新。
 */
import { TAG_VOCABULARY } from '@jushuo/shared'
import { fetchTags } from './api/client'

export interface TagItem {
  tag: string
  emoji: string
  count: number
}

/** 本地固定词表：接口没回来前先用它，保证面板首帧完整、不 loading、不撑高 */
export const FALLBACK_TAGS: TagItem[] = TAG_VOCABULARY.map((t) => ({
  tag: t.name,
  emoji: t.emoji,
  count: 0,
}))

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

/** 后台刷新/测试用 */
export function invalidateTags(): void {
  cache = null
  pending = null
}
