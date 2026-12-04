import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const RAW = readFileSync(new URL('./participate-flow.ts', import.meta.url), 'utf-8')

/**
 * ⚠️ **剥掉注释再判** —— 否则守门会被"解释这条规则的注释"自己触发
 *    （本文件的注释里就写着「原来这里写死 status: 'scored'」，第一版就是这么误报的）。
 */
const SRC = RAW.split('\n')
  .filter((l) => {
    const t = l.trim()
    return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
  })
  .join('\n')

/**
 * ⭐⭐ 守的是**「没出分之前不许显示分数」**这条纪律（2026-10-15 真实 bug）。
 *
 * ## 出事的样子（用户原话）
 *
 *   「你能量扣除确认后，直接把历史最高分展示出来了 —— 应该是 loading 状态啊」
 *
 * 两层错会**叠在一起**（任一层单独出错就够显错分数了）：
 *   ① `restore()` 把缓存里的 submissionId 当成"已出分" ⇒ 提交后一刻就判成 `scored`；
 *   ② `displayScoreOf('scored', …)` 在"这一把的分还没到"时**退回战绩** ⇒ 显示出来的是历史最高分。
 *
 * ⇒ 判据是：**没拿到这一把的结果之前，`scored` 不成立、也没有分可显示**。
 *
 * ⚠️ 这是**静态**检查（读源码文本），与 wxss-guard / participation-scope 同一种风格：
 *    它守的是"写法"，而不是跑一遍时序（时序那部分由 lib/record-state.test.ts 守）。
 */
