# 小程序样式方案选型

> **结论**：选 **UnoCSS + `unocss-preset-weapp`**。已接入 `apps/miniprogram/build.mjs`，
> 产物 `dist/uno.wxss`（构建期生成，运行时零开销）。

---

## 一句话理由

**WXML 不能调用 JS。** 这一条直接判了所有「在 JS 里算类名再塞进模板」的方案（CSS-in-JS 全家）死刑 ——
它们在小程序里都得额外搭一层 `data` 桥接才能用，而模板写法反而退化。

UnoCSS 走的是另一条路：**构建期扫源码 → 生成静态 WXSS**。模板里直接 `class="flex items-center"`。

---

## ⭐⭐ 用法定调：原子优先（2026-10-19 用户拍板）

> 用户原话：「我发现这个项目的设计，大部分你都没采用 unocss 的原子 CSS，这个做法很不推荐。」
> ⇒ **新写 / 改动的 UI 一律用原子类**；组件 WXSS 只留「原子类表达不了」的部分。
> ⚠️ **2026-12 收紧**：**新界面一律 WXML + UnoCSS，不新建 WXSS**。
> 顺序固定：先取 theme token；没有对应 token 才写最终值（`mb-[20rpx]`），不为一次性值造变量。
> 存量已基本迁移；改到哪就换哪，不再加语义类。

### 必须

0. **值正好落在 token 刻度上，必须用 token 类**；只有不在刻度上的值才写最终 rpx。
   四个数值维度各有自己的刻度，互不串用：间距（padding / margin / gap）用 `p-4` 等
   spacing 数字；宽高 / `size` / min-max 用 `w-1n`、`h-2.25n` 等 Size token；
   字号用 `text-xs`、`text-md` 等 fontSize token；圆角用 `rounded-sm`、`rounded-md` 等
   borderRadius token；透明度用 `opacity-10..90`。旧数字写法 `w-64`、`text-24rpx`、
   `rounded-1` 即使碰巧同值也不是 token，不要用。
0. **字号用 theme 的 `text-*`**（`xxs / xs / sm / md / lg / xl / display`）；`text-*`
   自带 theme 行高，需要不同行高时再叠行高 token（`leading-tight / normal / loose`）
   或刻度外的最终值。不要用 `text-[24rpx]` / `text-24rpx` / `text-[length:var(--fontSize-*)]`。
0. **间距只在刻度外写最终值**：`p-[20rpx]` 合法（20 不在 8rpx 网格上），`p-[24rpx]`
   必须写 `p-3`。不要写 `p-[calc(var(--spacing-2)_+_var(--spacing-1))]`；只有
   `env(safe-area)`、百分比、运行时变量才用 `calc`。
0. **颜色透明度用 Tailwind 风格**：`text-page-on/65`、`bg-accent/8`、`border-page-on/10`。
   theme 的 hex 在 preflights 里额外导出 `--colors-<path>-rgb`（逗号分隔通道），
   theme 值写成 `rgba(var(--colors-<path>-rgb), <alpha-value>)`，所以原生 `/alpha` 能工作；
   直接 `var(--colors-*)` 仍是完整 hex，给手写 WXSS / color-mix 用。
   ⚠️ slash 类只能写在 WXML 字面量（含 placeholder-class / hover-class）；TS 动态拼的类名
   不会被构建改写（`src/components/class-slash-guard.test.ts` 守着）。
1. **模板里只写原子类 / shortcut**。不再新增 `.xx-card` / `.xx-title` 这类组件语义类：
   一个类只在一个元素上用一次，它就不该存在（直接写成一串工具类）。
   `app.wxss` 只保留全站唯一的 `card` 与 `safe-bottom`；其余一律写在 WXML 工具类里。
2. **组件 WXML 用工具类时，`<组件>.json` 必须有 `"styleIsolation": "apply-shared"`。**
   组件默认样式隔离，`app.wxss` 里的 `uno.wxss` **进不去** —— 缺了它，工具类**静默不生效**
   （不报错、不警告）。反过来：没开 `apply-shared` 的组件，模板里只许写它自己 WXSS 定义的类。
