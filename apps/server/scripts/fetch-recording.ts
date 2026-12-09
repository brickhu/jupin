#!/usr/bin/env tsx
/**
 * 按云存储 fileID 把一段录音拉到本地（只用于离线评测/审计，不碰生产逻辑）。
 *
 *   APP_ENV=dev STORAGE=wxcloud \
 *   WX_CLOUD_ENV_ID=dev-... COS_BUCKET=... \
 *   pnpm --filter @jushuo/server exec tsx scripts/fetch-recording.ts \
 *     'cloud://.../audio/...mp3' /tmp/user.mp3
 */
import { writeFileSync } from 'node:fs'

import { getStorage } from '../src/storage'

const fileID = process.argv[2]
const out = process.argv[3]
if (!fileID || !out) {
  console.error('用法：tsx scripts/fetch-recording.ts <cloud:// fileID> <输出路径>')
  process.exit(1)
}
const bytes = await getStorage().get(fileID)
writeFileSync(out, bytes)
console.log('已写入 ' + out + '（' + bytes.byteLength + ' 字节）')
