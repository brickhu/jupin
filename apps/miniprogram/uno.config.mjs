/**
 * UnoCSS 配置 —— 只服务小程序端的 WXSS 生成。
 *
 * ⚠️ 为什么是 UnoCSS 而不是 StyleX / 运行时 CSS-in-JS：
 *   **WXML 不能调用 JS**，所以任何「在 JS 里算类名再塞进模板」的方案
 *   （stylex.props() 之类）在小程序里都得额外搭一层 data 桥接才用得上。
 *   UnoCSS 走的是「构建期扫源码 → 生成静态 WXSS」的路子，
 *   模板里直接 class="flex items-center"，**零运行时**。
 *
 * ⚠️ separators 必须是 '__'：
 *   WXSS 不支持 `\:` `\[` 这类转义选择器，所以 `hover:bg-x` 这种类名
 *   在小程序里**根本无法表达**（写了也不生效）。UnoCSS 允许换分隔符，
 *   于是写成 `hover__bg-x`、`active__opacity-50`。
 *
 * ⚠️ 产物必须过 downgradeColorSyntax()：
 *   UnoCSS 66 输出 CSS Color 4 的 `rgb(79 70 229 / 0.1)`，
 *   老 WebView 解析不了会**整条声明丢弃**（颜色静默消失，不是报错）。
 *   见该函数注释。
 */
import presetWeapp from 'unocss-preset-weapp'
// ⭐ 小程序类名转义的**权威规则表**。unocss-preset-weapp 内部就是用它把 CSS 选择器
//    里的 \[ \] \. 换成 _lfl_ / _lfr_ / _dl_ 的；我们复用它来处理另一半（WXML 源码）。
import { transformSelector } from 'unplugin-transform-class/utils'

/**
 * ⭐ 主题刻度 —— **唯一来源**。
 *   ⚠️ 提成模块级常量（而不是写在 export default 里）是为了让下面的 preflights
 *      能读到它，把色值导成 CSS 变量给手写 WXSS 用（见 preflights 的说明）。
 */