3. **动画集中到 `uno.config.mjs`**：keyframes 进 `preflights`、`animate-*` 进 `rules`，
   组件只用 `animate-*` 类；不再每个组件各写一段 `@keyframes`。
4. **状态用条件类名**：`{{on ? 'opacity-100' : 'opacity-0'}}` + `transition-* duration-* ease-*`；
   `hover-class` 也直接写工具类（`hover-class="opacity-60"`）。
5. **颜色先走 theme token 类**（`text-page-on` / `bg-page-1` / `border-...`）；
   透明度用 `/50` 这类原生修饰符。theme 里没有的颜色/尺寸就直接写最终值（`[20rpx]`、
   具体色值），不要为一次性值造变量；颜色能用 token 时不要写死 hex。

### WXSS 只允许这五类（新增前先对照）

| # | 例外 | 为什么原子类表达不了 |
|---|---|---|
| ① | `ui-button` 的 `--ub-*` / `--btn-*` 变量机 | 变体是「读不到就回退」的变量解析链，且对外要能被祖先上的 `--btn-bg` 覆盖 |
| ② | `color-mix()` + **同属性降级声明**（`arena-card` 的边框 / 难度 chip） | 需要同一个属性连续两条声明（老引擎丢后一条），工具类只能出一条 |
| ③ | `ui-icon` 的 `:host` | 宿主选择器，不是类名 |
| ④ | `constant()` / `env()` 的 safe-area 双声明 | 同样需要同一个属性两条兜底 |
| ⑤ | 原生 `<button>` 等平台默认皮肤重置 | 改的是平台默认样式的选择器 / 伪元素；`after__border-none` 能表达时仍用工具类 |
| ⑥ | slot 有无检测：`:empty` + 相邻兄弟（仅 `app.wxss` 的 `.hsd-*` 三条） | 小程序原生 slot 没有 fallback / 查询 API；用于 titlebar 覆盖 title 与空 footer 不占位 |

⚠️ 例外处必须**用注释写明属于哪一类**；归不进这五类的 WXSS 就是新债。

### 取值换算（差 2rpx 就是视觉 bug）

- 间距 1 单位 = **8rpx**：`p-4` = 32rpx、`gap-2` = 16rpx；刻度 0–20，不是 8 的倍数
  才用任意值（如 `p-[20rpx]`）。
- 宽高 / `min-w` / `max-w` / `min-h` / `max-h` / `size` 走 `Numbers / Size` 刻度：
  `w-0.5n` = 16rpx、`w-1n` = 32rpx、`w-2n` = 64rpx、`h-2.25n` = 72rpx、`max-w-10n` = 320rpx。
  ⚠️ 单位级数字 `w-64` 和间距 token 不是一回事（`w-64` 虽同为 64rpx，但不是 Size token）；
  超出刻度才写 `w-[136rpx]` 之类的最终值。
- 字号：`text-xxs` = 20rpx、`text-xs` = 24rpx、`text-sm` = 28rpx、`text-md` = 32rpx、
  `text-lg` = 36rpx、`text-xl` = 40rpx、`text-display` = 80rpx，各档自带行高。
  行高另有 `leading-tight` = 32rpx、`leading-normal` = 35.2rpx、`leading-loose` = 48rpx；
  其它比例行高（`leading-[1.4]` 等）按最终值写。
- 圆角：`rounded-xs` = 8rpx、`rounded-sm` = 16rpx、`rounded-md` = 24rpx、`rounded-lg` = 32rpx、
  `rounded-xl` = 48rpx、`rounded-2xl` = 64rpx、`rounded-full`；非刻度用 `rounded-[20rpx]`。
- 透明度：`opacity-10..90` 对应 0.1–0.9，写 `opacity-50` 而不是 `opacity-[0.5]` /
  `opacity-55`；内联静态透明度也归到最近整十档（动态值、动画中间帧除外）。
- 边框：`border-2` = 2rpx、`border-[1rpx]`；方向前缀 `border-t/b/l/r-`。

### 存量（本轮不重写）

