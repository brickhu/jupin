/**
 * ⭐⭐ **"有浮层盖着"的全局登记处**（用户 2026-12-05 定）。
 *
 * ## 为什么要有这一层
 *
 * 规则很简单：**任何浮层盖上来，原声都该暂停**。
 * 但浮层有两种来源：
 *   · **页面自己的**（词卡 / 分类）—— 页面知道，直接调 `overlayShown()`；
 *   · **组件内部的**（导航栏用户面板 / check-sheet / bottom-sheet）—— 页面**看不见**，
 *     于是以前每个新浮层都要记得"在宿主里补一行"，漏一个就是"点开面板声音还在放"。
 *
 * ⇒ 组件在自己的 `show` 观察者里调这里，页面只写自己的那几个。
 *
 * ⚠️⚠️ **关掉浮层不自动恢复原声**（用户 2026-12-05 定）：
 *    继续播放只有一个入口 —— 用户点句子空白处（`lib/player` 的 `resumeByUser`）。
 *    所以这里只负责"盖上来 ⇒ 暂停"，`overlayHidden()` 只做计数配对、不碰播放。
 *
 * ⚠️ 计数仍要成对：显示时 `overlayShown()`，隐藏时 `overlayHidden()`。
 *    只在"真的翻转"时调（观察者初次挂载也会触发一次 false，那一次不该扣计数）——
 *    所以这里是"计数"而不是"布尔"，多扣一次说明某个组件漏登记/重复登记。
 */
import { pause } from './player'

/** 已经登记为"盖着"的浮层数（与播放器分开维护，防止重复扣） */
let shown = 0

export function overlayShown(): void {
  shown++
  pause()
}

export function overlayHidden(): void {
  if (shown <= 0) return
  shown--
}

/** 当前有几层浮层（调试/测试用） */
export function overlayCount(): number {
  return shown
}
