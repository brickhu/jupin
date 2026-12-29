/**
 * ⭐ 文章 id 的**长度**（十六进制字符数）—— 与 tools/pipeline 的 articleIdOf 同一处口径。
 *
 * id = sha256(正文 trim 后) 的十六进制**前 N 位**。取 16 位 = **64 bit**：
 * 碰撞概率按生日界 ≈ N²/2^65 —— N=10⁴ 时 5×10⁻¹²、N=10⁶ 时 5×10⁻⁸，
 * 而句库的量级是 10³～10⁵，够用。
 *
 * ⚠️ 为什么这个数要放在 shared 而不是只写在 articleIdOf 里：
 *    它同时被**三处**用到 —— 派生函数（tools/pipeline）、列的宽度
 *    （apps/server 的 schema）、接口路径的正则（tools/admin）。
 *    各写一个 16 就是三处会漂的真相。
 * ⚠️ 再短就没余量了：id 同时是主键、文件名、对象存储 key、客户端缓存键，
 *    一次碰撞就是两条句子互认（而且只在写文件那一刻才发现）。
 */
export const ARTICLE_ID_LENGTH = 16

/**
 * ⭐ **提交记录 id 的长度**（十六进制字符数）。
 *
 * submissionId = sha256(`jushuo:<userId>:<articleId>:<seq>`) 的前 N 位。
 * 取 16 位 = **64 bit**（与 ARTICLE_ID_LENGTH 同值，全站 id 看起来一个样）：
 * 累计 10⁶ 次提交时碰撞概率 ~5×10⁻⁸，10⁹ 次时 ~6×10⁻² —— 撞了的表现是
 * **插入主键失败**（不是静默错数据），而句库/提交量的量级远低于 10⁹。
 * ⚠️ 刻意与 ARTICLE_ID_LENGTH **分开定义**：两者语义不同（内容 hash vs 身份 hash），
 *    改一个的长度不该悄悄改动另一个。
 * ⚠️ 改这个数会让**已有提交的 id 全部变化**（那是重新编号，不是配置）—— 见迁移 0032。
 *
 * ⚠️ 为什么放 shared：它同时被**三处**用到 —— 派生函数（services/audio-key.ts）、
 *    列的宽度（db/schema.ts）、以及接口里校验 sid 的正则（routes/media.ts / public.ts）。
 * ⚠️ 这次就是从这个不一致里发现的：**派生与正则早就是 24，只有列宽写成了 40**。
 */
export const SUBMISSION_ID_LENGTH = 16

/**
 * ⭐ **参与记录地址（`participations.id`）的长度**（十六进制字符数）。
 *
 * id = sha256(`<userId>:<articleId>`) 的十六进制**前 N 位**。取 24 位 = **96 bit**：
 * 这个量级上碰撞概率可以忽略，而且比内容/提交 id（16 位 = 64 bit）留了更多余量 ——
 * 因为它**没有"撞了会报错"的保护**：地址撞了就是两行参与互认，谁都不会红。
 *
 * ⚠️⚠️ 它必须是**派生值**，不是自增：`participations` 是重算式派生索引
 *    （`rebuildParticipations` 会整表重写）—— 自增一重建就换号，发出去的链接会指到别人。
 *    哈希出来的值重建前后逐行相等（这条是"重建前后必须一模一样"那个验收判据的一部分）。
 *
 * ⚠️ 同时被三处用到，所以放在 shared：派生函数（本包 participation-id.ts）、
 *    列的宽度（apps/server 的 schema）、以及接口里校验地址的正则（routes/participation.ts）。
 */
export const PARTICIPATION_ID_LENGTH = 24

/** 核心常量。
 * ⚠️ 所有阈值只在这里定义一处，前后端共用，不允许多处硬编码。
 */