手写语义类集中在**组件层**（`app.wxss` + 6 个组件 `.wxss`；`ui-button` 那份属例外①，保留），
页面层已无手写 WXSS，样式全部在 WXML 的 UnoCSS 类里。

---

## 核实状态说明

| 结论 | 来源 |
|---|---|
| UnoCSS 支持**原生**小程序（非仅 Taro/uni-app） | ✅ 官方 README 明确列出「原生微信小程序 wxml」并给出 demo 仓库 |
| preset 与 UnoCSS 主版本同步 | ✅ `unocss-preset-weapp@66.0.2` 依赖 `@unocss/core@^66.1.3` |
| 本仓库可生成、产物形态、刻度、转义行为 | ✅ **本仓库实测**（见下方「可复现」） |
| WXSS 不支持 `\:` `\[` 转义选择器 | ⚠️ 来自 preset 作者说明（`transformerClass` 就是为此存在）；**未单独在真机复现** |
| 老 WebView 会丢弃 CSS Color 4 颜色语法 | ⚠️ **推断**（未在真机复现）。因为消除代价极低，直接降级而不做实验 |

---

## 候选对比

| | StyleX | Tailwind + weapp-tailwindcss | **UnoCSS + preset-weapp** |
|---|---|---|---|
| **原生小程序可用性** | ❌ 需自建 data 桥接 | ✅ | ✅ |
| **WXML 写法** | 用不上（类名在 JS 里算） | `class="..."` | `class="..."` |
| **转义类名**（`\:`、`\[`） | 输出 `:not(#\#)` 特异性 hack | 需 weapp-tailwindcss 专门转换 | ✅ 内置 `transformerClass` |
| **变体怎么写** | n/a | 需转换 | `hover__bg-x`（原生可写） |
| **`rpx`** | 手写 | 需配置 | ✅ 默认 |
| **运行时开销** | 0（静态） | 0 | 0 |
| **接入现有 esbuild** | 需 unplugin + `metafile: true` | 需 postcss/vite 插件 | ⭐ **纯 Node API，直接进 build.mjs** |
| **按需生成** | ✅ | ✅ | ✅ |

### 为什么排除 StyleX（实测记录）

在 `.tmp/` 里用 esbuild 单独跑过 `@stylexjs/stylex@0.19.0` + `@stylexjs/unplugin@0.19.0`：

- ✅ 能出 CSS + JS，`rpx` 保留（`padding: 24rpx`），静态样式**零运行时**（`props()` 只返回 `{className}`）
- ⚠️ 产物带 `:not(#\#)` / `:not(#\#):not(#\#)` 特异性 hack —— **能不能被 WXSS 接受未经验证**
- ⚠️ 必须开 `metafile: true`，且 `styleResolution: 'application-order'` 对产物无影响
- ⛔ **致命**：类名必须在 JS 里通过 `stylex.props()` 算出来，而 **WXML 调用不了 JS** ——
  要用就得把每个元素的 className 先在 `data` 里算好再绑，等于给每个视图加一层样板

结论：StyleX 的**卖点**（原子 CSS + 无运行时）UnoCSS 全都有，
而 StyleX 的**核心用法**（在 JS 里组合样式）恰好是小程序用不了的那个。

---

## 接入方式

```
apps/miniprogram/
├── uno.config.mjs        # 配置 + 纯函数：downgradeColorSyntax / assertWxssSafe
│                         #            makeEscapeMap / escapeWxml / collect*Classes
├── uno.config.test.mjs   # 23 个测试
├── build.mjs             # syncStaticAssets()：拷贝 → 生成 WXSS → 改写 WXML 类名 → 复查
└── src/app.wxss          # 只留全局基线 + 顶部 @import "./uno.wxss"
```

**为什么不用 UnoCSS CLI**（`unocss "pages/**/*.wxml" -o unocss.wxss`）：
直接用 Node API `createGenerator` 只有几行，却能省掉一次子进程 + glob + 对 cwd 的隐式依赖，
而且能自然接进 `build.mjs --watch`。

