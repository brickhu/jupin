/**
 * ⭐ **这次请求的观众是不是拥有者本人**（公开路由专用）。
 *
 * ⚠️ 刻意**不建用户行、也不查库**：只看 Bearer token 里的凭据与拥有者的
 *    openid 是否一致。公开接口不该有"访问一下就给你建个账号"的副作用，
 *    也没必要为了一个"要不要标「你」/ 能不能听语音"去多查一次库。
 * ⚠️ 认不出来（没带 token / token 过期 / 没凭据）⇒ false ⇒ 谁都不标「你」，
 *    也听不到默认不公开的语音。这正是我们要的：宁可少给一个权限，
 *    也不能把别人的东西当成你的。
 *
 * ⚠️ 两条身份通道必须同时认（与 middleware/auth.ts 同一套判据，别让两边分叉）：
 *    · 云托管 callContainer：网关注入 `x-wx-source` + `x-wx-openid`；
 *    · 本机 / 非容器：`Authorization: Bearer <token>`。
 */
import type { Context } from 'hono'

import { verifyToken } from '../lib/token'

export function viewerIsOwner(c: Context, ownerOpenid: string | null | undefined): boolean {
  if (!ownerOpenid) return false
  // ① 云托管内网调用
  const fromGateway = c.req.header('x-wx-openid') ?? c.req.header('x-wx-from-openid')
  if (c.req.header('x-wx-source') && fromGateway) return fromGateway === ownerOpenid
  // ② Bearer token
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) return false
  const payload = verifyToken(header.slice(7))
  return payload?.openid === ownerOpenid
}
