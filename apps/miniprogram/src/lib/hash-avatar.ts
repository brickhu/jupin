/**
 * ⭐⭐ **没有头像的用户 = DiceBear `bears` 头像**（用户 2026-12-09 定）。
 *
 * 以前头像有三套兜底：有的地方用本地默认图、有的地方用「底色 + 昵称首字」，
 * 同一个用户在导航栏 / 榜单 / 回流弹层里长得不一样。现在只有一条规则：
 *
 *   **有 avatarUrl ⇒ 用真实头像；没有 ⇒ `hashAvatarUrl(userId)`（DiceBear bears）。**
 *
 * ⚠️ 用 DiceBear **HTTP API**，不把风格包打进来：
 *   · 统一取 **PNG**（`/png`）：`<image>` 与离屏画布的 `createImage` 都认，
 *     不依赖 SVG 在 canvas 里能否解码；128px 足够头像显示。
 *   · 100 人榜单若内联成 data URI 会顶到 setData 上限 ⇒ 用 URL，让微信缓存
 *     网络图片；页面数据里只有一个短地址。
 *
 * ⚠️ 上线前必须在小程序后台把 **`https://api.dicebear.com`** 加进
 *    **downloadFile 合法域名**（开发者工具可先勾「不校验合法域名」）。
 */
const DICEBEAR = 'https://api.dicebear.com/11.x/bears'

function seedKeyOf(seed: string | number | null | undefined): string {
  const s = String(seed ?? '').trim()
  return s || 'anon'
}

/**
 * `<image src>` 用：DiceBear bears 的 PNG。
 * 同 id 永远同一张（seed 就是 userId）。
 */
export function hashAvatarUrl(seed: string | number | null | undefined): string {
  return hashAvatarPngUrl(seed, 128)
}

/**
 * 分享卡离屏画布用：DiceBear bears 的 PNG。
 * ⚠️ 小程序 canvas 的 createImage **不能解 SVG**，所以这里和 `<image>` 一样取 PNG。
 */
export function hashAvatarPngUrl(seed: string | number | null | undefined, size = 128): string {
  return DICEBEAR + '/png?seed=' + encodeURIComponent(seedKeyOf(seed)) + '&size=' + size
}
