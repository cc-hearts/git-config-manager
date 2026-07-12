# Tauri 重构任务清单

> 项目：git-config-manager，从 Electron + TS core 重构为 **Tauri 2 + Rust 后端**，前端保留 Vue3 + antdv-next + UnoCSS。
> 这份文件是唯一的事实来源，每完成一项就勾掉。上下文可能被清空，恢复时先读本文件。

## 0. 背景：为什么之前一直失败

参考会话 `pi --session 019f5078-b9f1-7b83-b97f-c20e1b90bb7c`。
该会话最后 5 轮助手回复（#45–49）**每一条都在 thinking 阶段反复"规划要写哪些 Rust 文件"，还没来得及发出任何 write/edit 工具调用就撞上最大输出 token 限制**，于是用户只能不停打"继续"，陷入死循环。
**结论：脚手架之后的 Rust 后端、前端 API 层、组件接线，一项都没真正落地。** 当前项目处于"Electron 已删、Tauri 脚手架已建、但中间断开"的不可运行状态。

原始 `core/*.ts`（git.ts / store.ts / util.ts）、`main.ts`、`preload.ts` 已从仓库删除，但完整源码已保存在上述会话的 jsonl 里（read 工具结果），Rust 翻译按 1:1 进行即可。

## 1. 当前状态盘点（已核对磁盘）

### ✅ 已完成
- 删除 Electron 专属文件：`forge.config.ts`、`forge.env.d.ts`、`vite.main.config.ts`、`vite.preload.config.ts`、`vite.renderer.config.mts`、`src/main.ts`、`src/preload.ts`
- 删除 `src/cli/`、`src/core/`（逻辑待搬到 Rust）
- `package.json` 已改为 Tauri 依赖（`@tauri-apps/api`、`@tauri-apps/cli`），脚本 `dev`=tauri dev、`build`=tauri build、`dev:web`=vite、`build:web`=vite build
- `vite.config.ts` 已改为单一 Vite 配置，dev server 占 1420 端口，`strictPort`
- `pnpm-workspace.yaml` 已更新
- `pnpm install` 已执行（去掉 511 个 electron 包）
- `pnpm tauri init` 已生成 `src-tauri/`：默认 `Cargo.toml`（tauri 2.11.3 / serde / serde_json / log / tauri-plugin-log）、`tauri.conf.json`、`capabilities/default.json`、`src/lib.rs`、`src/main.rs`、`build.rs`、`icons/`

### ❌ 缺口（=本清单剩余任务）
- Rust 后端：只有默认空脚手架，**0 个 command**
- `src/api.ts`：**不存在**
- 组件：`App.vue` / `ConfigEditor.vue` / `ProfileManager.vue` 仍写 `const api = window.gitConfig;`（`window.gitConfig` 已不存在，会崩）
- `renderer-env.d.ts` 仍声明 `window.gitConfig` 全局类型

## 2. IPC 通道映射（旧 Electron channel → 新 Rust command）

| 旧 channel | 新 command | 说明 |
|---|---|---|
| `projects:list` | `list_projects` | 读 projects.json |
| `projects:add` | `add_project` | Rust 内调 dialog 插件选目录 → resolveLocalGitProject → upsert |
| `projects:remove` | `remove_project` | |
| `projects:refresh` | `refresh_project` | |
| `config:list` | `list_config` | `git config --<scope> --list --show-origin` |
| `config:set` | `set_config` | |
| `config:unset` | `unset_config` | 含 multiple values → --unset-all 回退 |
| `config:readRaw` | `read_config_raw` | local 读 `.git/config`；global/system 用 --show-origin 找文件 |
| `profiles:list` | `list_profiles` | |
| `profiles:save` | `save_profile` | upsert，按 id |
| `profiles:delete` | `delete_profile` | |
| `profiles:apply` | `apply_profile` | applyEntriesToRepo |
| `profiles:exportToFile` | `export_profile` | Rust 内 save dialog → 写 JSON |
| `profiles:importFromFile` | `import_profile` | Rust 内 open dialog → 解析 → merge |
| `profiles:applyToProjects` | `apply_to_projects` | 返回 {success, failed} |
| `shell:revealPath` | `reveal_path` | opener 插件：目录 openPath / 文件 revealItemInFolder |

## 3. 待办（按顺序勾）

### A. Tauri 配置
- [x] A1. `src-tauri/Cargo.toml`：加依赖 `sha1`、`dirs`（home dir）、`tauri-plugin-dialog`、`tauri-plugin-opener`、`chrono`；改 package name=`git-config-manager`、description、authors
- [x] A2. `src-tauri/tauri.conf.json`：窗口 1200×800、minWidth 960、minHeight 640、backgroundColor `#0b0c0d`、identifier `com.carl.git-config-manager`
- [x] A3. `src-tauri/capabilities/default.json`：加 `dialog:default`、`opener:default` 权限

