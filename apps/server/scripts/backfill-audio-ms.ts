/**
 * 回填标准音时长（命令行入口；逻辑在 `services/backfill-audio-ms.ts`）。
 *
 *     pnpm --filter @jushuo/server audio:backfill          # 只补空的
 *     pnpm --filter @jushuo/server audio:backfill --force  # 全部重量
 *
 * ⚠️ 云端容器没有 exec 通道，所以服务端还留了一个启动开关：
 *    部署时带上 `BACKFILL_AUDIO_MS=true` 跑一次，跑完把开关去掉。
 */
import { backfillAudioMs } from '../src/services/backfill-audio-ms'

await backfillAudioMs({ force: process.argv.includes('--force') })
process.exit(0)
