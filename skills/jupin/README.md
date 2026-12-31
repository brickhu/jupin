# jupin · 独立 skill 源码工程

「句库添加句子（jupin）」skill 的源码工程。构建后安装到 `~/.agents/skills/jupin/`，**安装产物自带引擎、脚本、环境变量、提示词和运行资源**；即使删除或移走 `jushuo` 仓库，skill 仍可独立运行。

## 目录

```text
skills/jupin/
├── build.mjs                 # 构建；--install 安装到 ~/.agents/skills/jupin
├── package.json              # 构建依赖声明
├── prompts/study.md          # 一次生成：英语老师定读法（行内标记）+ 一段编号学习建议
├── assets/                   # 封面裁切 / 边缘检测 / 强制对齐 Python 脚本
├── skill/
│   ├── SKILL.md              # 给操作 skill 的 AI 看的简短流程
│   ├── scripts/*.sh          # prepare / build / preview / push / weights 入口
│   └── scripts/weights.mjs   # 推荐权重管理接口客户端（list / get / set / delete）
└── vendor/                   # 本 skill 自己的句库生产管线与 shared 代码副本
```

## 构建 / 安装

构建前先在仓库根生成 ECDICT 索引（难度硬特征与 `dict_lookup` 都用它）：

```bash
pnpm content:ecdict
```

```bash
cd skills/jupin
node build.mjs              # 只构建到 skills/jupin/dist/
node build.mjs --install    # 构建并安装到 ~/.agents/skills/jupin/
```

安装会：

- 把 `vendor/` 中的管线、shared 和 npm 依赖打包为 `scripts/engine/jupin.mjs`（单文件 ESM，无仓库 import）。
- 复制脚本、`assets/`、`prompts/` 和 `SKILL.md`。
- 把仓库根的 `.cache/ecdict.json` 复制进 `dist/.cache/` 与安装后的 `.cache/ecdict.json`（缺失时构建直接失败）。
- 把仓库四份 `.env*` 复制到 `env/`（权限 600）。
- 复制强制对齐环境与模型到 `scripts/runtime/`（首次，约 2GB；已存在则沿用）。

运行数据全部落在当前工作区根目录（git 顶层；不在 git 里就取 cwd）的 `.jupin/`：草稿 / 预览在 `.jupin/` 下，音频缓存在 `.jupin/content/audio/`，TTS 缓存在 `.jupin/cache/`。`JUPIN_DATA_DIR` 可覆盖数据根。运行时不读取原仓库代码、`.env`、`node_modules` 或 pnpm 脚本。

## 运行时外部条件

JS 引擎与 npm 依赖全部自带；机器需要 Node 运行时，以及系统命令 `python3`（Pillow）、`curl`（下载封面）、`ffmpeg`（强制对齐兜底解码）。
