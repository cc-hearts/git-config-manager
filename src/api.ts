import { invoke } from '@tauri-apps/api/core';
import type { GitConfigAPI } from './shared/types';

/**
 * 渲染进程访问 Rust 后端的唯一入口。
 *
 * 命令名使用 Tauri 2 默认的 snake_case（Rust fn 名原样），
 * 参数对象 key 使用 camelCase（Tauri 自动转 snake_case 匹配 Rust 形参）。
 */
export const api: GitConfigAPI = {
  // 项目
  listProjects: () => invoke('list_projects'),
  addProject: () => invoke('add_project'),
  removeProject: (projectId) => invoke('remove_project', { projectId }),
  refreshProject: (projectId) => invoke('refresh_project', { projectId }),

  // 配置读写
  listConfig: (projectPath, scope) =>
    invoke('list_config', { projectPath, scope }),
  setConfig: (projectPath, scope, key, value) =>
    invoke('set_config', { projectPath, scope, key, value }),
  unsetConfig: (projectPath, scope, key) =>
    invoke('unset_config', { projectPath, scope, key }),
  readConfigRaw: (projectPath, scope) =>
    invoke('read_config_raw', { projectPath, scope }),

  // 配置档案
  listProfiles: () => invoke('list_profiles'),
  saveProfile: (profile) => invoke('save_profile', { profile }),
  deleteProfile: (profileId) => invoke('delete_profile', { profileId }),
  applyProfile: (projectPath, profileId) =>
    invoke('apply_profile', { projectPath, profileId }),
  applyToProjects: (profileId, projectPaths) =>
    invoke('apply_to_projects', { profileId, projectPaths }),

  // 导入 / 导出
  exportProfile: () => invoke('export_profile'),
  importProfile: () => invoke('import_profile'),

  // 系统
  revealPath: (targetPath) => invoke('reveal_path', { targetPath }),
};
