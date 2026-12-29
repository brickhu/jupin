import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const PAGE = readFileSync(DIR + 'index.ts', 'utf-8')
const PAGE_WXML = readFileSync(DIR + 'index.wxml', 'utf-8') as string
const PAGE_JSON = readFileSync(DIR + 'index.json', 'utf-8')
const FLOW_STEPS = readFileSync(DIR + '../../lib/flashies-steps.ts', 'utf-8')
const CONTROLLER = readFileSync(DIR + 'player-controller.ts', 'utf-8')

/** 页面构建 1-3 屏的业务判断（showConfirmFlow 本体） */
const FLOW = PAGE.slice(
  PAGE.indexOf('  showConfirmFlow(res: ClaimCookiesResponse)'),
  PAGE.indexOf('  onFlashiesClicked('),
)
/** 命令式 API 的页面控制器：showConfirmFlow → clicked / failed / done / interrupt → finishConfirmFlow */
const COMMAND = PAGE.slice(
  PAGE.indexOf('  showConfirmFlow(res: ClaimCookiesResponse)'),
  PAGE.indexOf('  finishConfirmFlow('),
)
const CLICKED = PAGE.slice(PAGE.indexOf('  onFlashiesClicked('), PAGE.indexOf('  onFlashiesFailed('))

describe('确认结果的全屏 flashies-three 串行闪屏', () => {
  it('⭐ 页面注册 flashies-three 并常驻挂载；新 API 事件 clicked/failed/done/interrupt 全接上', () => {
    expect(PAGE_JSON).toContain('"flashies-three"')
    expect(PAGE_JSON).toContain('"/subpackages/flashies/components/flashies-three/index"')
    /** 分包异步化：跨分包组件必须配占位组件（首帧先渲染 view，分包下载完后替换） */
    expect(PAGE_JSON).toContain('"componentPlaceholder"')
    expect(PAGE_JSON).toMatch(/"flashies-three"\s*:\s*"view"/)
    expect(PAGE_JSON).not.toMatch(/"flashies"\s*:/)
    expect(PAGE_WXML).toContain('<flashies-three')
    expect(PAGE_WXML).toContain('id="flashies-flow"')
    expect(PAGE_WXML).toContain('bind:clicked="onFlashiesClicked"')
    expect(PAGE_WXML).toContain('bind:failed="onFlashiesFailed"')
    expect(PAGE_WXML).toContain('bind:done="onFlashiesDone"')
    expect(PAGE_WXML).toContain('bind:interrupt="onFlashiesInterrupt"')
    /** 新 API 不传 steps / show 数组流，也不 wx:if 卸载（组件自己按 open 显隐并卸载 canvas） */
    expect(PAGE_WXML).not.toMatch(/<flashies-three[^>]*\bsteps=/)
    expect(PAGE_WXML).not.toMatch(/<flashies-three[^>]*\bshow=/)
    expect(PAGE_WXML).not.toMatch(/<flashies-three[^>]*wx:if=/)
    expect(PAGE_WXML).not.toMatch(/<flashies\s/)
  })

  it('⭐ 固定顺序：排名 → 饼干 → 积分 → 连战；排名每次必弹，饼干/积分/连战按条件弹', () => {
    expect(FLOW).toContain('rankFlowStep(res.rank, res.participantCount)')
    expect(FLOW).not.toContain('本次挑战完成')
    expect(FLOW).toContain('if (rankStep) steps.push(rankStep)')
    expect(FLOW).toContain('cookieFlowStep(res.claimed)')
    expect(FLOW).toContain('const gotPoints = Number(res.points?.earned) > 0')
    expect(FLOW).toContain('if (gotPoints) {')
    expect(FLOW).toContain('steps.push(pointsFlowStep(res.points.earned, res.points.total))')
    expect(FLOW).toContain('const firstToday = shouldFlashStreak(streak, this.data.streakDone)')
    expect(FLOW).toContain('if (gotCookie) {')
    expect(FLOW).toContain('if (firstToday && streak) {')
    expect(FLOW).toContain("key: 'streak'")
    expect(FLOW).toContain("scene: 'flame'")
    expect(FLOW).toContain("theme: { bg: '#4177C9', fg: '#ffffff' }")
    const rank = FLOW.indexOf('if (rankStep) steps.push(rankStep)')
    const cookie = FLOW.indexOf('cookieFlowStep(res.claimed)')
    const points = FLOW.indexOf('pointsFlowStep(res.points.earned, res.points.total)')
    const streak = FLOW.indexOf("key: 'streak'")
    expect(rank).toBeGreaterThan(-1)
    expect(cookie).toBeGreaterThan(rank)
    expect(points).toBeGreaterThan(cookie)
    expect(streak).toBeGreaterThan(points)
    /** 积分是每次确认都发（0 分 0 积分不弹）；积分步骤必须是无条件判 gotPoints，不包在 gotCookie 里 */
    expect(FLOW.indexOf('if (gotPoints) {')).toBeGreaterThan(FLOW.indexOf('if (gotCookie) {'))
    expect(FLOW.indexOf('if (gotPoints) {')).toBeLessThan(FLOW.indexOf('if (firstToday && streak) {'))
    /** 排名 push 在 gotCookie 的 if 块之外（没饼干也必须弹） */
    expect(rank).toBeLessThan(FLOW.indexOf('if (gotCookie) {'))
  })

  it('⭐ FlowStep → view：cursor 只给 `第 N 步`（不传总步数），actionKey 沿用 step.key，不走 WXML 数据层', () => {
    expect(PAGE).toContain(
      'cursor: COPY.messages.common.ordinalPrefixSpace + (i + 1) + COPY.messages.pages.index.flashiesViewsOf',
    )
    expect(PAGE).toContain('title: step.title')
    expect(PAGE).toContain('desc: step.content ||')
    expect(PAGE).toContain('scene: step.scene')
    expect(PAGE).toContain("actions: [{ key: step.key || 'step-' + (i + 1), label: step.confirm?.text || DEFAULT_CONFIRM_TEXT }]")
    expect(FLOW).not.toContain('setData')
    expect(FLOW).not.toContain('flashiesSteps')
    expect(PAGE).not.toContain('flashiesShow')
    expect(PAGE).not.toContain('onConfirmTap')
  })

  it('⭐ 确认成功后重新拉实时参与记录（最佳战绩当前排名）并写 store，再带入 flash', () => {
    expect(CONTROLLER).toContain('fetchParticipation(articleId)')
    expect(CONTROLLER).toContain('me.applyParticipation(articleId, live)')
    expect(CONTROLLER).toContain('flowRes = { ...res, rank: live.rank, participantCount: live.participantCount }')
    expect(CONTROLLER).toContain('host.showConfirmFlow?.(flowRes, articleId)')
  })

  it('⭐ 页面控制器：show(第一屏) → translate(下一屏) / hide(最后屏) → done；failed 也收口不挂 Promise', () => {
    expect(COMMAND).toContain("selectComponent('#flashies-flow')")
    expect(FLOW).toContain('const first = views[0]')
    expect(FLOW).toContain('flow.show(first)')
    expect(FLOW).toContain('const views = flashiesViewsOf(steps)')
    expect(FLOW).toContain('s.flowViews = views')
    expect(FLOW).toContain('s.flowIndex = 0')
    /** 分包异步化：先等占位替换成真组件（waitForFlashies），再 show；中断/超时都要收口 */
    expect(FLOW).toContain('void this.showFlashiesWhenReady(views)')
    expect(FLOW).toContain('waitForFlashies(this, { alive: () => !!s.flowResolve })')
    expect(FLOW).toContain('if (!s.flowResolve) return')
    expect(COMMAND).toContain("this.failFlashies('mount', COPY.messages.pages.index.showFlashiesWhenReady)")
    expect(PAGE).toContain('import { waitForFlashies, type FlashiesFlowHandle } from \'../../lib/flashies-flow\'')
    expect(CLICKED).toContain("const key = String(((e.detail || {}) as { actionKey?: string }).actionKey || '')")
    expect(CLICKED).toContain('const cur = s.flowViews[s.flowIndex]')
    expect(CLICKED).toContain('const next = s.flowViews[s.flowIndex + 1]')
    expect(CLICKED).toContain('flow.translate(next)')
    expect(CLICKED).toContain('flow.hide()')
    expect(CLICKED).toContain('this.finishConfirmFlow(false)')
    expect(COMMAND).toContain('onFlashiesFailed(e: WechatMiniprogram.CustomEvent)')
    expect(COMMAND).toContain("console.warn('[flashies-three] failed:'")
    expect(COMMAND).toContain("if (stage === 'render') return")
    /** 致命失败：兜底 hide + 用户可见 toast + resolve（不能静默挂黑） */
    expect(COMMAND).toContain("try { flow?.hide?.() } catch (e)")
    expect(COMMAND).toContain("this.toastThen('', COPY.messages.pages.index.failFlashies)")
    expect(COMMAND).toContain('if (!this.data.scratch.flowResolve) return')
    expect(COMMAND).toContain('onFlashiesDone')
  })

  it('⭐ 1-3 屏可串行：最后一步才 hide + done；空步骤直接 resolve', () => {
    expect(FLOW).toContain('s.flowHadSteps = steps.length > 0')
    expect(FLOW).toContain('if (steps.length === 0) return Promise.resolve()')
    expect(CLICKED).toContain('if (!next) {')
    expect(CLICKED).toContain('flow.hide()')
    expect(CLICKED).toContain('s.flowIndex += 1')
    expect(COMMAND).toContain('onFlashiesDone(): void {\n    this.finishConfirmFlow(false)')
  })

  it('⭐ 没弹任何步骤时才提示未破前高', () => {
    expect(PAGE).toContain('if (!gotCookie && !s.flowHadSteps)')
    expect(PAGE).toContain("this.toastThen('', COPY.messages.pages.index.applyConfirmResult)")
  })

  it('⭐ 隔天确认昨天待确认的成绩不弹连战：必须看服务端 readToday，不能只看前端旧 streakDone', () => {
    expect(FLOW).toContain('shouldFlashStreak(streak, this.data.streakDone)')
    expect(FLOW).not.toContain('const firstToday = !!streak && !this.data.streakDone')
  })

  it('⭐ 旧 Three / Canvas 场景机制从业务页移除，步骤仍是同一份主题/场景', () => {
    expect(FLOW_STEPS).toContain('scene: string')
    expect(FLOW_STEPS).not.toContain('FlowSoundCue')
    expect(FLOW).not.toContain('sounds:')
    expect(FLOW).not.toContain('animationMs:')
    expect(PAGE).not.toContain('scene3d-stage')
    expect(FLOW_STEPS).toContain("theme: { bg: COOKIE_BG, fg: COOKIE_FG }")
    expect(FLOW_STEPS).toContain('COPY.messages.lib.flashiesSteps.cookieFlowStep +')
    expect(FLOW_STEPS).toContain("key: 'cookie'")
    expect(FLOW_STEPS).toContain("scene: 'cookie'")
    expect(PAGE).toContain("key: 'streak'")
    expect(FLOW).not.toContain('flowKey')
    expect(FLOW).not.toContain('picture')
    expect(PAGE).not.toContain('onFlowChange')
    expect(PAGE_WXML).not.toContain('slot="picture"')
  })

  it('⭐ 中断也要收口：hide 收层 + 直接落账 + resolve', () => {
    expect(PAGE).toContain('onFlashiesInterrupt')
    expect(PAGE).toContain('finishConfirmFlow(true)')
    expect(PAGE).toContain('pendingConfirm')
    expect(PAGE).toContain('confirmApplied')
    expect(COMMAND).toContain("try { flow?.hide?.() } catch (e)")
    expect(PAGE).toContain('if (interrupted) {')
    expect(PAGE).toContain('if (res) this.applyConfirmResult(res)')
  })

  it('⭐ flash 入场时后面已是 browsing：先 setData browsing，再启动 showConfirmFlow，落账后 await flash', () => {
    const confirmFlow = CONTROLLER.indexOf('host.setConfirmFlow?.(true)')
    const browse = CONTROLLER.indexOf("playerState: 'browsing'", confirmFlow)
    const show = CONTROLLER.indexOf('host.showConfirmFlow?.(flowRes, articleId)')
    const apply = CONTROLLER.indexOf('host.applyConfirmResult?.(res, articleId)')
    const wait = CONTROLLER.indexOf('await flowPromise')
    expect(confirmFlow).toBeGreaterThan(-1)
    expect(browse).toBeGreaterThan(confirmFlow)
    expect(show).toBeGreaterThan(browse)
    expect(apply).toBeGreaterThan(show)
    expect(wait).toBeGreaterThan(apply)
    expect(CONTROLLER).not.toContain('host.openBestPage?.(articleId, cookieToast)')
  })

  it('⭐ 确认落账时先用服务端总额更新端侧积分余额（在 refreshMe 之前 / Flash 可见之前）', () => {
    const start = PAGE.indexOf('applyConfirmResult(res: ClaimCookiesResponse): void')
    const apply = PAGE.slice(start, PAGE.indexOf('toastThen(', start))
    expect(apply).toContain('if (res.points && typeof res.points.total === \'number\') me.applyPointsTotal(res.points.total)')
    expect(apply.indexOf('me.applyPointsTotal(res.points.total)')).toBeLessThan(apply.indexOf('refreshMe()'))
  })
})