const rawTheme = {
  /**
   * 照 `jupin-design.fig` 的 Colors 变量原样落地（light = DEFAULT，dark = 夜间覆盖）。
   * 设计变量里没有 dark 值的颜色只写一个字符串，夜间沿用浅色。
   * ⚠️ 键名小写、拼写归一（源变量的 `Error/defult` / `Sucesss` 只是设计稿里的笔误）。
   */
  colors: {
    page: {
      '1': { DEFAULT: '#FFFFFF', dark: '#111111' },
      '2': { DEFAULT: '#EEEEEE', dark: '#222222' },
      '3': { DEFAULT: '#DDDDDD', dark: '#333333' },
      on: { DEFAULT: '#111111', dark: '#EEEEEE' },
    },
    primary: {
      DEFAULT: '#3B3127',
      dark: '#BFB0A0',
      weak: { DEFAULT: '#56504A', dark: '#A69C92' },
      strong: { DEFAULT: '#28231D', dark: '#DECFBF' },
      on: { DEFAULT: '#FAF3EC', dark: '#1F1C19' },
    },
    accent: {
      DEFAULT: '#F88800',
      weak: { DEFAULT: '#FA9D2C', dark: '#E37C00' },
      strong: { DEFAULT: '#E37C00', dark: '#FA9D2C' },
      on: '#FDF1E3',
    },
    warning: {
      DEFAULT: '#F8DB00',
      weak: { DEFAULT: '#FFE62F', dark: '#E6CB00' },
      strong: { DEFAULT: '#E6CB00', dark: '#FFE62F' },
      on: '#1C1900',
    },
    error: {
      DEFAULT: '#F83E00',
      weak: { DEFAULT: '#FB5F2A', dark: '#DD3801' },
      strong: { DEFAULT: '#DD3801', dark: '#FB5F2A' },
      on: '#F9E0D7',
    },
    success: {
      DEFAULT: '#1CD54A',
      weak: { DEFAULT: '#56E278', dark: '#34C358' },
      strong: { DEFAULT: '#34C358', dark: '#56E278' },
      on: '#D7FAE0',
    },
    score: {
      bad: '#FF4C4C',
      low: '#FBCA58',
      normal: '#0A7178',
      high: '#13A200',
      "0":"#E40400",
      "10":"#F44431",
      "20":"#F17941",
      "30":"#F3985F",
      "40":"#F0C368",
      "50":"#DADCC5",
      "60":"#D6FA83",
      "70":"#A2FA3F",
      "80":"#75F72B",
      "90":"#34CF00"
      
    },
    assessment: {
      accent: '#8A38F5',
      fluency: '#EF7203',
      accuracy: '#21B99B',
    },
    /** 不在新设计变量表里的既有特殊色（无限能量环 / ∞）。保留到最后确认替代方案。 */
    energy: '#8b5cf6',
  },
  /**
   * Numbers / Spacing：设计值（px）×2 = 小程序 rpx。
   * 设计只列到 10；11–20 是 Uno 同一 8rpx 网格的延续，现有 ui-button 的 96/128rpx 高度还在用。
   */
  spacing: {
    '0': '0rpx',
    '1': '8rpx',
    '2': '16rpx',
    '3': '24rpx',
    '4': '32rpx',
    '5': '40rpx',
    '6': '48rpx',
    '7': '56rpx',
    '8': '64rpx',
    '9': '72rpx',
    '10': '80rpx',
    '11': '88rpx',
    '12': '96rpx',
    '13': '104rpx',
    '14': '112rpx',
    '15': '120rpx',
    '16': '128rpx',
    '17': '136rpx',
    '18': '144rpx',
    '19': '152rpx',
    '20': '160rpx',
  },
  /**
   * Numbers / Size：设计值（px）×2 = 小程序 rpx。
   * ⚠️ 只接到 width / height 主题（size-* 也走这两个）；不要并进 spacing，
   *    以免 w-2.25n 这类尺寸 token 被当成 padding / gap 用。
   */
  size: {
    '0.5': '16rpx',
    // OpenPencil 变量名是 Size/0.5（没有 n）；补 0.5n 别名，让所有 Size 刻度统一带 n。
    '0.5n': '16rpx',
    '0.75n': '24rpx',
    '1n': '32rpx',
    '2n': '64rpx',
    '2.25n': '72rpx',
    '3n': '96rpx',
    '4n': '128rpx',
    '5n': '160rpx',
    '6n': '192rpx',
    '7n': '224rpx',
    '8n': '256rpx',
    '9n': '288rpx',
    '10n': '320rpx',
  },
  /**
   * Numbers / fontSize：值同设计变量；xs–xl 沿用原来的默认行高（设计只给了三档独立 Leading）。
   * xxs / display 的行高是补齐 Uno 工具类所需的最小值，待设计给配套。
   */
  fontSize: {
    xxs: ['20rpx', '28rpx'],
    xs: ['24rpx', '32rpx'],
    sm: ['28rpx', '36rpx'],
    md: ['32rpx', '40rpx'],
    lg: ['36rpx', '44rpx'],
    xl: ['40rpx', '48rpx'],
    display: ['80rpx', '96rpx'],
  },
  /** Numbers / Leading：设计值为 px，×2 → rpx。 */
  lineHeight: {
    tight: '32rpx',
    normal: '35.2rpx',
    loose: '48rpx',
  },
  /** Numbers / Opacity：设计值 10–90 是百分比，UnoCSS 的 opacity 用 0–1 小数。 */
  opacity: {
    '10': '0.1',
    '20': '0.2',
    '30': '0.3',
    '40': '0.4',
    '50': '0.5',
    '60': '0.6',
    '70': '0.7',
    '80': '0.8',
    '90': '0.9',
  },
  /** Numbers / borderRadius：设计值（px）×2 = rpx；full 沿用 9999rpx 的封顶写法。 */
  borderRadius: {
    none: '0rpx',
    xs: '8rpx',
    sm: '16rpx',
    md: '24rpx',
    lg: '32rpx',
    xl: '48rpx',
    '2xl': '64rpx',
    full: '9999rpx',
  },
  boxShadow: {
    flat: '0px 1px 3px 0px rgba(0, 0, 0, 0.12)',
    uplift: '0px 10px 25px -5px rgba(0, 0, 0, 0.18)',
    float: '0px 10px 32px 8px rgba(0, 0, 0, 0.23)',
    inner: 'inset 0px 1px 3px 0px rgba(0, 0, 0, 0.12)',
    none: 'none',
  },
}