### B. Rust 后端（src-tauri/src/）
- [x] B1. `types.rs`：`ConfigScope`(enum)、`GitProject`、`GitConfigEntry`、`ConfigProfileEntry`、`ConfigProfile`（serde，字段名对齐前端 `shared/types.ts`；optional 字段用 `#[serde(skip_serializing_if)]` 或默认 None）
- [x] B2. `util.rs`：`to_error_message`、`normalize_path_for_id`(resolve+lowercase)、`resolve_project_name`(basename 回退)、`create_profile_id`(`profile-{ts}-{rand}`，可用 chrono+rand 或 uuid)
- [x] B3. `git.rs`：`run_git`/`run_git_soft`(`std::process::Command::new("git")`)、`ensure_git_repository`、`detect_default_base_branch`、`resolve_local_git_project`(sha1 取前 16)、`resolve_scope_cwd`、`parse_config_list`(按 `\t` 拆 origin、按 `=` 拆 k=v、统计 multiple)、`list_config`、`get_config_value`、`set_config`、`unset_config`(multiple→unset-all)、`read_config_raw`、`apply_entries_to_repo`
- [x] B4. `store.rs`：数据目录 `~/.git-config-manager/`，`projects.json`/`profiles.json`；`normalize_project`、`read_projects`/`write_projects`/`upsert_project`/`remove_project_by_id`/`find_project_by_id`；`normalize_profile`/`extract_profiles`(兼容裸数组与 `{profiles:[]}`)/`read_profiles`/`write_profiles`/`find_profile_by_name`/`find_profile_by_id`/`upsert_profile`/`delete_profile_by_id`/`merge_imported_profiles`
- [x] B5. `commands.rs`：上述 16 个 `#[tauri::command]`；`add_project`/`export_profile`/`import_profile` 用 `tauri-plugin-dialog`；`reveal_path` 用 `tauri-plugin-opener`
- [x] B6. `lib.rs`：`tauri::Builder::default()` 注册 plugins(dialog+opener+log) + `invoke_handler!(...)` 注册全部命令
- [x] B7. `main.rs`：保持不动

### C. 前端 API 层
- [x] C1. 新建 `src/api.ts`：`import { invoke } from '@tauri-apps/api/core'`，导出 `api: GitConfigAPI`，15 个方法各包一层 `invoke('command_name', { args })`（注意 Tauri 命令参数是 camelCase 对象，Rust 端用 `#[tauri::command]` 自动 snake↔camel 转换）
- [x] C2. `src/renderer-env.d.ts`：删掉 `window.gitConfig` 全局声明，保留 `*.vue` 模块声明

### D. 组件接线（3 处一行改）
- [x] D1. `src/App.vue:55`：`const api = window.gitConfig;` → `import { api } from './api';`（删掉该行，顶部加 import）
- [x] D2. `src/components/ConfigEditor.vue:212`：同上
- [x] D3. `src/components/ProfileManager.vue:158`：同上

### E. 验证
- [ ] E1. `pnpm tauri dev` 跑通：能列项目、能读 config list（验证 Rust↔前端链路）
- [ ] E2. `pnpm tauri build` 成功，记录安装包体积（目标 < 15MB）
- [ ] E3. 功能冒烟：add project / set config / save profile / apply profile / export / import / reveal path
- [ ] E4. 三平台主题/CSS 抽查（WKWebView / WebView2，可选）
- [ ] E5. 推送远程

> **当前进度（2026-07-12）**：A/B/C/D 全部落地。已通过 `cargo check`、`cargo build`（二进制链接成功）、`pnpm build:web`（前端打包成功）。
> 命令名/参数命名已对照 `tauri-macros` 源码核对：命令名用 snake_case（`invoke('list_config')`，非 TODO 原写的 camelCase），参数 key 用 camelCase 自动转 snake。
> 额外修复：`package.json` 加 `"type": "module"`（解决 `unocss/vite` ESM-only 无法被 require 的问题）；`tsconfig.json` 去掉已删的 `forge.config.ts`。
> E1 已验证 `tauri dev` 可完整启动（vite dev server + cargo 编译 + 窗口启动无报错）；"能列项目/读 config list" 的点击交互需人工确认。
> E2–E5 需人工跑，未勾。

## 4. 关键实现备忘（防上下文丢失）

- **项目 ID**：`sha1(normalize_path_for_id(repoPath))[:16]`，`normalize_path_for_id` = `canonicalize().to_lowercase()`。必须与旧数据兼容，否则已登记项目会丢。
- **数据目录**：`~/.git-config-manager/{projects.json,profiles.json}`，JSON 缩进 2 空格。与旧 CLI/桌面端同目录，数据互通。
- **parse_config_list**：`git config --<scope> --list --show-origin` 输出每行格式 `<origin>\t<key>=<value>`，origin 形如 `file:/path` 或空。统计每个 key 出现次数 >1 则 `multiple=true`。local scope 的 origin 通常是 `file:.git/config`（相对）。
- **read_config_raw**：local 直接读 `<repo>/.git/config`；global/system 用 `--show-origin` 取第一个 `file:` 路径再 `fs::read_to_string`。
- **unsetConfig 回退**：报 "multiple values" 时改 `--unset-all`；exit code 5（not found）静默忽略。
- **profile id**：`profile-{ms}-{rand6}`；upsert 时空 id 则生成新 id。
- **mergeImportedProfiles**：按 name 合并，同名更新（description/entries/scope/updatedAt），不同名新增（生成新 id）。
- **dialog/opener**：Tauri 2 用 `tauri-plugin-dialog`(`DialogExt::dialog`) 和 `tauri-plugin-opener`。reveal_path：目录→`opener::open_path`；文件→`opener::reveal_item_in_dir`。
- **前端 invoke 参数**：Tauri 2 `invoke('listConfig', { projectPath, scope })`，Rust 命令 `pub async fn list_config(project_path: Option<String>, scope: ConfigScope) -> ...`，参数名 camelCase↔snake_case 自动转。

## 5. 文件清单（目标终态）

```
src-tauri/
  Cargo.toml            # 改
  tauri.conf.json       # 改
  build.rs              # 不动
  capabilities/default.json  # 改
  src/
    main.rs             # 不动
    lib.rs              # 改：注册命令+插件
    types.rs            # 新
    util.rs             # 新
    git.rs              # 新
    store.rs            # 新
    commands.rs         # 新
src/
  api.ts                # 新
  renderer-env.d.ts     # 改
  App.vue               # 改 1 行
  components/ConfigEditor.vue   # 改 1 行
  components/ProfileManager.vue # 改 1 行
  (其余前端文件不动)
```
