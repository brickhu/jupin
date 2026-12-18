import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ACTION_LABEL,
  DEFAULT_THEME_BG,
  DEFAULT_THEME_FG,
  DEFAULT_TIP,
  normalizeView,
} from './view'

/**
 * flashies-three 的 view 契约（命令式 API）：cursor 必填、desc/actions 归一化。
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

  it('新增 infinity scene（无限能量 flash）能通过 normalizeView；它不是未知 scene', () => {
    const r = normalizeView({ cursor: '第 1 步', scene: 'infinity', title: '无限能量激活' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.view.scene).toBe('infinity')
  })
})
