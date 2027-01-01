import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  fetchArticleParticipations: vi.fn(),
  fetchMyParticipationLikes: vi.fn(),
  fetchParticipationAudio: vi.fn(),
  fetchParticipationDetail: vi.fn(),
  setParticipationLike: vi.fn(),
  fetchArticleContent: vi.fn(),
  attachAvatarSrc: vi.fn(),
  loadParticipation: vi.fn(),
  hasJoined: vi.fn(() => false),
  participationOf: vi.fn(() => ({ record: null })),
}))

vi.mock('../../lib/api/client', () => ({
  fetchArticleParticipations: mocks.fetchArticleParticipations,
  fetchMyParticipationLikes: mocks.fetchMyParticipationLikes,
  fetchParticipationAudio: mocks.fetchParticipationAudio,
  fetchParticipationDetail: mocks.fetchParticipationDetail,
  setParticipationLike: mocks.setParticipationLike,
}))
vi.mock('../../lib/auth', () => ({ AUTH_RETRY_HINT: '稍后重试', ensureAuthed: vi.fn(async () => 'ok') }))
vi.mock('../../lib/avatar', () => ({ attachAvatarSrc: mocks.attachAvatarSrc }))
vi.mock('../../lib/content', () => ({ fetchArticleContent: mocks.fetchArticleContent }))
vi.mock('../../lib/nav', () => ({ navPadTop: () => 0, notifyNavScroll: vi.fn() }))
vi.mock('../../lib/participation', () => ({ loadParticipation: mocks.loadParticipation }))
vi.mock('../../lib/playback', () => ({
  playAudioUrl: vi.fn(),
  stopVoiceAndWordAudio: vi.fn(),
}))
vi.mock('../../lib/audio/user-voice-channel', () => ({ stopUserVoiceChannel: vi.fn() }))
vi.mock('../../lib/audio/word-segment', () => ({ refinedWordSegmentOf: vi.fn(() => null) }))
vi.mock('../../lib/route', () => ({
  ROUTES: {
    personalBest: { url: '/pages/personal-best/index' },
    leaderboardNewest: { url: '/pages/leaderboard/newest' },
    profileHome: { url: '/pages/profile/index' },
  },
  backToHome: vi.fn(),
  go: vi.fn(),
}))
vi.mock('../../lib/store', () => ({
  hasJoined: mocks.hasJoined,
  participationOf: mocks.participationOf,
}))
vi.mock('../../lib/word-score-detail', () => ({ wordScoreDetailsOf: vi.fn(() => []) }))
vi.mock('../../lib/recording-access', () => ({
  recordingAccessOf: vi.fn(),
  showRecordingBlockedToast: vi.fn(),
}))
vi.mock('../../lib/listen-auth', () => ({ ensureCanListen: vi.fn(async () => true) }))

type PageCfg = {
  data: Record<string, any>
  [key: string]: any
}
let cfg: PageCfg | null = null
const showToast = vi.fn()

function mountPage(): Record<string, any> {
  const def = cfg as PageCfg
  const inst: Record<string, any> = {
    data: JSON.parse(JSON.stringify(def.data ?? {})),
  }
  for (const [key, value] of Object.entries(def)) {
    if (key === 'data') continue
    if (typeof value === 'function') inst[key] = value.bind(inst)
    else inst[key] = value
  }
  inst.setData = vi.fn((patch: Record<string, unknown>, cb?: () => void) => {
    Object.assign(inst.data, patch)
    cb?.()
  })
  return inst
}

function row(over: Record<string, unknown> = {}) {
  return {
    rank: 1,
    participationId: 'p1',
    userId: 7,
    nickname: '飞',
    avatarUrl: null,
    attempts: 2,
    bestScore: 98.5,
    lastAt: new Date().toISOString(),
    reachedAt: new Date().toISOString(),
    scoreParts: null,
    wordScores: null,
    bestSubmissionId: 's1',
    bestDurationMs: 23000,
    likeCount: 5,
    showRecording: true,
    ...over,
  }
}