/**
 * ⭐⭐ **UnoCSS 的 theme 色值直接指向 CSS 变量**（`var(--colors-*)`），而不是写死 hex。
 *
 * 这样只有一处「浅色/深色」来源：preflights 里 `page` 上的一整组变量 +
 * `@media (prefers-color-scheme: dark)` 的整组覆盖。
 * ⇒ `bg-page-1` / `text-page-on` / `card` 这些工具类产物里只有 `var(--colors-page-1)`，
 *   **不存在第二份按类名复制的深色规则**（以前的 dark-mode.mjs 已删除）。
 *
 * ⚠️ 颜色值导出两份：
 *    `--colors-<path>`     完整 hex，给手写 WXSS / color-mix 用；
 *    `--colors-<path>-rgb` 逗号分隔的 RGB 通道，让原生 `text-primary/20` 能算出 alpha。
 *    theme 里的工具类值写成 `rgba(var(--colors-*-rgb), <alpha-value>)`。
 */
const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

/** hex → RGB 通道（构建期统一转换，供原生 opacity modifier 使用） */
function hexToRgb(hex) {
  let h = String(hex).replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ')
}

function colorsToVars(node, path = []) {
  if (typeof node === 'string') {
    const name = path.join('-')
    // hex 走 RGB 通道，原生 text-primary/20 才能算出 alpha
    if (HEX_COLOR.test(node)) return 'rgba(var(--colors-' + name + '-rgb), <alpha-value>)'
    return 'var(--colors-' + name + ')'
  }
  if (!node || typeof node !== 'object') return node
  // 只有 DEFAULT / dark 的叶节点折叠成一个颜色字符串。两者本来就指向同一个
  // `--colors-*` 变量；留成对象反而会让 UnoCSS 把 `bg-page-1` 里的 `1` 当透明度。
  if (Object.keys(node).every((k) => k === 'DEFAULT' || k === 'dark') && node.DEFAULT !== undefined) {
    return colorsToVars(node.DEFAULT, path)
  }
  const out = {}
  for (const key of Object.keys(node)) {
    const childPath = key === 'DEFAULT' || key === 'dark' ? path : [...path, key]
    out[key] = colorsToVars(node[key], childPath)
  }
  return out
}

const theme = {
  ...rawTheme,
  colors: colorsToVars(rawTheme.colors),
  // Numbers / Size 是独立维度：只给 w-* / h-* / size-*，不参与 spacing。
  width: rawTheme.size,
  height: rawTheme.size,
  minWidth: rawTheme.size,
  maxWidth: rawTheme.size,
  minHeight: rawTheme.size,
  maxHeight: rawTheme.size,
}

