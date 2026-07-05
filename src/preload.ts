import { contextBridge, ipcRenderer } from 'electron';
import type { GitConfigAPI } from './shared/types';

const api: GitConfigAPI = {
  // 项目
  listProjects: () => ipcRenderer.invoke('projects:list'),
  addProject: () => ipcRenderer.invoke('projects:add'),
  removeProject: (projectId) => ipcRenderer.invoke('projects:remove', projectId),
  refreshProject: (projectId) => ipcRenderer.invoke('projects:refresh', projectId),
  // 配置
  listConfig: (projectPath, scope) =>
    ipcRenderer.invoke('config:list', projectPath, scope),
  setConfig: (projectPath, scope, key, value) =>
    ipcRenderer.invoke('config:set', projectPath, scope, key, value),
  unsetConfig: (projectPath, scope, key) =>
    ipcRenderer.invoke('config:unset', projectPath, scope, key),
  readConfigRaw: (projectPath, scope) =>
    ipcRenderer.invoke('config:readRaw', projectPath, scope),
  // 配置档案
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  saveProfile: (profile) => ipcRenderer.invoke('profiles:save', profile),
  deleteProfile: (profileId) => ipcRenderer.invoke('profiles:delete', profileId),
  applyProfile: (projectPath, profileId) =>
    ipcRenderer.invoke('profiles:apply', projectPath, profileId),
  exportProfile: () => ipcRenderer.invoke('profiles:exportToFile'),
  importProfile: () => ipcRenderer.invoke('profiles:importFromFile'),
  applyToProjects: (profileId, projectPaths) =>
    ipcRenderer.invoke('profiles:applyToProjects', profileId, projectPaths),
  // 系统
  revealPath: (targetPath) => ipcRenderer.invoke('shell:revealPath', targetPath),
};

contextBridge.exposeInMainWorld('gitConfig', api);