> **⚠️ 别被 preset 的 `platform` 选项误导**：它的类型是 `'taro' | 'uniapp'`、默认 `'uniapp'`，
> 看着像「用这个 preset 就得是 Taro/uni-app」。**不是。**
> 读源码（`unocss-preset-weapp/dist/index.mjs`）：
>
> ```js
> const wxPrefix     = ["page,root-portal-content,::before,::after"];  // ⭐ 原生小程序
> const taroPrefix   = ["*,::before,::after"];
> const uniappPrefix = ["uni-page-body,::before,::after"];
>
> if (options.isH5) preflightRoot = options.platform === "uniapp" ? uniappPrefix : taroPrefix;
> else              preflightRoot = wxPrefix;   // ⭐ 非 H5 → 一律走原生小程序分支
> ```
>
> `platform` **只在 `isH5: true` 时被查询**；我们 `isH5` 是默认的 `false`，
> 所以 preflight 根节点恒为 `page`（原生小程序根元素）——
> 即预处理器实际把我们编译到了**原生路径**，与 `platform` 的默认值无关。
> `root-portal-content` 是同组里多带的一个选择器，原生下匹配不到任何元素，无害。

**扫描范围是 `.wxml` + `.ts`**。只扫 wxml 会漏掉
`class="{{ok ? 'text-ok' : 'text-bad'}}"` 写进 `.ts` 的那种条件类名 —— 漏了是**静默失效**，没有任何报错。

---

## 设计 token 在哪里

**唯一位置：`apps/miniprogram/uno.config.mjs` 的 `theme`。**

⚠️ 这套配置**不会被自动发现** —— `build.mjs` 是显式调用 `createGenerator(unoConfig)` 的，
所以 UnoCSS 那套「按 cwd 找 `uno.config.ts` / `unocss.config.ts`」的机制在这里**不生效**：
在别处新建配置文件会被**静默忽略**（改了没反应，也不报错）。

theme 是三层合并的结果：

```
我们的 theme        apps/miniprogram/uno.config.mjs      ← 只写这里
      ↓ 合并
preset 的 theme     unocss-preset-weapp/dist/theme.mjs    ← rpx 刻度由它提供
      ↓ 合并
UnoCSS 默认 theme   @unocss/preset-mini                   ← 默认调色板
```

`rawTheme` 直接照 `jupin-design.fig` 的 Colors / Numbers 变量落地（2026-12 B357）：
颜色是 `page`（`1/2/3/on`）、`primary` / `accent` / `warning` / `error` / `success`
（各含 `DEFAULT/weak/strong/on`）、`score`（`bad/low/normal/high`）、`assessment`
（`accent/fluency/accuracy`）；`energy` 是设计变量表之外的既有特殊色。
数字刻度是 `spacing` 0–10（8rpx 一格；11–20 是同一网格的延续）、
`fontSize` xxs–display、`lineHeight` tight/normal/loose、`borderRadius` none–full、
`opacity` 10–90（`--opacity-*` 变量；`opacity-50` 产出 `var(--opacity-50)`，0 / 100 走 Uno 默认）。
值在 `rawTheme`，写工具类时用 `p-4` / `text-md` / `rounded-md` / `bg-page-1` 等。

### 当前的语义 token

以 `uno.config.mjs` 的 `rawTheme` 为准（就是 `jupin-design.fig` 的变量，别在这里抄第二份值）：
`bg-page-1`（原 surface default）/ `bg-page-2`（原 surface strong）/ `bg-page-3` /
`text-page-on`；`primary`、`accent`、`warning`、`error`、`success` 的
`DEFAULT/weak/strong/on`；`score`、`assessment`；另保留 `energy`。
旧的 `page` / `surface` / `surface-strong` 等名字**已退出**，不要再写。

### 要加东西分别写在哪

| 要做的事 | 写在哪 | 当前状态 |
|---|---|---|
| 设计 token（颜色 / 间距 / 字号 / 圆角） | `theme` | 见上表 |
| 现有工具类表达不了的新原子类 | `rules` | 空（规则全部来自 preset） |
| 跨页面高频组合类 | `src/app.wxss` 高频组合区 | `card` + `text-page-on_*` + 按钮 `ub-*`（不再放 uno.config shortcuts） |
| 浅 / 暗主题变量 | `preflights` | `--colors-* / --spacing-* / --fontSize-* / --lineHeight-* / --borderRadius-* / --opacity-*` 变量（浅色一份 + 暗色一份，自动切换） |
| 动画 keyframes / `animate-*` | `preflights`（keyframes）+ `rules` | 标准要求（见上「原子优先」第 3 条）；现有动画仍散在组件 WXSS 里（存量） |
| 全局基线 | `src/app.wxss` | `page {}` + 两条 `@import` + 高频组合类 |

