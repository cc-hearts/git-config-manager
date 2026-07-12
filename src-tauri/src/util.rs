use std::path::{Path, PathBuf};

use sha1::{Digest, Sha1};

/// 将任意错误转为字符串消息（统一 IPC 错误返回 String）。
pub fn to_error_message<E: std::error::Error>(error: E) -> String {
    error.to_string()
}

/// 规范化路径用于生成稳定 ID：canonicalize 后转小写。
/// 失败时回退到原始路径字符串的小写形式，保证不 panic。
pub fn normalize_path_for_id(path: &Path) -> String {
    let canonical: PathBuf = path
        .canonicalize()
        .unwrap_or_else(|_| path.to_path_buf());
    canonical.to_string_lossy().to_lowercase()
}

/// 取仓库目录名作为展示名（回退到完整路径）。
pub fn resolve_project_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string())
}

/// 生成项目 ID：`sha1(normalize_path_for_id(path))` 取前 16 位十六进制。
/// 必须与旧 TS 实现保持一致，否则已登记项目会丢。
pub fn project_id_from_path(path: &Path) -> String {
    let mut hasher = Sha1::new();
    hasher.update(normalize_path_for_id(path).as_bytes());
    let result = hasher.finalize();
    let hex = format!("{:x}", result);
    hex[..16].to_string()
}

/// 生成配置档案 ID：`profile-{ms}-{rand6}`。
/// 使用纳秒作为随机分量，避免引入 rand 依赖；毫秒级时间戳保证整体递增可读。
pub fn create_profile_id() -> String {
    let now = chrono::Utc::now();
    let ms = now.timestamp_millis();
    // 纳秒分量（0..1_000_000），作为 6 位随机后缀。
    let rand6 = now.timestamp_nanos_opt().unwrap_or(0).rem_euclid(1_000_000) as u32;
    format!("profile-{}-{:06}", ms, rand6)
}

/// 当前 ISO 8601 / RFC 3339 时间字符串，用于 `updatedAt`。
pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339()
}