export default {
  presets: [presetWeapp()],
  separators: '__',

  /**
   * ⭐⭐ **把 theme 的色值导成 CSS 变量**（`--colors-<组>[-<槽位>]`），挂在 page 上。
   *
   * 解决的是这个债：**组件 WXSS 是手写 CSS，引用不到 UnoCSS 的类名**，
   * 于是「按钮那种 12 变体 × 多语义色」的组件只能把色值**再抄一遍** ——
   * 主题色一改就三处不同步（uno.config / app.wxss / 组件 wxss）。
   *
   * 有了这些变量，组件就能只写 `var(--colors-primary)`，**色值单一来源**。
   * ⚠️ 浅色一份、暗色一份 —— 后者放在同一个文件的媒体查询里，**自动生效**，不需要
   *     dark-mode.mjs 那套「按类名反向」（那套只对有类名的工具类有效）。
   *
   * ⚠️ 为什么递归树而不是拼路径字符串：`#使用 'primary-weak-dark'` 这种拼法里，
   *    「组名带连字符」和「槽位」无法区分（`page.on` vs `page-on`）。
   *    递归时天然知道每一层的 key，不存在这个歧义。
   */
  preflights: [
    {
      getCSS: () => {
        const colors = rawTheme.colors
        const light = new Map()
        const dark = new Map()

        /**
         * 递归：每一层对象里，`DEFAULT` 是浅色、`dark` 是暗色，其余键是下一层。
         * ⚠️ 一次遍历只用一张单键 Map —— 用数组 push + 事后去重会写出重复变量
         *    （踩过：`--colors-primary-weak` 出现两次，原因是在两个分支里各 push 了一次）。
         */
        const walk = (node, name) => {
          if (typeof node === 'string') {
            light.set(name, node)
            return
          }
          if (!node || typeof node !== 'object') return
          if (typeof node.DEFAULT === 'string') light.set(name, node.DEFAULT)
          if (typeof node.dark === 'string') dark.set(name, node.dark)
          for (const key of Object.keys(node)) {
            if (key === 'DEFAULT' || key === 'dark') continue
            walk(node[key], name + '-' + key)
          }
        }

        for (const group of Object.keys(colors)) walk(colors[group], '--colors-' + group)

        /** 每一条 hex 额外导出一份 RGB 通道，供 rgba(var(--colors-*-rgb), alpha) 用 */
        const addChannels = (map) => {
          for (const [name, value] of [...map.entries()]) {
            if (HEX_COLOR.test(value)) map.set(name + '-rgb', hexToRgb(value))
          }
        }
        addChannels(light)
        addChannels(dark)

        /**
         * ⭐ 刻度也导出成变量：spacing / fontSize / lineHeight / borderRadius / opacity。
         *   这样手写 WXSS 的组件（如 ui-button）能写 `var(--spacing-10)`，
         *   而不是把 80rpx 再抄一遍 —— 改刻度不用动组件。
         *   ⚠️ fontSize 的值可能是 `['32rpx', { lineHeight }]` 这种元组，取第 0 位。
         */
        const scaleInto = (map, src, prefix) => {
          if (!src || typeof src !== 'object') return
          for (const key of Object.keys(src)) {
            const v = src[key]
            const value = Array.isArray(v) ? v[0] : v
            if (typeof value === 'string') map.set(prefix + key, value)
          }
        }
        scaleInto(light, theme.spacing, '--spacing-')
        scaleInto(light, theme.fontSize, '--fontSize-')
        scaleInto(light, theme.lineHeight, '--lineHeight-')
        scaleInto(light, theme.borderRadius, '--borderRadius-')
        scaleInto(light, theme.opacity, '--opacity-')
        /** 组件级的固定值也走变量：玻璃态的模糊半径、按钮描边宽度 */

        const decl = (m) => [...m.entries()].map(([k, v]) => k + ':' + v).join(';')
        // ⚠️ 挂在 page 上（和 UnoCSS 自己的 --un-* 同一个宿主），组件里可直接继承
        return (
          'page,root-portal-content{' + decl(light) + '}\n' +
          '@media (prefers-color-scheme: dark){page,root-portal-content{' + decl(dark) + '}}'
        )
      },
    },
    {
      // ⭐ 组件动画：keyframes 集中在这里，组件只写 animate-*（见 styling-decision.md）
      getCSS: () =>
        '@keyframes bo-spin{to{transform:rotate(360deg)}}' +
        '@keyframes sk-shimmer{0%{background-position:100% 50%}100%{background-position:0 50%}}' +
        '@keyframes rc-pulse{0%,100%{opacity:1}50%{opacity:.25}}' +
        '@keyframes uv-blink{0%,100%{opacity:1}50%{opacity:.2}}' +
        '@keyframes nv-spin{to{transform:rotate(360deg)}}' +
        '@keyframes dock-shimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}' +
        /* ⭐ player：正文淡入 / 底部三团光 / 录音红点 / 检测扫光 / 等待呼吸 */
        '@keyframes sl-body-in{from{opacity:0;transform:translateY(8rpx)}to{opacity:1;transform:none}}' +
        '@keyframes np-sway-a{0%,100%{transform:translateX(-50%)}25%{transform:translateX(0)}50%{transform:translateX(50%)}75%{transform:translateX(0)}}' +
        '@keyframes np-sway-b{0%,100%{transform:translateX(0)}25%{transform:translateX(-50%)}50%{transform:translateX(0)}75%{transform:translateX(50%)}}' +
        '@keyframes np-sway-c{0%,100%{transform:translateX(50%)}25%{transform:translateX(0)}50%{transform:translateX(-50%)}75%{transform:translateX(0)}}' +
        '@keyframes np-glow-breathe{0%,100%{opacity:.28}50%{opacity:1}}' +
        '@keyframes rc-dot-breath{0%,100%{opacity:.55;transform:scale(.86)}50%{opacity:1;transform:scale(1)}}' +
        '@keyframes check-light-sweep{0%{transform:translateY(-72vh)}100%{transform:translateY(100vh)}}' +
        '@keyframes check-confirm-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}' +
        '@keyframes sl-words-breathe{from{opacity:1}to{opacity:.5}}' +
        '@keyframes dock-ai-breathe{0%,100%{color:var(--colors-accent);opacity:1;transform:scale(1)}50%{color:var(--colors-page-on);opacity:.55;transform:scale(.88)}}' +
        /* ⭐ 结果页逐词底色：只写 from，to 用词块自己的 score 背景色（由 variant 的 bg-score-…/20 决定） */
        '@keyframes word-fill{from{background-color:transparent}}',
    },
  ],

  rules: [
    // 设计变量 Opacity/10..90 → opacity-10..90（走 --opacity-* 变量，值来自 rawTheme）。
    // 只拦这些设计刻度；opacity-0/100 等其它值继续交给 preset-mini 的默认规则。
    [
      new RegExp('^opacity-(' + Object.keys(rawTheme.opacity).join('|') + ')$'),
      ([, key]) => ({ opacity: 'var(--opacity-' + key + ')' }),
    ],
    // 需要「非 token 刻度」的动画走显式规则；组件只写 animate-bo-spin
    [/^animate-bo-spin$/, () => ({ animation: 'bo-spin 0.8s linear infinite' })],
    // 骨架流光：背景渐变 + 位移动画绑在一个工具类里
    [/^animate-sk-shimmer$/, () => ({
      'background-image': 'linear-gradient(90deg, var(--colors-page-2) 25%, var(--colors-page-1) 37%, var(--colors-page-2) 63%)',
      'background-size': '400% 100%',
      animation: 'sk-shimmer 1.4s ease infinite',
    })],
    [/^animate-rc-pulse$/, () => ({ animation: 'rc-pulse 1.1s ease-in-out infinite' })],
    // 通知未读闪烁放慢一档，避免抢眼
    [/^animate-uv-blink$/, () => ({ animation: 'uv-blink 2.4s steps(2, start) infinite' })],
    [/^animate-nv-spin$/, () => ({ animation: 'nv-spin 0.7s linear infinite' })],
    [/^animate-dock-shimmer$/, () => ({ animation: 'dock-shimmer 1.2s linear infinite' })],
    // ⭐ player：动画类（keyframes 见 preflights；组件只写 animate-*）
    [/^animate-sl-body-in$/, () => ({ animation: 'sl-body-in 260ms ease-out both' })],
    [/^animate-np-sway-a$/, () => ({ animation: 'np-sway-a 26s ease-in-out infinite' })],
    [/^animate-np-sway-b$/, () => ({ animation: 'np-sway-b 26s ease-in-out infinite' })],
    [/^animate-np-sway-c$/, () => ({ animation: 'np-sway-c 26s ease-in-out infinite' })],
    [/^animate-np-glow-breathe$/, () => ({ animation: 'np-glow-breathe 4.2s ease-in-out infinite' })],
    [/^animate-rc-dot$/, () => ({ animation: 'rc-dot-breath 1.2s ease-in-out infinite' })],
    [/^animate-check-light-sweep$/, () => ({ animation: 'check-light-sweep 2.8s linear infinite' })],
    [/^animate-check-confirm-pulse$/, () => ({ animation: 'check-confirm-pulse 2.4s ease-in-out infinite' })],
    // ⭐ 结果页逐词上色：只有评分词块挂它；逐词节拍来自内联 animation-delay（index × 60ms）
    [/^animate-word-fill$/, () => ({ animation: 'word-fill 240ms ease-out both' })],
    [/^animate-sl-words-breathe$/, () => ({ animation: 'sl-words-breathe 1.1s ease-in-out infinite alternate' })],
    [/^animate-dock-ai-breathe$/, () => ({ animation: 'dock-ai-breathe 2.4s ease-in-out infinite' })],
    // 数字等宽：分数/时长要用，preset 没带这一条
    [/^tabular-nums$/, () => ({ 'font-variant-numeric': 'tabular-nums' })],
    // 句库衬线字体（首页句子 / 扫码回流弹层）
    [/^font-jupin$/, () => ({ 'font-family': "'JupinSerif', Georgia, 'Times New Roman', 'Songti SC', serif" })],
  ],

  /**
   * ⭐ **组合类（shortcut）** —— 目前只有一个：普通白卡（没有主题色的容器）。
   *
   * ⚠️ 为什么值得有它：全项目有三十多处 `bg-white rounded-2.5 ...`，
   *    要让它们"长得一样"就得每处抄同一串类名 —— 抄漏一处就是一张没有边框的卡。
   *    收成一个 `card` 之后，"白卡长什么样"只有这一处定义。
   *
   * ⚠️ 它是**构建期展开的原子类**（产物里就是 `.card{...}`），不是 app.wxss 里
   *    手写的语义类 —— 后者会踩到"页面 WXSS 在 app.wxss 之后加载、同名类互相覆盖"那个坑
   *    （见 src/app.wxss 的说明）。所以这条路是安全的。
   *
   * ⚠️ 句子卡（`arena-card`）**不用**这个：它有主题色，边框跟主题前景色走
   *    （见 components/arena-card/arena-card.wxss 的 .ac-card）。
   */

  /* 高频 shortcut 已统一搬到 src/app.wxss（card / text-page-on_*）；ub-* 在组件 WXSS */

  /**
   * ⚠️ 这里的色值**全部取自页面里既有的颜色**，不是新设计的 ——
   *    迁移只换写法，不换视觉。灰阶/间距/字号一律用 UnoCSS 默认刻度。
   *
   * 间距刻度：1 单位 = 8rpx = 4px 等效（`p-4` → `padding: 32rpx`），与手写 WXSS 同刻度。
   */
  theme,
}

