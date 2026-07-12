use serde::{Deserialize, Serialize};

/// git 配置作用域。前端 `ConfigScope` 为 lowercase 字符串。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ConfigScope {
    Local,
    Global,
    System,
}

impl ConfigScope {
    /// 对应 `git config --<flag>` 的参数。
    pub fn flag(self) -> &'static str {
        match self {
            ConfigScope::Local => "--local",
            ConfigScope::Global => "--global",
            ConfigScope::System => "--system",
        }
    }
}

/// 已登记的本地 Git 项目（字段对齐前端 `GitProject`，camelCase）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitProject {
    pub id: String,
    pub name: String,
    /// 仓库根目录绝对路径。
    pub path: String,
    pub current_branch: String,
    pub default_base_branch: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remote_url: Option<String>,
    pub is_git_repo: bool,
}

/// 单条 git 配置项（对齐前端 `GitConfigEntry`）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitConfigEntry {
    pub key: String,
    pub value: String,
    pub scope: ConfigScope,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub multiple: Option<bool>,
}

/// 配置档案中的一条配置（对齐前端 `ConfigProfileEntry`）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConfigProfileEntry {
    pub key: String,
    pub value: String,
}

/// 可复用的配置档案（对齐前端 `ConfigProfile`，camelCase）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigProfile {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub description: Option<String>,
    pub scope: ConfigScope,
    pub entries: Vec<ConfigProfileEntry>,
    pub updated_at: String,
}

/// `read_config_raw` 返回结构（对齐前端 `{ content, file }`）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigRaw {
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
}

/// `apply_to_projects` 返回结构。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyResult {
    pub success: Vec<String>,
    pub failed: Vec<ApplyFailed>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyFailed {
    pub path: String,
    pub error: String,
}

/// `export_profile` 返回结构。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportResult {
    pub path: String,
    pub count: usize,
}

/// `import_profile` 返回结构。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportResult {
    pub added: usize,
    pub updated: usize,
    pub total: usize,
}

/// 导出文件结构：兼容 `{ profiles: [] }` 与裸数组。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProfilesFile {
    #[serde(default)]
    pub profiles: Vec<ConfigProfile>,
}
