use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::types::{
    ApplyFailed, ApplyResult, ConfigProfileEntry, ConfigRaw, ConfigScope, GitConfigEntry,
    GitProject,
};
use crate::util::{project_id_from_path, resolve_project_name};

/// 一次 git 进程执行的原始结果。
struct GitOutput {
    success: bool,
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

/// 启动 git 并捕获输出（不判定退出码）。仅在无法启动进程时报错。
fn run_git_raw(args: &[&str], cwd: Option<&Path>) -> Result<GitOutput, String> {
    let mut cmd = Command::new("git");
    cmd.args(args).stdin(Stdio::null());
    if let Some(c) = cwd {
        cmd.current_dir(c);
    }
    let out = cmd.output().map_err(|e| format!("启动 git 失败: {}", e))?;
    Ok(GitOutput {
        success: out.status.success(),
        code: out.status.code(),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    })
}

/// 运行 git，退出码非零即报错；成功返回去尾空白后的 stdout。
pub fn run_git(args: &[&str], cwd: Option<&Path>) -> Result<String, String> {
    let o = run_git_raw(args, cwd)?;
    if !o.success {
        let stderr = o.stderr.trim();
        return Err(format!("git {} 失败: {}", args.join(" "), stderr));
    }
    Ok(o.stdout.trim().to_string())
}

/// 运行 git，不因 git 自身错误报错（仅在无法启动进程时报错）。
/// 失败返回空字符串。用于 `remote get-url` 等可失败查询。
pub fn run_git_soft(args: &[&str], cwd: Option<&Path>) -> Result<String, String> {
    let o = run_git_raw(args, cwd)?;
    Ok(o.stdout.trim().to_string())
}

/// 校验路径是 git 仓库（存在 `.git`）。
pub fn ensure_git_repository(path: &Path) -> Result<(), String> {
    if path.join(".git").exists() {
        Ok(())
    } else {
        Err(format!("不是有效的 Git 仓库: {}", path.display()))
    }
}

/// 探测默认基础分支：优先 `origin/HEAD` 符号引用，回退检查 origin/main、origin/master，最后 "main"。
pub fn detect_default_base_branch(cwd: &Path) -> String {
    if let Ok(out) = run_git_soft(
        &["symbolic-ref", "refs/remotes/origin/HEAD", "--short"],
        Some(cwd),
    ) {
        if !out.is_empty() {
            if let Some(rest) = out.strip_prefix("origin/") {
                return rest.to_string();
            }
            return out;
        }
    }
    for candidate in ["main", "master"] {
        let ref_name = format!("origin/{}", candidate);
        if let Ok(o) =
            run_git_raw(&["rev-parse", "--verify", "--quiet", ref_name.as_str()], Some(cwd))
        {
            if o.success {
                return candidate.to_string();
            }
        }
    }
    "main".to_string()
}

/// 解析一个本地 git 仓库路径，填充展示所需的全部元信息。
pub fn resolve_local_git_project(path: &Path) -> Result<GitProject, String> {
    let canonical = path
        .canonicalize()
        .map_err(|e| format!("路径不存在: {}", e))?;
    ensure_git_repository(&canonical)?;

    let path_str = canonical.to_string_lossy().to_string();
    let id = project_id_from_path(&canonical);
    let name = resolve_project_name(&canonical);

    let current_branch =
        run_git(&["rev-parse", "--abbrev-ref", "HEAD"], Some(&canonical))
            .unwrap_or_else(|_| "HEAD".to_string());

    let remote_url = {
        let u = run_git_soft(&["remote", "get-url", "origin"], Some(&canonical))?;
        if u.is_empty() {
            None
        } else {
            Some(u)
        }
    };

    let default_base_branch = detect_default_base_branch(&canonical);

    Ok(GitProject {
        id,
        name,
        path: path_str,
        current_branch,
        default_base_branch,
        remote_url,
        is_git_repo: true,
    })
}

/// 根据作用域解析命令执行的 cwd。local 必须提供项目路径；global/system 无需 cwd。
pub fn resolve_scope_cwd(
    project_path: &Option<String>,
    scope: ConfigScope,
) -> Result<Option<PathBuf>, String> {
    match scope {
        ConfigScope::Local => match project_path {
            Some(p) if !p.is_empty() => {
                let path = PathBuf::from(p);
                ensure_git_repository(&path)?;
                Ok(Some(path))
            }
            _ => Err("local 作用域需要提供项目路径".to_string()),
        },
        _ => Ok(None),
    }
}

/// 解析 `git config --list --show-origin` 输出为结构化条目。
/// 每行格式：`<origin>\t<key>=<value>`；同一 key 出现多次则标记 `multiple`。
pub fn parse_config_list(output: &str, scope: ConfigScope) -> Vec<GitConfigEntry> {
    let mut count: HashMap<String, usize> = HashMap::new();
    let mut rows: Vec<(Option<String>, String, String)> = Vec::new();

    for line in output.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let (origin, rest) = match line.split_once('\t') {
            Some((a, b)) => (a, b),
            None => ("", line),
        };
        let (key, value) = match rest.split_once('=') {
            Some((k, v)) => (k.to_string(), v.to_string()),
            None => (rest.to_string(), String::new()),
        };
        let file = if origin.is_empty() {
            None
        } else {
            origin.strip_prefix("file:").map(|s| s.to_string())
        };
        *count.entry(key.clone()).or_insert(0) += 1;
        rows.push((file, key, value));
    }

