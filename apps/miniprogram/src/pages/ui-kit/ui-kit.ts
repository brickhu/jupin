/**
 * ⭐ **组件库展示页**（`pages/ui-kit`）—— 把统一组件的各个维度全画出来，用来肉眼验收。
 *
 * ⚠️ 这是**开发用的展示页**，不是业务页：数据全在本地、不发任何请求、不写任何状态。
 *    它的价值是"改完组件样式，一屏看全部组合"，省掉在业务页里翻十个场景的功夫。
 *
 * ⚠️ 页面上**除了打开演示浮层，没有任何按钮会真的做事** —— onPress 只 console.log 一下，
 *    免得"点了个假按钮没反应"被当成 bug。
 *
 * 现有：**颜色 token**（uno.config 的全量色板）· `ui-button`（四维度矩阵）·
 * `ui-dialog`（两条位置 × 三个槽位的五种形态）· `half-screen-dialog`（窗口模式与可选抓手）·
 * `action-sheet`（标题 / 菜单 / 取消三组演示）· `flashies-three`（全屏 Three 闪屏试用）。
 */

import { themeFromHash } from '@jushuo/shared'

import { navPadTop } from '../../lib/nav'
import { COLOR_TOKENS } from './color-tokens'
import { cookieFlowStep, infiniteEnergyFlashStep } from '../../lib/flashies-steps'
import { waitForFlashies, type FlashiesFlowHandle } from '../../lib/flashies-flow'
import type { FlashiesViewInput } from '../../subpackages/flashies/components/flashies-three/view'
import type { ActionSheetMenuItem } from '../../components/action-sheet/action-sheet-model'

/** 演示用的三屏（与业务页同形：scenes cookie → trophy → flame；cursor 必填、actionKey 由页面分发下一屏 / hide） */
function flashiesDemoViews(): FlashiesViewInput[] {
  const cookie = cookieFlowStep(3)
  return [
    {
      cursor: '第 1 步',
      title: cookie.title,
      desc: cookie.content || '',
      scene: cookie.scene,
      theme: cookie.theme,
      actions: [{ key: cookie.key || 'cookie', label: '我知道了' }],
    },
    {
      cursor: '第 2 步',
      title: '位列第3',
      desc: '厉害，你打败了85%的读友',
      scene: 'trophy',
      theme: { bg: '#8A38F5', fg: '#FFF3D8' },
      actions: [{ key: 'rank', label: '我知道了' }],
    },
    {
      cursor: '第 3 步',
      title: '连战3天',
      desc: '连续战斗，继续保持',
      scene: 'flame',
      theme: { bg: '#4177C9', fg: '#ffffff' },
      actions: [{ key: 'streak', label: '我知道了' }],
    },
  ]
}

/** 无限能量激活 flash 的测试入口（与能量页同一份文案 / 配色 / scene；失效时间取 30 天后，展示用） */
function infiniteEnergyFlashDemoViews(): FlashiesViewInput[] {
  const step = infiniteEnergyFlashStep(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString())
  return [
    {
      cursor: '第 1 步',
      title: step.title,
      desc: step.content || '',
      scene: step.scene,
      theme: step.theme,
      actions: [{ key: step.key || 'infinity', label: step.confirm?.text || '我知道了' }],
      tip: '',
    },
  ]
}

const VARIANTS = ['fill', 'outline', 'ghost', 'glass'] as const

/** 五个 color（按钮没有 surface / default 色系；不传 color 时仍是 primary） */
const COLORS = ['primary', 'accent', 'success', 'warning', 'error'] as const

/** 四档尺寸 */
const SIZES = ['sm', 'md', 'lg', 'xl'] as const

/** 四档圆角 */
const ROUNDNESS = ['sm', 'md', 'lg', 'full'] as const

/** 演示弹窗的一次配置 —— 四个值原样喂给 <ui-dialog> 的四个属性 */
interface DialogCase {
  position: string
  title: string
  closable: boolean
  note: string
}

/**
 * ⭐ 弹窗的五种演示形态。
 *
 * ⚠️ 用 switch 而不是一张表：`noUncheckedIndexedAccess` 开着，按 key 取表会变成
 *    `DialogCase | undefined`，于是每个字段都要写一次断言 —— switch 让类型自己收窄。
 *    取不到 key（WXML 改了而这里没跟）就落第一个形态，**不 throw**：展示页不该因为
 *    一个 data-case 拼错就白屏。
 */