describe('参与流程 —— 没出分之前不许显示分数', () => {
  it('⭐ restore 不许把缓存的 submissionId 写死成 scored', () => {
    // 判据只看"本会话真的拿到结果了吗"（scratch.resultOf）
    expect(
      SRC.includes("status: knownResult === cache.submissionId ? 'scored' : 'scoring'"),
      'restore 没有按 resultOf 判 status ⇒ 提交后一刻会被判成 scored 并显示分数',
    ).toBe(true)

    // 反向：不许再出现写死的 status: 'scored'
    const hardCoded = /status:\s*'scored'/.test(SRC)
    expect(hardCoded, "restore 里又出现了写死的 status: 'scored' ⇒ 回归").toBe(false)
  })

  it('⭐ 提交成功之后必须把 resultOf 清空（这一把的结果是"未知"）', () => {
    const at = SRC.indexOf('const next: ParticipateCache')
    expect(at, '找不到保存缓存那一句').toBeGreaterThan(-1)
    const after = SRC.slice(at, at + 700)
    expect(
      after.includes("this.data.scratch.resultOf = ''"),
      "提交后没有清空 resultOf ⇒ restore 会以为已出分",
    ).toBe(true)
  })

  it('⭐ 出分就弹面板（补问到的也要弹）—— 新首页没有「分数 + ›」入口', () => {
    expect(SRC.includes('applyResult(r)'), '轮询出分没弹面板 ⇒ 用户永远确认不了这一把').toBe(true)
    expect(
      SRC.includes("emitState('checking', null, true)"),
      '刚提交的 checking 没带 fresh ⇒ 进页面补问也会弹整页「口语测评中」',
    ).toBe(true)
  })

  it('点了面板上的「确认」之后，四个标记都要清掉', () => {
    const at = SRC.indexOf('async onPanelConfirm()')
    expect(at).toBeGreaterThan(-1)
    const body = SRC.slice(at, at + 1400)
    for (const k of ['clearParticipate', "resultOf = ''", "popped = ''"]) {
      expect(body.includes(k), '确认之后没清：' + k).toBe(true)
    }
  })

  /**
   * ⭐⭐ `↺` 的语义（用户 2026-10-15 定）：
   *    「点击后本质是**恢复大 try/retry 状态**，并清除掉录好的声音，
   *      建议清除前可以让用户确认下清除。」
   *
   * ⚠️ 点 ↺ 是"**放弃**"，不是"再来一遍"：先确认（清掉不可撤销），
   *    清完回 `try`/`retry` 而**不是**自动开录音面板。
   */
  it('⭐ ↺ 必须先确认，再清；且清完**不许自动开录音面板**', () => {
    const at = SRC.indexOf('onRedo()')
    expect(at, '找不到 onRedo').toBeGreaterThan(-1)
    const body = SRC.slice(at, SRC.indexOf('discardRecording()', at))
    expect(body.includes('wx.showModal'), '↺ 没先问一次 ⇒ 手一抖录音就没了（不可撤销）').toBe(true)
    /** ⚠️ 文案由产品定死（见 prd §7.2）—— 钉住，别在重构时被顺手改掉 */
    expect(body, '弹窗标题/正文/按钮文案与 prd 不一致').toContain('抹除录音')
    expect(body).toContain('你确认抹除掉刚才录制的这一段语音吗？')
    expect(body).toContain("confirmText: '确认'")
    expect(body).toContain("cancelText: '取消'")
    expect(body.indexOf('wx.showModal')).toBeLessThan(body.indexOf('r.confirm'))

    const clr = SRC.slice(SRC.indexOf('discardRecording()'))
    const clrBody = clr.slice(0, clr.indexOf('restore()'))
    expect(clrBody.includes('clearParticipate'), '没清端侧缓存').toBe(true)
    expect(
      clrBody.includes('recorderVisible: true'),
      '清完自动开了录音面板 ⇒ 那就成了"再来一遍"，不是"放弃"（用户定的语义）',
    ).toBe(false)
    expect(clrBody.includes('stopPoll'), '没停轮询 ⇒ 清完缓存后轮询回来又会写成 scored').toBe(true)
  })

  it('⚠️ `↺` 只在 recoded 态成立（其余态一律早退）', () => {
    const at = SRC.indexOf('onRedo()')
    const body = SRC.slice(at, SRC.indexOf('wx.showModal', at))
    expect(
      body.includes("!== 'recoded'"),
      '没有"只认 recoded"的早退 ⇒ checking/scored 也能把已提交的那一把丢掉',
    ).toBe(true)
  })

  /**
   * ⭐⭐ 粗筛的**唯一触发点**是 `recoded` 上那颗 `✓`。
   *
   *    "录完"那一刻**不许**弹任何判定 —— 结束就是结束。
   *
   * ⚠️ 在"录音刚落完"那一刻判，提示会盖在"结束录音"那条路上 ⇒
   *    看起来像录音本身出了问题（其实录音正常，只是短）。
   */
  it('⭐⭐ 粗筛只能由 ✓ 触发，**录完那一刻不许弹**', () => {
    const doneAt = SRC.indexOf('onRecorderDone(')
    expect(doneAt, '找不到 onRecorderDone').toBeGreaterThan(-1)
    const doneBody = SRC.slice(doneAt, SRC.indexOf('onRecorderFail(', doneAt))
    expect(
      doneBody.includes('precheck('),
      '录音刚落完就调了 precheck ⇒ 提示会盖在"结束录音"那条路上（用户报过这个错）',
    ).toBe(false)
    expect(doneBody.includes('showNotice('), '录音刚落完就弹提示 ⇒ 同上').toBe(false)

    // 而 ✓ 那一条必须有：粗筛通过才提交（现在没有能量面板这一道了）
    const okAt = SRC.indexOf('onConfirm()')
    const okBody = SRC.slice(okAt, SRC.indexOf('\n    },', okAt))
    expect(okBody.includes('precheck('), '✓ 之后没做粗筛 ⇒ 不合格的录音会白提交').toBe(true)
    expect(okBody.indexOf('precheck('), '必须**先**粗筛再提交').toBeLessThan(okBody.indexOf('startSubmit('))
    // 不合格改走系统弹窗（wx.showModal），页面里那块小面板只留给别的提示
    // ⚠️ 2026-12-04 换了文案：标题「录音不合法，无法检测」，按钮「取消 / 抹除录音」
    expect(SRC.includes("title: '录音不合法，无法检测'"), '不合格没有系统弹窗').toBe(true)
    expect(SRC.includes("confirmText: '抹除录音'"), '弹窗少了「抹除录音」').toBe(true)
  })

  it('⭐⭐ playRecording：先停标准音，再按"提交没提交"选那一份', () => {
    const m = /async playRecording\(/.exec(SRC)
    const at = m ? m.index : -1
    expect(at, '找不到 playRecording').toBeGreaterThan(-1)
    const body = SRC.slice(at, SRC.indexOf('// ── ② 录完', at))

    expect(body.includes('stopAudio()'), '播之前没停标准音 ⇒ 两路声音一起响').toBe(true)
    expect(body.indexOf('stopAudio()'), '先播后停等于没停').toBeLessThan(body.indexOf('playAudioUrl'))

    /** 未提交走本机文件 */
    expect(body.includes('cache.audioPath && !cache.submissionId'), '没走"本机那一份"').toBe(true)
    /** 已提交走服务端存档 */
    expect(body.includes('fetchSubmissionAudio'), '没走"服务端存档那一份"').toBe(true)
  })



  /**
   * ⭐⭐ **战绩刷新时的数字滚动**（用户 2026-10-15 定：点更新、弹窗关掉之后，
   *     卡片上那个战绩数字要有数字动画）。
   *
   * ⚠️ 触发条件必须**同时**满足两条，少一条就会出"假喜报"：
   *    ① `awaitRoll` 只由 `onPanelConfirm` 置上（换页 / 普通广播都不该滚）；
   *    ② 新的 bestScore **必须高于**上次那个（记录只增不减；没超越 ⇒ 值不变 ⇒ 不滚）。
   */
  it('⭐⭐ 只有"确认之后、战绩真的出现/涨了"才滚数字（**首次也要滚**）', () => {
    expect(SRC.includes('awaitRoll = true'), '没人置 awaitRoll ⇒ 永远不会动').toBe(true)
    expect(
      SRC.includes('awaitRoll && (prev === null || next > prev)'),
      '触发判据不对：要么漏了"首次"（prev 是 null），要么没破纪录也会动',
    ).toBe(true)
    /** ⚠️ 置位必须在 `settled` **之前**：事件同步派发，晚了就错过那一次 */
    const i = SRC.indexOf('awaitRoll = true')
    const j = SRC.indexOf("triggerEvent('settled'", i)
    expect(j, 'awaitRoll 不是设置在 settled 之前那次').toBeGreaterThan(i)
    /** 最后一帧要**精确落在目标值**上（不能停在 84.7）—— 见下面那条更细的守门 */
    expect(SRC.includes('done ? to :'), '最后一帧没落在目标值上').toBe(true)
  })

  it('⭐⭐ 数字动画照搬朗读页那份调过的实现（从 0 滚、末帧精确、1 位小数）', () => {
    /**
     * ⚠️⚠️ 形态与常数都是**别人调过的**，不许自己编：
     *    · **从 0 滚到最终值** —— 不是"从旧战绩过渡到新战绩"（用户 2026-10-15 否掉了后者）；
     *    · `ROLL_MS = 600` / `ROLL_FRAME_MS = 16` —— 600ms 是产品给的区间（500–700），
     *      16ms ≈ 60fps；`pages/reading` 那份实现里写着这两条的理由。
     *    · **末帧无条件写精确值** —— 缓动算出来的近似值会让 89.46 停在 89.4，
     *      而服务端给的是 89.5（"动画结束时差 0.1"）。
     */
    expect(/const ROLL_MS = 600\b/.test(SRC), '时长常数被改了（它是产品调过的）').toBe(true)
    expect(/const ROLL_FRAME_MS = 16\b/.test(SRC), '帧间隔被改了').toBe(true)
    expect(SRC.includes('1 - Math.pow(1 - t, 3)'), 'ease-out cubic 没了').toBe(true)
    expect(SRC.includes('done ? to :'), '末帧没无条件写精确值').toBe(true)
    expect(SRC.includes('to * k'), '不是从 0 滚到最终值').toBe(true)
    expect(SRC.includes('round1('), '每一帧没收成 1 位小数 ⇒ 卡片上会出现 79.43333333').toBe(true)
    /** 反向：不许再出现"从旧值补间"（那是被否掉的那版） */
    expect(/from \+ \(to - from\) \*/.test(SRC), '又写回"从旧值补间"了').toBe(false)
    /** 也不许退化成"随机跳"（我中途编过的那版，同样被否） */
    expect(SRC.includes('Math.random()'), '又变成随机数字了 —— 要的是照搬那份滚动').toBe(false)
  })

    /**
   * ⭐⭐ **点能量面板的「确认」⇒ 立刻切 `checking`，不许等上传**（用户 2026-10-15 报的）。
   *
   * ⚠️⚠️ 上传是**几秒级**的（音频进对象存储）。原来是在 `submit()` 里等"上传 + 受理"
   *    都回来了才切状态 ⇒ 那几秒卡片**还停在 `recoded`**：不像在处理，
   *    而且 **✓ 还在** ⇒ 用户可以再点一次 = **重复提交同一段音频**。
   *    ⭐ 切成 `checking` 之后那颗 ✓ 不再渲染（设计稿：`checking` = 试听 + 转圈）
   *      ⇒ 重复提交**结构上**就不可能，不需要另加锁。
   */
  it('⭐⭐ 提交前立刻切 checking（在调 submit 之前）', () => {
    const i = SRC.indexOf('async startSubmit()')
    expect(i, '找不到 startSubmit').toBeGreaterThan(-1)
    /**
     * ⚠️⚠️ **取方法体要按同缩进的结尾 `},` 收**，不能 `slice(i, indexOf('async submit()'))` ——
     *    `submit()` 在文件里排在 `onEnergyConfirm()` **前面**，那个 indexOf 会命中**别处**
     *    （或 -1 ⇒ 一路切到文件尾）⇒ 守门恒过（我第一版就是这样，注入验证时才发现）。
     */
    const body = SRC.slice(i, SRC.indexOf('\n    },', i))
    const setChecking = body.indexOf("state: 'checking'")
    const callSubmit = body.indexOf('await this.submit()')
    expect(setChecking, '没先切 checking').toBeGreaterThan(-1)
    expect(callSubmit).toBeGreaterThan(-1)
    expect(setChecking, '还是等 submit 回来才切 ⇒ 上传那几秒会停在 recoded（✓ 还在）').toBeLessThan(callSubmit)
  })

  it('⭐⭐ 提交失败必须退回（否则永远停在转圈上，而录音还在本地）', () => {
    const i = SRC.indexOf('async submit()')
    const body = SRC.slice(i, SRC.indexOf('\n    },\n', i))
    const at = body.indexOf('} catch (err)')
    expect(at, 'submit 没有 catch？').toBeGreaterThan(-1)
    expect(
      body.slice(at).includes('this.restore('),
      '失败没退回 ⇒ 状态留在 checking，用户看不到"可以重试"',
    ).toBe(true)
  })
})

/**
 * ⭐⭐ 服务端判「这次不算朗读」之后的端侧纪律（用户 2026-12-04 定）。
 *
 *   · **录音留着**，只打一个「已判非法」的标记，状态回 `recoded`；
 *   · **同一条不许再提交** —— ✓ 先看标记，命中就本地拦下，一个请求都不发。
 *
 * ⚠️ 为什么不是直接清掉回浏览态：那段录音是用户刚读的，直接抹掉很粗暴；
 *    而留着的唯一代价是"别让它再被提交一次"，那就在本地拦。
 */
describe('判非法之后 —— 留录音、打标记、本地拦', () => {
  it('⭐ ✓ 之前先看 invalidCode：命中就早退，不往下走提交', () => {
    const i = SRC.indexOf('async onConfirm()')
    expect(i, '找不到 onConfirm').toBeGreaterThan(-1)
    const body = SRC.slice(i, SRC.indexOf('\n    },', i))
    const guard = body.indexOf('cache.invalidCode')
    const precheck = body.indexOf('this.precheck(')
    expect(guard, 'onConfirm 里没有 invalidCode 本地拦截').toBeGreaterThan(-1)
    expect(guard, '拦截必须在粗筛/请求之前').toBeLessThan(precheck)
  })

  it('⭐⭐ 判非法**不许** discardRecording（录音要留着），只写标记', () => {
    const i = SRC.indexOf('async submit()')
    const body = SRC.slice(i, SRC.indexOf('\n    },\n', i))
    const at = body.indexOf('INVALID_CODES')
    expect(at, '没有按 INVALID_CODES 分流').toBeGreaterThan(-1)
    const branch = body.slice(at, at + 1200)
    expect(branch.includes('invalidCode:'), '没写 invalidCode 标记').toBe(true)
    expect(
      branch.includes('discardRecording'),
      '判非法不许清掉录音（用户要能再听一遍自己读成什么样）',
    ).toBe(false)
  })

  it('⭐ 新录一把会重建 cache ⇒ 标记自然失效（漏了它会一辈子提交不上去）', () => {
    const i = SRC.indexOf('const cache: ParticipateCache = {')
    expect(i, '找不到录制完成时新建 cache 的地方').toBeGreaterThan(-1)
    const body = SRC.slice(i, SRC.indexOf('}', i))
    expect(body.includes('invalidCode'), '新建 cache 里不该带 invalidCode（要默认清空）').toBe(false)
  })
})
