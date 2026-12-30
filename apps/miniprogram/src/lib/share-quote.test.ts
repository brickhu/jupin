import { BRAND } from '@jushuo/shared'
import { describe, expect, it } from 'vitest'

import { quoteCardModelOf, shareTimeTextOf } from './share-quote'

describe('quoteCardModelOf —— 句子 ⇒ 金句卡模型', () => {
  it('⭐ 两行底注走唯一来源，正文折叠空白', () => {
    const model = quoteCardModelOf({
      articleId: '0123456789abcdef',
      text: '  A pessimist\n sees  difficulty\tin every opportunity. ',
      translation: '  悲观的人 在每一个机会里看到困难。 ',
      coverUrl: '',
    })
    expect(model.footer).toEqual([...BRAND.shareCardFooter])
    expect(model.footer).toEqual(['句拼 JUPIN', '英文金句，跟读上榜'])
    expect(model.text).toBe('A pessimist sees difficulty in every opportunity.')
    expect(model.translation).toBe('悲观的人 在每一个机会里看到困难。')
    expect(model.articleId).toBe('0123456789abcdef')
    /** 时间也有值（具体格式另有用例） */
    expect(model.timeText).toMatch(/^\d{4}年\d{1,2}月\d{1,2}日 \d{2}:\d{2}$/)
  })

  it('⭐ 卡片上不带用户信息与分数（这是它和战绩卡唯一的区别）', () => {
    const model = quoteCardModelOf({ articleId: '0123456789abcdef', text: 'Hi.' })
    expect(Object.keys(model)).not.toContain('nickname')
    expect(Object.keys(model)).not.toContain('avatarUrl')
    expect(Object.keys(model)).not.toContain('scoreText')
  })

  it('译文缺失 ⇒ 空串（画布据此不画那一行）；封面缺失 ⇒ 空串', () => {
    const model = quoteCardModelOf({ articleId: '0123456789abcdef', text: 'Hi.' })
    expect(model.translation).toBe('')
    expect(model.coverUrl).toBe('')
  })
})

describe('shareTimeTextOf —— 卡片左上角的分分享时间', () => {
  it('⭐ 按应用时区（UTC+8）换算，不是手机本地时区', () => {
    /** UTC 2026-12-14 10:02 = 北京时间 18:02 */
    expect(shareTimeTextOf(new Date('2026-12-14T10:02:00Z'))).toBe('2026年12月14日 18:02')
  })

  it('跨日：UTC 还是 13 号时，北京已经是 14 号', () => {
    expect(shareTimeTextOf(new Date('2026-12-13T17:30:00Z'))).toBe('2026年12月14日 01:30')
  })

  it('月 / 日不补零，时 / 分补零（N年N月N日 NN:NN）', () => {
    expect(shareTimeTextOf(new Date('2026-03-05T01:05:00Z'))).toBe('2026年3月5日 09:05')
  })
})
