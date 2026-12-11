# `<player>` —— 句子播放器组件

> 状态：**已实施**（B126 第 2 步，2026-12-06）。首页只剩「导航条 + player + 弹窗」三块，
> 句子面板的 loading、主题过渡、录音四态、pb 与驱动它们的全部逻辑都在组件里。
> 本文只描述**现在是什么**；改接口先改这里，再改代码。

---

## 1. 首页结构

```
pages/index/
  ├─ <nav-bar>      顶部导航（头像 / 能量环 / 连胜 / 标题 / 下拉）
  ├─ <player>       句子滑屏 + 底部操作区 + 录音四态 + pb（**本组件**）
  └─ 弹窗们        词卡（点词）/ 分类（点标题）
```

页面**不持有** `slides / cur / activeWord / phase / dock*` 这些字段 —— 都是组件自身的 data。
页面只做三件事：① 导航条；② 弹窗；③ 把组件抛上来的事件翻译成页面级反应。

---

## 2. 状态机（只在组件内部推进）

```ts
type PlayerPhase =
  | 'loading'    // 首批还没就绪（队列 / 第一句的 5 份数据）
  | 'browsing'   // 可读 / 可听 / 可滑（默认态）
  | 'recording'  // 正在录音
  | 'recorded'   // 已录，待提交
  | 'checking'   // 已提交，检测中 / 待确认
  | 'personbest' // 成绩页（pb）
```

⚠️ `loading` 不拆 list/item：两段等待画在同一块句子面板上。
⚠️ 内部状态字段仍是 5 个（idle / recording / recorded / checking / pb），
`phasechange` 出口处映射成上面这套对外名字（`idle` → `loading` / `browsing`，`pb` → `personbest`）。
⚠️ **换屏的转圈不报 `loading`**：那是每一屏自己的视觉态；报出去会把导航条摘掉。

状态迁移（简化）：

```
loading ──就绪──▶ browsing
browsing ──按录音──▶ recording ──停止──▶ recorded ──提交──▶ checking
checking ──确认──▶ personbest ──返回──▶ browsing
checking ──放弃──▶ browsing
任意态 ──致命错误──▶ 组件内的空/错态（带重试）
```

---

## 3. 对外接口

### 3.1 属性（properties，只有 4 个）

| 属性 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `locked-id` | `String` | `''` | 从列表点进来锁定的句子 id；非空时队列围绕它生成 |
| `category` | `String` | `''` | 分类过滤（空 = 全部）；页面是"用户选了哪个分类"的来源 |
| `nav-top` | `Number` | `0` | 顶部安全区高度（px） |
| `active` | `Boolean` | `true` | 页面是否前台（暂停 / 预取下一批 / 回前台恢复界面） |

> 没有主题属性：主题通过 `themechange` 事件驱动页面（导航条文字色 / 标题）。

### 3.2 事件（events）

| 事件 | 载荷 | 谁关心 |
|---|---|---|
| `ready` | `{ total, hasMore }` | 页面收起页面级 loading |
| `themechange` | `{ bg, fg, title }` **+ `chrome`, `chromeAnim`** | 页面：顶栏文字色、导航标题、分类高亮、顶栏淡出 |
| `phasechange` | `{ phase }` | 页面：聚焦态（录音 / 已录 / 检测 / pb）隐藏导航条 |
| `wordtap` | `{ articleId, word, index }` | 页面：开词卡浮层（浏览态才抛；pb 态的词结果抽屉在组件内） |
| `participants` | `{ articleId }` | 页面：跳榜单页 |
| `favchange` | `{ articleId, fav }` | 页面：对外通知（收藏请求本身在组件里） |
| `energy` | `{ to }` | 页面：能量环动画 |
| `streak` | `{ days, doneToday }` | 页面：连胜火焰灰/彩 + toast |
| `toast` | `{ text }` | 页面统一吐司（组件内部**不**直接 `wx.showToast`） |
| `needlogin` | `{}` | 页面：送去加入页（当前无触发点 —— 未加入的拦截在 `player-controller` 的 `ensureAuthed()` 里） |

⚠️ `themechange` 多带的 `chrome / chromeAnim` 是**刻意的最小越界**：
页面保留 `<nav-bar>`，而"滑动时整段淡出"的手势在组件里 —— 页面没有别的通道拿到透明度。

### 3.3 方法（父级 `selectComponent('#player')` 调用）

| 方法 | 用途 |
|---|---|
| `backToLatest()` | 双击顶栏回到最近一批的起点 |
| `takeShareInfo()` | 分享当前这一句（含停声音），返回 `{ title, path }` |
| `playWordAudio(wi, word)` | 词卡喇叭：词典音 / 标准音切片 / 插件兜底 |

> 前后台用属性 `active`，不用 `play()/pause()/stop()`；换分类用属性 `category`。

---

## 4. 组件内部保留什么

- 滑屏、loading 屏、内容淡入、**主题过渡**（一条链路，必须待在一起）；
- `loadPlayItemInfo`（5 份数据 + 分层缓存）、相邻预取、下一批缓存；
- 录音 → 待提交 → 检测 → 确认的流程宿主（编排在 `pages/index/player-controller.ts`）；
- 底部三态（CTA / 待确认 / 战绩胶囊）+ 骨架 + 头像堆栈 + 分数滚动 + 渐变光；
- 错误 / 空态（句库加载失败、句库为空、原声加载失败）；首屏 loading 与词库标签。

## 5. 页面保留什么

- `<nav-bar>` 与词卡 / 分类两个弹窗；
- 监听事件做“页面级反应”（标题色 / 能量 / 连胜 / toast / 榜单跳转）；
- 页面级 loading 只作**兜底**（组件 1.2s 内没报 `ready` 才画，正常看不到 ——
  否则首帧会先闪一块白底，而用户该看到的是组件自己那块带主题色的 loading 屏）。

---

## 6. 迁移批次

| 步 | 内容 | 状态 |
|---|---|---|
| 1 | 建 `components/player/`，把 swiper + slides + loading/theme 搬进去；页面只留事件接线 | ✅ |
| 2 | 播放逻辑全部搬进去（录音四态 / 底部三态 / `loadPlayItemInfo` / 预取 / 缓存 / dock），删掉页面遗留字段 | ✅ |

⚠️ 每一步都必须保持 `dist` 可运行；**不允许**两份真相（页面字段与组件字段并存）。
