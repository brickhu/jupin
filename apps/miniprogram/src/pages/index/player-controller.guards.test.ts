import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ 提交检测链路的**静态守门**。
 *
 * 这些规则原来挂在 `components/participate-flow` 的测试里；编排在 B126/B159 迁到
 * `pages/index/player-controller.ts` + `components/player` 之后，组件本身已经没人挂载。
 * 行为仍然有效，所以守门跟着搬到新家 —— 删旧组件不等于把纪律一起删掉。
 *
 * ⚠️ 只搬**现在仍然成立**的规则：`↺ 必须二次确认`、`数字滚动动画` 那几条随新版
 *    交互（confirm 态 / 最佳战绩页）已经不存在了，不要照抄。
 * ⚠️ 读源码前先剥注释：文件里的注释会提到这些方法名，不剥会自己触发自己。
 */
const strip = (p: string) =>
  readFileSync(new URL(p, import.meta.url), 'utf-8')
    .split('\n')
    .filter((l) => {
      const t = l.trim()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')

const CONTROLLER = strip('./player-controller.ts')
const PLAYER = strip('../../components/player/player.ts')
const INDEX_WXML = strip('./index.wxml')
const INDEX_JSON = JSON.parse(
  readFileSync(new URL('./index.json', import.meta.url), 'utf-8'),
) as { usingComponents?: Record<string, string> }

/** 取一个顶层函数体（2 空格缩进，结尾 `\n  }`）；嵌套块的缩进更深，不会误收 */
function fnBody(src: string, name: string): string {
  const i = src.indexOf('function ' + name + '(')
  expect(i, '找不到函数 ' + name).toBeGreaterThan(-1)
  const end = src.indexOf('\n  }\n', i)
  return src.slice(i, end === -1 ? undefined : end)
}

/** 取组件 methods 里的方法体（4 空格缩进，结尾 `\n    },`） */
function methodBody(src: string, name: string): string {
  const i = src.indexOf('\n    ' + name + '(')
  expect(i, '找不到方法 ' + name).toBeGreaterThan(-1)
  const end = src.indexOf('\n    },', i)
  return src.slice(i, end === -1 ? undefined : end)
}

describe('提交检测链路 —— 录音与提交的边界', () => {
  it('录音前不再检查录音采集授权 / 弹授权半屏，直接走原录音流程', () => {
    const body = fnBody(CONTROLLER, 'requestRecording')
    expect(body).not.toContain('hasVoiceConsent')
    expect(body).not.toContain('requestVoiceConsent')
    expect(body).toContain('beginRecording(clickAt)')
  })

  it('首页不再挂载录音前授权半屏，也没有授权续跑状态', () => {
    expect(INDEX_JSON.usingComponents?.['voice-consent']).toBeUndefined()
    expect(INDEX_WXML).not.toContain('<voice-consent')
    expect(CONTROLLER).not.toContain('hasVoiceConsent')
    expect(CONTROLLER).not.toContain('requestVoiceConsent')
  })

  it('⭐⭐ 录音落完只报 recorded，不做粗筛 / 不弹判定 / 不提交', () => {
    const body = methodBody(PLAYER, 'onRecorderDone')
    expect(body).toContain("state: 'recorded'")
    expect(body, '录音刚落完就调 precheck ⇒ 提示会盖在"结束录音"那条路上').not.toContain('precheck(')
    expect(body).not.toContain('promptInvalid(')
    expect(body).not.toContain('submit(')
  })

  it('⭐⭐ ✓ 只报 checking 意图；粗筛 / 门禁 / 上传都在控制器', () => {
    const body = methodBody(PLAYER, 'onRecSubmit')
    expect(body).toContain("state: 'checking'")
    expect(body, '组件里又做了粗筛 ⇒ 两份判定会漂').not.toContain('precheck(')
    expect(body, '组件里又直接提交 ⇒ 门禁 / 能量会被绕过').not.toContain('await submit(')
    expect(body).not.toContain('submitReading(')
  })

  it('⭐⭐ 提交防重入：门禁 / 能量 / 上传是异步的，连点 ✓ 不能发两份', () => {
    const body = fnBody(CONTROLLER, 'onSubmitIntent')
    expect(body).toContain('if (submitting) return')
  })
})

describe('提交检测链路 —— 非法录音 / 失败退回', () => {
  it('⭐ invalidCode 本地拦截必须在粗筛之前（命中就一个请求都不发）', () => {
    const body = fnBody(CONTROLLER, 'onSubmitIntentInner')
    const guard = body.indexOf('if (cache.invalidCode)')
    const precheck = body.indexOf('precheck(')
    expect(guard, '没有 invalidCode 本地拦截').toBeGreaterThan(-1)
    expect(precheck).toBeGreaterThan(-1)
    expect(guard, '拦截在粗筛之后 ⇒ 已经弹过提示、可能还要发请求').toBeLessThan(precheck)
  })

  it('⭐ 粗筛不合法走系统弹窗，文案钉死（取消留着 / 抹除回浏览态）', () => {
    expect(CONTROLLER).toContain(
      "code === 'READING_MISMATCH' ? COPY.messages.pages.indexPlayerController.promptInvalid : COPY.messages.pages.indexPlayerController.promptInvalid2",
    )
    expect(CONTROLLER).toContain('cancelText: COPY.messages.common.cancel')
    expect(CONTROLLER).toContain('confirmText: COPY.messages.pages.indexPlayerController.promptInvalidConfirmText')
    /* 抹除才清；取消不动录音 */
    const body = fnBody(CONTROLLER, 'promptInvalid')
    expect(body.indexOf('if (r.confirm)')).toBeGreaterThan(-1)
    expect(body.indexOf('cancelRecording(')).toBeGreaterThan(body.indexOf('if (r.confirm)'))
  })

  it('⭐⭐ 通过之后先切 checking，再提交（上传那几秒不能停在 recorded，✓ 还在）', () => {
    const body = fnBody(CONTROLLER, 'onSubmitIntentInner')
    const checking = body.indexOf("setState('checking')")
    const submit = body.indexOf('await submit(')
    expect(checking).toBeGreaterThan(-1)
    expect(submit).toBeGreaterThan(-1)
    expect(checking, '还是等 submit 回来才切 ⇒ 上传几秒里 ✓ 还在、可以重复提交').toBeLessThan(submit)
  })

  it('⭐⭐ submit 失败 / 判非法都退回 recorded，且不清掉录音', () => {
    const body = fnBody(CONTROLLER, 'submit')
    expect(body).toContain("setState('recorded')")
    /* 能量不足 + 判非法 + 兜底，至少三条退路 */
    expect((body.match(/setState\('recorded'\)/g) ?? []).length).toBeGreaterThanOrEqual(2)
    expect(body, 'submit 里直接清了录音 ⇒ 失败后用户没法重试/重听').not.toContain('clearParticipate(')
    expect(body, 'submit 里直接清了录音 ⇒ 失败后用户没法重试/重听').not.toContain('cancelRecording(')
  })
})

describe('出分与确认 —— 没拿到结果之前不许显示分', () => {
  it('⭐ check 只在两个「服务端结果」入口写：applyResult / openPending', () => {
    const n = (CONTROLLER.match(/\.check\s*=\s*checkOf\(/g) ?? []).length
    expect(n, 'check 多了一个写入点 ⇒ 没出分也可能画出分数').toBe(2)
    // 入口一：提交受理 / 轮询拿到结果
    expect(CONTROLLER).toContain('if (res.result) applyResult(')
    expect(CONTROLLER).toContain('if (r.result) {')
    // 入口二：点「待确认战绩」时**先 fetch 到 result** 再写
    const body = fnBody(CONTROLLER, 'openPending')
    const fetch = body.indexOf('fetchSubmissionStatus(')
    const result = body.indexOf('const r = st.result')
    const write = body.indexOf('next.check = checkOf(')
    expect(fetch).toBeGreaterThan(-1)
    expect(result).toBeGreaterThan(fetch)
    expect(write).toBeGreaterThan(result)
    expect(body).toContain('if (!r)')
  })

  it('⭐ applyResult 不许把别的句子的成绩画到当前句上', () => {
    const body = fnBody(CONTROLLER, 'applyResult')
    expect(body).toContain('resultArticle !== current.articleId')
    expect(body).toContain('pendingSubmissionId = submissionId')
  })

  it('⭐⭐ 确认必须**先**服务端成功，再清端侧缓存与待确认标记', () => {
    const body = fnBody(CONTROLLER, 'confirmCheck')
    const confirm = body.indexOf('await confirmSubmission(')
    const clear = body.indexOf('clearParticipate(')
    expect(confirm, '找不到服务端确认调用').toBeGreaterThan(-1)
    expect(clear).toBeGreaterThan(-1)
    expect(confirm, '先清本地 → 确认失败时那一把就从端侧消失了').toBeLessThan(clear)
    expect(body).toContain("pendingSubmissionId = ''")
    expect(body).toContain('checkView = null')
  })
})
