import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const SRC = readFileSync(new URL('./index.ts', import.meta.url), 'utf-8')

describe('数据库初始化顺序 —— 新空库首启', () => {
  it('商品目录初始化必须排在自动迁移建表之后，再刷新健康统计', () => {
    const begin = SRC.indexOf('export async function initDatabase()')
    const end = SRC.indexOf('void (async () => {', begin)
    const init = SRC.slice(begin, end)
    const migrate = init.indexOf('await runMigrations()')
    const goods = init.lastIndexOf('await ensureGoodsCatalog()')
    const refresh = init.lastIndexOf('await refreshGoodsCount()')
    expect(begin).toBeGreaterThan(-1)
    expect(migrate).toBeGreaterThan(-1)
    expect(goods, '商品目录没有在迁移后初始化').toBeGreaterThan(migrate)
    expect(refresh, '商品目录初始化之后没有重新刷新 goodsCount').toBeGreaterThan(goods)
  })

  it('关闭 AUTO_MIGRATE 的本地库走早退路径时仍会补商品目录', () => {
    const begin = SRC.indexOf('if (!env.AUTO_MIGRATE)')
    const ret = SRC.indexOf('return', begin)
    const branch = SRC.slice(begin, ret)
    expect(branch).toContain('await ensureGoodsCatalog()')
  })
})
