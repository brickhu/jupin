import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(DIR + p, 'utf-8')
const APP = JSON.parse(read('../../../app.json')) as {
  pages: string[]
  subpackages?: { root: string; pages: string[] }[]
}
const ROUTES = read('../../../lib/app-routes.ts')
const WXML = read('orders.wxml')
const TS = read('orders.ts')
const JSON_CFG = JSON.parse(read('orders.json')) as { usingComponents?: Record<string, string> }
const JOIN_WXML = read('../../join/join.wxml')
const JOIN_TS = read('../../join/join.ts')
const LOGIN_WXML = read('../../join/login.wxml')
const LOGIN_TS = read('../../join/login.ts')
const SERVER_AUTH = read('../../../../../server/src/routes/auth.ts')
const SERVER_ORDERS = read('../../../../../server/src/routes/orders.ts')
const SERVER_INDEX = read('../../../../../server/src/index.ts')

describe('订单中心 + 审核账号登录', () => {
  it('订单中心已注册为可无参数直达的页面路径，并配置 nav-bar', () => {
    const me = APP.subpackages?.find((p) => p.root === 'pages/me')
    expect(me?.pages).toContain('orders/orders')
    expect(ROUTES).toContain("orders: { url: '/pages/me/orders/orders', route: 'pages/me/orders/orders' }")
    expect(JSON_CFG.usingComponents?.['nav-bar']).toBe('/components/nav-bar/nav-bar')
    expect(WXML).toContain('<boot-overlay />')
    expect(WXML).not.toContain('reLaunch')
  })

  it('未登录时留在订单中心页内引导登录，审核登录后回到订单中心', () => {
    expect(TS).toContain('fetchOrders')
    expect(TS).toContain('onReviewLogin')
    expect(TS).toContain('from=orders')
    expect(WXML).toContain('copy.loginHint')
    expect(LOGIN_TS).toContain('reviewLogin')
    expect(LOGIN_TS).toContain("this.from === 'orders' ? ROUTES.orders.url : HOME_URL")
    expect(LOGIN_WXML).toContain('copy.usernamePlaceholder')
  })

  it('审核账号入口只在 prod 的加入页显示；服务端只在配置后提供密码登录', () => {
    expect(APP.pages).toContain('pages/join/login')
    expect(JOIN_WXML).toContain('showReviewLogin')
    expect(JOIN_WXML).toContain('copy.reviewLoginLink')
    expect(JOIN_TS).toContain("showReviewLogin: ENV === 'prod'")
    expect(SERVER_AUTH).toContain("path: '/review-login'")
    expect(SERVER_AUTH).toContain('REVIEW_LOGIN_PASSWORD')
    expect(SERVER_AUTH).toContain('timingSafeEqual')
    expect(SERVER_AUTH).toContain('FixedWindowRateLimiter')
  })

  it('订单接口只读当前用户的 payments 行并支持游标分页', () => {
    expect(SERVER_INDEX).toContain("app.route('/api/user/orders', ordersRoutes)")
    expect(SERVER_ORDERS).toContain('eq(payments.userId, userId)')
    expect(SERVER_ORDERS).toContain('lt(payments.id, before)')
    expect(SERVER_ORDERS).toContain('nextBefore')
  })
})
