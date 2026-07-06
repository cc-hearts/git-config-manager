# Git Config Manager

集中管理多个本地项目的 Git 配置信息（`user` / 签名 / 编辑器 / 行为等），支持配置档案一键应用到任意项目。基于 Electron + Vite + Vue 3 + Ant Design Vue（antdv-next）构建，深色工作台风格。

## 功能

- **项目管理**：把多个本地 Git 仓库登记到侧边栏，统一查看与切换。
  - 添加 / 移除 / 刷新项目
  - 显示当前分支、`origin` 远程地址
- **项目配置（local）**：以友好的表单编辑单个仓库的 `git config`
  - **常用配置**：按「身份 / 签名 / 编辑器 / 行为 / 网络」分组，覆盖 `user.name`、`user.email`、`user.signingkey`、`commit.gpgsign`、`gpg.format`、`core.editor`、`pull.rebase`、`push.default`、`init.defaultBranch`、`credential.helper` 等高频项
  - **本地 vs 继承全局**：自动展示某项是「本地设置」「继承自全局」还是「未设置」，可一键清除本地覆盖回退到全局
  - **全部配置**：表格列出该仓库所有 local 配置项，支持搜索 / 新增 / 编辑 / 移除
  - **原始文件**：只读查看 `.git/config` 原文，可在 Finder 中定位
- **全局配置（global）**：同样的表单与表格管理 `~/.gitconfig`
- **配置档案（Profiles）**：把一组配置（如「公司账号」「个人账号」「SSH 签名」）保存为档案
  - 一键应用到任意项目的 local 配置
  - **批量应用到多个项目**：选中多个仓库一次性写入
  - **导入 / 导出**：导出全部档案为 JSON 文件，换机迁移后导入（同名档案自动更新，不同名新增）
  - 可从某个项目导入现有配置生成档案

所有项目列表与档案持久化在 `~/.git-config-manager/` 目录下的 JSON 文件中（桌面端与 CLI 共用同一份数据，完全互通），git 配置通过调用本地 `git config` 读写，不会修改你的源码。

## 命令行（CLI）

除了桌面应用，本项目还提供 `gcm` 命令行工具，与桌面端共用 `~/.git-config-manager/` 数据，可在脚本 / SSH / 远程环境中使用。

### 安装

```bash
pnpm install
pnpm build:cli            # 产出 dist/cli.js
pnpm link --global        # 全局注册 gcm 命令（或 npm link）
```

也可不全局安装，直接用 `pnpm cli ...` 或 `node dist/cli.js ...`。

### 常用命令

```bash
# 配置读写（默认当前仓库 local；-g 全局；-p 指定项目）
gcm config set user.name "Carl"             # 写入当前仓库
gcm config set user.email carl@x.com -g      # 写入全局
gcm config get user.email                    # 读单个值（仅输出值，便于管道）
gcm config list                              # 列出当前仓库所有配置
gcm config unset user.name                   # 移除
gcm config fields                            # 查看常用字段参考

# 项目登记
gcm projects add [path]                      # 登记（默认当前目录）
gcm projects list
gcm projects remove <id|path|.>
gcm projects refresh [.]                     # 刷新分支/远端信息

# 配置档案
gcm profile create work -e user.name=Carl -e user.email=carl@x.com -d "工作账号"
gcm profile create forked --from-project .   # 从当前仓库 local 配置生成档案
gcm profile list
gcm profile show work
gcm profile apply work                       # 应用到当前仓库
gcm profile apply work . ../other-repo       # 批量应用到多个项目
gcm profile export ./profiles.json           # 导出（缺省输出到 stdout）
gcm profile import ./profiles.json           # 导入（按名称合并）
gcm profile delete work
```

`-p <path|id|.>` 可指定任意项目（`.` 表示当前目录，也可传已登记项目 ID）；`-s <local|global|system>` 或 `-g` 指定作用域。

## 开发

```bash
pnpm install
pnpm dev          # 启动开发模式（自动打开 DevTools）
```

## 打包

```bash
pnpm package      # 输出到 out/
pnpm make         # 生成安装包（dmg / rpm / deb / squirrel）
```

## 技术栈

- Electron 40 + electron-forge（Vite 插件）
- Vue 3 + antdv-next + UnoCSS
- TypeScript
- 通过 `contextBridge` 暴露 `window.gitConfig` API，主进程负责所有 `git` 调用与文件持久化

## 目录结构

```text
src/
├── main.ts                  # 主进程：窗口、IPC（逻辑委托给 core）
├── preload.ts               # contextBridge 桥接
├── renderer.ts              # Vue 入口
├── App.vue                  # 布局与路由
├── shared/types.ts          # 共享类型 + 常用字段定义
├── core/                    # 纯 Node 核心：git 操作 + 持久化（桌面端与 CLI 共用）
│   ├── git.ts
│   ├── store.ts
│   ├── util.ts
│   └── index.ts
├── cli/                     # gcm 命令行入口
│   ├── index.ts
│   └── color.ts
├── theme/antd-theme.ts      # 深色主题
└── components/
    ├── ProjectSidebar.vue   # 侧边栏：项目列表 / 全局 / 档案
    ├── ConfigEditor.vue     # 配置编辑器（项目 local 与 全局 global 复用）
    ├── ProfileManager.vue   # 配置档案管理
    └── icons.ts             # 图标统一导入
```
