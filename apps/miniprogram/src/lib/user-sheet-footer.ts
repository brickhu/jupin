/**
 * ⭐ 用户面板底部小字：生产环境（正式版 / 体验版）显示「句拼 <线上版本号>」，
 *    本地与开发版显示「构建 <构建时刻>」用于排查旧包。
 *
 * ⚠️ 版本号在开发版为空字符串（微信平台只给正式版 / 体验版赋值）；
 *    录不到版本号时退回构建标记，绝不显示孤零零的品牌名或留白。
 */
export interface FooterLabelInput {
  env: string
  envVersion: string
  version: string
  buildTime: string
  brandName: string
  buildPrefix: string
}

export function footerLabel(input: FooterLabelInput): string {
  const releaseLike =
    input.env === 'prod' || input.envVersion === 'trial' || input.envVersion === 'release'
  const version = input.version.trim()
  if (releaseLike && version) return `${input.brandName} ${version}`
  return `${input.buildPrefix} ${input.buildTime}`
}
