export type EnvName = 'local' | 'dev' | 'prod'

/**
 * 运行形态 → API/云托管环境：
 *   devtools（模拟器）→ local
 *   develop（真机调试 / 预览）→ dev
 *   trial（体验版）/ release（正式版）→ prod
 *
 * ⚠️ 模拟器优先于版本形态：即使开发者工具打开的是体验版/正式版，仍打本地。
 */
export function resolveEnvFor(platform: string, envVersion: string): EnvName {
  if (platform === 'devtools') return 'local'
  if (envVersion === 'trial' || envVersion === 'release') return 'prod'
  return 'dev'
}