/**
 * 把 CSS Color 4 的颜色语法降级成老 WebView 认的写法。
 *
 * 为什么必须有这一步：UnoCSS 66 输出 `rgb(79 70 229 / 0.1)`、`rgb(0 0 0 / 0)`
 * 这种空格分隔 + 斜杠 alpha 的写法（CSS Color 4）。
 * 小程序 iOS 端跑的是系统 WKWebView、Android 端是 XWeb，
 * 版本旧的那个一旦不认识这个语法，是**整条声明被丢弃** ——
 * 表现是「颜色莫名其妙没了」，不报错，极难排查。
 * 转成 rgba(r, g, b, a) 则在所有版本上都成立。
 *
 * ⚠️ 对已经是 rgba(1, 2, 3, 0.5) 的传统写法是 no-op（逗号不是空白），
 *    所以可以安全地对任何 CSS 反复调用。
 */
export function downgradeColorSyntax(css) {
  const alpha = '((?:[^()]|\\([^()]*\\))+?)' // 允许 var(--un-bg-opacity) 这类带括号的值
  const triple = '([\\d.]+%?)\\s+([\\d.]+%?)\\s+([\\d.]+%?)'

  return css
    .replace(new RegExp(`\\b(rgb|hsl)a?\\(\\s*${triple}\\s*\\/\\s*${alpha}\\s*\\)`, 'g'),
      (_, fn, a, b, c, al) => `${fn}a(${a}, ${b}, ${c}, ${al})`)
    .replace(new RegExp(`\\b(rgb|hsl)a?\\(\\s*${triple}\\s*\\)`, 'g'),
      (_, fn, a, b, c) => `${fn}(${a}, ${b}, ${c})`)
}