// ⚠️ 这里原来有个 CONQUEST_THRESHOLD = 85（得分 ≥ 85 才算「攻克」）—— **已废除**。
//    新的口径：**只要参与并拿到分数，这一句就算攻克**。
//    理由：85 这条线把「我读过了」和「我读好了」切成两段，而用户看到的
//    其实是「我到底有没有拿到这一句」—— 线一划，大量刚起步的人全是零。
//    分等级的奖励以后单独设计（见 README 的产品笔记），不靠这条线。
//    ⚠️ 别再把它加回来，也别拿它当任何门槛 —— 唯一保留的 85 是下面的
//       WORD_GREEN_LINE（那管的是**词**读没读准，与攻克无关）。

/**
 * ⭐ 四档颜色分数带（全站唯一）：
 *   红  <40
 *   黄  40–59.99
 *   无色 60–84.99
 *   绿  85–100
 */
export const WORD_RED_LINE = 40
export const WORD_YELLOW_LINE = 60
export const WORD_GREEN_LINE = 85



/**
 * ⭐ 挑战额度 —— **每人每天几次，与句子无关**。
 *
 * ⚠️⚠️ 这条规则前后换过两次，两次都是因为"用户讲不清"：
 *     ① 「每 24 小时滚动冷却」—— 回答的是"你多久没来了"，
 *        用户撞上它时明明昨天刚读过，却要等满 24 小时；
 *     ② 「每句 N 次 + 2 分钟间隔」—— 每换一句就换一个数，
 *        "这句还能读几次"要一句句记，而 2 分钟间隔还专挑他正想练的时候拦。
 *     现在只剩一句：**今天还剩几次**。明天会回来，可预期，也说得清。
 *
 *
 * ⚠️ 这里原来还有两个常量 `FREE_DAILY_CHALLENGES = 1` 与
 *    `MEMBER_DAILY_CHALLENGES = 50`（免费 / 付费每天几次挑战）。
 *    2026-10 删除：**全仓零引用** —— 每天的次数限制早已完全由能量承担
 *    （每日补到 `ENERGY_DAILY_FLOOR`、每次挑战扣 `ENERGY_PER_CHALLENGE`）。
 *    ⚠️ 别再按"每天 N 次"的思路加回来：两套闸门并存时，
 *    "今天还能读几次"会有两个答案，而用户只会以为自己被坑了。
 */
/** 每日无效提交上限（超过则当天暂停提交） */
export const MAX_INVALID_PER_DAY = 3

/** 本地预检阈值 —— 一律极度宽松：放行垃圾的成本极低，误伤用户的成本是流失 */
export const PREFLIGHT = {
  /** 录音最短时长（毫秒）—— 低于此值判定为技术无效 */
  minDurationMs: 1500,
  /** 英语正常朗读语速（词/分钟），用于估算预期语音时长 */
  wpm: 150,
} as const