⚠️ **不要手写一次性语义类**。中间地带（「这组属性我想复用」）只允许**跨页面高频**的
组合进 `app.wxss`；只在一个页面/组件用的组合直接写工具类，不建 `.my-class { ... }`。

---

## ⚠️ 三个必须知道的坑

### 坑 1：变体分隔符必须是 `__`，不能是 `:`

WXSS 不支持转义选择器，所以 `hover:bg-red` 这个类名**在小程序里无法表达**。
配置里写死 `separators: '__'`，实际写法是：

```html
<view class="active__opacity-50 hover__bg-gray-100">
```

产出的是普通伪类选择器 `.active__opacity-50:active{...}` —— 这是 WXSS 支持的。

> ⚠️ 副作用：因为 `__` 被占用了，**不要再引入 BEM 风格的 `block__element` 语义类名**。
> 本项目现有的语义类名用的是单短横线（`.btn-primary`），不冲突。

### 坑 2：CSS Color 4 颜色语法会让颜色**静默消失**

UnoCSS 66 输出的是：

```css
.bg-brand_10 { background-color: rgb(79 70 229 / 0.1); }   /* 空格分隔 + 斜杠 alpha */
```

这是 CSS Color 4。小程序 iOS 端跑系统 WKWebView、Android 端跑 XWeb，
**版本旧的那个一旦不认识，是整条声明被丢弃** —— 表现是「颜色莫名其妙没了」，不报错。

因此产物必须过 `downgradeColorSyntax()` 转成 `rgba(79, 70, 229, 0.1)`。

### 坑 3：类名转义**只做了一半** —— 不改 WXML 就整套失效

> 这是接入时最难发现的坑：**生成得出来、构建不报错、开发者工具也不报错，就是不生效。**

WXSS 不支持 `\[` `\]` `\.` 这类转义选择器，所以 `unocss-preset-weapp` 会把 CSS 选择器改写成安全形式：

```css
.pb-\[60rpx\]   →   .pb-_lfl_60rpx_lfr_
.p-2\.5         →   .p-2_dl_5
```

但它**只改了 CSS 那一半**。源码那一半由 `unplugin-transform-class` 插件负责改写 ——
而我们是自己调 UnoCSS 的 Node API，**没有那个插件**。

于是 WXML 里写着 `class="pb-[60rpx]"`、WXSS 里却是 `.pb-_lfl_60rpx_lfr_` ——
**类名对不上，这一整类工具类全部静默失效**。

**解法**：生成 WXSS 后，用**同一张规则表**（`transformSelector`，直接来自 `unplugin-transform-class/utils`，
保证与预设同源同版本）把 dist 里 WXML 的类名改成一致形式。**src 始终保持自然写法**。

```html
<!-- src（人写的） -->
<view class="pb-[60rpx] p-2.5">
<!-- dist（构建产物） -->
<view class="pb-_lfl_60rpx_lfr_ p-2_dl_5">
```

⚠️ 两个细节，都不做就会把模板改坏或漏改：

| 细节 | 做法 |
|---|---|
| 替换粒度 | **只替换整 token**，绝不子串替换 |
| `{{ }}` 插值 | 必须**分两段**：表达式本身的 `.` `:` `(` `)` `?` 一个字都不能碰（碰了 `health.pending` 会变成 `health_dl_pending`，模板直接废）；但引号里的**条件类名必须一起改写**（`{{ok ? 'bg-[#111]' : 'bg-[#bbb]'}}`） |

---

## 三道构建期守卫

共同原则：**宁可构建失败，也不要留到真机上才发现**（和 `assertNoModernSyntax()` 同类）。