/**
 * 产物的小程序约束检查 —— 构建期拦截「只在真机上炸」的问题。
 *
 * ⚠️ 为什么值得单独做一道（和 build.mjs 的 assertNoModernSyntax() 同一类防护）：
 *    下面每一条**在模拟器里都完全正常**，只在真机 / 特定 WebView 版本上暴露，
 *    而且表现是「静默失效」而非报错，排查成本极高。构建期拦下来几乎零成本。
 */
export function assertWxssSafe(css) {
  const problems = []
  if (/(rgb|hsl)a?\(\s*[\d.]+%?\s+[\d.]+%?\s+[\d.]+%?\s*[/)]/.test(css)) {
    problems.push('残留 CSS Color 4 颜色语法 rgb(r g b / a) —— 老 WebView 会丢掉整条声明')
  }
  if (/\\[[\]]/.test(css) || /\\[:.$]/.test(css)) {
    problems.push('含反斜杠转义选择器 —— WXSS 不支持，对应类名会静默失效')
  }
  if (/:not\(#\\#\)/.test(css)) {
    problems.push('含 :not(#\\#) 特异性 hack —— WXSS 不支持')
  }
  // ---- 以下三条是 Skyline 子集约束，见 docs/research/skyline-evaluation.md ----
  // ⚠️ 它们**在 WebView 下能正常跑**，加进来不是为了修今天的 bug，
  //    而是为了让产物始终落在两个引擎的交集里 ——
  //    将来按页面切 Skyline 时，样式不用回头返工。
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, ' ') // 去掉注释，避免 /*!*/ 里的 * 误报
  if (/(^|[{};,])\s*\*\s*(?=[{,])/m.test(bare)) {
    problems.push('含 * 通配选择器 —— Skyline 不支持')
  }
  if (/\[[^\]]*\]\s*(?=[{,])/.test(bare)) {
    problems.push('含属性选择器 [attr] —— Skyline 不支持（WebView 支持，但会挡住将来切 Skyline）')
  }
  if (/:hover\b/.test(bare)) {
    problems.push('含 :hover —— Skyline 未支持；触屏场景请改用 active__ 变体')
  }

  if (problems.length > 0) {
    throw new Error('uno.wxss 违反小程序约束：\n  · ' + problems.join('\n  · '))
  }
}

/**
 * 收集 WXML 里**实际会生效**的类名。
 *
 * 两部分：class 属性的静态部分，以及 `{{}}` 里引号中的条件类名。
 * ⚠️ 插值表达式里的 `health.pending` 这种**不是**类名，不能算进来。
 */
export function collectWxmlClasses(code) {
  const out = new Set()
  const add = (s) => {
    for (const t of s.split(/\s+/)) if (t) out.add(t)
  }
  for (const m of code.matchAll(/\sclass="([^"]*)"/g)) {
    const value = m[1]
    add(value.replace(/\{\{[\s\S]*?\}\}/g, ' '))
    for (const expr of value.match(/\{\{[\s\S]*?\}\}/g) ?? []) {
      // ⚠️ 必须先剔除**比较运算的右操作数**。
      //    `{{phase === 'submitting' ? 'x' : ''}}` 里 'submitting' 是判断条件、
      //    不是类名；不剔除就会误报「submitting 这个类名没有定义」，构建直接失败。
      const onlyClasses = expr.replace(/(===|!==|==|!=|<=|>=|<|>)\s*'[^']*'/g, '$1')
      for (const lit of onlyClasses.matchAll(/'([^']*)'/g)) add(lit[1])
    }
  }
  return out
}

