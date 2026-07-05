// 持久化：项目列表与配置档案，存放在 ~/.git-config-manager/
// 桌面端与 CLI 共用同一目录，数据完全互通
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ConfigProfile, ConfigScope, GitProject } from '../shared/types';
import { createProfileId, isRecord, resolveProjectName } from './util';

const DATA_DIR = path.join(os.homedir(), '.git-config-manager');
const PROJECTS_FILE = 'projects.json';
const PROFILES_FILE = 'profiles.json';

export const getDataDir = (): string => DATA_DIR;
export const getProjectsPath = (): string => path.join(DATA_DIR, PROJECTS_FILE);
export const getProfilesPath = (): string => path.join(DATA_DIR, PROFILES_FILE);

const readJson = async (filePath: string): Promise<unknown> => {
  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw);
};

const writeJson = async (filePath: string, data: unknown): Promise<void> => {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
};

// ---------------------------------------------------------------------------
// 项目
// ---------------------------------------------------------------------------

const normalizeProject = (item: unknown): GitProject | null => {
  if (!isRecord(item) || typeof item.id !== 'string') {
    return null;
  }
  const projectPath = typeof item.path === 'string' ? item.path.trim() : '';
  if (!projectPath) {
    return null;
  }
  const name =
    typeof item.name === 'string' ? item.name : resolveProjectName(projectPath);
  const defaultBaseBranch =
    typeof item.defaultBaseBranch === 'string' && item.defaultBaseBranch.trim()
      ? item.defaultBaseBranch.trim()
      : 'main';
  const currentBranch =
    typeof item.currentBranch === 'string' && item.currentBranch.trim()
      ? item.currentBranch.trim()
      : defaultBaseBranch;
  const remoteUrl =
    typeof item.remoteUrl === 'string' && item.remoteUrl.trim()
      ? item.remoteUrl.trim()
      : undefined;
  return {
    id: item.id,
    name,
    path: projectPath,
    currentBranch,
    defaultBaseBranch,
    remoteUrl,
    isGitRepo: true,
  };
};

export const readProjects = async (): Promise<GitProject[]> => {
  try {
    const parsed = await readJson(getProjectsPath());
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map(normalizeProject)
      .filter((item): item is GitProject => item !== null);
  } catch {
    return [];
  }
};

export const writeProjects = async (projects: GitProject[]): Promise<void> => {
  await writeJson(getProjectsPath(), projects);
};

/** 按 id / 路径去重后插入或更新，返回最新列表 */
export const upsertProject = async (project: GitProject): Promise<GitProject[]> => {
  const current = await readProjects();
  const merged = [
    ...current.filter(
      (item) => item.id !== project.id && item.path !== project.path,
    ),
    project,
  ];
  await writeProjects(merged);
  return merged;
};

export const removeProjectById = async (projectId: string): Promise<GitProject[]> => {
  const current = await readProjects();
  const next = current.filter((item) => item.id !== projectId);
  await writeProjects(next);
  return next;
};

export const findProjectById = async (
  projectId: string,
): Promise<GitProject | undefined> => {
  const current = await readProjects();
  return current.find((item) => item.id === projectId);
};

// ---------------------------------------------------------------------------
// 配置档案
// ---------------------------------------------------------------------------

export const normalizeProfile = (item: unknown): ConfigProfile | null => {
  if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') {
    return null;
  }
  const entriesRaw = Array.isArray(item.entries) ? item.entries : [];
  const entries = entriesRaw
    .filter(isRecord)
    .map((entry) => ({
      key: typeof entry.key === 'string' ? entry.key : '',
      value: typeof entry.value === 'string' ? entry.value : '',
    }))
    .filter((entry) => entry.key.length > 0);
  const scope: ConfigScope =
    item.scope === 'local' || item.scope === 'global' || item.scope === 'system'
      ? item.scope
      : 'local';
  return {
    id: item.id,
    name: item.name,
    description: typeof item.description === 'string' ? item.description : undefined,
    scope,
    entries,
    updatedAt:
      typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
  };
};

/** 从导入的 JSON 中提取档案列表，兼容裸数组与 { profiles: [] } 两种结构 */
export const extractProfiles = (data: unknown): ConfigProfile[] => {
  const arr = Array.isArray(data)
    ? data
    : isRecord(data) && Array.isArray(data.profiles)
      ? data.profiles
      : [];
  return arr
    .map(normalizeProfile)
    .filter((item): item is ConfigProfile => item !== null);
};

export const readProfiles = async (): Promise<ConfigProfile[]> => {
  try {
    const parsed = await readJson(getProfilesPath());
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map(normalizeProfile)
      .filter((item): item is ConfigProfile => item !== null);
  } catch {
    return [];
  }
};

export const writeProfiles = async (profiles: ConfigProfile[]): Promise<void> => {
  await writeJson(getProfilesPath(), profiles);
};

export const findProfileByName = async (
  name: string,
): Promise<ConfigProfile | undefined> => {
  const current = await readProfiles();
  return current.find((item) => item.name === name);
};

export const findProfileById = async (
  profileId: string,
): Promise<ConfigProfile | undefined> => {
  const current = await readProfiles();
  return current.find((item) => item.id === profileId);
};

/** 新增或更新档案（按 id），返回最新列表 */
export const upsertProfile = async (profile: ConfigProfile): Promise<ConfigProfile[]> => {
  const current = await readProfiles();
  const now = new Date().toISOString();
  const index = current.findIndex((item) => item.id === profile.id);
  if (index >= 0) {
    current[index] = { ...profile, updatedAt: now };
  } else {
    current.push({ ...profile, id: profile.id || createProfileId(), updatedAt: now });
  }
  await writeProfiles(current);
  return current;
};

export const deleteProfileById = async (profileId: string): Promise<ConfigProfile[]> => {
  const current = await readProfiles();
  const next = current.filter((item) => item.id !== profileId);
  await writeProfiles(next);
  return next;
};

/** 按名称合并导入的档案：同名更新、不同名新增 */
export const mergeImportedProfiles = async (
  imported: ConfigProfile[],
): Promise<{ added: number; updated: number; total: number; list: ConfigProfile[] }> => {
  const current = await readProfiles();
  const byName = new Map(current.map((p) => [p.name, p]));
  let added = 0;
  let updated = 0;
  for (const profile of imported) {
    const existing = byName.get(profile.name);
    if (existing) {
      existing.description = profile.description;
      existing.entries = profile.entries;
      existing.scope = profile.scope;
      existing.updatedAt = new Date().toISOString();
      updated += 1;
    } else {
      const created: ConfigProfile = { ...profile, id: createProfileId() };
      current.push(created);
      byName.set(created.name, created);
      added += 1;
    }
  }
  await writeProfiles(current);
  return { added, updated, total: current.length, list: current };
};