/**
 * ⭐ 录音参数 —— 「压缩」和「有麦克风帧」这两个要求的**唯一交集是 mp3**。
 *
 * ⚠️ 三个候选，差别是官方文档写死的（见 docs/research/miniprogram-api-constraints.md）：
 *
 *   | format | 体积（20 秒） | `frameSize` 帧回调 | 结论 |
 *   | --- | --- | --- | --- |
 *   | pcm | ~640KB | ✅ 有帧 | 波形能做，但体积太大 |
 *   | aac | ~120KB | ❌ 「暂仅支持 mp3、pcm」 | 体积小，但**波形没有数据源** |
 *   | **mp3** | **~120KB** | ✅ 有帧 | **两个都要，选它** |
 *
 * ⚠️⚠️ 为什么不能只看「接口默认值是 aac」：默认值确实最稳，但 aac 会
 *    直接把实时波形这条路堵死（一帧都收不到）。而波形回答的是
 *    「麦克风到底收到我的声音没有」—— 那是录音阶段用户唯一能自查的问题，
 *    不能为了省事把它丢掉。mp3 是同为压缩格式、又在帧回调支持名单里的那个。
 *
 * ⭐ 附带的好处：上传上来的 mp3 **本身就是存档** ——
 *    服务端不转码、不再存第二份（见 services/recording.ts），
 *    结果页的「试听」也不用再拿帧拼 WAV（mp3 两个平台都能直接播）。
 *
 * ⚠️⚠️ **mp3 模式下帧里装的是什么，至今没有真机结论** ✗
 *
 *    已知（模拟器实测）：帧是**压缩块** ⇒ 交给 decodeAudioData（它解的是
 *    **完整音频文件**）必然报 `Unable to decode audio data` ✗
 *    ⇒ 波形画不出、静音检测拿不到采样 ⇒「读完自动结束」不触发（只剩 30 秒超时）✗
 *
 *    ⭐ 但"真机上 mp3 的帧是不是也一样"——**没验过**，所以代码**运行时判**：
 *      · 按魔法字节分类（`sniffAudioContainer`）⇒ 是裸 PCM 就按 Int16 直读 ✓
 *      · 不是 PCM（压缩块 / WebM）就**不画波形、不判静音** ✓
 *          ⚠️ 绝不拿压缩字节当振幅画一条**骗人的柱子** —— 本项目踩过这个坑 ✓
 *      · 启动时打一条日志说明判定结果 ⇒ **跑一次真机就知道** ✓
 *
 * ⚠️ 为什么不干脆一直用 PCM：**上传会大 8 倍**（16k×16bit = 32KB/秒，
 *    mp3 约 4KB/秒）—— 而小程序**没有任何转码 API**（无 ffmpeg、无压缩接口）✗
 *    ⇒ 只能用纯 JS/WASM 的编码器把 PCM 压成 mp3，那要 +100KB 包体积与编码耗时，
 *      在**确认真机 mp3 帧不能用**之前不值得付这个代价 ✓
 */
export const RECORD_SPEC = {
  /**
   * ⭐ **mp3** —— **压缩 + 有帧回调的唯一交集**（aac 没有帧；wav 也没有；
   *    PCM 有帧但体积大 8 倍 ✗，而小程序没有转码 API ⇒ 不能靠它省回来）。
   * ⚠️ mp3 的帧能不能出采样**待真机确认**，代码运行时判（见文件头）✓
   */
  format: 'mp3',
  /** 16000Hz 的合法区间是 24000~96000；48000 是接口默认码率 */
  encodeBitRate: 48_000,
  /** 上传路径的兜底后缀（真实后缀优先按落盘文件的扩展名，见 lib/api/upload.ts） */
  extension: 'mp3',
  /**
   * 这个格式下 onFrameRecorded 会不会给麦克风帧（决定朗读页画不画实时波形）。
   * ⚠️ 光"有帧"不够 —— 还要求帧里装的是**采样**：PCM 是 ✓，mp3 是压缩块 ✗
   *    （这一点踩过，见文件头 ✓）
   */
  frames: true,
  /**
   * 帧大小（KB，必须是整数）—— **只影响实时波形多久更新一次**。
   * ⚠️ 与 AUDIO_SPEC.frameSizeKb（那是旧 PCM 链路的请求值）分开：
   *    mp3 下 1KB ≈ 170ms 音频，2KB 就是 ~340ms —— 后者波形明显发顿。
   */
  frameSizeKb: 1,
} as const

/**
 * ⭐ 录音**存档**格式 —— 只有**不是压缩格式的那些**才需要它。
 *
 * ⚠️ 用 RECORD_SPEC 录出来的 aac 本身就是压缩的，直接当存档用；
 *    这一条只在遇到「裸 PCM / WebM」时才生效（老客户端、老记录）。
 *    见 services/recording.ts 的 archiveRecording。
 *
 * ⚠️ 它和 AUDIO_SPEC 是两件事，别混：
 *    · AUDIO_SPEC —— 喂给引擎的规格（16k/16bit/单声道裸 PCM），**必须无损**；
 *    · 这一条     —— 存档，只要够听清，越小越好（mp3 32kbps ≈ 电话音质）。
 *
 * ⚠️ **打分不受压缩影响**：引擎拿到的是上传后立刻解码出的 16k PCM，
 *    存档是**打分之后**才生成的那一份。
 */