/**
 * 收集 WXSS 里定义过的类名。
 * ⚠️ 只在**选择器位置**上找 —— 否则 `rgba(0, 0, 0, .5)` 里的 `.5` 会被误认成类名。
 */
export function collectWxssClasses(css) {
  const out = new Set()
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, ' ')
  for (const rule of bare.match(/[^{}]+\{/g) ?? []) {
    for (const m of rule.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) out.add(m[1])
  }
  return out
}

/**
 * 建立「源码里写的类名 → WXSS 里实际的选择器名」映射。
 *
 * ⚠️⚠️ 为什么必须有这一步（这是本项目最容易静默失效的地方）：
 *    WXSS 不支持 \[ \] \. 这类转义选择器，所以 unocss-preset-weapp 会把
 *    CSS 选择器改写成安全形式：
 *        .pb-\[60rpx\]   →  .pb-_lfl_60rpx_lfr_
 *        .p-2\.5          →  .p-2_dl_5
 *    但它**只改了 CSS 那一半**。源码那一半要靠 unplugin-transform-class 插件改写，
 *    而我们是自己调 UnoCSS Node API、没有那个插件 ——
 *    于是 WXML 里写着 class="pb-[60rpx]"，WXSS 里却是 .pb-_lfl_60rpx_lfr_，
 *    **两者根本对不上，这一整类工具类全部静默失效**（生成得出来、就是不生效）。
 *
 *    映射不用手抄，直接对 UnoCSS 实际命中的 token 跑同一张规则表，
 *    保证两边用的是**同一个函数**、同一个版本。
 */
