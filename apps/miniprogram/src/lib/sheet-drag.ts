/**
 * ⭐ 内容区 → bottom-sheet 的整面板拖动桥。
 *
 * 为什么不用 `selectComponent('#id')`：
 *   `bottom-sheet` 是 `virtualHost: true`，按 id 选组件在部分基础库/虚拟节点下拿不到；
 *   词卡在 scrollTop<=0 时下拉就没人接，手势会漏给底下的 player。
 *   ⇒ 改成显式注册：bottom-sheet 挂载时把三个方法登记到一个 key 上，
 *     词卡按 key 直接取用，不依赖组件树选择器。
 *
 * ⚠️ 同一个页面可能有多个 bottom-sheet（用户面板 / 分类 / 词卡），
 *    所以用 key 区分；没给 key 的实例不登记。
 */

export interface SheetDragApi {
  beginDrag(clientY: number): void
  dragMove(clientY: number): void
  dragEnd(): void
}

const registry = new Map<string, SheetDragApi>()

export function registerSheetDrag(key: string, api: SheetDragApi): void {
  if (!key) return
  registry.set(key, api)
}

/** 只删自己登记的那一份（避免后挂载的实例被先卸载的删掉） */
export function unregisterSheetDrag(key: string, api: SheetDragApi): void {
  if (!key) return
  if (registry.get(key) === api) registry.delete(key)
}

export function sheetDragOf(key: string): SheetDragApi | null {
  return registry.get(key) ?? null
}
