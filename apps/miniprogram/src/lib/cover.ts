/**
 * ⭐ 句子封面地址解析。
 *
 * - 本机：`/media/covers/...` + BASE_URL；
 * - 云端：`cloud://` fileID → `wx.cloud.getTempFileURL`（不依赖下载域名白名单）。
 *
 * ⚠️ 只在**展示前**解析；数据层存的始终是服务端给的地址 / fileID。
 */
import { BASE_URL } from '../config'
import { resolveCloudFileUrl } from './cloud-file'
import type { ArticleCover } from '@jushuo/shared'

export async function coverSrcOf(cover: ArticleCover | null | undefined, prefer: 'full' | 'thumb' = 'full'): Promise<string> {
  if (!cover) return ''
  const raw = prefer === 'thumb' ? cover.thumbUrl || cover.url : cover.url || cover.thumbUrl
  if (!raw) return ''
  if (/^https?:\/\//.test(raw)) return raw
  if (raw.startsWith('cloud://')) return resolveCloudFileUrl(raw)
  return BASE_URL ? BASE_URL.replace(/\/+$/, '') + raw : raw
}