| 守卫 | 拦什么 | 为什么 |
|---|---|---|
| `assertWxssSafe()` | 残留 CSS Color 4 语法 / 反斜杠转义选择器 / `:not(#\#)` / `*` 通配 / 属性选择器 / `:hover` | 前三条会静默丢样式；**后三条是 Skyline 子集约束**（见 [skyline-evaluation.md](skyline-evaluation.md)） |
| `assertClassesResolve()` | WXML 里用了、但**任何 WXSS 都没定义**的类名 | 类名拼错一个字母 / 转义漏一处，表现都是**样式静默不生效** |
| `assertNoModernSyntax()` | 产物 JS 里的 ES2020+ 语法 | Worker 不走开发者工具转译，真机直接 `SyntaxError` |

> `assertClassesResolve()` 的比较对象是 **dist 里所有 .wxss**（含手写的 `app.wxss`），
> 所以它查的是「有没有死类」，**不是**强制你必须用工具类。
> 实测有效：故意写 `pb-typo-xxx` 时构建失败并指名文件。

---

## 已知取舍

1. **扫 `.ts` 会引入误报**：TS 里的普通标识符（如变量名 `ms`）会被当成 token 提取。
   本仓库实测引入 3 条无关规则（`.me` `.ms` `.b`，共约 60 字节）。
   判断：**代价可忽略，收益（不漏条件类名）更大**。
2. **`shadow-*` 输出 `px` 不是 `rpx`**：`shadow-md` → `0 4px 6px -1px`。
   旧版 preset 会 ×2 转成 rpx，v66 不转了。对阴影来说不随屏宽缩放其实更合理，**保留现状**。
3. **刻度**：间距 1 单位 = 8rpx = 4px 等效（`p-4` → `padding: 32rpx`），与现有手写 WXSS 同刻度。
   宽高走 Numbers / Size token（`w-1n` → 32rpx）；无单位纯数字仍是 1:1 rpx（`w-128` → 128rpx），
   但它不是 token，值命中 Size 刻度时必须写 token 名。
4. **页面级样式写在模板上，不建页面语义类**。页面 WXSS 加载在 `app.wxss` 之后，
   **两个页面对同名类写不同定义时会互相「意外生效」**（历史事故：同一个 `.card`
   在两个页面长得完全不一样，而 `app.wxss` 里那份是死代码）。
   ⚠️ 现状：页面层已无手写 WXSS；组件层只剩 `app.wxss` 与 6 个例外组件文件。

---

## 可复现

```bash
pnpm --filter @jushuo/miniprogram test
pnpm --filter @jushuo/miniprogram build   # 产出 dist/uno.wxss + 改写 dist/**/*.wxml 类名
```

测试覆盖：颜色降级 / `__` 变体 / 任意值转义 / 刻度 / 按需生成 / 颜色与 Skyline 安全检查 /
**类名转义链路（WXML 类名必须能在产物 CSS 里找到）** / 插值边界。

---

## 当前状态（2026-12-25）

- ✅ 已接入构建链路（含 `--watch` 下 wxml/wxss/json/ts 变更自动重同步）
- ✅ `app.wxss` = `page {}` 基线 + 两条 `@import` + 跨页面高频组合（card / text-page-on_* / ub-*）
- ✅ **页面模板全用原子类**，页面层已无手写 WXSS；组件层只剩 `app.wxss` 与 6 个例外文件
- ✅ **能命中 theme 刻度的字号 / 宽高 / 间距 / 行高 / 圆角 / 透明度全部用 token 类**，
  `styles-token-guard` 守门覆盖 WXML / TS / 手写 WXSS
- ✅ 三道构建期守卫生效（`assertWxssSafe` / `assertClassesResolve` / `assertNoModernSyntax`）
- ✅ 迁移按 **Skyline 子集**写（不用 `:hover` / 属性选择器 / 多层 shadow）
- ✅ 主题 token 唯一来源是 `uno.config.mjs` 的 `theme`；浅 / 暗两套由 preflights 导成 `--colors-* / --spacing-* / --fontSize-* / --lineHeight-* / --borderRadius-* / --opacity-*` 变量
