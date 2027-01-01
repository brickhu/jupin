/**
 * ⭐ 句拼 · 小程序界面文案 —— **唯一来源**（2026-12-29 用户定）。
 *
 * 当前只支持中文，不做 locale 切换 / 回退；以后加语言时同结构再加一份，key 不改。
 *
 * 结构：
 *   · pages / components —— WXML 绑定用的切片；页面 / 组件在初始 data 里放 `copy: COPY.pages.xxx`，
 *     WXML 只写 `{{copy.xxx}}`。不整包注入、不进 setData、不复制进 wx:for 单项。
 *   · messages —— TS 侧（toast / 弹窗 / 标签 / 错误提示）引用的文案；common 是跨模块复用的。
 *
 * ⚠️ 这里只放字符串（纯数据，可被小程序 data 序列化）；带变量的句子在 TS 里拼好再传。
 * ⚠️ 领域术语以 prd.md §12 为准，集中在上面的 TERMS；其余文案用 `${TERMS.xxx}` 引用，别重复写术语字面量。
 * ⚠️ 例外：*.json 的 navigationBarTitleText、ui-kit 演示页、注释 / 日志、服务端返回的错误文案；
 *    packages/shared 的领域常量 / 计算文案（品牌定位、知识点标签、能量包到期文案等）仍是各自单点来源；
 *    GLSL 着色器源码里的中文注释不是界面文案（守卫里显式豁免）。
 */
import { BRAND } from '@jushuo/shared'

/**
 * ⭐ 领域术语表（prd §12）—— **术语字面量只写在这里**；其余文案用 `${TERMS.xxx}` 引用。
 *
 * 改术语 = 改这一处（如把 points 从「积分」改成「经验」），页面文案 / TS 提示 / 数据切片一起变。
 * ⚠️ 这里的词是用户可见名，不是接口枚举 / 数据库值；改它们不改业务字段与接口。
 */
export const TERMS = {
  goldQuote: '金句',
  readQuote: '朗读金句',
  quoteBoard: '金句榜',
  oneScreenOneQuote: '一屏一句',
  todayChallenge: '今日挑战',
  readAloud: '朗读',
  rerecord: '重录',
  evaluate: '评测',
  energy: '能量',
  difficulty: '难度',
  points: '经验',
  cookies: '饼干',
  streak: '连战',
  makeup: '补签',
  repair: '修复',
  favorite: '收藏',
  vocabBook: '生词本',
  review: '复习',
  challengeRound: '挑战回合',
  arenaProfile: '竞技档案',
  readingChallenge: '朗读挑战',
  challenge: '挑战',
}

