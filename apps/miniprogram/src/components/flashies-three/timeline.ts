/** flashies-three 的时间/机位规则：直接照当前 XR flashies 的结果固化，切引擎不改动画。 */
export const F3_ENTER_MS = 380
export const F3_UI_FADE_MS = 180
export const F3_TRANSIT_MS = 360
export const F3_LEAVE_MS = 420
export const F3_BASE_FOV = 45
export const F3_HUD_DIST = 2.4

export const F3_ICON_Y = 0.745
export const F3_ICON_CENTERS: ReadonlyArray<readonly [number, number, number]> = [
  [0, F3_ICON_Y, 0],
  [0.9, 0.95, -5.5],
  [1.8, 0.65, -11],
]
export const F3_HOME_SIDE_X = 2.3
export const F3_HOME_FRONT_Z = 3.4
export const F3_HOME_CAMERA_LIFT = 0.55
/** 当前 XR 实拍校正后的画框中心偏移 */
export const F3_VISUAL_X = [0.0338, 0.0338, -0.0452] as const
export const F3_VISUAL_LIFT = [-0.0773, -0.0683, 0.3694] as const
export const F3_MODEL_SCALE = [0.00165, 0.00165, 0.002336] as const
