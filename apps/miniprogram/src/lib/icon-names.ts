/* ⚠️ 自动生成，请勿手改 —— 重新生成：node tools/iconfont/build.mjs */
/* 名单的源头是 tools/iconfont/build.mjs 的 ICONS：那边加一行，这里就有。 */

/**
 * ⭐ **图标名单里真实存在的 iconify 名**。
 *
 * ⚠️⚠️ 这是全项目**唯一**的图标名单：校验、组件都读它，
 *    不许在别处手抄一份 —— 手抄的那份漂过（写过从来没进过名单的 `heart`、漏过 `check`）。
 * ⚠️ 名字必须带集合前缀（`mdi:play` / `clarity:favorite-solid`）：
 *    不同集合的 id 空间独立，只写后半段会含糊。
 */
export const ICON_NAMES = [
  'local:user-voice', // 用户声音播放（<user-voice> 组件；图标来自 .icons.json）
  'local:favarite-outline', // 句子屏 收藏（未收藏）
  'local:favirite-fill', // 句子屏 收藏（已收藏）
  'local:info', // 句子屏 详情
  'local:fire', // 导航栏 连战火焰（来自 .icons.json 的 fire；彩色态用渐变裁同一剪影）
  'local:checked', // 已参与胶囊/战绩 已完成（图标来自 .icons.json）
  'local:heart-outline', // 排行榜点赞未赞（空心桃心，来自 .icons.json）
  'local:heart-fill', // 排行榜点赞已赞（实心桃心，来自 .icons.json；as 别名与空心 heart-outline 区分）
  'local:share', // 句子屏 分享
  'local:more-h', // 句子屏 浏览态动作排「查看句子详情」（收藏 / 分享之后；图标来自 .icons.json 的 <more-h>）
  'local:arrow-left', // 返回（导航栏 / recorded 与 pb 底部左侧按钮；图标来自 .icons.json）
  'local:leaderboard', // 句子屏 排行榜 / 首页分类面板「用户排行榜」（图标来自 .icons.json）
  'local:search', // 首页导航标题后的搜索入口（图标来自 .icons.json）
  'local:stop-fill', // 录音中「结束录音」（图标来自 .icons.json，避免与 mdi:stop 撞名）
  'local:yes', // 已录态「提交检测口语」（图标来自 .icons.json）
  'local:sound', // 词典发音（声波喇叭；来自 .icons.json 的 <sound>）
  'local:ai', // 「待确认战绩」胶囊左侧（AI；图标来自 .icons.json）
  'local:chevron-expand', // 分数环卡右侧「展开这一把的提交信息」（图标来自 .icons.json 的 <chevron-expand>）
  'local:checked-outline', // 「待确认战绩」胶囊右侧（空心勾；图标来自 .icons.json）
  'local:plus', // 加入 / 修改资料：头像选择器中间的加号（图标来自 .icons.json 的 <plus>）
  'local:dropdown', // 加入 / 修改资料：下拉选择器右侧的箭头（图标来自 .icons.json 的 <Dropdown>）
  'mdi:play', // 卡片/结果页 播放
  'mdi:loading', // 音频按钮 loading（旋转的弧）
  'mdi:chevron-right', // 卡片/排名行 进入
  'mdi:chevron-left', // 导航栏 返回
  'local:alert', // 首页浏览态 未读通知入口（alert 图标，来自 .icons.json）
  'mdi:home', // 导航栏 / 用户面板 我的主页
  'mdi:clipboard-text-outline', // 用户面板 我的挑战
  'mdi:check', // 金句卡 已参与角标（右下角圆形勾）
  'mdi:pencil-outline', // 用户面板 昵称旁的「修改资料」铅笔
  'coolicons:chat-circle-quote-sharp', // 用户面板 菜单「我的跟读」
  'mdi:bookmark-outline', // 用户面板 菜单「生词本」
  'keyline-icons:whole-word-sharp', // 用户面板 菜单「读过的单词」
  'local:mic', // 录音 / 重录按钮（统一麦克风）
  'local:close', // recorded 态左侧放弃录音
  'mdi:lightning-bolt', // 能量页 余额环中间（普通能量）
  'mdi:infinity', // 能量页 无限能量（余额环与商品图标）
  'mdi:help-circle-outline', // 能量页 余额卡右侧「能量规则」帮助
  'clarity:favorite-line', // 竞技场 收藏（未收藏）
  'clarity:favorite-solid', // 竞技场 收藏（已收藏）
] as const

export type IconName = (typeof ICON_NAMES)[number]

/**
 * ⚠️ 与 `ICON_NAMES` **同序**的类名后缀（生成物）。
 * ⭐ 存在的理由：类名**不总是**"冒号后面那一段"—— 写了别名的图标不是。
 *    测试拿它与 `icons.wxss` 里真实定义的类名逐一对账。
 */
export const ICON_CLASSES = ['user-voice', 'favarite-outline', 'favirite-fill', 'info', 'fire', 'checked', 'heart-outline', 'heart-solid', 'share', 'more-h', 'arrow-left', 'leaderboard', 'search', 'stop-fill', 'yes', 'sound', 'ai', 'chevron-expand', 'checked-outline', 'plus', 'dropdown', 'play', 'loading', 'chevron-right', 'chevron-left', 'alert', 'home', 'clipboard-text-outline', 'check', 'pencil-outline', 'chat-circle-quote-sharp', 'bookmark-outline', 'whole-word-sharp', 'mic', 'close', 'lightning-bolt', 'infinity', 'help-circle-outline', 'favorite-line', 'favorite-solid'] as const

/** ⭐ 只有**写了别名**的图标才出现在这里；没写的就是冒号后面那一段 */
const CLASS_SUFFIX: Readonly<Record<string, string>> = {
  'local:heart-fill': 'heart-solid',
}

const ICON_NAME_SET: ReadonlySet<string> = new Set<string>(ICON_NAMES)

/** 这个名字在名单里吗？（不在的话画不出来 —— 只有一块空白，控制台会提醒） */
export function isIconName(name: string): boolean {
  return ICON_NAME_SET.has(String(name ?? '').trim())
}

/**
 * iconify 名 → CSS 类名：`clarity:favorite-solid` → `ui-icon-favorite-solid`。
 * ⚠️ 默认是"冒号后面那一段"；**写了 `as` 别名的用它**（见 `CLASS_SUFFIX`）——
 *    别名不是装饰：查不到就会拼出一个 wxss 里不存在的类名，**图标静默不画**。
 */
export function iconClassOf(name: string): string {
  const n = String(name ?? '').trim()
  // ⭐ 先查别名表，再退回"冒号后面那一段"
  const md = CLASS_SUFFIX[n] ?? n.split(':').pop() ?? ''
  return md ? 'ui-icon-' + md : ''
}