export const COPY = {
  // ── 组件（WXML 绑定） ──
  components: {
    // components/category-sheet/category-sheet.wxml
    categorySheet: {
      all: '全部',
      browseCategories: '分类浏览',
      others: '其它',
      searchQuotes: `搜索${TERMS.goldQuote}`,
    },
    // components/half-screen-dialog/half-screen-dialog.wxml
    halfScreenDialog: {
      close: '关闭',
      collapse: '收起',
    },
    // components/nav-bar/nav-bar.wxml
    navBar: {
      connecting: '连接中',
      join: '加入',
      joining: '加入中',
      reconnect: '重新连接',
    },
    // components/page-loading/page-loading.wxml
    pageLoading: {
      loadingPlain: '加载中',
    },
    // components/player/player.wxml
    player: {
      attemptPrefix: '第',
      attemptSuffix: `次${TERMS.challenge}`,
      bestPrefix: '最佳：',
      bestRecord: '最佳战绩',
      browseHint: `滑动切换${TERMS.goldQuote}，点击单词发音，长按词典`,
      checkEnergyCost: `本次检测消耗20%${TERMS.energy}`,
      checking: '口语检测中...',
      followChallengeSlogan: `跟读${TERMS.goldQuote}，${TERMS.challenge}上榜`,
      keepBest: '保留最佳战绩',
      originalAudioFailed: '原声加载失败',
      pendingResultPrefix: '待确认战绩：',
      recordingTip: `录音中，${TERMS.readAloud}完句子自动结束`,
      retry: '重试',
      stopRecording: '结束录音',
      submitCheck: '提交检测口语',
      submitCheckEnergy: `提交检测将消耗20%${TERMS.energy}`,
      thisChallenge: `本次${TERMS.challenge}`,
      unreadSuffix: '条未读',
      updateBest: '更新最佳战绩',
    },
    // components/profile-form/profile-form.wxml
    profileForm: {
      age: '年龄',
      agree: '我已阅读并同意',
      agreementTitle: '《录音采集协议》',
      bioLabel: '简介',
      bioPlaceholder: '介绍一下自己（选填）',
      datePlaceholder: '年/月/日',
      gender: '性别',
      nickname: '昵称',
      nicknamePlaceholder: '10个字内',
      tapToChoose: '点击选择',
    },
    // components/quote-share/quote-share.wxml
    quoteShare: {
      shareQuote: `分享${TERMS.goldQuote}`,
    },
    // components/sentence-list/sentence-list.wxml
    sentenceList: {
      loadingEllipsis: '正在加载…',
      noMore: '没有更多了',
      pullUpMore: '上拉加载更多',
      retry: '重试',
    },
    // components/user-sheet/user-sheet.wxml
    userSheet: {
      buildPrefix: '构建',
      cookies: TERMS.cookies,
      points: TERMS.points,
      streak: TERMS.streak,
    },
    // components/word-score-sheet/word-score-sheet.wxml
    wordScoreSheet: {
      listenMine: '听我这一遍',
      listenStandard: '听标准',
      mispronouncedSounds: '读不准的音',
      noSyllableDetail: '这个词没有音节 / 音素明细（mock 引擎或历史数据）',
      readWrong: '读错',
      syllable: '音节',
    },
    // components/word-sheet/word-sheet.wxml
    wordSheet: {
      addToVocab: `加入${TERMS.vocabBook}`,
      aiMeaning: 'AI 释义',
      cannotAddYet: '暂不可加入',
      examples: '例句',
      joiningEllipsis: '加入中…',
      loading: '加载中…',
      mnemonic: '助记',
      removeFromVocab: `从${TERMS.vocabBook}移除`,
      removing: '移除中…',
      ukPhoneticPrefix: '英 /',
      usPhoneticPrefix: '美 /',
    },
    // components/word-speak-toast/word-speak-toast.wxml
    wordSpeakToast: {
      loadingWordPronounce: '正在加载单词发音',
      playingWordPronounce: '正在播放单词发音',
    },
  },
  // ── 页面（WXML 绑定） ──
  pages: {
    // pages/index/index.wxml
    index: {
      backToRecommended: '回到推荐',
      envPrefix: '当前环境：',
      retry: '重试',
    },
    // pages/join/join.wxml
    join: {
      confirmJoin: '确认加入',
      joinApp: '加入句拼',
      reviewLoginLink: '使用审核账号登录',
    },
    // pages/leaderboard/leaderboard.wxml
    leaderboard: {
      listenLeaderboard: '听读排行榜',
      newestParticipants: '最新参与',
      noScoresYet: '还没有人在这句上留下成绩',
      retry: '重试',
    },
    // pages/leaderboard/newest.wxml
    leaderboardNewest: {
      loading: '加载中…',
      loadMore: '加载更多',
      newestParticipants: '最新参与',
      noParticipantsYet: '还没有人参与这一句',
      retry: '重试',
    },
    // pages/me/collection/collection.wxml
    meCollection: {
      favoriteSentences: `${TERMS.favorite}的句子`,
      noFavorites: `还没有${TERMS.favorite}`,
    },
    // pages/me/cookies/cookies.wxml
    meCookies: {
      balance: '余额',
      cookies: TERMS.cookies,
      cookiesRule: `${TERMS.cookies}通过${TERMS.readAloud}句子获得，可用于${TERMS.streak}${TERMS.makeup} / ${TERMS.repair}，${TERMS.energy}补给。`,
      ledger: '流水',
      loadEarlier: '加载更早的',
      loading: '加载中…',
      minPrefix: '最少',
      noLedgerHint: '还没有流水 —— 读一句并确认成绩就会有',
      pricePrefix: '应付 ¥',
      recharge: '充值',
      rechargeAmount: '充值数量',
      rechargeNow: '立即充值',
      rechargeStepMiddle: '个，按',
      recharging: '充值中…',
      retry: '重试',
      stepSuffix: '递增',
    },
    // pages/me/edit-user/edit-user.wxml
    meEditUser: {
      editProfile: '修改资料',
      save: '保存',
    },
    // pages/me/energy/energy.wxml
    meEnergy: {
      activePrefix: '当前生效中 ·',
      balance: '余额',
      buyInfinitePass: `购买无限${TERMS.energy}包`,
      cookiesNotEnough: `${TERMS.cookies}不够`,
      cookiesRefillPrefix: `吃${TERMS.cookies}补给至`,
      cookieUnit: `块${TERMS.cookies}`,
      eatCookies: `吃${TERMS.cookies}`,
      energy: TERMS.energy,
      energyDailyPrefix: '每次口语测评消耗',
      energyDailySuffix: `% 的${TERMS.energy}，每日 24 点自动恢复${TERMS.energy}至`,
      energyFull: `${TERMS.energy}已经是满的`,
      energyLedger: `${TERMS.energy}流水`,
      energyLedgerHint: `看每一笔${TERMS.energy}是怎么来、怎么没的`,
      exchanging: '兑换中…',
      full: '已满',
      infiniteEnergyNoDeduct: `无限${TERMS.energy}生效期间，提交口语测评不消耗${TERMS.energy}，也不产生流水；`,
      infiniteEnergyTip: `在无限${TERMS.energy}包生效期内可无限次数提交口语测评`,
      infinitePassNote: `无限${TERMS.energy}包不会自动续费；提前续费从当前截止日往后叠加`,
      ledger: '流水',
      playing: '播放中…',
      refillEnergyCostPrefix: `补足当前${TERMS.energy}条需消耗`,
      retry: '重试',
      sandboxNotice: '当前是沙箱环境（测试）—— 不会真扣钱，道具也未必真发货',
      watchAd: '看广告',
      watchAdRefillPrefix: '看广告补给+',
    },
    // pages/me/energy/ledger.wxml
    meEnergyLedger: {
      energyLedger: `${TERMS.energy}流水`,
      loadEarlier: '加载更早的',
      loading: '加载中…',
      noEnergyLedger: `还没有${TERMS.energy}流水 —— 提交一次口语测评就有记录`,
      retry: '重试',
    },
    // pages/me/makeup/makeup.wxml
    meMakeup: {
      availableCookies: `可用${TERMS.cookies}`,
      back: '返回',
      cookies: TERMS.cookies,
      cookiesShortPrefix: `${TERMS.cookies}不足，还差`,
      dayUnit: '天',
      getCookies: `去获取${TERMS.cookies}`,
      lastRead: '上次已读',
      makeup: TERMS.makeup,
      makeupDays: `${TERMS.makeup}天数`,
      makeupHint: `${TERMS.makeup}后，今天再读一句，${TERMS.streak}才会继续。`,
      missedDays: '漏掉的天',
      paying: '支付中…',
      perDay: '每天',
      remainingAfterPay: '支付后剩余',
      retry: '重试',
      settlementDetails: '结算明细',
      shortBy: '还差',
      totalAmount: '合计',
    },
    // pages/me/notifications/notifications.wxml
    meNotifications: {
      loadEarlierNotifications: '加载更早的通知',
      loading: '加载中…',
      markAllRead: '全部已读',
      noNotifications: '还没有通知',
      notifications: '通知',
      notificationsEmptyHint: `别人给你点赞或关注你、你关注的人读了新句子、你的${TERMS.readAloud}被超越时，会出现在这里`,
      processing: '处理中…',
      retry: '重试',
      unreadSuffix: '条未读',
    },
    // pages/me/orders/orders.wxml
    meOrders: {
      empty: '还没有订单',
      emptyHint: `购买无限${TERMS.energy}包或充值${TERMS.cookies}后，订单会出现在这里`,
      join: '去加入句拼',
      loadEarlier: '加载更早的订单',
      loading: '加载中…',
      loadFailed: '订单加载失败',
      loginHint: '请先登录或加入句拼后查看订单',
      orders: '我的订单',
      orderNoPrefix: '订单号：',
      retry: '重试',
      reviewLogin: '使用审核账号登录',
      statusClosed: '已关闭',
      statusFailed: '支付失败',
      statusPaid: '已支付',
      statusPending: '待支付',
      statusRefunded: '已退款',
      cookiesTitle: `${TERMS.cookies}充值`,
      infiniteEnergyTitle: `无限${TERMS.energy}包`,
      orderTitle: '订单',
    },
    // pages/join/login.wxml
    joinLogin: {
      failed: '登录失败，请重试',
      login: '登录',
      loggingIn: '登录中…',
      passwordPlaceholder: '密码',
      title: '审核账号登录',
      usernamePlaceholder: '账号',
    },
    // pages/legal/voice.wxml
    legalVoice: {
      title: '录音采集协议',
      updatedLabel: '更新日期：',
      effectiveLabel: '生效日期：',
      intro: `本协议是你与成都如晤科技有限公司（以下简称“我们”）就你的${TERMS.readAloud}录音采集与处理达成的独立协议。我们仅采集你的${TERMS.readAloud}录音，不采集、不提取声纹，也不进行声纹识别或身份认证。请在使用录音功能前仔细阅读；只有你主动点击录音并同意本协议后，我们才会采集你的录音。`,
      s1Title: '一、我们收集的录音信息',
      s1Body: `你主动开启麦克风后录制的英语${TERMS.readAloud}音频、录音时长，以及基于该音频生成的评分、逐词反馈和成绩。我们不会采集、提取或存储你的声纹，也不进行声纹识别或身份认证；不会收集与你使用录音功能无关的通讯录、位置或相册信息。`,
      s2Title: '二、处理目的与用途',
      s2Body: `我们仅将录音用于提供英语${TERMS.readAloud}评分、生成发音与流利度反馈、保存你的成绩并展示本句榜单；你参与后，本句榜单中的其他用户可收听被采纳的录音，你可以在最佳战绩页逐句关闭。我们不会将录音用于声纹身份认证、广告定向或其他与上述目的无关的用途。`,
      s3Title: '三、录音采集方式与处理流程',
      s3Body: '录音由你主动点击录音后通过微信麦克风接口采集；点击提交评分后，录音会先上传到我们的服务器，并发送给第三方语音服务商进行转写与发音评分，评分结果会保存到你的账号下。我们不会在未同意、未点击录音的情况下采集录音。',
      s4Title: '四、保存与删除',
      s4Body: '我们会使用位于中华人民共和国境内的云服务保存录音。被采纳为你的最佳成绩的录音会随该成绩保存；未确认的录音会暂时保留，直到你确认、重新录制或系统清理；已确认但未超过前高的录音、评分失败的录音会按规则删除。你撤回授权或申请删除后，我们会停止相应处理并在核验身份后删除或匿名化；法律法规另有规定的除外。',
      s5Title: '五、第三方服务',
      s5Body: '为实现语音转写和评分，我们可能向科大讯飞股份有限公司、阿里云计算有限公司提供你的录音及必要的评分参数；腾讯云提供存储和云服务。我们要求这些服务商仅为上述目的处理录音，不得用于其他用途。除本条及法律法规要求外，我们不会向第三方提供你的录音。',
      s6Title: '六、你的权利与撤回方式',
      s6Body: '你可以通过本协议末尾的联系方式，申请查阅、复制、更正或删除你的录音，也可以撤回授权。撤回授权后，在你重新同意前，你将无法继续录音，但可以继续浏览内容、听标准音和查看已有成绩；撤回不影响撤回前基于你的同意已进行的处理。若你未满十四周岁，请在监护人陪同下阅读并在监护人同意后使用录音功能。',
      s7Title: '七、录音在榜单中的展示',
      s7Body: '你可以在每句的「最佳战绩」页，通过「允许别人收听这条录音」开关决定这一句被采纳的录音是否允许别人在榜单中收听。该开关默认开启，只作用于这一句，不影响其他句子。关闭后，其他人在榜单点击这条录音时会看到「用户未开放这条语音」，也无法通过榜单接口获取它；你本人仍可回听。带语音分享生成的战绩卡片及其回流播放不受这个开关影响。',
      s8Title: '八、协议更新',
      s8Body: '本协议更新后，我们会以页面提示等方式重新征得你的同意；未同意新版本的，不会采集新的声音信息。',
      s9Title: '九、联系我们',
      s9Body: '运营者：成都如晤科技有限公司\n联系邮箱：brickhu@126.com',
    },
    // pages/me/participations/participations.wxml
    meParticipations: {
      noParticipations: '还没有参与过',
      readSentences: `读过的${TERMS.goldQuote}`,
      retry: '重试',
    },
    // pages/me/points/points.wxml
    mePoints: {
      loadEarlier: '加载更早的',
      loading: '加载中…',
      myPoints: `我的${TERMS.points}`,
      noPointsLedger: `还没有${TERMS.points}流水 —— 确认一次${TERMS.readAloud}成绩或完成一次生词${TERMS.review}就会有`,
      points: TERMS.points,
      pointsLedger: `${TERMS.points}流水`,
      pointsRule: `每次确认${TERMS.readAloud}成绩、完成生词${TERMS.review}都会累积${TERMS.points}；只增不减、不可花。`,
      retry: '重试',
    },
    // pages/me/repair/repair.wxml
    meRepair: {
      afterRepair: `${TERMS.repair}后`,
      availableCookies: `可用${TERMS.cookies}`,
      back: '返回',
      cookies: TERMS.cookies,
      cookiesShortPrefix: `${TERMS.cookies}不足，还差`,
      currentStreak: `当前${TERMS.streak}`,
      dayUnit: '天',
      getCookies: `去获取${TERMS.cookies}`,
      paying: '支付中…',
      pendingRepairDate: `待${TERMS.repair}日期`,
      perDay: '每天',
      remainingAfterPay: '支付后剩余',
      repairDays: `${TERMS.repair}天数`,
      repairSettle: `${TERMS.repair}结算`,
      retry: '重试',
      shortBy: '还差',
      totalAmount: '合计',
      totalPrefix: '共',
    },
    // pages/me/streak/streak.wxml
    meStreak: {
      continuousBattle: '连续战斗',
      cookies: TERMS.cookies,
      currentStreak: `当前${TERMS.streak}`,
      dayUnit: '天',
      goRepair: `去${TERMS.repair}`,
      longestStreak: '历史最长',
      quickRepair: `快速${TERMS.repair}`,
      repairDay: `${TERMS.repair}日`,
      repairHint: `点漏读日，可一次${TERMS.repair}整段遗漏。`,
      repairWindowPrefix: `仅可${TERMS.repair}最近`,
      repairWindowSuffix: '天内的遗漏',
      restoredTo: '恢复为',
      retry: '重试',
      streak: TERMS.streak,
      streakRecord: `${TERMS.streak}记录`,
      today: '今天',
      weakReadClickable: '漏读 · 可点',
      weekdayFri: '五',
      weekdayMon: '一',
      weekdaySat: '六',
      weekdaySun: '日',
      weekdayThu: '四',
      weekdayTue: '二',
      weekdayWed: '三',
    },
    // pages/me/vocab/vocab.wxml
    meVocab: {
      added: '已添加',
      masteredMiddle: '个掌握，',
      reviewButton: `${TERMS.review}生词`,
      reviewableSuffix: `个生词待${TERMS.review}`,
      retry: '重试',
      toMasterSuffix: '个待掌握',
      vocabBook: TERMS.vocabBook,
      vocabCountSuffix: '个生词',
      vocabHint: `读句子时长按任意单词，点「加入${TERMS.vocabBook}」`,
    },
    // pages/me/vocab-list/vocab-list.wxml
    meVocabList: {
      mastered: '已掌握',
      notMastered: '未掌握',
      retry: '重试',
      vocabEmpty: `${TERMS.vocabBook}还是空的`,
      vocabHint: `读句子时长按任意单词，点「加入${TERMS.vocabBook}」`,
      vocabList: '生词列表',
    },
    // pages/me/word-stats/word-stats.wxml
    meWordStats: {
      avgColumn: '平均分',
      countColumn: '读过',
      countSuffix: '次',
      emptyHint: `确认一次${TERMS.readAloud}后，这里会出现你读过的单词、累计次数和平均分`,
      emptyTitle: '还没有读过的单词',
      retry: '重试',
      sortHint: `只统计已确认的${TERMS.readAloud}；按平均分从低到高排序`,
      summaryTitle: '我读过的单词',
      title: '单词统计',
      totalReadsUnit: '次',
      totalWordsUnit: '个单词',
      wordColumn: '单词',
    },
    // pages/me/vocab-review/vocab-review.wxml
    meVocabReview: {
      backToVocab: `回${TERMS.vocabBook}`,
      choiceCorrect: '选择正确',
      choiceWrong: '选择错误',
      correct: '正确',
      countErrorSuffix: '，错误',
      finishReview: `完成${TERMS.review}`,
      nextOne: '继续下一个',
      retry: '重试',
      retrySettle: '重试结算',
      saving: '保存中…',
      settling: '结算中…',
      viewResult: '查看结果',
      vocabQuizPrompt: '听发音，选出正确的单词',
    },
    // pages/personal-best/index.wxml
    personalBestIndex: {
      back: '返回',
      bestRecord: '最佳战绩',
      noRecordYet: '这一句还没有战绩',
      retry: '重试',
      shareBest: '分享最佳战绩',
      showRecording: '允许别人收听这条录音',
    },
    // pages/profile/profile.wxml
    profile: {
      bio: '个人简介',
      cookies: TERMS.cookies,
      fans: '粉丝',
      follow: '关注',
      followed: '已关注',
      join: '加入',
      last7Days: '近 7 日表现',
      notJoinedYet: '还没加入句拼',
      points: TERMS.points,
      profilePage: '个人主页',
      retry: '重试',
      scoreUnit: '分',
      sentenceUnit: '句',
      share: '分享',
      streak: TERMS.streak,
      summary: '概要',
      you: '你',
    },
    // pages/search/index.wxml
    searchIndex: {
      clearSearch: '清空搜索词',
      search: '搜索',
      searchQuotes: `搜索${TERMS.goldQuote}`,
    },
    // pages/sentence/index.wxml
    sentenceIndex: {
      browseAll: `浏览全部英文${TERMS.goldQuote}`,
      category: '分类',
      cefrLevelNote: '（参考CEFR等级定义）',
      connectorPrefix: '连接词',
      favoriteCount: `${TERMS.favorite}次数`,
      goRead: '去跟读这一句',
      grammar: '语法',
      grammarUnderstanding: '语法理解',
      howToRead: '怎么读',
      keyVocabAndPhrases: '重点词汇与短语',
      levelLabel: `${TERMS.difficulty}等级`,
      libraryEmpty: `暂时没有可浏览的英文${TERMS.goldQuote}`,
      libraryHeading: `英文${TERMS.goldQuote}跟读`,
      libraryIntro: '读原句、看译文，适合英文跟读、影子跟读和英文口语练习。',
      modifierPrefix: '（修饰',
      nextPage: '下一页',
      originalLabel: '英文原句',
      participantCount: '参与人数',
      playCount: '播放次数',
      practiceHint: '点「去跟读这一句」开始英文跟读；熟练后用影子跟读练英文口语的连贯表达。',
      prevPage: '上一页',
      pronunciationTips: '发音技巧',
      quoteSource: `${TERMS.goldQuote}出处`,
      readingBreakdown: `${TERMS.readAloud}拆解`,
      readingTips: `${TERMS.readAloud}技巧`,
      retry: '重试',
      sentenceBreakdown: '句型拆解',
      shareSentence: `分享${TERMS.goldQuote}`,
      standardDemo: '标准示范',
      structurePrefix: '结构：',
      studyAdvice: '知识点',
      translationLabel: '中文译文',
      vocabAndPhrases: '词汇与短语',
    },
    // pages/tag/tag.wxml
    tag: {
      emptyTag: '这个分类下还没有句子',
      refresh: '刷新',
    },
    // pages/topplayer/index.wxml
    topplayerIndex: {
      retry: '重试',
      siteLeaderboard: `${TERMS.points}排行榜`,
      totalPeopleSuffix: '人上榜',
      totalPrefix: '共',
    },
  },
  // ── TS 侧消息 / 标签 ──
  messages: {
    // app.ts
    app: {
      maybeNoticeEnergyRestoredTitle: `⚡️${TERMS.energy}已恢复至100%`,
      onLaunch: '当前基础库没有 wx.cloud',
    },
    common: {
      addAvatar: '添加头像',
      adLoadFailed: '广告加载失败，稍后再试',
      adPlaying: '广告播放中…',
      ageUnit: '岁',
      andMorePrefix: '还有 ',
      appUser: '句拼用户',
      audioDownloadFailed: '音频下载失败',
      audioReadFailed: '音频读取失败',
      audioUrlFailed: '音频地址获取失败',
      buyInfinitePass: `购买无限${TERMS.energy}包`,
      cancel: '取消',
      cannotListenRecording: '无法收听录音',
      cannotPlay: '放不出来',
      confirmPayPrefix: '确认支付 ',
      cookiesShortBy: `${TERMS.cookies}还差 `,
      cookieSuffix: ` ${TERMS.cookies}`,
      countSuffix: ' 个',
      coverDownloadFailed: '封面下载失败',
      dailySlogan: ' · 每天读一句，AI 给你打分',
      day: '日',
      days0: '0天',
      daysLaterSuffix: ' 天后',
      daySpace: '日 ',
      daySuffix: ' 天',
      daysUnit: '天',
      devDeployHint: '\n如果刚更新过功能，请先部署 dev 后端。',
      dictMissingPrefix: '词典没取到：',
      dictVoice: '词典发音',
      energyAlreadyFull: `${TERMS.energy}已经是满的`,
      faq: '常见问题',
      goMakeup: `去${TERMS.makeup}`,
      gotIt: '知道了',
      homePageSuffix: ' 的句拼主页',
      iGotIt: '我知道了',
      infiniteEnergyActivated: `无限${TERMS.energy}已开通`,
      infiniteEnergyActive: `无限${TERMS.energy}生效中，无需补充`,
      joinChallenge: `参与${TERMS.challenge}`,
      justNow: '刚刚',
      likeFailed: '点赞失败，请重试',
      loadFailed: '加载失败',
      loadingPlain: '加载中',
      loadTimeoutRetry: '加载超时，点重试',
      makeup: TERMS.makeup,
      minutesUnit: '分',
      missingWordsSuffix: ` 个单词，请重新${TERMS.readAloud}`,
      month: '月',
      myPronunciation: '我的发音',
      no: '否',
      noArticleSpecified: '没有指定是哪一句',
      noNickname: '未设置昵称',
      noPointsYet: `还没有人获得${TERMS.points}`,
      noScoreDetail: '这个词没有评分明细',
      noSegmentedRecording: '这一遍没有分段录音',
      noSentencesYet: '句库里还没有句子',
      noStandardAudio: '这一句没有标准音',
      omissionPrefix: '漏读 ',
      operationFailed: '操作失败',
      operationsAdjustment: '运营调整',
      ordinalPrefixSpace: '第 ',
      originalAudioFailed: '原声加载失败',
      participantsOnlyAudio: '需要参与后才能收听',
      payDeviceUnsupported: '当前设备暂不支持小程序虚拟支付，请改用 iPhone、Android 或 Windows 微信',
      payFailed: '支付失败',
      payIosSandboxUnsupported: 'iPhone 暂不支持虚拟支付沙箱环境，请使用 Android / Windows 开发版测试，或在 iPhone 上使用正式支付环境',
      payMacHint: 'Mac 微信客户端暂不支持小程序虚拟支付。请在你自己的 iPhone 或 Android 手机上打开句拼，再自行选择商品下单。',
      payMacUnsupported: 'Mac 微信客户端暂不支持小程序虚拟支付',
      payNoResult: '支付没有返回结果 —— 如果已经付款了，稍等片刻会到账；',
      payPhoneTitle: '请在手机端下单',
      paySuccessDelayed: '支付成功，到账可能要一会儿 —— 稍后会自动到账',
      pieceUnit: '块',
      playFailed: '播放失败',
      pluginVoice: '插件发音',
      querying: '查询中…',
      rankedPrefix: '位列第',
      receivedPlus: '已到账 +',
      recharge: '充值',
      recordGone: '这条战绩不在了',
      recordingCannotPlay: '这个词的录音放不出来',
      recordingFailed: '录音失败，请重试',
      recordingGone: '录音已经不在了',
      recordingHidden: '用户未开放这条语音',
      recordingNotPassed: '这条录音没通过检测',
      recordingPlayFailed: '这段录音播不出来',
      repairPlanExpired: `这个${TERMS.repair}方案已失效，请返回刷新后再试`,
      replenishEnergy: `补充${TERMS.energy}`,
      requestFailed: '请求失败',
      retryIfUnpaid: '没付款的话可以重试',
      reviewToday: `今天${TERMS.review}`,
      reviewVocab: `${TERMS.review}生词`,
      reward: '奖励',
      serverDisconnected: '没连上服务器',
      sfxReadFailed: '音效读取失败',
      standardAudioUnavailable: '标准音取不到',
      standardPronunciation: '标准发音',
      step1: '第 1 步',
      stressRead: '重读',
      todaySpace: '今天 ',
      totalChallenges: `累计${TERMS.challenge}`,
      unfavorited: `已取消${TERMS.favorite}`,
      unknown: '未知',
      unknownReason: '未知原因',
      uploadFailed: '上传失败',
      usVoice: '美',
      vocabEmptyHint: `${TERMS.vocabBook}还是空的。回到句子，长按任意单词就能加入。`,
      weakRead: '弱读',
      wxacodeEmpty: '小程序码是空的',
      wxacodeLoadFailed: '小程序码图片没加载出来，请重试',
      wxAdUnsupported: '当前微信版本暂不支持广告，升级微信后再试',
      wxPayUnsupported: '当前微信版本不支持虚拟支付（需要基础库 2.19.2 及以上）—— 请升级微信后重试',
      year: '年',
      yes: '是',
      zeroScore: '0分',
    },
    components: {
      // components/best-share/best-share.ts
      bestShare: {
        bestShareMenusLabel: '分享最佳战绩',
        bestShareMenusLabel2: '分享最佳战绩及语音',
      },
      // components/category-sheet/category-sheet.ts
      categorySheet: {
        otherMenusText: `${TERMS.points}排行榜`,
        otherMenusText2: '关于句拼',
      },
      // components/nav-bar/nav-bar.ts
      navBar: {
        onRetryIdentityTitle: '连不上服务，稍后再试',
      },
      // components/player/player.ts
      player: {
        buildSlide: '位列 ',
        onRecorderDoneMessage: '录音没保存下来',
        playMessage: '标准音没准备好',
      },
      // components/profile-form/profile-form.ts
      profileForm: {
        genderOptions: '不填',
        genderOptions2: '男',
        genderOptions3: '女',
        onSubmit: '头像上传失败',
        onSubmit2: '保存失败，请重试',
        Value: '保存',
      },
      // components/quote-share/quote-share.ts
      quoteShare: {
        quoteShareMenusLabel: `转发${TERMS.goldQuote}给好友`,
        quoteShareMenusLabel2: `生成${TERMS.goldQuote}分享卡`,
      },
      // components/sentence-list/sentence-list.ts
      sentenceList: {
        Value: '这里还没有句子',
      },
      // components/ui-avatar-picker/ui-avatar-picker.ts
      uiAvatarPicker: {
        syncActionLabel: '修改头像',
      },
      // components/user-sheet/user-sheet.ts
      userSheet: {
        CookiesText: '0块',
        menuText: `我的跟读`,
        menuText2: `喜欢的${TERMS.goldQuote}`,
        menuText3: `生词${TERMS.review}`,
        menuText4: '读过的单词',
        menuText5: '个人主页',
      },
      // components/user-voice/user-voice.ts
      userVoice: {
        onTap: '我的录音',
        onTapMessage: '没有录音地址',
        onTapMessage2: '这段录音已经不在了',
      },
      // components/word-sheet/word-sheet.ts
      wordSheet: {
        onAccent: '美音',
        onAccent2: '英音',
        onToggleVocab: `已加入${TERMS.vocabBook}`,
        onToggleVocab2: `已在${TERMS.vocabBook}里`,
        onToggleVocab3: '移除失败，再试一次',
        onToggleVocab4: '加入失败，再试一次',
        onToggleVocabTitle: `已从${TERMS.vocabBook}移除`,
        success: '英',
      },
    },
    lib: {
      // lib/api/client.ts
      apiClient: {
        containerDiag: 'wx.cloud.init 成功',
        containerDiag2: 'wx.cloud.init 失败：',
        containerDiag3: 'wx.cloud.init 未执行',
        containerDiag4: '基础库 ',
        containerDiag5: ' 版 · ',
        containerFailure: '云托管调用失败',
        containerFailure2: '云托管通道不可用（底层报错原文「',
        containerFailure3: '」）—— 多半是手机微信的基础库低于 2.23.0：',
        containerFailure4: '① 把手机微信升级到最新版；',
        containerFailure5: '② 在小程序后台「设置 → 功能设置 → 基础库最低版本设置」填 2.23.0 或更高。',
        exhaustedError: '打分还在进行中（长句要十几秒），再点一次「提交检测」即可拿到结果 —— 不会重复计费',
        exhaustedError2: '服务正在启动中（云托管冷启动要十几秒），请再试一次',
        handleResponse: '（不是本服务的响应）',
        handleResponse2: '正在打分',
        noContainerHint: '当前环境没有 wx.cloud.callContainer —— 这条通道要基础库 ≥ 2.23.0，',
        noContainerHint2: '或 wx.cloud.init() 没成功。请把手机微信升级到最新，',
        noContainerHint3: '并在小程序后台「设置 → 功能设置 → 基础库最低版本设置」填 2.23.0 或更高。',
        text: '登录已过期',
      },
      // lib/api/dict.ts
      apiDict: {
        lookupWord: '查词失败',
        lookupWordError: '空词',
        lookupWordError2: '词典里查不到这个词',
      },
      // lib/api/upload.ts
      apiUpload: {
        success: '上传响应不是合法 JSON：',
        uploadAudio: '还没拿到用户 id，请稍后重试',
        uploadAudio2: `本次提交的 attemptId 不合法，请${TERMS.rerecord}一次`,
      },
      // lib/audio/mic-recorder.ts
      audioMicRecorder: {
        requestStop: '录音没有正常结束，请重试',
      },
      // lib/audio/play.ts
      audioPlay: {
        playAudioUrl: '没有音频源',
        playAudioUrl2: '失败（',
      },
      // lib/audio/recorder.ts
      audioRecorder: {
        recorderErrorText: '需要麦克风权限：请在「设置」里允许后重试',
        recorderErrorText2: '麦克风正被别的应用占用，稍后再试',
        recorderErrorText3: '录音已取消',
      },
      // lib/audio/tts.ts
      audioTts: {
        speak: '这个词没有可发音的内容',
        success: '合成了但没拿到音频文件，请再试一次',
        ttsErrorText: '发音请求太频繁，稍后再试',
        ttsErrorText2: '网络不太好，稍后再试',
        ttsErrorText3: '这个词合成不出来（语言不支持）',
        ttsErrorText4: '这个词合成不出来（内容格式不支持）',
        ttsErrorText5: '合成服务出错，稍后再试',
        ttsErrorText6: '取不到这个词的发音：',
      },
      // lib/audio/webaudio.ts
      audioWebaudio: {
        decodeAudio: '音频解码失败：',
        decodeCue: '音效解码失败：',
        playVoice: '录音播放失败',
        playWebAudioCue: '音效播放失败',
        success: '音频数据为空',
        success2: '音频下载为空',
        success3: '音效数据为空',
      },
      // lib/audio/wechatsi.ts
      audioWechatsi: {
        pluginHint: '同声传译插件没生效：请在微信公众平台「设置 → 第三方设置 → 插件管理」里添加「微信同声传译」，再重新编译',
      },
      // lib/auth.ts
      auth: {
        authRetryHint: '没连上服务器，检查网络后再点一次',
        listenPromptConfirmText: '确认加入',
        listenPromptContent: '加入句拼后才能收听其他用户的录音',
        listenPromptTitle: '需要加入后才能收听',
        promptJoinConfirmText: '加入',
        promptJoinContent: '该功能需要加入句拼后才能继续使用',
        promptJoinTitle: '请加入后继续',
      },
      // lib/canvas-card-export.ts
      canvasCardExport: {
        exportOffscreenCard: '页面分享画布不可用',
        exportOffscreenCard2: '离屏画布创建失败',
        exportOffscreenCard3: '离屏画布导出为空',
        exportOffscreenCard4: '卡片导出为空（图片解不开）',
        fail: '卡片写入失败',
        fail2: '读不到卡片文件',
        fail3: '卡片图片解不开',
      },
      // lib/check-tip.ts
      checkTip: {
        checkTipOf: '，你已经打败',
        checkTipOf2: '%的读友啦',
        checkTipOf3: ' 等单词的发音还有改善空间',
        checkTipOf4: '这一句的每个词都读得很稳',
        checkTipOf5: '，点击单词可查看详情。',
        praiseOf: '很棒',
        praiseOf2: '非常棒',
        praiseOf3: '不错',
        praiseOf4: '继续加油',
      },
      // lib/check-view.ts
      checkView: {
        bestRankTextOf: '，共',
        bestRankTextOf2: '人参与',
        bestSubtitleOf: '次',
        bestSubtitleOf2: '次，最高得分从第',
        bestSubtitleOf3: `次${TERMS.challenge}中产生`,
        checkInfoRowsOf: ' 次',
        checkInfoRowsOfLabel: '提交时间',
        checkInfoRowsOfLabel2: `${TERMS.evaluate}引擎`,
        checkInfoRowsOfLabel3: `第几次${TERMS.challenge}`,
        checkInfoRowsOfLabel4: '录音时长',
        compareViewOf: `首次${TERMS.challenge}，确认最佳战绩`,
        compareViewOf2: '超越前高 ',
        compareViewOf3: ' 分，更新最佳战绩',
        compareViewOf4: '未破前高，最佳战绩保留',
        engineLabelOf: `有道语音${TERMS.evaluate}`,
        engineLabelOf2: `讯飞语音${TERMS.evaluate}`,
        engineLabelOf3: 'Mock 测试引擎',
      },
      // lib/cover-cache.ts
      coverCache: {
        saveTemp: '封面保存失败',
        success: '封面 HTTP ',
      },
      // lib/flashies-steps.ts
      flashiesSteps: {
        cookieFlowStep: `${TERMS.cookies}+`,
        cookieFlowStepContent: `${TERMS.cookies}可以补充${TERMS.energy}及${TERMS.streak}天数`,
        flowStepWarnings: 'steps 为空：至少需要一步',
        flowStepWarnings2: ' 步缺 title（必填）',
        flowStepWarnings3: ' 步缺 scene（必填：cookie / trophy / flame / infinity）',
        flowStepWarnings4: ' 步的 confirm.callback 会被丢掉（steps 过 WXML 数据层会序列化）—— 回调请用 bind:confirm',
        infiniteEnergyFlashStepTitle: `无限${TERMS.energy}激活`,
        pointsFlowStep: `您的总${TERMS.points}已更新为`,
        pointsFlowStep2: '每次确认成绩都会累积，只增不减',
        pointsFlowStep3: `${TERMS.points}+`,
        rankMessageOf: `你是第一个${TERMS.challenge}者`,
        rankMessageOf2: '这次你垫底啦，建议重读！',
        rankMessageOf3: '厉害，你打败了',
        rankMessageOf4: '%的读友',
        rankMessageOf5: '不错啊，你打败了',
        rankMessageOf6: '个读友',
      },
      // lib/leaderboard-view.ts
      leaderboardView: {
        leaderboardCardOf: '上榜',
        myStandingOf: '你的最佳得分',
        myStandingOf2: '，位列第',
        myStandingOfCtaText: '重读一次，再次冲榜',
        myStandingOfText: '你还没有参与这一句',
        newestRowOf: '发起第',
        newestRowOf2: `次${TERMS.challenge}，最佳战绩`,
      },
      // lib/mic.ts
      mic: {
        guideToSettingCancelText: '算了',
        guideToSettingConfirmText: '去设置',
        guideToSettingContent: `${TERMS.readAloud}要有声音才能评分。请在设置里打开「麦克风」后重试。`,
        guideToSettingTitle: '需要麦克风权限',
      },
      // lib/player.ts
      player: {
        playTrack: '标准音',
        playTrack2: '音频加载失败',
      },
      // lib/play-item.ts
      playItem: {
        loadPlayItemInfo: '这一句没有 id',
        loadPlayItemInfo2: '句子详情取不到',
      },
      // lib/reader-label.ts
      readerLabel: {
        readerLabelOf: '暂无人跟读',
        readerLabelOf2: '人跟读',
        readerLabelOf3: '跟读过',
        readerLabelOf4: '等',
        readerLabelOf5: '人跟读',
      },
      // lib/route.ts
      route: {
        failTitle: '打开搜索失败',
      },
      // lib/score-parts.ts
      scoreParts: {
        partHintText: '标准偏低：重音、节奏和语调还不自然',
        partHintText2: '精确偏低：有几个音素不对，跟着音标单独纠',
        partHintText3: '流利偏低：词与词之间卡顿多，先顺下来再求准',
        partMetaLabel: '标准',
        partMetaLabel2: '精确',
        partMetaLabel3: '流利',
      },
      // lib/share-best.ts
      shareBest: {
        shareBestRecord: '生成分享卡失败，请稍后再试',
        shareBestRecordTitle: '这一句还没有战绩',
        shareBestRecordTitle2: '正在生成分享卡',
        shareBestRecordTitle3: '暂时不能分享',
      },
      // lib/share-card-canvas.ts
      shareCardCanvas: {
        drawAvatar: '句',
        drawQr: '小程序码',
        drawShareCard: '的句拼:',
      },
      // lib/share-card-export.ts
      shareCardExport: {
        exportShareCardLabel: '战绩卡',
      },
      // lib/share-card-files.ts
      shareCardFiles: {
        writeQuoteCardFile: '句子 id 不合法，写不了卡片',
        writeQuoteCardFile2: '本地目录不可用，写不了卡片',
      },
      // lib/share-image-menu.ts
      shareImageMenu: {
        fail: '分享失败',
        openShareImageMenuTitle: '长按图片可保存 / 转发',
      },
      // lib/share-qr.ts
      shareQr: {
        ensureArticleQrFile: '这一句没有地址，生成不了小程序码',
        ensureShareQrFile: '这条战绩没有地址，生成不了小程序码',
        fail: '小程序码写入失败',
      },
      // lib/share-quote-run.ts
      shareQuoteRun: {
        shareQuoteCard: `生成${TERMS.goldQuote}卡失败，请稍后再试`,
        shareQuoteCardLabel: `${TERMS.goldQuote}卡`,
        shareQuoteCardTitle: `${TERMS.goldQuote}卡生成中`,
        shareQuoteCardTitle2: '暂时不能生成',
      },
      // lib/share-thumb.ts
      shareThumb: {
        buildShareThumb: `${BRAND.shareTagline} →`,
        fail: '分享缩略图写入失败',
      },
      // lib/streak-nudge.ts
      streakNudge: {
        streakNudgeOf: ` 天可以补 —— ${TERMS.makeup} `,
        streakNudgeOf10: ' 天还在 —— 从今天开始新的一根',
        streakNudgeOf11: '从今天开始新的一根',
        streakNudgeOf2: ' 点就能接上',
        streakNudgeOf3: ` 天可以补（${TERMS.makeup} `,
        streakNudgeOf4: ' 点）—— 再不来就补不了了',
        streakNudgeOf5: `${TERMS.makeup} `,
        streakNudgeOf6: ' 点就能接上 —— 明天起就只能重新开始了',
        streakNudgeOf7: `${TERMS.streak}还连着，读一句就续上`,
        streakNudgeOf8: '读一句就开个头',
        streakNudgeOf9: '不过你最长的 ',
        streakNudgeOfTitle: '昨天没读 · 断了 1 天',
        streakNudgeOfTitle2: '断了 2 天',
        streakNudgeOfTitle3: '断了 3 天 · **今天是最后一天**',
        streakNudgeOfTitle4: '今天还没读',
        streakNudgeOfTitle5: `${TERMS.streak}重来了`,
      },
      // lib/submit-hint.ts
      submitHint: {
        submitHintOf: ' 个单词，读错 ',
        submitHintOf2: '读错 ',
        submitHintOf3: ' 个单词，建议重试',
        submitHintOfText: '读得有点慢，建议重读一遍后提交',
        submitHintOfText2: `${TERMS.readAloud}完整，点击提交 AI 检测并打分`,
      },
      // lib/time.ts
      time: {
        agoText: ' 分钟前',
        agoText2: '昨天 ',
        joinedAtText: '加入于',
      },
      // lib/time-text.ts
      timeText: {
        relTimeText: '分钟前',
        relTimeText2: '小时前',
        relTimeText3: '天前',
        relTimeText4: '个月前',
        relTimeText5: '年前',
      },
      // lib/voice-feedback.ts
      voiceFeedback: {
        feedbackCopyText: '太惊艳了！',
        feedbackCopyText2: '很标准！',
        feedbackCopyText3: '很流利！',
        feedbackCopyText4: '很精确！',
        feedbackCopyText5: '还不错！',
        feedbackCopyText6: '继续加油！',
      },
      // lib/word-score-detail.ts
      wordScoreDetail: {
        dpLabelInsertion: '多读',
        dpLabelMispronunciation: '发音不准',
        dpLabelNormal: '发音正常',
        dpLabelOmission: '漏读',
        dpLabelRepetition: '重复读',
        stressLabelOf: '普通',
        wordScoreViewOf: '没有这一词的评分',
        wordScoreViewOf2: '读成 /',
        wordScoreViewOf3: '重音 ',
        wordScoreViewOf4: '参考重音 ',
        wordScoreViewOf5: '实际重音 ',
        wordScoreViewOf6: '音素（分数 / 对错 / 读成 / 重音 / 时间）',
        wordScoreViewOf7: '音素（讯飞音标，括号内为 gwpp，低于 -4 判读错）',
      },
    },
    pages: {
      // pages/index/index.ts
      index: {
        applyConfirmResult: '未破前高，继续加油！',
        failFlashies: '闪屏加载失败',
        failTitle: '打开分类失败',
        flashiesViewsOf: ' 步',
        onOpenAbout: '关于',
        onOpenFaqContent: `点底部胶囊开始录音，读完会自动结束。\n确认成绩后按分数得${TERMS.cookies}；${TERMS.energy}与战绩在「我的」里看。`,
        onWordPlay: '原声',
        onWordPlayTitle: '这个单词没播出来，再试一次',
        onWordScorePlay: '这一遍的录音还没准备好',
        openSharedInvite: '你还没有参与过',
        openSharedInvite2: `再次${TERMS.challenge}这一句`,
        openSharedInvite3: `参与${TERMS.challenge}这一句`,
        openSharedInvite4: '这条战绩加载失败',
        showConfirmFlow: TERMS.streak,
        showConfirmFlowContent: '连续战斗，继续保持',
        showFlashiesWhenReady: 'flashies-three 分包组件未就绪',
      },
      // pages/index/player-controller.ts
      indexPlayerController: {
        bounceEnd: '加载失败，请稍后重试',
        bounceEndFeedDetail: '等运营上几句，或者先去句库看看',
        confirmCheck: '没有可确认的成绩',
        confirmCheck2: '更新战绩失败',
        emptyCategorySuffix: '这个类别没有句子',
        feed: '这一句加载失败',
        feed2: '句子加载失败',
        feedFeedDetail: '网络不太好，点重试再拉一次',
        fetchFirstPageFeedError: '句库加载失败',
        loadLockedFeedError: '这一句打不开',
        onStateChange: '这是第一条',
        onStateChange2: '最后一条啦',
        openPending: '没有待确认的成绩',
        openPending2: '还在检测中，请稍候',
        pollOnce: '句子检测不合法',
        pollOnce2: '检测失败，重试一次',
        precheck: '这次只录到 ',
        precheck2: ' 秒，太短了 —— 请完整读一遍',
        precheck3: '好像没读完，建议重新读一遍',
        precheck4: '这段录音大部分是静音 —— 请靠近麦克风，完整读一遍',
        precheck5: '几乎没有收到声音 —— 检查麦克风后重新读一遍',
        promptEnergyContent: `每次检测需要 20% ${TERMS.energy}。去补充${TERMS.energy}后再提交。`,
        promptEnergyTitle: `${TERMS.energy}不足`,
        promptInvalid: '部分单词没读对',
        promptInvalid2: '录音不合法，无法检测',
        promptInvalidConfirmText: '抹除录音',
        requestRecording: '你有',
        requestRecording2: `天没有打卡，可用${TERMS.cookies}${TERMS.makeup}保持${TERMS.streak}记录`,
        requestRecordingTitle: `${TERMS.makeup}提醒`,
        retryAudio: '原声还是取不到',
        submit: '提交失败，请重试',
        toggleFav: `已${TERMS.favorite}`,
        toggleFav2: `${TERMS.favorite}没成功`,
      },
      // pages/join/join.ts
      join: {
        failTitle: '返回首页失败，请重试',
        onFailedTitle: '加入失败',
        successTitle: '恭喜你成为句拼的一员',
      },
      // pages/leaderboard/leaderboard.ts
      leaderboard: {
        load: '榜单加载失败',
        onWordLongPress: '词块评分加载失败',
      },
      // pages/leaderboard/newest.ts
      leaderboardNewest: {
        load: '最新参与加载失败',
      },
      // pages/me/cookies/cookies.ts
      meCookies: {
        conquerLabel: `重读${TERMS.challenge}`,
        conquerLabel2: `${TERMS.challenge}新句`,
        onRecharge: '已按 100 的整数倍调整为 ',
        onRechargeTitle: '暂时不能充值',
        reasonTextStreakMakeup: `${TERMS.makeup}${TERMS.streak}`,
        reasonTextStreakRepair: `${TERMS.repair}${TERMS.streak}`,
      },
      // pages/me/edit-user/edit-user.ts
      meEditUser: {
        onFailed: '保存失败',
        onSavedTitle: '资料修改成功',
      },
      // pages/me/energy/energy.ts
      meEnergy: {
        deliverAdReward: '稍后再试',
        onAdClosedTitle: `要看完整个视频才有${TERMS.energy}哦`,
        onBuy: ' 点',
        onBuyTitle: '这个档位暂时买不了',
        onExchange: `扣除${TERMS.cookies} `,
        onExchange2: ' 块',
        onExchange3: '将扣除',
        onExchange4: `块${TERMS.cookies}，将${TERMS.energy}补足到`,
        onExchange5: `%，剩余${TERMS.cookies}`,
        onExchange6: `${TERMS.energy}补充到`,
        onExchange7: `${TERMS.cookies}不够补满（要 `,
        onExchange8: ' 块）',
        onExchange9: '兑换失败',
        onExchangeConfirmText: '确认',
        onHelp: '每次口语测评消耗 ',
        onHelp2: `% ${TERMS.energy}。`,
        onHelp3: '每日 24 点自动恢复到 ',
        onHelp4: '%，用不完不会清零。',
        onHelp5: `你正在无限${TERMS.energy}生效期内：截止 `,
        onHelp6: `，提交不消耗${TERMS.energy}。`,
        onHelp7: '看广告可补 ',
        onHelp8: `%；吃${TERMS.cookies}可一次补满。`,
        onHelpTitle: `${TERMS.energy}规则`,
        retryPendingClaims: '补发了 ',
        retryPendingClaims2: ` 点${TERMS.energy}`,
      },
      // pages/me/energy/ledger.ts
      meEnergyLedger: {
        reasonTextAdReward: '看视频',
        reasonTextChallengeHold: `${TERMS.challenge}消耗`,
        reasonTextChallengeRelease: `${TERMS.challenge}失败退回`,
        reasonTextDailyTopup: '每日补足',
        reasonTextExchange: `吃${TERMS.cookies}兑换`,
      },
      // pages/me/lib/ad-energy.ts
      meLibAdEnergy: {
        adClaimFailedText: `看完广告了，但${TERMS.energy}还没到账 —— 稍后会自动重试，到账后会通知你`,
        adClaimErrorFallback: `${TERMS.energy}还没到账，稍后会自动重试`,
        adNoFill: '暂时没有合适的广告',
        adReviewing: '广告正在审核中',
        adRejected: '广告已被驳回',
        adBanned: '广告位已被封禁',
        adClosed: '广告位已关闭',
        adServiceError: '广告服务异常',
        adParamError: '广告参数错误',
        adUnitInvalid: '广告单元无效',
        adInternalError: '广告服务内部错误',
        adUnknown: '广告加载失败',
        adUnknownCodePrefix: '广告加载失败（错误码 ',
        adUnknownCodeSuffix: '）',
        adNetworkError: '网络异常，请检查网络后重试',
        adTimeout: '广告加载超时，请稍后再试',
        adNotLoaded: '广告还没准备好，请稍后再试',
        adPendingToast: `${TERMS.energy}到账处理中，到账后会通知你`,
        adRewardPromiseText: '观看完整视频可补 ',
        adRewardPromiseText2: `% ${TERMS.energy}`,
        adRewardToast: `${TERMS.energy}补给`,
        adRewardToast2: '慢一点，稍后再试',
        adRewardToast3: `账号状态异常，${TERMS.energy}未到账`,
      },
      // pages/me/lib/makeup-page.ts
      meLibMakeupPage: {
        makeupFailureTextOf: `今天已经读过了 —— ${TERMS.makeup}要在读之前做`,
        makeupFailureTextOf2: '现在没有断档，不用补',
        makeupFailureTextOf3: '断太久了，接不上 —— 从今天重新开始吧',
        makeupFailureTextOf4: `，去获取${TERMS.cookies}后再${TERMS.makeup}`,
        makeupFailureTextOf5: '现在补不了',
        makeupTimelineOf: '已读',
        makeupTimelineOf2: '今天待读',
        makeupUnavailableTextOf: `今天已经读过了，${TERMS.makeup}要在读之前做`,
        makeupUnavailableTextOf2: '断档超过 3 天，只能从今天重新开始',
        makeupUnavailableTextOf3: `当前没有断档，无需${TERMS.makeup}`,
      },
      // pages/me/lib/points-view.ts
      meLibPointsView: {
        pointLedgerLabelOf: `${TERMS.points}奖励`,
        pointReasonTextReadConfirm: TERMS.readingChallenge,
        pointReasonTextVocabReview: `背单词${TERMS.review}`,
      },
      // pages/me/lib/repair-view.ts
      meLibRepairView: {
        repairFailureTextOf: `，去获取后再${TERMS.repair}`,
        repairFailureTextOf2: `现在无法${TERMS.repair}`,
        repairPlanDatesTextOf: '共 ',
      },
      // pages/me/makeup/makeup.ts
      meMakeup: {
        onPay: `已${TERMS.makeup} `,
        onPay2: ` 天，${TERMS.streak}接上了`,
        onPay3: `${TERMS.makeup}失败`,
      },
      // pages/me/notifications/notifications.ts
      meNotifications: {
        load: '通知加载失败',
      },
      // pages/me/participations/participations.ts
      meParticipations: {
        myChallengeCountOf: `你累计${TERMS.challenge}`,
        myChallengeCountOf2: '次',
        sentenceReadersOf: '累计',
        sentenceReadersOf2: '人跟读',
        toRowLabel: '准确度',
        toRowLabel2: '流利度',
        toRowLabel3: '标准度',
        toRowLabel4: '完整度',
      },
      // pages/me/repair/repair.ts
      meRepair: {
        DaysText: '0 天',
        load: `${TERMS.repair}后，这 `,
        load2: ' 天记为已读。',
        onPay: `${TERMS.streak}已恢复为 `,
        onPay2: `${TERMS.repair}失败`,
      },
      // pages/me/streak/streak.ts
      meStreak: {
        monthText: ' 年 ',
        monthText2: ' 月',
        RepairPerDayText: `200 ${TERMS.cookies} / 天`,
      },
      // pages/me/vocab-list/vocab-list.ts
      meVocabList: {
        onMaster: '已标为掌握',
        onMaster2: `已恢复${TERMS.review}`,
        onRemove: '移出失败',
        onRemoveConfirmText: '移出',
        onRemoveContent: `移出后，这个词的${TERMS.review}记录也会一起删掉。`,
        onRemoveTitle: `移出${TERMS.vocabBook}`,
        onRemoveTitle2: '已移出',
      },
      // pages/me/vocab-review/vocab-review.ts
      meVocabReview: {
        empty: '暂时没有到期的生词',
        leaveAfterSettle: `${TERMS.points} +`,
        leaveAfterSettle2: ' 已到账',
        leaveAfterSettle3: `${TERMS.review}完成`,
        load4: `${TERMS.review}生词 (`,
        settleAndFinish: '结算失败，点重试',
        submitAnswer: '没保存成功，点重试',
      },
      // pages/personal-best/index.ts
      personalBestIndex: {
        load: '战绩没取到，请重试',
        visibilityFailed: '设置失败，请重试',
        visibilityOff: '本句榜单已隐藏录音',
        visibilityOn: '本句录音已允许榜单收听',
      },
      // pages/profile/profile.ts
      profile: {
        loadNickname: '还没加入句拼',
        onFollowTapTitle: '网络不太好，请再试一次',
        onWeekHelp: `每天获得的${TERMS.points}，按北京时间自然日汇总。${TERMS.readAloud}${TERMS.points}归提交当天，背单词${TERMS.points}归结算当天。`,
        onWeekHelp2: '橙线是 TA，灰线是你。',
        onWeekHelpTitle: '近 7 日表现',
      },
      // pages/profile/lib/profile-view.ts
      profileLibProfileView: {
        weekday: '一',
        weekday2: '二',
        weekday3: '三',
        weekday4: '四',
        weekday5: '五',
        weekday6: '六',
      },
      // pages/search/index.ts
      searchIndex: {
        emptyPrompt: `输入关键词搜索${TERMS.goldQuote}`,
        emptyResult: '没有找到相关句子',
        errorText: '搜索失败',
      },
      // pages/sentence/index.ts
      sentenceIndex: {
        documentTitleFallback: `英文跟读｜${TERMS.goldQuote}`,
        documentTitlePrefix: '英文跟读',
        documentTitleSeparator: '｜',
        libraryLoad: `英文${TERMS.goldQuote}加载失败`,
        libraryPagePrefix: '第',
        libraryPageSuffix: '页',
        libraryTitle: `英文${TERMS.goldQuote}跟读｜英文口语与影子跟读素材`,
        load: '句子详情加载失败',
        loadError: '这一句没有正文',
      },
      // pages/sentence/sentence-view.ts
      sentenceSentenceView: {
        readingChunksOf: '重读：',
        readingChunksOf2: '弱读：',
        readingChunksOf3: '句尾降调收住',
        readingChunksOf4: '读完停一拍',
      },
      // pages/tag/tag.ts
      tag: {
        applyTag: '全部',
        onLoadMore: '加载更多失败',
      },
      // pages/topplayer/index.ts
      topplayerIndex: {
        loadBoard: `${TERMS.points}排行榜加载失败`,
      },
      // pages/topplayer/lib/site-leaderboard-view.ts
      topplayerLibSiteLeaderboardView: {
        pointsLeaderboardRows: `${TERMS.challenge}者`,
        pointsLeaderboardRows2: ` ${TERMS.points}`,
        siteLeaderboardTabsEmptyTextDay: `今天还没有人获得${TERMS.points}`,
        siteLeaderboardTabsEmptyTextMonth: `本月还没有人获得${TERMS.points}`,
        siteLeaderboardTabsEmptyTextWeek: `本周还没有人获得${TERMS.points}`,
        siteLeaderboardTabsHintTextDay: `按今天（0:00 起）获得的${TERMS.points}排序`,
        siteLeaderboardTabsHintTextMonth: `按本月（1 日 00:00 起）获得的${TERMS.points}排序`,
        siteLeaderboardTabsHintTextTotal: `按全部时间累计的${TERMS.points}排序`,
        siteLeaderboardTabsHintTextWeek: `按本周（周一 00:00 起）获得的${TERMS.points}排序`,
        siteLeaderboardTabsLabelDay: '日榜',
        siteLeaderboardTabsLabelMonth: '月榜',
        siteLeaderboardTabsLabelTotal: '总榜',
        siteLeaderboardTabsLabelWeek: '周榜',
      },
    },
    subpackages: {
      // subpackages/flashies/components/flashies-three/index.ts
      flashiesComponentsFlashiesThreeIndex: {
        mountScene: '找不到 3D canvas 节点',
        mountScene2: '3D canvas 无法获取 WebGL 上下文',
        mountScene3: 'HUD 初始化失败：',
        mountScene4: '3D 舞台初始化失败：',
        noteRenderError: '3D 渲染异常：',
        retryStage: '（已重试 ',
        retryStage2: ' 次）',
        startMountWatchdog: '闪屏挂载超时（',
        startTransit: '转场启动失败：',
        translate: '当前没有正在显示的流程：先 show(view) 再 translate(view)',
      },
      // subpackages/flashies/components/flashies-three/ui.ts
      flashiesComponentsFlashiesThreeUi: {
        createHudUI: '当前基础库不支持 wx.createOffscreenCanvas（HUD 无法绘制）',
        createHudUI2: 'HUD 离屏画布创建失败',
        createHudUI3: 'HUD 离屏画布无法获取 2D 上下文',
      },
      // subpackages/flashies/components/flashies-three/view.ts
      flashiesComponentsFlashiesThreeView: {
        defaultTip: '确认信息后继续',
        normalizeView: '不支持的 scene "',
        normalizeView2: '"（只支持 cookie / trophy / flame / infinity / points）',
        normalizeViewError: 'view 必须是对象',
        normalizeViewError2: 'cursor 必填：每次 show/translate 都要传字符串（如 "第 1 步"，不带总步数）',
      },
    },
  },
}
