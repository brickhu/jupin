# `<player>` v2 —— 受控功能组件（设计稿）

> 状态：**已实施**（2026-12-06 定稿方向；同日落地 —— 实施注记见 §10）。本文档替代 v1 的接口部分。
> 目标一句话：**把「数据加载」与「交互逻辑」彻底拆开** —— 组件只做交互与渲染，
> 数据由外部注入，事件只上报"发生了什么"。

---

## 1. 为什么要有 v2

v1（当前代码）里组件既渲染又**自己加载数据**（playlist / 单句 5 份 / 音频 / 参与 / 统计），
结果是"功能组件"和"数据控制器"揉在一起：
· 想换数据源（预取、离线、mock）就得改组件；
· 想复用到别的页面（如竞技场）就得连播放列表一起搬；
· 组件的属性只有 2 个，但内部藏着 87 个 data 字段。

v2 之后：

```
外部（页面 / 控制器）            组件 <player>
─────────────────────           ─────────────────
拉 playlist、拉单句 5 份数据  →  playItemInfo（属性）
决定当前状态                  →  state（属性）
调 play()/pause()/stop()     ←  方法
接收事件（翻屏/音频/状态）     ←  onTouchMove / onSweeped / onAudio* / onStateChange
```

组件**不认识**任何接口、缓存、store、登录态。

---

## 2. 属性（全部由外部注入）

| 属性 | 类型 | 说明 |
|---|---|---|
| `playItemInfo` | `PlayItemInfo` | **当前这一句的完整信息**（见 §2.1） |
| `state` | `'loading' \| 'browsing' \| 'recording' \| 'recorded' \| 'checking' \| 'personalBest'` | 外部决定组件处于哪一态 |

⚠️ **只有这两个属性**。
· 上/下句不通过属性传 —— 手势结束时由 `onSweeped` 的载荷返回 { prev, next }，
  外部据此 `setData(playItemInfo)`（用户 2026-12-06 定）；
· **逐词高亮（`activeWord`）不是属性**：它完全由**组件内部的播放进度**决定
  （`positionMs` + 时间戳），外部无从、也不该驱动它。

### 2.1 `PlayItemInfo`

```ts
interface PlayItemInfo {
  articleId: string
  text: string
  words: string[]                       // 已切好、逐词对齐
  translation: string
  /** 主题（由内容 id 推导，外部算好传进来） */
  theme: { bg: string; fg: string }
  /** 音频：本地可播地址（外部已下载好）+ 时长 */
  audio: { src: string; durationMs: number; kind: 'us' | 'uk' } | null
  /** 逐词时间戳 + 响度包络（外部已取好；null = 没有，组件按等分估算） */
  timing: { starts: number[]; frameMs: number; levels: number[] } | null
  /** 我的参与状态（null = 明确没参与；外部负责"未知"时不要传本属性） */
  mine: {
    joined: boolean
    bestScore: number | null
    rank: number | null
    pending: { score: number } | null
  }
  /** 统计（null = 还不知道） */
  stats: { participants: number | null; favorites: number | null }
  /** 头像（最多 4 个，按 participants 预留槽位由组件自己做） */
  avatars: string[]
  fav: boolean
}
```

---

## 3. 方法（外部调用）

| 方法 | 参数 | 说明 |
|---|---|---|
| `play(fromMs?)` | 时间戳（毫秒，缺省 0） | 从指定位置开始播；**组件不加载音频**，`src` 已在 `playItemInfo.audio` 里 |
| `pause()` | — | 暂停（保留位置） |
| `stop()` | — | 停止（位置清零） |
| `setRecord(recording: boolean)` | — | 可选：外部想强制开始/结束录音时用 |

---

## 4. 事件（组件只上报"发生了什么"）

| 事件 | 载荷 | 外部据此做什么 |
|---|---|---|
| `onTouchMove` | `{ offset, articleId, direction }` | 手势跟手（做位移动画 / 顶栏淡出） |
| `onSweeped` | `{ direction: 'up' \| 'down', articleId, nextIndex }` | **触发换句**：更新 playlist、拉新句子信息 |
| `onAudioPlaying` | `{ articleId, positionMs, wordIndex }` | 文案高亮/光效/埋点（对外只读） |
| `onAudioPause` | `{ articleId, positionMs }` | 记录"停在哪" |
| `onAudioStop` | `{ articleId }` | 清理播放态 |
| `onLoading` | `{ articleId }` | 外部开始拉这一句的数据 |
| `onStateChange` | 见 §4.2（统一入口，`kind` 区分） | **核心**：状态变化与交互意图都走这一条 |
| `onThemeChange` | `{ bg, fg, title }` | 外部更新导航条主题 |
| `onWordTap` | `{ articleId, word, index }` | 外部打开词卡 |

