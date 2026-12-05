/**
 * ⭐⭐ **"有浮层盖着"的全局登记处**（用户 2026-12-05 定）。
 *
 * ## 为什么要有这一层
 *
 * 规则很简单：**任何浮层盖上来，原声都该暂停；关掉后从原处继续**。
 * 但浮层有两种来源：
 *   · **页面自己的**（词卡 / 分类 / 战绩面板）—— 页面知道，直接调 `suspendSentence`；
 *   · **组件内部的**（导航栏用户面板 / check-sheet / bottom-sheet）—— 页面**看不见**，
 *     于是以前每个新浮层都要记得"在宿主里补一行"，漏一个就是"点开面板声音还在放"。
 *
 * ⇒ 组件在自己的 `show` 观察者里调这里，页面只写自己的那几个。
 *   计数是**全局共享**的（可嵌套）：只有最后一个浮层关掉才恢复。
 *
 * ⚠️ 必须成对：显示时 `overlayShown()`，隐藏时 `overlayHidden()`。
 *    只在"真的翻转"时调（观察者初次挂载也会触发一次 false，那一次不该扣计数）——
 *    所以这里是"计数"而不是"布尔"，多扣一次就会错误地提前恢复。
 */
import { enterOverlay, leaveOverlay } from './player'

/** 已经登记为"盖着"的浮层数（与 player 内部计数分开维护，防止重复扣） */
let shown = 0

export function overlayShown(): void {
  shown++
  enterOverlay()
}

export function overlayHidden(): void {
  if (shown <= 0) return
  shown--
  leaveOverlay()
}

/** 当前有几层浮层（调试/测试用） */
export function overlayCount(): number {
  return shown
}
