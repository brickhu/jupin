/**
 * ⭐ flashies-three 的场景音效：**音效属于 scene 的入场动画时钟**，不由 view 额外传 sound。
 *
 * 固定配套表（唯一来源；scene 决定音效，view 不传 sound）：
 *   · cookie：入场 220ms 落地闷响 /subpackages/flashies/assets/cookie-land.mp3
 *   · trophy：入场 0ms 出场声 /subpackages/flashies/assets/trophy.mp3
 *   · flame：入场 0ms 火柴声 /subpackages/flashies/assets/match.mp3
 *   · infinity：入场 110ms 液体流过玻璃管道声 /subpackages/flashies/assets/liquid-glass-flow.mp3
 *   · points：无专属入场音效（空表，不能回落成 cookie 的落地闷响）
 *
 * 时钟起点 = 该 scene 开始入场的那一刻：
 *   · show(view)：舞台挂载完成、enter 运镜开始（stage.show 的 start 时间）；
 *   · translate(view)：transit 运镜开始（stage.translate 的 start 时间）。
 * 每个 cue 在一个 scene 入场周期内只响一次；离开 / 重新 show / dispose 都重置。
 * 离场：不论哪个 scene，都统一播一次 /subpackages/flashies/assets/collapse.mp3（柔和下行收拢音，像小物件被收起来）。
 *
 * 本模块纯逻辑（不直接 import wx / 音频单例）：`begin` 与 `tick` 用调用方传入的毫秒时钟，
 * 播放函数由 index.ts 注入（那里用 lib/audio/play 的全局单例 playSound），方便单测。
 */

export interface SceneSoundCue {
  /** 从 scene 开始入场起算的毫秒数 */
  at: number
  /** 小程序包内音频路径（flashies 自己的分包资源 /subpackages/flashies/assets/...） */
  src: string
}

export const SCENE_ENTER_SOUNDS: Record<string, readonly SceneSoundCue[]> = {
  cookie: [{ at: 220, src: '/subpackages/flashies/assets/cookie-land.mp3' }],
  trophy: [{ at: 0, src: '/subpackages/flashies/assets/trophy.mp3' }],
  flame: [{ at: 0, src: '/subpackages/flashies/assets/match.mp3' }],
  infinity: [{ at: 110, src: '/subpackages/flashies/assets/liquid-glass-flow.mp3' }],
  points: [],
}

/** 统一离场（收起）音效：scene 无关，只在真正进入 leave 时响一次 */
export const HIDE_SOUND_SRC = '/subpackages/flashies/assets/collapse.mp3'

/** 取某 scene 的入场音效 cue（未知 scene 回落 cookie）；返回副本，调用方乱改不影响表 */
export function sceneEnterSounds(scene: string): SceneSoundCue[] {
  const cues = SCENE_ENTER_SOUNDS[scene] || SCENE_ENTER_SOUNDS.cookie || []
  return cues.map((c) => ({ at: c.at, src: c.src }))
}

export interface SceneSoundState {
  active: boolean
  scene: string
  start: number
  fired: boolean[]
}

export interface SceneSoundTimeline {
  /** 某个 scene 开始入场：重置时钟 + 立即触发 at<=0 的 cue */
  begin(scene: string, nowMs: number): void
  /** 每帧调用：按入场时钟触发尚未响的 cue（每 cue 仅一次） */
  tick(nowMs: number): void
  /** 开始离场：停掉入场 cue 并统一播一次「收起」音（同一轮只响一次） */
  leave(): void
  /** 离场 / 销毁：停掉未触发的 cue、清空状态 */
  reset(): void
  /** 只读状态（单测 / 自动化核对用） */
  debug(): SceneSoundState
}

/**
 * @param play 播放函数；index.ts 注入 playSound，单测注入记录器
 */
export function createSceneSoundTimeline(play: (src: string) => void): SceneSoundTimeline {
  let active = false
  let scene = ''
  let start = 0
  let cues: SceneSoundCue[] = []
  let fired: boolean[] = []
  let leaveFired = false

  const safePlay = (src: string) => {
    try {
      play(src)
    } catch (e) {
      /* 音效失败不影响画面与流程 */
    }
  }

  return {
    begin(nextScene: string, nowMs: number) {
      scene = nextScene
      cues = sceneEnterSounds(nextScene)
      fired = cues.map(() => false)
      start = Number.isFinite(nowMs) ? nowMs : 0
      active = true
      leaveFired = false
      for (let i = 0; i < cues.length; i++) {
        const cue = cues[i]
        if (cue && cue.at <= 0) {
          fired[i] = true
          safePlay(cue.src)
        }
      }
    },
    tick(nowMs: number) {
      if (!active) return
      const elapsed = nowMs - start
      for (let i = 0; i < cues.length; i++) {
        const cue = cues[i]
        if (!cue || fired[i]) continue
        if (elapsed >= cue.at) {
          fired[i] = true
          safePlay(cue.src)
        }
      }
    },
    leave() {
      // 离场后入场 cue 没响的都不再响；统一收起音一轮只响一次（hide 可能被重复调用）
      if (leaveFired) return
      leaveFired = true
      active = false
      safePlay(HIDE_SOUND_SRC)
    },
    reset() {
      active = false
      scene = ''
      start = 0
      cues = []
      fired = []
      leaveFired = false
    },
    debug() {
      return { active, scene, start, fired: fired.slice() }
    },
  }
}