function dialogCase(key: string): DialogCase {
  switch (key) {
    case 'centerHead':
      return {
        position: 'center',
        title: '',
        closable: true,
        note: '没有 title ⇒ 这一版画的是 head 槽（配了 title 它就整个不渲染）',
      }
    case 'centerNoMask':
      return {
        position: 'center',
        title: '云端正在算这一句',
        closable: false,
        note: 'closable=false：点遮罩没有反应（等待期就是这样，prd §7.2）',
      }
    case 'bottom':
      return {
        position: 'bottom',
        title: '今天的挑战',
        closable: true,
        note: 'bottom：100vw 贴底、从下往上滑出（顶角圆、底角方）',
      }
    case 'bare':
      return {
        position: 'center',
        title: '',
        closable: true,
        note: '只有 main + foot，head 槽空着 —— 顺便看那一段间距',
      }
    default:
      return {
        position: 'center',
        title: '确认删除这条录音？',
        closable: true,
        note: 'position=center：宽度自适应外容器（两边 12px、最多 390px），上下居中 + 从中心向外放大',
      }
  }
}

/**
 * ui-kit 半屏验收组合：titlebar 窗口（fit-content / fixed）与 grabber 的 fit-content / large（+height 两段式）。
 * 详细取值规则见 half-screen-dialog-model.ts 与组件 TS 注释。
 */
interface HalfScreenCase {
  title: string
  mode: 'fixed' | 'large' | 'fit-content'
  height: string
  grabber: boolean
  footer: boolean
  customTitlebar: boolean
  titlebarText?: string
  note: string
  rows: number[]
}

function halfScreenCase(key: string): HalfScreenCase {
  switch (key) {
    case 'fixed':
      return {
        title: '固定高度',
        mode: 'fixed',
        height: '48vh',
        grabber: false,
        footer: true,
        customTitlebar: false,
        note: 'titlebar 半屏：fixed + height=48vh 固定高度，右侧关闭。',
        rows: [1, 2, 3, 4, 5, 6, 7, 8],
      }
    case 'grabber-fit':
      return {
        title: '抓手 · 自适应高度',
        mode: 'fit-content',
        height: '',
        grabber: true,
        footer: false,
        customTitlebar: true,
        titlebarText: '抓手 · fit-content',
        note: 'grabber + fit-content：内容多高撑多高，max-height=75vh；不允许上滑。',
        rows: [1, 2, 3, 4, 5, 6, 7, 8],
      }
    case 'grabber-large':
      return {
        title: '抓手 · large',
        mode: 'large',
        height: '',
        grabber: true,
        footer: true,
        customTitlebar: true,
        titlebarText: '抓手 · large',
        note: 'grabber + large：默认全屏可用高度（屏幕高 - 状态条）；单击抓手直接关闭。',
        rows: [1, 2, 3, 4, 5, 6, 7, 8],
      }
    case 'grabber-step':
      return {
        title: '抓手 · 两段展开',
        mode: 'large',
        height: '44vh',
        grabber: true,
        footer: true,
        customTitlebar: true,
        titlebarText: '抓手 · large + height',
        note: 'grabber + large + height=44vh：两段式，上滑到全屏；单击抓手先收回半屏，再点关闭。',
        rows: [1, 2, 3, 4, 5, 6, 7, 8],
      }
    case 'titlebar':
      return {
        title: '这段 title 不应出现',
        mode: 'fit-content',
        height: '',
        grabber: false,
        footer: false,
        customTitlebar: true,
        titlebarText: '自定义 titlebar',
        note: '传了 titlebar 插槽：自定义标题条覆盖默认条，title 字段失效。',
        rows: [1, 2, 3],
      }
    default:
      return {
        title: '内容自适应',
        mode: 'fit-content',
        height: '',
        grabber: false,
        footer: false,
        customTitlebar: false,
        note: 'titlebar 窗口 fit-content（默认）：内容多高撑多高，最多 75vh。',
        rows: [1, 2, 3],
      }
  }
}

/** ui-kit 的 ActionSheet 三组演示：标准（标题 + 副标题 + 负向 + 取消）、无标题、仅菜单。 */
interface ActionSheetCase {
  title: string
  menus: ActionSheetMenuItem[]
  showCancel: boolean
}

function actionSheetCase(key: string): ActionSheetCase {
  switch (key) {
    case 'no-title':
      return {
        title: '',
        menus: [
          { key: 'forward', label: '转发给好友' },
          { key: 'favorite', label: '收藏这一句', desc: '在生词本里随时复习' },
        ],
        showCancel: true,
      }
    case 'menu-only':
      return {
        title: '',
        menus: [
          { key: 'forward', label: '转发给好友' },
          { key: 'disabled', label: '暂不可用（禁用项）', disabled: true },
        ],
        showCancel: false,
      }
    case 'standard':
    default:
      return {
        title: '请选择要执行的操作',
        menus: [
          { key: 'forward', label: '转发给好友' },
          { key: 'favorite', label: '收藏这一句', desc: '在生词本里随时复习' },
          { key: 'delete', label: '删除这句话', warn: true },
        ],
        showCancel: true,
      }
  }
}

