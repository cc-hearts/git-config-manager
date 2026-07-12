use std::path::{Path, PathBuf};

use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::git::{
    apply_entries_to_projects, apply_entries_to_repo, list_config as list_config_impl,
    read_config_raw as read_config_raw_impl, resolve_local_git_project,
    set_config as set_config_impl, unset_config as unset_config_impl,
};
use crate::store::{
    delete_profile_by_id, extract_profiles, find_profile_by_id, find_project_by_id, merge_imported_profiles,
    read_profiles, read_projects, remove_project_by_id, upsert_profile, upsert_project,
};
use crate::types::{
    ApplyResult, ConfigProfile, ConfigRaw, ConfigScope, ExportResult, GitConfigEntry, GitProject,
    ImportResult, ProfilesFile,
};

/// 把 dialog 返回的 `FilePath` 转成字符串路径。
fn file_path_to_string(fp: tauri_plugin_dialog::FilePath) -> Result<String, String> {
    fp.into_path()
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

// ---------- 项目 ----------

#[tauri::command]
pub async fn list_projects() -> Result<Vec<GitProject>, String> {
    Ok(read_projects())
}

#[tauri::command]
pub async fn add_project(app: AppHandle) -> Result<Option<GitProject>, String> {
    let folder = app.dialog().file().blocking_pick_folder();
    let folder = match folder {
        Some(fp) => file_path_to_string(fp)?,
        None => return Ok(None),
    };
    let project = resolve_local_git_project(Path::new(&folder))?;
    upsert_project(project.clone())?;
    Ok(Some(project))
}

#[tauri::command]
pub async fn remove_project(project_id: String) -> Result<Vec<GitProject>, String> {
    remove_project_by_id(&project_id)
}

#[tauri::command]
pub async fn refresh_project(project_id: String) -> Result<GitProject, String> {
    let existing = find_project_by_id(&project_id).ok_or_else(|| "项目不存在".to_string())?;
    let project = resolve_local_git_project(Path::new(&existing.path))?;
    upsert_project(project.clone())?;
    Ok(project)
}

// ---------- 配置读写 ----------

#[tauri::command]
pub async fn list_config(
    project_path: Option<String>,
    scope: ConfigScope,
) -> Result<Vec<GitConfigEntry>, String> {
    list_config_impl(&project_path, scope)
}

#[tauri::command]
pub async fn set_config(
    project_path: Option<String>,
    scope: ConfigScope,
    key: String,
    value: String,
) -> Result<(), String> {
    set_config_impl(&project_path, scope, &key, &value)
}

#[tauri::command]
pub async fn unset_config(
    project_path: Option<String>,
    scope: ConfigScope,
    key: String,
) -> Result<(), String> {
    unset_config_impl(&project_path, scope, &key)
}

#[tauri::command]
pub async fn read_config_raw(
    project_path: Option<String>,
    scope: ConfigScope,
) -> Result<ConfigRaw, String> {
    read_config_raw_impl(&project_path, scope)
}

// ---------- 配置档案 ----------

#[tauri::command]
pub async fn list_profiles() -> Result<Vec<ConfigProfile>, String> {
    Ok(read_profiles())
}

#[tauri::command]
pub async fn save_profile(profile: ConfigProfile) -> Result<Vec<ConfigProfile>, String> {
    upsert_profile(profile)
}

#[tauri::command]
pub async fn delete_profile(profile_id: String) -> Result<Vec<ConfigProfile>, String> {
    delete_profile_by_id(&profile_id)
}

#[tauri::command]
pub async fn apply_profile(project_path: String, profile_id: String) -> Result<(), String> {
    let profile = find_profile_by_id(&profile_id).ok_or_else(|| "配置档案不存在".to_string())?;
    apply_entries_to_repo(Path::new(&project_path), &profile.entries)
}

#[tauri::command]
pub async fn apply_to_projects(
    profile_id: String,
    project_paths: Vec<String>,
) -> Result<ApplyResult, String> {
    let profile = find_profile_by_id(&profile_id).ok_or_else(|| "配置档案不存在".to_string())?;
    Ok(apply_entries_to_projects(&profile.entries, &project_paths))
}

// ---------- 导入 / 导出 ----------

#[tauri::command]
pub async fn export_profile(app: AppHandle) -> Result<Option<ExportResult>, String> {
    let profiles = read_profiles();
    let count = profiles.len();
    if count == 0 {
        return Ok(None);
    }
    let save = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .set_file_name("git-profiles.json")
        .blocking_save_file();
    let save_path = match save {
        Some(fp) => file_path_to_string(fp)?,
        None => return Ok(None),
    };
    let file = ProfilesFile { profiles };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    std::fs::write(&save_path, json).map_err(|e| format!("写入导出文件失败: {}", e))?;
    Ok(Some(ExportResult {
        path: save_path,
        count,
    }))
}

#[tauri::command]
pub async fn import_profile(app: AppHandle) -> Result<Option<ImportResult>, String> {
    let file = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let file_path = match file {
        Some(fp) => file_path_to_string(fp)?,
        None => return Ok(None),
    };
    let content =
        std::fs::read_to_string(&file_path).map_err(|e| format!("读取导入文件失败: {}", e))?;
    let value: serde_json::Value =
        serde_json::from_str(&content).map_err(|e| format!("解析 JSON 失败: {}", e))?;
    let incoming = extract_profiles(value);
    let result = merge_imported_profiles(incoming)?;
    Ok(Some(result))
}

// ---------- 系统 ----------

#[tauri::command]
pub async fn reveal_path(app: AppHandle, target_path: String) -> Result<(), String> {
    let is_dir = PathBuf::from(&target_path).is_dir();
    if is_dir {
        app.opener()
            .open_path(target_path, None::<&str>)
            .map_err(|e| e.to_string())?;
    } else {
        app.opener()
            .reveal_item_in_dir(&target_path)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
