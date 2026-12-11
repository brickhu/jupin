import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const RAW = readFileSync(new URL('./recorder.ts', import.meta.url), 'utf-8')
/** 剥掉注释再判 —— 否则会被"解释这条规则的注释"自己触发 */
const TS = RAW.split('\n').filter((l) => {
  const t = l.trim()
  return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
}).join('\n')
const WXML = readFileSync(new URL('./recorder.wxml', import.meta.url), 'utf-8')

/**
 * 取一个方法体：⚠️ 必须按 **4 空格缩进的方法声明**去找 ——
 * 直接 `indexOf('onDone(')` 会先命中回调对象里的 `onDone: (r) => …`。
 */
function methodBody(name: string): string {
  /** ⚠️ 允许 `async`：begin 现在要 await「嘟」播完（见那条测试的说明） */
  const m = new RegExp('\\n    (?:async )?' + name + '\\(').exec(TS)
  const at = m ? m.index : -1
  expect(at, '找不到方法 ' + name + '（它是不是被改名了？）').toBeGreaterThan(-1)
  const end = TS.indexOf('\n    },', at)
  return TS.slice(at, end === -1 ? undefined : end)
}

/**
 * ⭐⭐ 守的是**「麦克风开着的时候不许放任何声音」**这条纪律 —— 两个方向各有一条实测依据：
 *
 * ① **开录前**：先把正在响的（标准音 / 试听 / 提示音两套播放器）**全停掉**，再"嘟"，**最后**才开麦。
 *    反过来的话那段声音会被**原样录进去**（转写全对、用户却没出声）。
 * ② **说"停"之后**：⚠️⚠️ **不能在那一刻放"叮"** ——
 *    说"停"只是发出请求，**麦克风这时还在收**（要等录音器把文件落完才真的关），
 *    那声"叮"会被录进用户这一段的**尾巴**（听着就是"我读完了，结尾还带一声叮"）。
 *    ⇒ "叮"必须放在**录音落地**的回调里（`onDone`）。
 *
 * ⚠️ 这是**静态**检查（读源码文本）：它守的是"写法"。
 */
