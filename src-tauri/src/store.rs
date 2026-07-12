use std::path::PathBuf;

use crate::types::{ConfigProfile, GitProject, ImportResult, ProfilesFile};
use crate::util::{create_profile_id, now_iso, project_id_from_path, resolve_project_name};

/// 数据目录：`~/.git-config-manager/`，与旧 CLI/桌面端同目录互通。
fn data_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "无法定位用户主目录".to_string())?;
    let dir = home.join(".git-config-manager");
    if !dir.exists() {
        std::fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {}", e))?;
    }
    Ok(dir)
}

fn projects_path() -> Result<PathBuf, String> {
    Ok(data_dir()?.join("projects.json"))
}

fn profiles_path() -> Result<PathBuf, String> {
    Ok(data_dir()?.join("profiles.json"))
}

// ---------- projects ----------

/// 规范化项目：补齐缺失的 id / name（兼容旧数据）。
pub fn normalize_project(mut p: GitProject) -> GitProject {
    if p.id.is_empty() {
        let path = PathBuf::from(&p.path);
        p.id = project_id_from_path(&path);
    }
    if p.name.is_empty() {
        let path = PathBuf::from(&p.path);
        p.name = resolve_project_name(&path);
    }
    p
}

pub fn read_projects() -> Vec<GitProject> {
    let path = match projects_path() {
        Ok(p) => p,
        Err(_) => return Vec::new(),
    };
    match std::fs::read_to_string(&path) {
        Ok(content) => serde_json::from_str::<Vec<GitProject>>(&content)
            .unwrap_or_default()
            .into_iter()
            .map(normalize_project)
            .collect(),
        Err(_) => Vec::new(),
    }
}

pub fn write_projects(projects: &[GitProject]) -> Result<(), String> {
    let path = projects_path()?;
    let json = serde_json::to_string_pretty(projects).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| format!("写入 projects.json 失败: {}", e))?;
    Ok(())
}

/// 按 id 更新或新增，返回写入后的完整列表。
pub fn upsert_project(project: GitProject) -> Result<Vec<GitProject>, String> {
    let mut list = read_projects();
    let normalized = normalize_project(project);
    if let Some(existing) = list.iter_mut().find(|p| p.id == normalized.id) {
        *existing = normalized.clone();
    } else {
        list.push(normalized.clone());
    }
    write_projects(&list)?;
    Ok(list)
}

pub fn remove_project_by_id(id: &str) -> Result<Vec<GitProject>, String> {
    let mut list = read_projects();
    list.retain(|p| p.id != id);
    write_projects(&list)?;
    Ok(list)
}

pub fn find_project_by_id(id: &str) -> Option<GitProject> {
    read_projects().into_iter().find(|p| p.id == id)
}

// ---------- profiles ----------

/// 规范化档案：补齐缺失的 id / updatedAt。
pub fn normalize_profile(mut p: ConfigProfile) -> ConfigProfile {
    if p.id.is_empty() {
        p.id = create_profile_id();
    }
    if p.updated_at.is_empty() {
        p.updated_at = now_iso();
    }
    p
}

/// 兼容裸数组 `[...]` 与 `{ profiles: [...] }` 两种结构。
pub fn extract_profiles(value: serde_json::Value) -> Vec<ConfigProfile> {
    let arr_opt: Option<&Vec<serde_json::Value>> = match &value {
        serde_json::Value::Array(arr) => Some(arr),
        serde_json::Value::Object(obj) => obj.get("profiles").and_then(|v| v.as_array()),
        _ => None,
    };
    match arr_opt {
        Some(arr) => arr
            .iter()
            .filter_map(|v| serde_json::from_value::<ConfigProfile>(v.clone()).ok())
            .collect(),
        None => Vec::new(),
    }
}

pub fn read_profiles() -> Vec<ConfigProfile> {
    let path = match profiles_path() {
        Ok(p) => p,
        Err(_) => return Vec::new(),
    };
    match std::fs::read_to_string(&path) {
        Ok(content) => {
            let value: serde_json::Value =
                serde_json::from_str(&content).unwrap_or(serde_json::Value::Array(Vec::new()));
            extract_profiles(value)
                .into_iter()
                .map(normalize_profile)
                .collect()
        }
        Err(_) => Vec::new(),
    }
}

pub fn write_profiles(profiles: &[ConfigProfile]) -> Result<(), String> {
    let path = profiles_path()?;
    let file = ProfilesFile {
        profiles: profiles.to_vec(),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| format!("写入 profiles.json 失败: {}", e))?;
    Ok(())
}

pub fn find_profile_by_name(name: &str) -> Option<ConfigProfile> {
    read_profiles().into_iter().find(|p| p.name == name)
}

pub fn find_profile_by_id(id: &str) -> Option<ConfigProfile> {
    read_profiles().into_iter().find(|p| p.id == id)
}

/// 按 id 更新或新增（空 id 则生成新 id），返回写入后的完整列表。
pub fn upsert_profile(mut profile: ConfigProfile) -> Result<Vec<ConfigProfile>, String> {
    let mut list = read_profiles();
    if profile.id.is_empty() {
        profile.id = create_profile_id();
    }
    if profile.updated_at.is_empty() {
        profile.updated_at = now_iso();
    }
    if let Some(existing) = list.iter_mut().find(|p| p.id == profile.id) {
        *existing = profile.clone();
    } else {
        list.push(profile.clone());
    }
    write_profiles(&list)?;
    Ok(list)
}

pub fn delete_profile_by_id(id: &str) -> Result<Vec<ConfigProfile>, String> {
    let mut list = read_profiles();
    list.retain(|p| p.id != id);
    write_profiles(&list)?;
    Ok(list)
}

/// 按 name 合并导入档案：同名更新，不同名新增（生成新 id）。返回统计信息。
pub fn merge_imported_profiles(incoming: Vec<ConfigProfile>) -> Result<ImportResult, String> {
    let mut current = read_profiles();
    let mut added = 0usize;
    let mut updated = 0usize;

    for profile in incoming {
        let normalized = normalize_profile(profile);
        match current.iter_mut().find(|p| p.name == normalized.name) {
            Some(existing) => {
                existing.description = normalized.description.clone();
                existing.entries = normalized.entries.clone();
                existing.scope = normalized.scope;
                existing.updated_at = now_iso();
                updated += 1;
            }
            None => {
                let mut new_profile = normalized;
                new_profile.id = create_profile_id();
                new_profile.updated_at = now_iso();
                current.push(new_profile);
                added += 1;
            }
        }
    }

    let total = current.len();
    write_profiles(&current)?;
    Ok(ImportResult {
        added,
        updated,
        total,
    })
}