beforeEach(() => {
  cfg = null
  vi.clearAllMocks()
  mocks.fetchArticleParticipations.mockImplementation(async (_id: string, opts?: { sort?: string }) => {
    if (opts?.sort === 'time') return { items: [], total: 0 }
    return { items: [row()], total: 1 }
  })
  mocks.fetchArticleContent.mockResolvedValue({ text: 'Hello world', words: [] })
  mocks.fetchMyParticipationLikes.mockResolvedValue({ ids: [] })
  mocks.attachAvatarSrc.mockImplementation(async (items: any[]) => items.map((it) => ({ ...it, avatarSrc: '' })))
  mocks.loadParticipation.mockResolvedValue(undefined)
  vi.stubGlobal('Page', (c: PageCfg) => {
    cfg = c
  })
  vi.stubGlobal('wx', { showToast })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('单句排行榜首屏布局手握手', () => {
  it('⭐ 数据到达后仍等卡片 layoutready；旧令牌忽略，本轮令牌到达才一次性结束 loading 并整屏显示', async () => {
    await import('./leaderboard')
    const inst = mountPage()
    inst.articleId = 'a1'

    await inst.load()
    expect(inst.data.error).toBe('')
    expect(inst.data.rows).toHaveLength(1)
    expect(inst.data.loading).toBe(true)
    expect(inst.data.layoutReady).toBe(false)
    expect(inst.data.layoutKey).toBeGreaterThan(0)
    expect(inst.data.revealIndex).toBe(-1)
    expect(inst.awaitingLayout).toBe(true)

    /** 上一轮迟到回包不能把尚未算好的内容放出来 */
    inst.onCardLayoutReady({ detail: { layoutKey: inst.data.layoutKey - 1 } })
    expect(inst.data.loading).toBe(true)
    expect(inst.data.layoutReady).toBe(false)

    const before = inst.setData.mock.calls.length
    inst.onCardLayoutReady({ detail: { layoutKey: inst.data.layoutKey } })
    expect(inst.data.loading).toBe(false)
    expect(inst.data.layoutReady).toBe(true)
    expect(inst.awaitingLayout).toBe(false)
    expect(inst.data.revealIndex).toBe(0)
    const reveal = inst.setData.mock.calls.slice(before).find((args: any[]) => args[0].loading === false)
    expect(reveal?.[0]).toEqual({ loading: false, layoutReady: true })

    inst.onUnload()
  })

  it('⭐ 滑屏动画结束前不打开新卡收词块底色，animationfinish 后才切到新卡', async () => {
    mocks.fetchArticleParticipations.mockImplementation(async (_id: string, opts?: { sort?: string }) => {
      if (opts?.sort === 'time') return { items: [], total: 0 }
      return { items: [row(), row({ participationId: 'p2', rank: 2 })], total: 2 }
    })
    await import('./leaderboard')
    const inst = mountPage()
    inst.articleId = 'a1'

    await inst.load()
    inst.onCardLayoutReady({ detail: { layoutKey: inst.data.layoutKey } })
    expect(inst.data.revealIndex).toBe(0)

    inst.onSwiperTransition({ detail: { current: 1 } })
    expect(inst.data.current).toBe(1)
    expect(inst.data.revealIndex).toBe(0)

    inst.onSwiperAnimFinish({ detail: { current: 1 } })
    expect(inst.data.revealIndex).toBe(1)
    inst.onUnload()
  })

  it('空榜无需等卡片测量，数据回来后直接显示空态', async () => {
    mocks.fetchArticleParticipations.mockImplementation(async (_id: string, opts?: { sort?: string }) => {
      if (opts?.sort === 'time') return { items: [], total: 0 }
      return { items: [], total: 0 }
    })
    await import('./leaderboard')
    const inst = mountPage()
    inst.articleId = 'a1'

    await inst.load()
    expect(inst.data.rows).toEqual([])
    expect(inst.data.loading).toBe(false)
    expect(inst.data.layoutReady).toBe(true)
    expect(inst.awaitingLayout).toBe(false)
    expect(inst.layoutTimer).toBeNull()
    inst.onUnload()
  })
})