describe('录音与提示音的顺序（麦克风开着时不放声音）', () => {
  it('⭐⭐ "叮"在**录音落地**的回调里，不在"说停"那一刻', () => {
    expect(methodBody('onDone').includes('playDing()'), 'onDone 里没有"叮" ⇒ 用户按结束没有任何听觉确认').toBe(true)
    expect(
      methodBody('requestStop').includes('playDing()'),
      '"说停"那一刻就放了"叮" ⇒ 麦克风还在收，会被录进用户这段录音的尾巴',
    ).toBe(false)
  })

  it('⭐⭐ 开始录音前：先停所有声音 → 再"嘟" → 最后开麦', () => {
    const body = methodBody('begin')
    const stop = body.indexOf('stopAllAudio()')
    const beep = body.indexOf('playBeep()')
    const start = body.indexOf('session.start()')
    expect(stop, 'begin 里没先停声音').toBeGreaterThan(-1)
    expect(beep, 'begin 里没有"嘟"').toBeGreaterThan(stop)
    expect(start, '开麦没有排在"嘟"之后').toBeGreaterThan(beep)
  })

  it('⭐ 全文件只放两次提示音（开录前的"嘟" + 落地后的"叮"）', () => {
    const plays = [...TS.matchAll(/\bplay(?:Beep|Ding)\w*\(/g)].map((m) => m[0])
    expect(plays.sort()).toEqual(['playBeep(', 'playDing('])
  })

  it('录音面板上不写任何判定性文案（"太短/没读完"那种归 ✓ 之后）', () => {
    for (const bad of ['太短', '没读完']) {
      expect(WXML.includes(bad), '录音面板上出现了"' + bad + '" ⇒ 结束就是结束，判定归 ✓ 之后').toBe(false)
    }
  })

  /**
   * ⭐ 录音面板的**结构与尺寸**（稿 `583:1727`）—— 这里是白底 + 红系，
   *   纵向：句子 → 红点+「录音中，请朗读」→ 胶囊[计时 ｜ 波形 ｜ 停止]。
   */
  /**
   * ⚠️⚠️ 面板的**底色 / 圆角 / 内距**自 B92 起由 `ui-dialog` 统一提供
   *    （它的面板类是 bg-page + text-page-on + rounded-lg）—— 所以这里不再断言"白底"，
   *    改为断言"**外框确实交给了 ui-dialog**"（否则这四段又会各自长回来）。
   *    ⚠️ 这是一次**看得见的改动**：原来四个面板各写死 #ffffff / r48 / pad 46，
   *       现在统一走组件那套 token。
   */
  it('⭐⭐ 外框交给共享的 bottom-sheet（和用户面板一个容器）+ 浅底胶囊 + 胶囊贴底', () => {
    expect(WXML.includes('<bottom-sheet'), '录音面板没有用共享的 bottom-sheet 包外框').toBe(true)
    expect(WXML.includes('bg-white') || WXML.includes('#ffffff'), '外框底色又写死了（该由 bottom-sheet 的 bg-page 提供）').toBe(false)
    // 胶囊：h-96（w/h 是 1:1 rpx）、三组贴两边、贴底、浅底、无描边
    const pill = /<view class="([^"]*mt-auto[^"]*)"/.exec(WXML)?.[1] ?? ''
    expect(pill, '找不到贴底的胶囊').not.toBe('')
    expect(pill).toContain('h-96')
    expect(pill).toContain('justify-between')
    expect(pill).toContain('bg-surface')
    expect(/(^|\s)border(-|\s|$)/.test(pill), '胶囊又加了描边（稿里没有）').toBe(false)
    // ⚠️ 面板底色由 bottom-sheet 给（bg-page）⇒ 字必须是 page.on，**不能是 primary**
    expect(WXML).toContain('text-page-on')
    expect(WXML.includes('text-primary'), '录音面板的字又用了 primary（暗色下不可见）').toBe(false)
  })

  /**
   * ⭐⭐ 逐词音标（2026-11-30 的底部抽屉稿）：有词表就一词一列（词上音标下），
   *    没有就退回整句 —— **音标缺席绝不能导致句子不显示**。
   * ⚠️ 稿里没有 CC 开关 ⇒ 音标**始终显示**（不再提供"开/关音标"）。
   */
  it('⭐⭐ 逐词音标始终显示；没有词表时退回整句', () => {
    expect(WXML.includes('mt-[6rpx]'), '没有音标那一层的尺寸类').toBe(true)
    expect(WXML.includes('{{item.ipa}}'), '音标没画出来').toBe(true)
    expect(WXML.includes('{{sentence}}'), '缺整句回退 ⇒ 没词表的句子会整个不显示').toBe(true)
    expect(WXML).toContain('text-page-on_50')
    expect(WXML.includes('onToggleIpa'), 'CC 开关已经按稿去掉了').toBe(false)
  })

  it('⭐ 录音面板：共用 bottom-sheet，但**不显示灰块、不能被遮罩关掉**', () => {
    expect(WXML.includes('grab="{{false}}"'), '录音面板不该显示顶部灰块').toBe(true)
    expect(WXML.includes('closable="{{false}}"'), '录音面板不能被遮罩/抓手关掉').toBe(true)
    expect(WXML.includes('top="{{sheetTop}}"'), '录音面板没有固定顶边（胶囊下方 8px）').toBe(true)
  })

  it('⭐ 停止钮走 ui-button（不自画），且定稿窗口禁用', () => {
    const at = WXML.indexOf('onStopTap')
    expect(at, '找不到停止钮').toBeGreaterThan(-1)
    const tag = WXML.slice(WXML.lastIndexOf('<ui-button', at), WXML.indexOf('/>', at))
    expect(tag.includes('ui-button'), '停止钮不是 ui-button（自己画 = 把圆角/禁用态/按压反馈再实现一次）').toBe(true)
    expect(tag.includes('disabled="{{finishing}}"'), '定稿窗口里没禁用 ⇒ "看起来能按、按了没反应"').toBe(true)
  })

  /**
   * ⭐ 底部抽屉的构成（2026-11-30 的稿）：拖拽条 · 红点 + 状态 · 胶囊[计时｜波形｜停止]。
   * ⚠️ 稿里**没有**「读完会自动结束」那一行 ⇒ 按用户要求去掉；停止钮仍然可见。
   */
  it('⭐ 抽屉构成：计时胶囊 + 停止钮（**没有**灰块抓手）', () => {
    expect(WXML.includes('rc-handle'), '灰块抓手已经按要求去掉').toBe(false)
    expect(WXML.includes('mt-auto'), '没有贴底的胶囊').toBe(true)
    expect(WXML.includes('{{elapsedText}}'), '没有计时').toBe(true)
    expect(WXML.includes('onStopTap'), '没有停止钮').toBe(true)
  })
})