export const STORED_AUDIO_FALLBACK = {
  ext: 'mp3',
  mime: 'audio/mpeg',
  bitrateKbps: 32,
} as const

/** 单次评测的音频格式要求（讯飞 ISE 硬要求，不符会被判「乱读」） */
export const AUDIO_SPEC = {
  sampleRate: 16_000,
  bitDepth: 16,
  channels: 1,
  /**
   * 分析帧的采样数（1024 = 64ms）。
   * ⭐ 它与「录音 API 每次回调给多大一块」是**两个概念**，刻意解耦：
   *    回调帧多大由设备决定（实测 iPhone 请求 2KB 却给 4096 字节），
   *    需要固定长度分析时一律按这个值重新切（见 frameAudio）。
   */
  frameSamples: 1024,

  // ----------------------------------------------------------------
  // ⚠️ 传给 RecorderManager.start({ frameSize }) 的**请求值**
  //
  //    单位 KB，必须是整数；官方限制「暂仅支持 mp3、pcm」，我们用 PCM。
  //
  //    ⛔ 这**不是契约**：实测 iPhone 15 / iOS 26 请求 2KB 却拿到 4096 字节。
  //       推测是设备原生音频缓冲（iOS 常见 2048 采样 = 4096 字节）比请求值大，被向上取整。
  //       Android 尚未实测。
  //
  //    ⚠️ 所以：**不要用它推任何期望值**。曾经因为拿它当真，把正常的 4096 字节帧
  //       误判成 T2 失败。判断音频是否正确要看「每秒字节数」（见真机自检 T3+T4）。
  // ----------------------------------------------------------------
  frameSizeKb: 2,
} as const

/**
 * ⚠️ 这里原来有一个 `PRICING = { monthly, yearly }`（包月/包年价目表）——
 *    2026-09 删除：包月模型已经被「能量点 + goods 表」取代
 *    （价目表的真相在 db 的 goods 表，见 /api/user/shop/goods），
 *    而这个常量全仓库连测试都没有引用过。
 *    ⇒ 留着的唯一后果是让人以为"价格还在这里定义"。
 */

/* ------------------------------------------------------------------ */
/* ⚠️⚠️ 这里原来有一整段「成长体系」常量（GROWTH_STEP_MAX /                 */
/*    DILIGENCE_MILESTONES / DILIGENCE_YEAR / STANDOUT_EMPTY_BASELINE /   */
/*    STANDOUT_WEIGHT_BANDS）—— 它们属于**三维成长值**（自我超越 /         */
/*    坚持不懈 / 人中翘楚），而那套**已整体废除**：                        */
/*    `users` 表那三列已删、`SubmitResponse` 不再下发、端侧也不渲染。       */
/*    ⇒ 2026-10 把这五个常量删掉（源码里**零引用**，只剩这一段在误导人）。  */
/*    ⚠️ 别再按 docs/design/growth-and-energy.md 恢复它们 —— 那份设计稿    */
/*       记的就是已废除的口径。现行的累计值只有**饼干**（见 cookies.ts）。 */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* ⭐ 能量值 —— 替代「每天 N 次挑战机会」                                 */
/*    规格：docs/design/growth-and-energy.md 第 2 节                     */
/* ------------------------------------------------------------------ */

/**
 * ⭐ 能量的**上限**，也是每天补足到的值 —— 单位是**百分比**（0–100）。
 * ⚠️ 补足用 max（不是"重置"）：奖励来的能量不会被抹掉。
 */
export const ENERGY_DAILY_FLOOR = 100

/** ⭐ 每次提交评测扣除的百分比（后台静默扣，不做任何提示） */
export const ENERGY_PER_CHALLENGE = 20

