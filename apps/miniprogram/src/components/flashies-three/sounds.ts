/**
 * ⭐ flashies-three 的场景音效：**音效属于 scene 的入场动画时钟**，不由 view 额外传 sound。
 *
 * 与 XR flashies 同一张表、同一口径（见 components/flashies/flashies.ts 的 SCENE_ENTER_SOUNDS）：
 *   · cookie：入场 220ms 落地闷响 /assets/cookie-land.wav
 *   · trophy：入场 0ms 出场声 /assets/trophy.wav
 *   · flame：入场 0ms 火柴声 /assets/match.wav
 *
 * 时钟起点 = 该 scene 开始入场的那一刻：
 *   · show(view)：舞台挂载完成、enter 运镜开始（stage.show 的 start 时间）；
 *   · translate(view)：transit 运镜开始（stage.translate 的 start 时间）。
 * 每个 cue 在一个 scene 入场周期内只响一次；离开 / 重新 show / dispose 都重置。
 *
 * 本模块纯逻辑（不直接 import wx / 音频单例）：`begin` 与 `tick` 用调用方传入的毫秒时钟，
 * 播放函数由 index.ts 注入（那里用 lib/audio/play 的全局单例 playSound），方便单测。
 */

export interface SceneSoundCue {
  /** 从 scene 开始入场起算的毫秒数 */
  at: number
  /** 小程序包内音频路径（/assets/...） */
  src: string
}

export const SCENE_ENTER_SOUNDS: Record<string, readonly SceneSoundCue[]> = {
  cookie: [{ at: 220, src: '/assets/cookie-land.wav' }],
  trophy: [{ at: 0, src: '/assets/trophy.wav' }],
  flame: [{ at: 0, src: '/assets/match.wav' }],
}

/** 取某 scene 的入场音效 cue（未知 scene 回落 cookie，与 XR 口径一致）；返回副本，调用方乱改不影响表 */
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
  /** 离场 / 销毁：停掉未触发的 cue */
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
    reset() {
      active = false
      scene = ''
      start = 0
      cues = []
      fired = []
    },
    debug() {
      return { active, scene, start, fired: fired.slice() }
    },
  }
}