export function makeEscapeMap(tokens) {
  const map = new Map()
  for (const token of tokens) {
    const escaped = transformSelector(token)
    if (escaped !== token) map.set(token, escaped)
  }
  return map
}

/**
 * 按映射改写 WXML 里的 class 类名。
 *
 * ⚠️ class 属性要**分两段处理**，这是本函数唯一微妙的地方：
 *
 *   1. **静态部分** —— 按空白切成 token 整词查表替换。
 *      不做子串替换，避免误伤。
 *
 *   2. **`{{ ... }}` 插值表达式** —— 里面的字符串字面量**也是类名，必须一起改写**：
 *      `class="{{running ? 'bg-[#111]' : 'bg-[#bbb]'}}"` 这两个类名同样会匹配不上。
 *      但表达式本身的 `.` `:` `(` `)` `?` **一个字都不能碰** ——
 *      碰了模板直接废掉（`health.pending` 会被改成 `health_dl_pending`）。
 *      所以只对引号内的内容做 token 替换，引号外原样保留。
 *
 * @returns {{ code: string, hits: number }}
 */
export function escapeWxml(code, map) {
  if (map.size === 0) return { code, hits: 0 }
  let hits = 0

  /** 按空白切分，整 token 精确命中才替换 */
  const escapeTokens = (s) =>
    s
      .split(/(\s+)/)
      .map((tok) => {
        const rep = map.get(tok)
        if (rep === undefined) return tok
        hits++
        return rep
      })
      .join('')

  /** 切出插值，逐段处理：插值外整词替换，插值内只替换引号字面量 */
  const escapeValue = (value) => {
    let out = ''
    let rest = value
    for (;;) {
      const open = rest.indexOf('{{')
      if (open === -1) return out + escapeTokens(rest)
      const close = rest.indexOf('}}', open)
      if (close === -1) return out + escapeTokens(rest)
      out += escapeTokens(rest.slice(0, open))
      const expr = rest.slice(open + 2, close)
      out += '{{' + expr.replace(/'([^']*)'/g, (_m, lit) => "'" + escapeTokens(lit) + "'") + '}}'
      rest = rest.slice(close + 2)
    }
  }

  // ⚠️ placeholder-class / hover-class 也是类名宿主，漏了会静默失效
  const out = code.replace(/(\s(?:placeholder-|hover-)?class=")([^"]*)(")/g, (_m, pre, value, post) => pre + escapeValue(value) + post)
  return { code: out, hits }
}

/** 供 ui-kit 色板 / 测试读取原始 light/dark 值（不影响 UnoCSS 产物） */
export { rawTheme }