/**
 * ⭐ **看一条激励视频补多少能量**（百分比）。
 * ⚠️ 承诺与实发必须同源：服务端按它发，客户端文案也按它写。
 */
export const AD_ENERGY_REWARD = 20

/* ------------------------------------------------------------------ */
/* ⭐ 商品（见 docs/design/payment-and-purchase.md）                    */
/* ------------------------------------------------------------------ */

/**
 * 商品种类 —— 决定发货时「加到哪儿」。
 * ⚠️ 加新种类要**同时**改发货分支（services/order.ts），这是唯一需要动代码的地方。
 */
export const GOODS_KIND = {
  energy: 'energy',
  /** ⭐ 无限能量包：发货写 `users.energy_infinite_until`（不是加能量点数） */
  infiniteEnergy: 'infinite_energy',
  /**
   * ⭐ 饼干充值：走微信虚拟货币「饼干」的**代币充值**（`short_series_coin`）——
   * `amount` 是买到的饼干数。⚠️ 不要和 infiniteEnergy 混：这个不入总能量，
   * 服务端确认支付后按「充值」记一笔饼干入账。
   */
  cookies: 'cookies',
  /**
   * @deprecated 解冻卡（2026-10 整体作废，prd §7.8）—— 只用来识别历史订单并拒绝发货。
   * ⚠️ 不能从类型里悄悄消失：库里可能还有这个值。
   */
  unfreeze: 'unfreeze',
} as const

export type GoodsKind = (typeof GOODS_KIND)[keyof typeof GOODS_KIND]

export interface GoodsItem {
  /** 商品码 —— 订单里存它（下单时校验在售），微信侧道具 ID 另存一列 */
  code: string
  kind: GoodsKind
  /** 发多少：能量包 = 百分比点数；无限能量包 = **生效天数**；饼干 = **饼干块数** */
  amount: number
  /** 售价，单位**分** */
  priceFen: number
  title: string
  subtitle: string
  /** 角标文案，可空 */
  badge?: string
  sort: number
}

/**
 * ⭐ 三档**无限能量包** —— 这是**首次启动写进 goods 表的种子**，不是运行时的真相。
 *
 * 单日 / 单月 / 全年 = **1 / 30 / 365 天**（固定天数，不按自然月，免得 1 月 31 日
 * 买「单月」时对不上日子）。发货写 `users.energy_infinite_until`，生效期内提交
 * 不扣能量、不写流水（prd §7.7）。
 *
 * ⚠️⚠️ 价格必须与**微信侧「道具管理」里配置的价格完全一致**：
 *    微信侧道具价格是**安卓 / iOS 双端通用**的，而且发货推送里会带 ActualPrice，
 *    发货时要拿它和订单快照对账（对不上就不发货）—— 所以两处必须是同一个数。
 *
 * ⚠️⚠️ 首档**不能低于 ¥1.00**：iOS 的 Apple 支付有「最低支付金额 1 元」的硬约束，
 *    而道具价格双端通用、不能分端定价 —— 定成 ¥0.99 的结果是**iOS 用户直接支付失败**。
 *
 * ⚠️ 落库之后**运行时以库为准**（改价不用发版）；这里的值只在缺商品时才灌。
 *
 * ⚠️ 价格**必须是整元**（priceFen % 100 == 0）：微信侧「道具管理」的导入模板明写
 *    「道具价格：需为整数，不超过 10000 元」，而道具价格是安卓/iOS 双端通用的唯一价格 ——
 *    我们这边写 ¥19.90、微信侧只能填 20 的话，发货时对账直接报 -15013。
 *    （有测试守着，见 goods.test.ts。）
 *
 * ⚠️ 商品码同时就是**微信侧道具 ID**（用户 2026-12 配置的那三个），
 *    改码 = 改道具 ID，必须两边一起改（见 services/goods.ts 的 productIdFromEnv）。
 */
