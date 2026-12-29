import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(DIR + p, 'utf-8')
const PLAYER = read('player/player.wxml')
const PLAYER_JSON = JSON.parse(read('player/player.json')) as {
  usingComponents: Record<string, string>
}
const PEOPLE_WXML = read('player-people/player-people.wxml')
const PEOPLE_TS = read('player-people/player-people.ts')
const ACTIONS_TS = read('player-actions/player-actions.ts')
const ACTIONS_WXML = read('player-actions/player-actions.wxml')
const PLAYER_TS = read('player/player.ts')

/**
 * ⭐ player 的视图分拆守门：状态仍在 player，子组件只做展示。
 * ⚠️ 这些错误都不会报错：漏传一个 prop ⇒ 头像/按钮静默不显示；
 *    子组件自己改 state ⇒ 两处状态机。
 */
describe('player 视图分拆', () => {
  it('⭐ player 用子组件组装，且把当前屏数据都传下去', () => {
    expect(PLAYER).toContain('<player-people')
    expect(PLAYER).toContain('<player-actions')
    for (const attr of ['slideIndex=', 'avaItems=', 'avaLoaded=', 'peopleText=', 'fav=']) {
      expect(PLAYER, attr).toContain(attr)
    }
    for (const e of ['bind:openboard=', 'bind:avload=', 'bind:fav=', 'bind:detail=']) {
      expect(PLAYER, e).toContain(e)
    }
  })

  it('⭐ 子组件都在 player.json 注册（漏注册 = 标签不渲染）', () => {
    expect(PLAYER_JSON.usingComponents['player-people']).toBe('/components/player-people/player-people')
    expect(PLAYER_JSON.usingComponents['player-actions']).toBe('/components/player-actions/player-actions')
  })

  it('⭐⭐ 状态管理只在 player：子组件不碰 state / setData / statechange', () => {
    for (const [name, src] of [
      ['player-people', PEOPLE_TS],
      ['player-actions', ACTIONS_TS],
    ] as const) {
      expect(src, name).not.toContain('emitStateChange')
      expect(src, name).not.toContain('setData(')
      expect(src, name).not.toContain("kind: 'state'")
    }
  })

  it('⭐⭐ 收藏/统计回包不许把正文重新置 loading（否则 autoplay 揭开 = 闪一下）', () => {
    expect(PLAYER_TS).toMatch(/slide\.loading = waitAudio && \(changedArticle \|\| differentArticle/)
  })

  it('⭐ phase 不卸载常驻元素：译文/元信息/录音头/底栏/分数卡', () => {
    // 译文、元信息用 max-height/opacity 收起，不是 wx:if
    expect(PLAYER).toContain('wx:if="{{item.translation}}"')
    expect(PLAYER).toContain('wx:if="{{!item.loading && index === cur}}"')
    expect(PLAYER).toContain("max-h-0 opacity-0")
    // 录音头 / 底栏 / 分数卡：外层不再用 phase 的 wx:if
    // （拦截层是功能元素、不是视觉元素，仍允许 wx:if）
    expect(PLAYER).not.toContain('wx:if="{{slides.length > 0 && !onEnding && phase === \'idle\'}}"')
    expect(PLAYER).not.toContain('wx:if="{{phase === \'confirm\' && item.articleId === checkArticleId}}"')
    expect(PLAYER).toContain('wx:if="{{checkScoreText && item.articleId === checkArticleId}}"')
  })

  it('⭐ 作者署名是译文尾部独立的 inline-block（不拼进译文字符串）；译文行高 1.6，idle max-height 按行数算', () => {
    expect(PLAYER).toContain('wx:if="{{item.author}}"')
    expect(PLAYER).toContain('inline-block ml-[0.35em]')
    expect(PLAYER).toContain('leading-[1.6]')
    expect(PLAYER_TS).toContain('author: info.author')
    expect(PLAYER).toContain('item.translationMaxRpx')
    expect(PLAYER).not.toContain('max-h-[400rpx]')
  })

  it('⭐ 录音 / 已录态底部显示译文（与浏览态同样式），不再显示整句 IPA', () => {
    /** 译文在 idle / recording / recorded 都可见且用同一套 mt-5 opacity-70 + translationMaxRpx */
    const visible = "phase === 'idle' || phase === 'recording' || phase === 'recorded'"
    expect(PLAYER).toContain(visible)
    expect(PLAYER).toContain("'mt-5 opacity-70'")
    expect(PLAYER).toContain('item.translationMaxRpx')
    expect(PLAYER).not.toContain('activeIpa')
    expect(PLAYER).not.toContain('font-jupin tracking-[0.02em]')
    expect(PLAYER).not.toContain('mt-5 opacity-100 max-h-[240rpx]')
    /** IPA 展示链路不再存在（数据仍留 wordIpas 给词典 / 词表） */
    expect(PLAYER_TS).not.toContain('activeIpa')
    expect(PLAYER_TS).not.toContain('ipaOf')
  })

  it('⭐ 封面收敛到 sentence-cover 组件', () => {
    expect(PLAYER).toContain('<sentence-cover')
    expect(PLAYER).toContain('show="{{phase === \'idle\'}}"')
    expect(PLAYER).not.toContain('sl-cover-')
    expect(PLAYER_JSON.usingComponents['sentence-cover']).toBe('/components/sentence-cover/sentence-cover')
  })

  it('⭐ 收藏实心态跟随 page.on（暗色下不能再用 text-primary）', () => {
    expect(ACTIONS_WXML).toContain('text-page-on')
    expect(ACTIONS_WXML).not.toContain('text-primary')
  })

  it('⭐ 句子屏收藏按钮用桃心（空心 / 实心），不再用星形收藏图标', () => {
    expect(ACTIONS_WXML).toContain("fav ? 'local:heart-fill' : 'local:heart-outline'")
    expect(ACTIONS_WXML).not.toContain('favarite-outline')
    expect(ACTIONS_WXML).not.toContain('favirite-fill')
  })

  it('⭐ 跟读人数加载中：末尾箭头换 spinner；有文案后恢复箭头', () => {
    expect(PEOPLE_WXML).toContain('wx:if="{{!peopleText}}"')
    expect(PEOPLE_WXML).toContain('spinner-image')
    expect(PEOPLE_WXML).toContain('name="mdi:loading"')
    expect(PEOPLE_WXML).toContain('wx:else')
    expect(PEOPLE_WXML).toContain('name="mdi:chevron-right"')
  })

  it('⭐ 两个新组件都是纯工具类（没有自己的 WXSS）', () => {
    expect(existsSync(DIR + 'player-people/player-people.wxss')).toBe(false)
    expect(existsSync(DIR + 'player-actions/player-actions.wxss')).toBe(false)
    expect(PEOPLE_WXML).not.toContain('sl-ava-ph')
  })
})