### 4.1 `onSweeped` 的载荷

```ts
onSweeped({ direction: 'up' | 'down', articleId, prev: string | null, next: string | null })
```
· `articleId` = **刚才那一句**（离开的）；
· `prev` / `next` = 组件当前手里的相邻句 id（可能为 null）——
  外部据此决定"是复用已有数据，还是去拉新的"；
· 然后外部 `setData({ playItemInfo, state })` 把新的一句喂进来。

### 4.2 `onStateChange`（统一入口，`kind` 区分）

```ts
type PlayerEvent =
  // ① 状态（六态）
  | { kind: 'state'; state: PlayerState; articleId: string; payload?: object }
  // ② 交互意图（用户要求统一收在这一条里）
  | { kind: 'favorite'; articleId: string; fav: boolean }
  | { kind: 'retry'; articleId: string; stage: 'audio' | 'record' | 'render' }
  | { kind: 'error'; articleId: string; stage: 'audio' | 'record' | 'render'; message: string }
  | { kind: 'recordCancel'; articleId: string }
```

| kind | 额外载荷 | 外部据此做什么 |
|---|---|---|
| `state: 'loading'` | — | 开始拉这一句的数据 |
| `state: 'browsing'` | — | 可播可滑 |
| `state: 'recording'` | `{ startedAt }` | （一般只是记录） |
| `state: 'recorded'` | `{ tempFilePath, durationMs, levelPeak }` | 显示"提交检测" |
| `state: 'checking'` | `{ tempFilePath, durationMs, wordScores?, startMs?, endMs? }` | **调全局提测** |
| `state: 'personalBest'` | `{ articleId }` | 拉最佳得分详情 |
| `favorite` | `fav` | 调收藏接口；失败可回滚（再 setData `playItemInfo.fav`） |
| `retry` | `stage` | 重新下载音频 / 重新录制 / 重新渲染 |
| `error` | `stage` + `message` | 决定是否自动下一句 |
| `recordCancel` | — | 清掉临时录音 |

---

## 5. 组件内部**保留**什么

| 保留 | 为什么必须在组件里 |
|---|---|
| 滑屏手势与位移动画 | 交互本体 |
| 渲染（句子 / 底部三态 / 录音界面 / pb 界面） | 交互本体 |
| `InnerAudioContext` 播放引擎 | 交互本体（音频输出） |
| 录音采集（`lib/audio/mic-recorder.ts`） | 交互本体 |
| 由播放进度推算逐词下标（`activeWord` 不传时） | 渲染需要 |
| 状态机**镜像**（props.state 变化时做对应入场/出场动画） | 交互表现 |
| 主题过渡动画（loading → theme） | 交互表现 |

## 6. 组件**不再**做什么（全部搬到外部）

- ❌ 拉 playlist、拉单句详情、下载音频、取时间戳
- ❌ 拉参与状态 / 统计 / 头像 / 收藏写入
- ❌ 提交检测、确认战绩、能量/连胜
- ❌ 任何 `wx.navigateTo` / `wx.showToast`
- ❌ 读写 store、登录态判断
- ❌ 预取 / 缓存（缓存属于数据层）

---

## 7. 外部要补的东西（我补的部分）

用户列举里没提、但拆开后必须有：

| 缺的东西 | 归属 | 说明 |
|---|---|---|
| `loadPlayItemInfo(articleId)` | 外部控制器 | 现有 `lib/play-item.ts` 可直接复用 |
| 播放列表分页 / 预取 / 下一批缓存 | 外部控制器 | 现有 `lib/...` 逻辑搬出组件 |
| 提交检测（`submitReading`） | 外部控制器 | `onStateChange('checking')` 里调用 |
| 确认战绩（`confirmSubmission`） | 外部控制器 | 同上 |
| 收藏写入 / 回滚 | 外部控制器 | 组件只报 `onWordTap` 那种意图事件；收藏按钮报 `onFavorite` |
| 音频预取（相邻句） | 外部控制器 | 拉好 src 再通过 `playItemInfo` 注入 |
| 失败重试 / 跳过下一句 | 外部控制器 | `onError` 里决定 |
| 上/下句 id（`neighbors`） | 外部控制器 | 组件据此做手势提示 |

**这些不新增事件**（用户 2026-12-06 定）：收藏 / 录音取消 / 重试 / 错误
全部并入 `onStateChange`，用 `kind` 区分（见 §4.2）——
每多一个事件就多一条跨组件通道，而它们的性质都是"组件发生了某事，请外部处理"。

