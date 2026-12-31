/**
 * 独立 jupin skill 的构建 / 安装脚本。
 *
 *   node build.mjs              → dist/（自带打包引擎、脚本、资产、提示词、SKILL.md）
 *   node build.mjs --install    → 再安装到 ~/.agents/skills/jupin（保留/同步 env、runtime）
 *
 * ⚠️ 这个工程是**源码项目**：vendor/ 已包含句库生产所需 pipeline 与 shared 代码；
 *    安装后的 skill 只依赖 Node 运行时和系统里的 python3 / curl / ffmpeg（图像与对齐兜底），
 *    不再 import / 调用主 jushuo 工程的任何源码、pnpm 脚本或 tools/。
 */
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '../..')
const DIST = join(HERE, 'dist')
const ECDICT_SRC = join(REPO, '.cache/ecdict.json')
const INSTALL = process.argv.includes('--install')
const SKILL_DIR = process.env.JUPIN_SKILL_DIR
  ? resolve(process.env.JUPIN_SKILL_DIR)
  : join(homedir(), '.agents/skills/jupin')

/** esbuild 是构建期工具：优先用本工程的 node_modules，其次用宏仓库里已有的 esbuild */
async function loadEsbuild() {
  try {
    return await import('esbuild')
  } catch {
    return createRequire(new URL('../../apps/server/package.json', import.meta.url))('esbuild')
  }
}

async function buildDist() {
  if (!existsSync(ECDICT_SRC)) {
    throw new Error('缺少 ECDICT 索引：先在仓库根执行 pnpm content:ecdict（难度硬特征与 dict_lookup 需要）')
  }
  rmSync(DIST, { recursive: true, force: true })
  mkdirSync(join(DIST, 'scripts/engine'), { recursive: true })
  const esbuild = await loadEsbuild()
  await esbuild.build({
    entryPoints: [join(HERE, 'vendor/tools/pipeline/src/jupin-cli.ts')],
    outfile: join(DIST, 'scripts/engine/jupin.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    nodePaths: [join(REPO, 'tools/pipeline/node_modules'), join(REPO, 'node_modules')],
    banner: {
      js: 'import { createRequire as __jupinCreateRequire } from "node:module"; const require = __jupinCreateRequire(import.meta.url);',
    },
    plugins: [
      {
        name: 'jupin-shared',
        setup(build) {
          build.onResolve({ filter: /^@jushuo\/shared$/ }, () => ({
            path: join(HERE, 'vendor/packages/shared/src/index.ts'),
          }))
        },
      },
    ],
    logLevel: 'info',
  })
  cpSync(join(HERE, 'skill/SKILL.md'), join(DIST, 'SKILL.md'))
  cpSync(join(HERE, 'prompts'), join(DIST, 'prompts'), { recursive: true })
  cpSync(join(HERE, 'skill/scripts'), join(DIST, 'scripts'), { recursive: true })
  cpSync(join(HERE, 'assets'), join(DIST, 'scripts/assets'), { recursive: true })
  mkdirSync(join(DIST, '.cache'), { recursive: true })
  cpSync(ECDICT_SRC, join(DIST, '.cache/ecdict.json'))
  for (const f of ['common.sh', 'prepare.sh', 'build.sh', 'preview.sh', 'push.sh', 'weights.sh', 'weights.mjs']) {
    chmodSync(join(DIST, 'scripts', f), 0o755)
  }
  console.log('✅ dist 构建完成：' + DIST)
}

function copyReplace(src, dst) {
  rmSync(dst, { recursive: true, force: true })
  mkdirSync(dirname(dst), { recursive: true })
  cpSync(src, dst, { recursive: true, dereference: false, verbatimSymlinks: true })
}

function cloneOrCopy(src, dst) {
  rmSync(dst, { recursive: true, force: true })
  mkdirSync(dirname(dst), { recursive: true })
  try {
    execFileSync('cp', ['-cR', src, dst], { stdio: 'ignore' })
  } catch {
    cpSync(src, dst, { recursive: true, verbatimSymlinks: true })
  }
}

async function install() {
  mkdirSync(SKILL_DIR, { recursive: true })
  for (const name of ['SKILL.md', 'prompts']) {
    copyReplace(join(DIST, name), join(SKILL_DIR, name))
  }
  mkdirSync(join(SKILL_DIR, 'scripts'), { recursive: true })
  copyReplace(join(DIST, 'scripts/engine'), join(SKILL_DIR, 'scripts/engine'))
  copyReplace(join(DIST, 'scripts/assets'), join(SKILL_DIR, 'scripts/assets'))
  for (const f of ['common.sh', 'prepare.sh', 'build.sh', 'preview.sh', 'push.sh', 'weights.sh', 'weights.mjs']) {
    cpSync(join(DIST, 'scripts', f), join(SKILL_DIR, 'scripts', f))
    chmodSync(join(SKILL_DIR, 'scripts', f), 0o755)
  }
  rmSync(join(SKILL_DIR, 'engine'), { recursive: true, force: true })
  rmSync(join(SKILL_DIR, 'assets'), { recursive: true, force: true })
  // 环境变量随 skill 打包（凭据留本机，不进源码仓库）
  mkdirSync(join(SKILL_DIR, 'env'), { recursive: true })
  for (const f of ['.env', '.env.local', '.env.dev', '.env.prod']) {
    const src = join(REPO, f)
    if (existsSync(src)) {
      const dst = join(SKILL_DIR, 'env', f)
      cpSync(src, dst)
      chmodSync(dst, 0o600)
    }
  }
  // 难度硬特征与 dict_lookup 的离线词典索引：必须随 skill 一起装进去
  mkdirSync(join(SKILL_DIR, '.cache'), { recursive: true })
  cpSync(join(DIST, '.cache/ecdict.json'), join(SKILL_DIR, '.cache/ecdict.json'))
  // 强制对齐兜底环境（存在才复制；首次会占约 2GB，之后沿用）
  const alignSrc = join(REPO, '.venv-align')
  const alignDst = join(SKILL_DIR, 'scripts/runtime/align-venv')
  if (existsSync(alignSrc) && !existsSync(alignDst)) cloneOrCopy(alignSrc, alignDst)
  const modelSrc = join(REPO, '.tools/forced-align.onnx')
  const modelDst = join(SKILL_DIR, 'scripts/runtime/forced-align.onnx')
  if (existsSync(modelSrc) && !existsSync(modelDst)) {
    mkdirSync(dirname(modelDst), { recursive: true })
    cloneOrCopy(modelSrc, modelDst)
  }
  // 旧版顶层 runtime（若从早期布局迁过来）已复制到 scripts/runtime 后删除
  rmSync(join(SKILL_DIR, 'runtime'), { recursive: true, force: true })
  console.log('✅ 已安装到 skill：' + SKILL_DIR)
}

await buildDist()
if (INSTALL) await install()
