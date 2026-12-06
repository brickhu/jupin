# `<player>` —— 句子播放器组件（设计稿）

> 状态：**已与产品确认契约**（2026-12-06），待实施。
> 目的只有一条：**把「页面级加载」和「组件内部加载」切开**，让首页只剩
> 「导航条 + player + 弹窗」三块，句子面板的 loading 只属于 player。

---

## 1. 首页最终结构

```
pages/index/
  ├─ <nav-bar>      顶部导航（头像 / 能量环 / 连胜 / 标题 / 下拉）
  ├─ <player>       句子滑屏 + 底部操作区 + 录音四态 + pb（**本组件**）
  └─ 弹窗们         <user-sheet> <category-sheet> <bottom-sheet> …
```

页面**不再持有** `slides / active / activeWord / phase / dock*` 这些字段。

---

## 2. 状态机（6 态，只在组件内部推进）

```ts
type PlayerPhase =
  | 'loading'    // 队列或这一句的 5 份数据还没齐（playlist 与 loadPlayItemInfo 共用这一屏）
  | 'browsing'   // 可读 / 可听 / 可滑（默认态）
  | 'recording'  // 正在录音
  | 'recorded'   // 已录，待提交
  | 'checking'   // 已提交，检测中 / 待确认
  | 'personbest' // 成绩页（pb）
```

⚠️ `loading` **不拆**成 list/item：用户明确要求两段等待都画在同一块句子面板上。
⚠️ `personbest` 是 player 的态（与录音流程共享同一份参与记录）。

状态迁移图（简化）：

```
loading ──就绪──▶ browsing
browsing ──按录音──▶ recording ──停止──▶ recorded ──提交──▶ checking
checking ──确认──▶ personbest ──返回──▶ browsing
checking ──放弃──▶ browsing
任意态 ──致命错误──▶ loading（带错误文案）
```

---

## 3. 对外接口

### 3.1 属性（properties）

| 属性 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `locked-id` | `String` | `''` | 从列表点进来锁定的句子 id；非空时队列围绕它生成 |
| `category` | `String` | `''` | 分类过滤（空 = 全部） |
| `nav-top` | `Number` | `0` | 顶部安全区高度（px） |
| `nav-h` | `Number` | `44` | 胶囊高度（px） |

> **没有 `active` 属性**：前后台由页面调 `play()` / `pause()` / `stop()`。
> **没有主题属性**：主题通过 `themechange` 事件驱动页面（导航条文字色等）。

### 3.2 事件（events）

| 事件 | 载荷 | 谁关心 |
|---|---|---|
| `ready` | `{ total, hasMore }` | 页面收起页面级 loading |
| `themechange` | `{ bg, fg, title }` | 页面：顶栏文字色、导航条标题 |
| `phasechange` | `{ phase }` | 页面：聚焦态隐藏导航等 |
| `wordtap` | `{ articleId, word, index }` | 页面：开词卡浮层（浮层归页面） |
| `participants` | `{ articleId }` | 页面：开参与者/榜单浮层 |
| `favchange` | `{ articleId, fav }` | 页面：收藏浮层/埋点 |
| `energy` | `{ to }` | 页面：能量环动画 |
| `streak` | `{ days, doneToday }` | 页面：连胜火焰灰/彩 + toast |
| `toast` | `{ text }` | 页面统一吐司（组件内部**不**直接 `wx.showToast`） |
| `needlogin` | `{}` | 页面：送去加入页 |

### 3.3 方法（父级 `selectComponent('#player')` 调用）

| 方法 | 用途 |
|---|---|
| `play()` / `pause()` / `stop()` | 播放控制（前后台、浮层打开、跳页） |
| `reload({ lockedId?, category? })` | 换队列（换分类 / 重试 / 锁定打开） |
| `jumpTo(index)` / `backToLatest()` | 定位 |
| `refreshDock()` | 参与状态失效后强制重拉 |
| `setChromeOpacity(v)` | **不需要**：透明度由页面自己的手势逻辑控制，player 只负责内容 |

---

## 4. 组件内部保留什么

- 滑屏（`swiper`）、loading 屏、内容淡入、**主题过渡**（这三件事是一条链路，必须待在一起）；
- `loadPlayItemInfo`（5 份数据 + 分层缓存）、相邻预取、下一批缓存；
- 录音 → 待提交 → 检测 → pb 的流程宿主（`participate-flow` 组件由它托管）；
- 底部三态（CTA / 待确认 / 战绩胶囊）+ 骨架 + 头像堆栈。

## 5. 页面保留什么

- `<nav-bar>` 与全部弹窗；
- 监听事件做“页面级反应”（标题色 / 能量 / 连胜 / toast）；
- **页面级 loading**：只在 `player` 还没 `ready` 且自身无可展示内容时出现（正常情况下看不到）。

---

## 6. 迁移步骤（每步可单独验证，互不阻塞）

| 步 | 内容 | 验证 |
|---|---|---|
| 1 | 建 `components/player/`，把 swiper + slides + loading/theme 搬进去；页面只留事件接线 | 首屏/滑屏/loading 过渡与现在一致 |
| 2 | 录音四态 + 底部三态搬进去（`participate-flow` 改由它托管） | 录音→提交→pb→返回 全链路 |
| 3 | `loadPlayItemInfo` / 预取 / 下一批缓存搬进去 | 缓存命中时零请求；滑屏不白 |
| 4 | 页面只留 nav + 弹窗 + 事件，删掉遗留字段 | `pnpm check` + 真机回归 |

⚠️ 每一步都必须保持 `dist` 可运行；**不允许**中途留下两份真相（页面字段与组件字段并存超过一步）。