export const INFINITE_ENERGY_PACKS: GoodsItem[] = [
  {
    code: 'infinite_energy_1d',
    kind: GOODS_KIND.infiniteEnergy,
    amount: 1,
    priceFen: 100,
    title: '单日无限能量包',
    subtitle: '1 天无限次提交口语测评',
    sort: 10,
  },
  {
    code: 'infinite_energy_1m',
    kind: GOODS_KIND.infiniteEnergy,
    amount: 30,
    priceFen: 2000,
    title: '单月无限能量包',
    subtitle: '30 天无限次提交口语测评',
    sort: 20,
  },
  {
    code: 'infinite_energy_1y',
    kind: GOODS_KIND.infiniteEnergy,
    amount: 365,
    priceFen: 18000,
    title: '全年无限能量包',
    subtitle: '365 天无限次提交口语测评',
    sort: 30,
  },
]

/**
 * ⭐ **饼干充值数量规则**（用户 2026-12-27 定）——
 * 最小 **100** 个，按 **100** 递增（100 / 200 / 300 / 400 …），单次最多 10000 个。
 *
 * ⚠️ `max` 是工程上的防误触 / 防滥用上限（¥100），**不是微信平台的限制**；
 *    要改大改小只需改这里（端侧输入框与服务端校验共用）。
 */
export const COOKIE_RECHARGE = {
  min: 100,
  step: 100,
  max: 10_000,
} as const

/**
 * ⭐ **饼干充值计价锚点**（用户 2026-12-27 定）—— 微信侧虚拟货币「饼干」的兑换比例
 * **1 元 : 100 饼干**；这里放 **¥1 = 100 饼干** 作为单位（最低充值量 / 计价基准）。
 *
 * ⚠️ 它**不是**道具直购：走 `short_series_coin` 代币充值 —— `amount` 是充值的
 *    虚拟货币数量（`buyQuantity`），微信侧按自己配置的兑换比例计算实付。
 *    所以它不需要 `xpayProductId`，也没有 `goodsPrice` 字段。
 * ⚠️ **充值数量可由用户选择**（必须为 `COOKIE_RECHARGE.step` 的整数倍、不少于 min）——
 *    这个 goods 行只是**单位 / 最小量**，不是唯一可买的数量。
 * ⚠️ 这是**首次启动写进 goods 表的种子**；与无限能量包一样，启动时按代码校正
 *    价格/点数/文案（不校正 enabled / xpay_product_id）。
 */
export const COOKIE_PACKS: GoodsItem[] = [
  {
    code: 'cookies_100',
    kind: GOODS_KIND.cookies,
    amount: COOKIE_RECHARGE.min,
    priceFen: 100,
    title: '饼干充值',
    subtitle: '1 元 = 100 饼干，最低 100 个起',
    sort: 40,
  },
]

/**
 * ⭐ iOS 的最低支付金额（分）—— Apple 支付的硬约束。
 * ⚠️ 所有**面向支付**的商品价格都必须 >= 它（有测试守着）。
 */
export const PAY_MIN_PRICE_FEN = 100

/* ------------------------------------------------------------------ */
/* ⭐ 奖励系统（见 docs/design/reward-system.md）                        */
/* ------------------------------------------------------------------ */

// ⚠️ 这里原来有两个常量：UNFREEZE_EVERY_DAYS（每 7 天发 1 张卡）与
//    UNFREEZE_VALID_DAYS（卡的有效期 1 年）—— 2026-10 随解冻卡整体作废（prd §7.8）。

/** 奖励规则 B 的绝对分门槛：得分必须 > max(全场最高分, 75) */
export const TOP_RECORD_FLOOR = 75

/**
 * ⚠️ 这里原来有一个 `ENERGY_REWARD_TOP_RECORD = 1`（奖励规则 B 的能量点数）——
 *    2026-09 删除：全仓库零引用（规则 B 的点数真相在 db 的 reward_rules 表，
 *    见 services/rewards.ts）。常量与配置表两份并存时，改一处不生效是最难查的那类问题。
 */
