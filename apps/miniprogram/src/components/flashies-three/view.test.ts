import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ACTION_LABEL,
  DEFAULT_THEME_BG,
  DEFAULT_THEME_FG,
  DEFAULT_TIP,
  normalizeLegacySteps,
  normalizeView,
} from './view'

/**
 * flashies-three 的 view 契约（命令式 API）：cursor 必填、desc/actions 归一化、旧 steps adapter 映射。
 */
describe('flashies-three view 契约', () => {
  it('cursor 必填：缺 / 空白 / 非字符串都返回 cursor 错误（由 index 上报 failed）', () => {
    for (const raw of [{}, { title: '缺 cursor' }, { cursor: '' }, { cursor: '   ' }, { cursor: null }, { cursor: [] }]) {
      const r = normalizeView(raw)
      expect(r.ok).toBe(false)
      if (!r.ok) {
        expect(r.problem).toBe('cursor')
        expect(r.error).toContain('cursor 必填')
      }
    }
  })

  it('非对象 view 返回 view 错误', () => {
    for (const raw of [null, undefined, 'x', 12, []]) {
      const r = normalizeView(raw)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.problem).toBe('view')
    }
  })

  it('缺省值：青绿底黑字 / cookie / 单 confirm 动作 / 旧 tip / cursor 左对齐', () => {
    const r = normalizeView({ cursor: '第 1 步' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.view).toEqual({
      cursor: '第 1 步',
      title: '',
      desc: '',
      scene: 'cookie',
      theme: { bg: DEFAULT_THEME_BG, fg: DEFAULT_THEME_FG },
      actions: [{ key: 'confirm', label: DEFAULT_ACTION_LABEL }],
      tip: DEFAULT_TIP,
      cursorPlacement: 'left',
    })
  })

  it('字段：title / desc / theme / scene / actions 多按钮 / tip 传空隐藏 / cursorPlacement', () => {
    const r = normalizeView({
      cursor: '第 2 步 · 排名',
      title: '位列第 3',
      desc: '厉害，你打败了 85% 的读友',
      theme: { bg: '#8A38F5', fg: '#FFF3D8' },
      scene: 'trophy',
      actions: [
        { key: 'skip', label: '跳过' },
        { key: 'next', label: '下一步' },
      ],
      tip: '',
      cursorPlacement: 'center',
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.view.cursor).toBe('第 2 步 · 排名')
    expect(r.view.title).toBe('位列第 3')
    expect(r.view.desc).toBe('厉害，你打败了 85% 的读友')
    expect(r.view.theme).toEqual({ bg: '#8A38F5', fg: '#FFF3D8' })
    expect(r.view.scene).toBe('trophy')
    expect(r.view.actions).toEqual([
      { key: 'skip', label: '跳过' },
      { key: 'next', label: '下一步' },
    ])
    expect(r.view.tip).toBe('')
    expect(r.view.cursorPlacement).toBe('center')
  })

  it('迁移别名：content → desc、confirm:{text} → 单动作、cursorAlign/cursorPosition → cursorPlacement、空 actions 回落默认', () => {
    const a = normalizeView({ cursor: '第 1 步', content: '旧字段正文', confirm: { text: '知道了' }, cursorAlign: 'right' })
    expect(a.ok).toBe(true)
    if (a.ok) {
      expect(a.view.desc).toBe('旧字段正文')
      expect(a.view.actions).toEqual([{ key: 'confirm', label: '知道了' }])
      expect(a.view.cursorPlacement).toBe('right')
    }
    const b = normalizeView({ cursor: '第 1 步', actions: [], cursorPosition: 'top-center' })
    expect(b.ok).toBe(true)
    if (b.ok) {
      expect(b.view.actions).toEqual([{ key: 'confirm', label: DEFAULT_ACTION_LABEL }])
      expect(b.view.cursorPlacement).toBe('center')
    }
  })

  it('actions：key 缺省生成 action-N、label 缺省回落、重复 key 自动去重', () => {
    const r = normalizeView({
      cursor: '第 1 步',
      actions: [{ key: 'a', label: 'A' }, { key: 'a', label: 'A2' }, { label: '只有 label' }, { key: 'only-key' }],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.view.actions.map((a) => a.key)).toEqual(['a', 'a-2', 'action-3', 'only-key'])
    expect(r.view.actions.map((a) => a.label)).toEqual(['A', 'A2', '只有 label', 'only-key'])
  })

  it('scene：缺省 cookie；未知 scene 返回 scene 错误（不静默画错图标）', () => {
    const ok = normalizeView({ cursor: 'x', scene: 'flame' })
    expect(ok.ok && ok.view.scene).toBe('flame')
    const missing = normalizeView({ cursor: 'x' })
    expect(missing.ok && missing.view.scene).toBe('cookie')
    const bad = normalizeView({ cursor: 'x', scene: 'unicorn' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.problem).toBe('scene')
      expect(bad.error).toContain('unicorn')
    }
  })
})

describe('flashies-three 旧 steps adapter（只服务未迁移页面）', () => {
  it('FlowStep[] → view[]：cursor 仍是 ✓ i / total，desc=content，action key=step.key / label=confirm.text', () => {
    const { views } = normalizeLegacySteps([
      { key: 'cookie', title: '饼干+3', content: '饼干可以补充能量', theme: { bg: '#59D4B5', fg: '#000000' }, scene: 'cookie' },
      { key: 'rank', title: '位列第3', content: '厉害，你打败了85%的读友', theme: { bg: '#8A38F5', fg: '#FFF3D8' }, scene: 'trophy', confirm: { text: '下一步' } },
      { key: 'streak', title: '连战3天', content: '连续战斗，继续保持', theme: { bg: '#4177C9', fg: '#ffffff' }, scene: 'flame' },
    ])
    expect(views.map((v) => v.cursor)).toEqual(['✓ 1 / 3', '✓ 2 / 3', '✓ 3 / 3'])
    expect(views.map((v) => v.title)).toEqual(['饼干+3', '位列第3', '连战3天'])
    expect(views.map((v) => v.desc)).toEqual(['饼干可以补充能量', '厉害，你打败了85%的读友', '连续战斗，继续保持'])
    expect(views.map((v) => v.scene)).toEqual(['cookie', 'trophy', 'flame'])
    expect(views[0]!.actions).toEqual([{ key: 'cookie', label: '我知道了' }])
    expect(views[1]!.actions).toEqual([{ key: 'rank', label: '下一步' }])
    expect(views[2]!.theme).toEqual({ bg: '#4177C9', fg: '#ffffff' })
    expect(views[0]!.cursorPlacement).toBe('left')
  })

  it('scene 缺省按槽位 cookie/trophy/flame 补齐，未知 scene 回落 cookie（旧 normalizeScenes 口径）', () => {
    const { views } = normalizeLegacySteps([
      { title: 'a' },
      { title: 'b', scene: 'nope' },
      { title: 'c' },
      { title: 'd' },
    ])
    expect(views.map((v) => v.scene)).toEqual(['cookie', 'cookie', 'flame', 'cookie'])
  })

  it('空 / 非数组 steps → 空 views（旧 startFlow 对空 steps 静默不启动）', () => {
    expect(normalizeLegacySteps([]).views).toEqual([])
    expect(normalizeLegacySteps(undefined).views).toEqual([])
    expect(normalizeLegacySteps('x').views).toEqual([])
  })
})