---

## 8. 数据流（一次下滑）

```
手指下滑
  → 组件: onTouchMove { offset, articleId }
  → 外部: 若 offset 过阈值，开始拉下一句（loadPlayItemInfo）
组件切到下一句（props.playItemInfo 更新）
  → 组件: onLoading { articleId }      （外部开始拉数据时就有）
数据齐 ⇒ 外部: state='browsing' + playItemInfo=新句
  → 组件: onThemeChange { bg, fg } → 外部设导航条
  → 外部调 play(0)
  → 组件: onAudioPlaying { positionMs, wordIndex } 循环上报
```

录音：

```
外部 state='recording'  → 组件开始录音
组件: onStateChange { state:'recorded', tempFilePath, durationMs }
外部 state='checking'   → 外部调全局提测
外部 state='personalBest' + playItemInfo.mine.bestScore
```

---

## 9. 迁移步骤（每步可验证）

| 步 | 内容 | 风险 |
|---|---|---|
| 1 | 定义 `PlayItemInfo` 类型 + 把组件改成"只读 props 渲染"（数据仍由页面喂） | 中 |
| 2 | 把数据加载（playlist/单句/音频/参与/统计）搬到页面侧控制器 `pages/index/controller.ts` | 中高 |
| 3 | 录音/提测/确认流程搬到控制器；组件只留采集与上报 | 高 |
| 4 | 删除组件内残留的数据层 import；`pnpm check` + 真机回归 | 中 |

⚠️ 每步都要保持 `dist` 可运行；**不允许**出现"组件和控制器都在加载数据"的中间态超过一步。

---

## 10. 实施注记（2026-12-06 落地时的事实）

### 10.1 落地物

| 角色 | 文件 |
|---|---|
| 受控组件 | `apps/miniprogram/src/components/player/player.ts`（+ `play-item-info.ts` 数据契约） |
| 数据加载 | `apps/miniprogram/src/pages/index/player-controller.ts`（页面持有） |
| 页面 | `apps/miniprogram/src/pages/index/index.ts`（导航条 + 弹窗 + 事件接线） |

### 10.2 事件名按微信规范用小写

`triggerEvent` 的名字是 **`touchmove` / `sweeped` / `audioplaying` / `audiopause` /
`audiostop` / `loading` / `statechange` / `themechange` / `wordtap`**（WXML 里
`bind:sweeped="onSweeped"`）；文档表格里的 `onTouchMove` 等是**页面侧处理器名**。
（微信 WXML 的事件绑定名会被小写化，自定义事件用大写开头在真机上不可靠。）

### 10.3 `PlayItemInfo` 上三个可选块（属性只有 2 个 ⇒ 只能挂在这里）

`pb` / `ending` / `recording` 以及 `title`、`wordIpas` 是 §2.1 之外的可选字段：

- `pb`：出分态（pb）的分数卡 / 逐词染色 / 被采纳录音 —— 数据源是参与记录，属于数据层；
- `ending`：全部读完后的收尾屏（本库 N 句 / 标签名录）—— 播放列表由外部持有；
- `recording`：已录 / 检测中"听我这一遍"的本机录音路径（外部才是它的所有者）；
- `title`：`onThemeChange.title` 的来源（分类名 / 品牌名）；
- `wordIpas`：录音面板的逐词音标。

它们**全部可选**，不传就按"没有这块界面"渲染。

### 10.4 已知妥协（与 v1 的差异）

1. **提交检测的编排搬进了页面控制器**；`participate-flow` 已于 2026-12-12 整体删除
   （旧状态机逻辑已移植，仍有效的 10 条纪律迁到 `player-controller.guards.test.ts`）。
2. `onStateChange` 的 `kind` 在文档的 5 种之外增加了 4 种 UI 意图：
   `category`（收尾屏点标签）/ `pending`（点待确认胶囊）/ `share`（pb 分享占位）/
   `board`（点「N 人朗读」跳榜单）—— 文档的事件清单没有承载这些意图的通道。
3. 检测中的能量提示是固定文案「本次检测消耗20%能量」，不再显示"剩余 N%"（那是刷新 `/me` 的结果）。
4. pb 态「听标准」走「词典音 → 插件」两级（v1 还有"标准音切片"那一级；标准音切片依赖
   `lib/audio/standard`，而组件禁止 import 数据层，页面侧按词切片会多一次对齐计算）。
5. `user-voice` 组件仍是 `<player>` 的子组件（它按 submissionId 取音频的兜底路径还在）；
   实际调用永远带 `src`，不会走取音分支。
