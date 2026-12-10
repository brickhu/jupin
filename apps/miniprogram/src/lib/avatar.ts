/**
 * ⭐ **头像的唯一规则**（用户 2026-12-09 定）：
 *
 *   有真实头像（cloud fileID / http 地址）⇒ 换成可显示地址；
 *   没有（或换址失败）⇒ **DiceBear `bears` 头像，seed = 用户 id**。
 *
 * 不要再在页面里写「默认图 / 昵称首字」—— 那正是同一个用户在不同地方
 * 长得不一样的原因。所有头像入口统一走这里（或 attachAvatarSrc）。
 */
import { resolveCloudFileUrl, resolveCloudFileUrls } from './cloud-file'
import { hashAvatarPngUrl, hashAvatarUrl } from './hash-avatar'

/**
 * @param fileId  用户表里的 avatarUrl（云 fileID / http）
 * @param userId  用户 id —— hash-avatar 的唯一参数
 */
export async function resolveAvatarSrc(
  fileId: string | null | undefined,
  userId: number | string | null | undefined,
): Promise<string> {
  const url = await resolveCloudFileUrl(fileId)
  return url || hashAvatarUrl(userId)
}

/**
 * ⭐ 给一批行补上 avatarSrc —— 可直接塞进 <image src> 的地址。
 *
 * ⚠️ 服务端给的是**云存储 fileID**，必须先换址；换址是异步的，所以这里返回**新数组**
 *    （不改原对象），调用方拿到之后再 setData。
 * ⚠️ 单个失败不影响别的行；**没有头像 / 换址失败 ⇒ 用 userId 生成 hash-avatar**，
 *    不再退回那张人人一样的本地默认图。
 * ⚠️ 并发去重与缓存都在 resolveCloudFileUrl 里：同一批里重复的头像只请求一次。
 */
export async function attachAvatarSrc<
  T extends { avatarUrl?: string | null; userId?: number | string | null },
>(rows: T[]): Promise<Array<T & { avatarSrc: string }>> {
  /** ⭐ 一次批量换址，别让 4 个头像走 4 次 getTempFileURL */
  const urls = await resolveCloudFileUrls(rows.map((row) => row.avatarUrl))
  return rows.map((row) => ({
    ...row,
    avatarSrc: urls.get(String(row.avatarUrl ?? '').trim()) || hashAvatarUrl(row.userId),
  }))
}

/**
 * 分享卡离屏画布用：真实头像换址；没有就用 DiceBear bears 的 **PNG**。
 * ⚠️ 小程序 canvas `createImage` 不能解 SVG，所以这里不能复用 resolveAvatarSrc 的 `/svg`。
 */
export async function resolveShareCardAvatar(
  fileId: string | null | undefined,
  userId: number | string | null | undefined,
): Promise<string> {
  const url = await resolveCloudFileUrl(fileId)
  return url || hashAvatarPngUrl(userId, 128)
}
