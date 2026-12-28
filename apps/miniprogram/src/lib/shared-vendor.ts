/**
 * ⭐ `@jushuo/shared` 的唯一出口（构建期 vendor）。
 *
 * ⚠️ 不要在业务代码里 import 这个文件：构建插件已把所有 `@jushuo/shared`
 *    的 import 外置成对 `lib/shared-vendor.js` 的 require，每个模块只留一份。
 * ⚠️ 这里用**相对路径**直连源码（而不是 alias），否则构建插件会把它自己也外置掉。
 *
 * ⚠️⚠️ **只导出小程序真正会 import 的运行时符号，别改回 `export *`**：
 *    esbuild 把入口的所有导出都当成“有人用”，`export *` 会把 shared 的 234 个
 *    运行时导出全打进主包（实测 68KB，其中约 51KB 是端侧用不到的评分 / 对齐 / FFT 等）。
 *    新增运行时 import 时在这里补一行；`shared-vendor.test.ts` 会拿真实 import 对账。
 */
export {
  AD_ENERGY_REWARD,
  APP_TZ_OFFSET_MINUTES,
  ARTICLE_ID_LENGTH,
  AUDIO_SPEC,
  BRAND,
  CEFR_LEVELS,
  COOKIES_PER_MAKEUP_DAY,
  COOKIES_PER_ENERGY,
  COOKIES_PER_REPAIR_DAY,
  COOKIE_RECHARGE,
  ENERGY_DAILY_FLOOR,
  ENERGY_PER_CHALLENGE,
  GOODS_KIND,
  GRAMMAR_MODIFIER_LABELS,
  GRAMMAR_PART_LABELS,
  LEXIS_KIND_LABELS,
  MAX_MAKEUP_DAYS,
  READING_SOUND_LABELS,
  RECORD_SPEC,
  REPAIR_LOOKBACK_DAYS,
  SENTENCE_PATTERN_LABELS,
  TAG_VOCABULARY,
  VOCAB_CARD_MAX_SENSES,
  VOCAB_CLIENT_CACHE_DAYS,
  VOCAB_CLIENT_CACHE_WORDS,
  VOICES,
  WORD_YELLOW_LINE,
  addDays,
  alignWordScores,
  articleEntrancePath,
  cookieRechargePriceFen,
  cookiesForEnergyRefill,
  dayKey,
  dayNumber,
  daysBetween,
  endsWithPausePunctuation,
  energyDisplay,
  energyPassExpireText,
  energyPassRemainingText,
  explainXpayError,
  formatDuration,
  formatScore,
  formatScore5,
  isArticleKnowledge,
  isArticleStudy,
  isEnergyPassActive,
  isValidCookieRechargeQuantity,
  knownTagsOf,
  makeupCostOf,
  normalizeCookieRechargeQuantity,
  normalizeLevel,
  participationEntrancePath,
  plainWordsOf,
  resolveTheme,
  samplesFromByteTimeDomain,
  sniffAudioContainer,
  splitWordBlock,
  themeFromHash,
  today,
  wordLevel,
} from '../../../../packages/shared/src/index'
