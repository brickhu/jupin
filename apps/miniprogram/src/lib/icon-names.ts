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
  'local:sound-mute', // 句子屏 播放原声（图标来自 .icons.json）
  'local:user-voice', // 用户声音播放（<user-voice> 组件；图标来自 .icons.json）
  'local:favarite-outline', // 句子屏 收藏（未收藏）
  'local:favirite-fill', // 句子屏 收藏（已收藏）
  'local:info', // 句子屏 详情
  'local:checked', // 已参与胶囊/战绩 已完成（图标来自 .icons.json）
  'local:spinner', // 进行中旋转指示（口语检测中等；图标来自 .icons.json）
  'local:share', // 句子屏 分享
  'local:more-h', // 句子屏 浏览态动作排「查看句子详情」（收藏 / 分享之后；图标来自 .icons.json 的 <more-h>）
  'local:re-try', // 重录 / 重读挑战 / 重新调整（recorded 右侧、pb 中部、browsing 快捷录音；图标来自 .icons.json）
  'local:arrow-left', // 返回（导航栏 / recorded 与 pb 底部左侧按钮；图标来自 .icons.json）
  'local:leaderboard', // 句子屏 排行榜 / 首页分类面板「用户排行榜」（图标来自 .icons.json）
  'local:search', // 首页导航标题后的搜索入口（图标来自 .icons.json）
  'local:stop-fill', // 录音中「结束录音」（图标来自 .icons.json，避免与 mdi:stop 撞名）
  'local:yes', // 已录态「提交检测口语」（图标来自 .icons.json）
  'local:ai', // 待确认测评胶囊左侧（AI；图标来自 .icons.json）
  'local:checked-outline', // 待确认测评胶囊右侧（空心勾；图标来自 .icons.json）
  'mdi:play', // 卡片/结果页 播放
  'mdi:loading', // 音频按钮 loading（旋转的弧）
  'mdi:stop', // 金句卡 停止
  'mdi:chevron-right', // 卡片/排名行 进入
  'mdi:chevron-left', // 导航栏 返回
  'mdi:share-variant', // 结果页 分享
  'mdi:heart-outline', // 结果页 点赞
  'mdi:home', // 导航栏 / 用户面板 我的主页
  'mdi:target', // 用户面板 参与场次
  'mdi:clipboard-text-outline', // 用户面板 我的挑战
  'mdi:fire', // 用户面板菜单 连战记录
  'mdi:bell-outline', // 用户面板 通知
  'mdi:check', // 金句卡 已参与角标（右下角圆形勾）
  'mdi:reload', // 已录态 重录（右侧圆形按钮）
  'mdi:pencil-outline', // 用户面板 昵称旁的「修改资料」铅笔
  'mdi:book-open-outline', // 用户面板 菜单「读过的句子」
  'mdi:star-four-points-outline', // 待确认出分面板 头部闪光图标
  'mdi:volume-high', // 读过的句子卡片 录音时长前的喇叭
  'material-symbols:mic-outline', // 参与区 try/retry · 麦克风 20×20
  'material-symbols:undo', // 参与区 recoded/checking/scored · 重录（↺）14×14
  'material-symbols:play-arrow', // 参与区 三态共用 · 试听我的录音 14×14
  'material-symbols:check', // 参与区 recoded · 确认提交 14×14
  'material-symbols:progress-activity-sharp', // 参与区 checking · 转圈 24×24
  'material-symbols:arrow-forward-ios', // 参与区 scored · 进入（›）12×12
  'mdi:lightning-bolt', // 能量页 余额环中间（普通能量）
  'mdi:infinity', // 能量页 无限能量（余额环与商品图标）
  'mdi:help-circle-outline', // 能量页 余额卡右侧「能量规则」帮助
  'mdi:magnify', // 标签页 搜索框左侧的放大镜
  'mdi:close', // 标签页 清空搜索 / 分享面板关闭
  'mdi:tag-outline', // 首页「看全部标签」入口
  'mdi:download', // 分享战绩面板「保存卡片」
  'mdi:image-multiple-outline', // 分享战绩面板「朋友圈」
  'clarity:favorite-line', // 竞技场 收藏（未收藏）
  'clarity:favorite-solid', // 竞技场 收藏（已收藏）
] as const

export type IconName = (typeof ICON_NAMES)[number]

/**
 * ⚠️ 与 `ICON_NAMES` **同序**的类名后缀（生成物）。
 * ⭐ 存在的理由：类名**不总是**"冒号后面那一段"—— 写了别名的图标不是。
 *    测试拿它与 `icons.wxss` 里真实定义的类名逐一对账。
 */
export const ICON_CLASSES = ['sound-mute', 'user-voice', 'favarite-outline', 'favirite-fill', 'info', 'checked', 'spinner', 'share', 'more-h', 're-try', 'arrow-left', 'leaderboard', 'search', 'stop-fill', 'yes', 'ai', 'checked-outline', 'play', 'loading', 'stop', 'chevron-right', 'chevron-left', 'share-variant', 'heart-outline', 'home', 'target', 'clipboard-text-outline', 'fire', 'bell-outline', 'check', 'reload', 'pencil-outline', 'book-open-outline', 'star-four-points-outline', 'volume-high', 'ms-mic', 'ms-undo', 'ms-play', 'ms-check', 'ms-loading', 'ms-arrow', 'lightning-bolt', 'infinity', 'help-circle-outline', 'magnify', 'close', 'tag-outline', 'download', 'image-multiple-outline', 'favorite-line', 'favorite-solid'] as const

/** ⭐ 只有**写了别名**的图标才出现在这里；没写的就是冒号后面那一段 */
const CLASS_SUFFIX: Readonly<Record<string, string>> = {
  'material-symbols:mic-outline': 'ms-mic',
  'material-symbols:undo': 'ms-undo',
  'material-symbols:play-arrow': 'ms-play',
  'material-symbols:check': 'ms-check',
  'material-symbols:progress-activity-sharp': 'ms-loading',
  'material-symbols:arrow-forward-ios': 'ms-arrow',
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
