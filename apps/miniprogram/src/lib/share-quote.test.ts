import { BRAND } from '@jushuo/shared'
import { describe, expect, it } from 'vitest'

import { quoteCardModelOf } from './share-quote'

describe('quoteCardModelOf —— 句子 ⇒ 金句卡模型', () => {
  it('⭐ 品牌 / 三行底注走唯一来源，正文折叠空白', () => {
    const model = quoteCardModelOf({
      articleId: '0123456789abcdef',
      text: '  A pessimist\n sees  difficulty\tin every opportunity. ',
      translation: '  悲观的人 在每一个机会里看到困难。 ',
      coverUrl: '',
    })
    expect(model.brand).toBe(BRAND.name)
    expect(model.kicker).toBe(BRAND.tagline)
    expect(model.footer).toEqual([...BRAND.shareCardFooter])
    expect(model.text).toBe('A pessimist sees difficulty in every opportunity.')
    expect(model.translation).toBe('悲观的人 在每一个机会里看到困难。')
    expect(model.articleId).toBe('0123456789abcdef')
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