    rows.into_iter()
        .map(|(file, key, value)| {
            let multiple = if count.get(&key).copied().unwrap_or(0) > 1 {
                Some(true)
            } else {
                None
            };
            GitConfigEntry {
                key,
                value,
                scope,
                file,
                multiple,
            }
        })
        .collect()
}

/// 列出指定作用域下的全部配置条目。
pub fn list_config(
    project_path: &Option<String>,
    scope: ConfigScope,
) -> Result<Vec<GitConfigEntry>, String> {
    let cwd = resolve_scope_cwd(project_path, scope)?;
    let out = run_git(
        &["config", scope.flag(), "--list", "--show-origin"],
        cwd.as_deref(),
    )?;
    Ok(parse_config_list(&out, scope))
}

/// 读取单个 key 的值（不存在返回 None）。
pub fn get_config_value(
    project_path: &Option<String>,
    scope: ConfigScope,
    key: &str,
) -> Result<Option<String>, String> {
    let cwd = resolve_scope_cwd(project_path, scope)?;
    let o = run_git_raw(&["config", scope.flag(), "--get", key], cwd.as_deref())?;
    if o.success {
        let v = o.stdout.trim();
        if v.is_empty() {
            Ok(None)
        } else {
            Ok(Some(v.to_string()))
        }
    } else {
        Ok(None)
    }
}

/// 设置某个 key 的值。
pub fn set_config(
    project_path: &Option<String>,
    scope: ConfigScope,
    key: &str,
    value: &str,
) -> Result<(), String> {
    let cwd = resolve_scope_cwd(project_path, scope)?;
    run_git(&["config", scope.flag(), key, value], cwd.as_deref())?;
    Ok(())
}

/// 删除某个 key。多值回退 `--unset-all`；key 不存在（exit 5）静默忽略。
pub fn unset_config(
    project_path: &Option<String>,
    scope: ConfigScope,
    key: &str,
) -> Result<(), String> {
    let cwd = resolve_scope_cwd(project_path, scope)?;
    let o = run_git_raw(&["config", scope.flag(), "--unset", key], cwd.as_deref())?;
    if o.success {
        return Ok(());
    }
    let stderr = o.stderr.trim().to_lowercase();
    if stderr.contains("multiple") {
        let o2 = run_git_raw(
            &["config", scope.flag(), "--unset-all", key],
            cwd.as_deref(),
        )?;
        if o2.success || o2.code == Some(5) {
            return Ok(());
        }
        return Err(format!(
            "git config --unset-all 失败: {}",
            o2.stderr.trim()
        ));
    }
    // 退出码 5 = key 不存在，静默忽略
    if o.code == Some(5) {
        return Ok(());
    }
    Err(format!("git config --unset 失败: {}", o.stderr.trim()))
}

/// 读取原始配置文件内容。local 直接读 `.git/config`；global/system 用 --show-origin 定位文件。
pub fn read_config_raw(
    project_path: &Option<String>,
    scope: ConfigScope,
) -> Result<ConfigRaw, String> {
    match scope {
        ConfigScope::Local => {
            let p = project_path
                .as_ref()
                .and_then(|s| if s.is_empty() { None } else { Some(s) })
                .ok_or("local 作用域需要提供项目路径")?;
            let config_path = PathBuf::from(p).join(".git").join("config");
            let content = std::fs::read_to_string(&config_path)
                .map_err(|e| format!("读取 .git/config 失败: {}", e))?;
            Ok(ConfigRaw {
                content,
                file: Some(config_path.to_string_lossy().to_string()),
            })
        }
        _ => {
            let out = run_git(
                &["config", scope.flag(), "--list", "--show-origin"],
                None,
            )?;
            for line in out.lines() {
                if let Some((origin, _)) = line.split_once('\t') {
                    if let Some(path) = origin.strip_prefix("file:") {
                        if !path.is_empty() {
                            if let Ok(content) = std::fs::read_to_string(path) {
                                return Ok(ConfigRaw {
                                    content,
                                    file: Some(path.to_string()),
                                });
                            }
                        }
                    }
                }
            }
            Ok(ConfigRaw {
                content: String::new(),
                file: None,
            })
        }
    }
}

/// 将一组配置条目写入仓库的 local 配置。
pub fn apply_entries_to_repo(
    repo_path: &Path,
    entries: &[ConfigProfileEntry],
) -> Result<(), String> {
    ensure_git_repository(repo_path)?;
    for entry in entries {
        run_git(
            &["config", "--local", entry.key.as_str(), entry.value.as_str()],
            Some(repo_path),
        )?;
    }
    Ok(())
}

/// 将配置档案应用到多个项目，返回成功/失败列表。
pub fn apply_entries_to_projects(
    entries: &[ConfigProfileEntry],
    project_paths: &[String],
) -> ApplyResult {
    let mut success = Vec::new();
    let mut failed = Vec::new();
    for path in project_paths {
        match apply_entries_to_repo(Path::new(path), entries) {
            Ok(()) => success.push(path.clone()),
            Err(e) => failed.push(ApplyFailed {
                path: path.clone(),
                error: e,
            }),
        }
    }
    ApplyResult { success, failed }
}
