import { backfillWordStats } from '../src/services/word-stats'

/**
 * ⭐ 单词统计（user_word_stats）的历史回填 / 重算（prd §7.15）。
 *
 *   pnpm db:word-stats            只看：从历史已确认朗读算出会写入多少
 *   pnpm db:word-stats --apply    写回：按用户重建（清旧统计行 → 写入精确累计值）
 *
 * ⚠️ 每个用户一个事务：先删该用户的旧统计行，再写入算出来的精确累计值 ——
 *    重复跑不会把次数翻倍，词形口径改了（如去掉撇号）也不会留下旧 key。
 *    确认时的增量更新走另一条路。
 * ⚠️ 只统计已确认提交；没有逐词分 / 没有原文 / JSON 坏掉的提交会被跳过并计数。
 * ⚠️ 环境由 APP_ENV 决定（.env / .env.<mode>），与其它 scripts 一致：
 *    APP_ENV=prod pnpm db:word-stats --apply 才是动线上。
 */
const apply = process.argv.includes('--apply')

console.log(
  apply
    ? '⚠️ APPLY：会按用户重建 user_word_stats（清旧统计行 → 写入精确累计值）'
    : '（只看不改；加 --apply 才写回）',
)

const res = await backfillWordStats(apply)

console.log('扫到已确认提交：' + res.totalSubmissions + ' 条')
console.log(
  '算进统计：' + res.aggregatedSubmissions + ' 条；跳过（无逐词分 / 无原文 / 坏 JSON）：' +
    res.skippedSubmissions + ' 条',
)
console.log(
  '涉及用户：' + res.users + ' 人；词形：' + res.wordForms + ' 个；累计词次：' + res.reads,
)
console.log(apply ? '✅ 已写回 user_word_stats' : '✅ 预演完成（未写库）')
process.exit(0)
