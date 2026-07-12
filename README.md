# Git Config Manager

集中管理多个本地项目的 Git 配置信息（`user` / 签名 / 编辑器 / 行为等），支持配置档案一键应用到任意项目。基于 Tauri 2 + Vite + Vue 3 + Ant Design Vue（antdv-next）构建，深色工作台风格。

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

所有项目列表与档案持久化在 `~/.git-config-manager/` 目录下的 JSON 文件中，git 配置通过调用本地 `git config` 读写，不会修改你的源码。

## 开发

```bash
pnpm install
pnpm dev          # tauri dev：启动 Vite (1420) + Rust 后端，自动打开窗口
```

如需单独调试前端（不走 Tauri IPC，`invoke` 会失败），可用 `pnpm dev:web`。

## 打包

```bash
pnpm build        # tauri build：构建前端 + 编译 Rust，产出安装包
```

产物在 `src-tauri/target/release/bundle/` 下（macOS 为 `.dmg` / `.app`，Linux 为 `.deb` / `.rpm`，Windows 为 `.msi` / `.exe`）。

## 技术栈

- Tauri 2（Rust 后端）+ Vite（前端）
- Vue 3 + antdv-next + UnoCSS
- TypeScript
- 渲染进程通过 `@tauri-apps/api/core` 的 `invoke` 调用 Rust 端 `#[tauri::command]`，Rust 后端负责所有 `git` 调用与文件持久化
- 插件：`tauri-plugin-dialog`（目录选择 / 导入导出文件对话框）、`tauri-plugin-opener`（在 Finder 中定位）、`tauri-plugin-log`

## 目录结构

```text
src/                        # 前端（Vue 3 渲染进程）
├── App.vue                 # 布局与路由
├── renderer.ts             # Vue 入口
├── api.ts                  # 唯一 IPC 入口：每个方法包一层 invoke()
├── shared/types.ts         # 共享类型 + 常用字段定义（含 GitConfigAPI 接口）
├── theme/antd-theme.ts     # 深色主题
└── components/
    ├── ProjectSidebar.vue  # 侧边栏：项目列表 / 全局 / 档案
    ├── ConfigEditor.vue    # 配置编辑器（项目 local 与 全局 global 复用）
    ├── ProfileManager.vue  # 配置档案管理
    └── icons.ts            # 图标统一导入

src-tauri/                  # Rust 后端 + Tauri 配置
├── Cargo.toml              # 依赖：tauri / serde / sha1 / dirs / chrono + 三个插件
├── tauri.conf.json         # 窗口、打包、CSP 等配置
├── capabilities/           # 权限声明（dialog / opener）
└── src/
    ├── main.rs             # 入口（调用 lib::run）
    ├── lib.rs              # tauri::Builder：注册插件 + invoke_handler
    ├── types.rs            # serde 类型：ConfigScope / GitProject / GitConfigEntry / ConfigProfile...
    ├── util.rs             # id 生成、路径规范化、错误信息
    ├── git.rs              # git 调用：list / set / unset / readRaw / apply
    ├── store.rs            # ~/.git-config-manager/ 下的 projects.json / profiles.json 读写
    └── commands.rs         # 16 个 #[tauri::command]，对应前端 api.ts 的 16 个方法
```