Page({
  data: {
    variants: VARIANTS,
    colors: COLORS,
    /** ⭐ uno.config 的全量颜色 token（日间 / 夜间两份值） */
    colorTokens: COLOR_TOKENS,
    /** 色板的两组：日间 / 夜间 */
    colorGroups: [
      { key: 'light', label: '日间（light）' },
      { key: 'dark', label: '夜间（dark）' },
    ],
    sizes: SIZES,
    roundness: ROUNDNESS,
    /** 导航栏总高（布局用，见 lib/nav.ts 的约定） */
    navTop: 0,
    /**
     * ⭐ 「外部覆盖」那一区用的**真实主题色** —— 直接用项目的 themeFromHash，
     *   与句子主题同一套（浅底 + 深字，由 id 哈希决定）。
     * ⚠️ 这里**不许手写颜色**：演示用的颜色必须来自真实来源，否则看的人会以为
     *    那是设计系统里的一档（踩过：为了演示覆盖随手编了两个色）。
     */
    themeBg: '',
    themeFg: '',
    /**
     * ⭐ ui-dialog 演示用的四个属性 —— **全部由页面持有**（受控）。
     * ⚠️ 组件自己不关自己：点遮罩只抛 hide，关不关由这里说了算。
     */
    dlgShow: false,
    dlgPosition: 'center',
    dlgTitle: '',
    dlgClosable: true,
    /** 这一次演示"在演什么" —— 画在 main 槽里，免得看的人分不清点的是哪一种 */
    dlgNote: '',
    /** half-screen-dialog 演示：titlebar 窗口 + grabber 的 fit-content / large（+height 两段式）。 */
    halfShow: false,
    halfTitle: '',
    halfNote: '',
    halfMode: 'fit-content',
    halfHeight: '',
    halfGrabber: false,
    halfFooter: false,
    halfCustomTitlebar: false,
    halfTitlebarText: '',
    halfRows: [1, 2, 3, 4, 5],
    /** action-sheet 演示：页面持有受控开关，菜单与取消组由 case 决定。 */
    actionShow: false,
    actionTitle: '',
    actionMenus: [] as ActionSheetMenuItem[],
    actionShowCancel: true,

  },

  /** flashies-three 演示流程的 view 序列与当前屏（页面控制器；组件不持有 steps） */
  flashiesViews: [] as FlashiesViewInput[],
  flashiesIndex: 0,

  onLoad() {
    // ⚠️ 展示页不做业务取数，但顶部要避开导航栏 —— 沿用项目统一的 navPadTop()
    const theme = themeFromHash('ui-kit-演示')
    this.setData({ navTop: navPadTop(), themeBg: theme.background, themeFg: theme.foreground })
  },

  /** 所有按钮的 press 都落这里：只打印，不做任何事 */
  onPress(e: WechatMiniprogram.CustomEvent) {
    const ds = (e.detail as { dataset?: Record<string, unknown> })?.dataset ?? {}
    console.log('[ui-kit] press', ds)
  },

  /** flashies-three 演示：命令式 show → clicked 里 translate / hide → done（视图与业务页同形） */
  onOpenFlashies() {
    this.openFlashiesDemo(flashiesDemoViews())
  },

  /** 无限能量「已激活」flash 的测试入口：单屏，点「我知道了」→ hide → done */
  onOpenInfinityFlashies() {
    this.openFlashiesDemo(infiniteEnergyFlashDemoViews())
  },

  /** ui-kit 演示的公共打开逻辑（两部演示共用；scroll 归零只属于这个展示页，不放进通用 show） */
  openFlashiesDemo(views: FlashiesViewInput[]) {
    /**
     * ⚠️ ui-kit 的打开按钮在页面底部：全屏 canvas 用 fixed 挂载时若页面仍停在底部，整屏会空白。
     * 这里只归零**本演示页**的滚动位置；不要放进 flashies-three 的通用 show() ——
     * 真实业务页（首页 / 生词复习）会因此被滚回顶部。
     */
    try { wx.pageScrollTo({ scrollTop: 0, duration: 0 }) } catch (e) { /* ignore */ }
    this.flashiesViews = views
    this.flashiesIndex = 0
    const picked = this.flashiesViews
    /**
     * 分包异步化：flashies-three 在 `subpackages/flashies` 里，首帧只有占位 view。
     * 等真组件就绪再 show；等待期间又点了一次（views 被换掉）就不抢着开旧的。
     */
    void waitForFlashies(this, { selector: '#flashies-demo' }).then((flow) => {
      if (!flow || this.flashiesViews !== picked) return
      const first = picked[0]
      if (!first) return
      try { flow.show(first) } catch (e) {
        console.warn('[flashies-three] show 异常:', e)
        this.onFlashiesFailed({ detail: { stage: 'show', error: String((e && (e as Error).message) || e) } } as unknown as WechatMiniprogram.CustomEvent)
      }
    })
  },
  onFlashiesClicked(e: WechatMiniprogram.CustomEvent) {
    const flow = this.selectComponent('#flashies-demo') as unknown as FlashiesFlowHandle | null
    if (!flow) return
    const key = String(((e.detail || {}) as { actionKey?: string }).actionKey || '')
    const cur = this.flashiesViews[this.flashiesIndex]
    if (!cur) return
    if (key && key !== (cur.actions?.[0]?.key || '')) return
    const next = this.flashiesViews[this.flashiesIndex + 1]
    if (!next) {
      try { flow.hide() } catch (e) { console.warn('[flashies-three] hide 异常:', e) }
      return
    }
    this.flashiesIndex += 1
    try { flow.translate(next) } catch (e) { console.warn('[flashies-three] translate 异常:', e) }
  },
  onFlashiesFailed(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { stage?: string; error?: string }
    console.warn('[flashies-three] failed:', d.stage || '', d.error || '')
    /** render（转场启动异常）组件时钟会走完，只记日志；其余致命失败组件已关 overlay，这里复位演示状态 + 提示用户 */
    if (d.stage === 'render') return
    this.flashiesViews = []
    this.flashiesIndex = 0
    try { wx.showToast({ title: '闪屏加载失败', icon: 'none' }) } catch (e) { /* ignore */ }
  },
  onFlashiesDone() {
    this.flashiesViews = []
    this.flashiesIndex = 0
  },

  /** ⭐ 打开演示弹窗 —— 五个按钮共用这一个方法，形态由 data-case 决定 */
  onOpenDialog(e: WechatMiniprogram.BaseEvent) {
    const key = String((e.currentTarget.dataset as { case?: unknown }).case ?? '')
    const c = dialogCase(key)
    this.setData({
      dlgShow: true,
      dlgPosition: c.position,
      dlgTitle: c.title,
      dlgClosable: c.closable,
      dlgNote: c.note,
    })
  },

  /**
   * ⭐ 组件抛上来的 `hide`（唯一来源是点遮罩）。
   * ⚠️ 它只是**请求**关闭 —— 真正关窗是下面这一句（组件自己不关自己）。
   * ⚠️ 页面自己把 dlgShow 置 false 时**不会再回调 hide**（否则一次点击会触发两遍）。
   */
  onDialogHide() {
    console.log('[ui-kit] dialog hide（点遮罩）')
    this.setData({ dlgShow: false })
  },

  /** 弹窗里那两颗按钮 = 页面自己的动作，直接关 */
  onDialogClose() {
    this.setData({ dlgShow: false })
  },

  /** 半屏弹窗演示入口；只切窗口模式与 fixed 的抓手能力。 */
  onOpenHalfScreen(e: WechatMiniprogram.BaseEvent) {
    const key = String((e.currentTarget.dataset as { mode?: unknown }).mode ?? '')
    const picked = halfScreenCase(key)
    this.setData({
      halfShow: true,
      halfTitle: picked.title,
      halfNote: picked.note,
      halfMode: picked.mode,
      halfHeight: picked.height,
      halfGrabber: picked.grabber,
      halfFooter: picked.footer,
      halfCustomTitlebar: picked.customTitlebar,
      halfTitlebarText: picked.titlebarText ?? '',
      halfRows: picked.rows,
    })
  },

  onHalfScreenClose(e: WechatMiniprogram.CustomEvent) {
    const detail = (e.detail || {}) as { source?: string }
    console.log('[ui-kit] half-screen close', detail.source || '')
    /** 组件自己已 setData({show:false})；这里同步页面开关，下一次 setData true 才能重新打开。 */
    this.setData({ halfShow: false })
  },

  /** action-sheet 演示入口：三颗按钮共用，只换标题 / 菜单 / 是否显示取消。 */
  onOpenActionSheet(e: WechatMiniprogram.BaseEvent) {
    const key = String((e.currentTarget.dataset as { case?: unknown }).case ?? '')
    const picked = actionSheetCase(key)
    this.setData({
      actionShow: true,
      actionTitle: picked.title,
      actionMenus: picked.menus,
      actionShowCancel: picked.showCancel,
    })
  },

  onActionSheetSelect(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { key?: string; index?: number }
    console.log('[ui-kit] action-sheet select', d.key || '', d.index)
  },

  onActionSheetClose(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { source?: string }
    console.log('[ui-kit] action-sheet close', d.source || '')
    /** 组件自己已 setData({show:false})；这里同步页面开关，下一次 setData true 才能重新打开。 */
    this.setData({ actionShow: false })
  },


})
