// 纯 Node 实现：所有 git 调用与配置解析，不依赖 Electron
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  ConfigProfileEntry,
  ConfigScope,
  GitConfigEntry,
  GitProject,
} from '../shared/types';
import { normalizePathForId, resolveProjectName, toErrorMessage } from './util';

const execFileAsync = promisify(execFile);

/** 在指定目录（或无目录）运行 git，返回去尾换行的 stdout */
export const runGit = async (args: string[], cwd?: string): Promise<string> => {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    maxBuffer: 1024 * 1024 * 4,
  });
  return stdout.trim();
};

/** 像 runGit，但失败时返回空串而不是抛错（用于可选的查询） */
export const runGitSoft = async (args: string[], cwd?: string): Promise<string> => {
  try {
    return await runGit(args, cwd);
  } catch {
    return '';
  }
};

export const ensureGitRepository = async (inputPath: string): Promise<string> => {
  try {
    return await runGit(['rev-parse', '--show-toplevel'], inputPath);
  } catch {
    throw new Error(`路径不是 Git 仓库：${inputPath}`);
  }
};

export const detectDefaultBaseBranch = async (repoPath: string): Promise<string> => {
  const branches = await runGitSoft(['branch', '--format=%(refname:short)'], repoPath);
  const list = branches
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (list.includes('main')) {
    return 'main';
  }
  if (list.includes('master')) {
    return 'master';
  }
  const current = await runGitSoft(['branch', '--show-current'], repoPath);
  return current || 'main';
};

export const resolveLocalGitProject = async (inputPath: string): Promise<GitProject> => {
  const repoPath = await ensureGitRepository(inputPath);
  const currentBranch = await runGitSoft(['branch', '--show-current'], repoPath);
  const defaultBaseBranch = await detectDefaultBaseBranch(repoPath);
  const remoteUrl = await runGitSoft(['config', '--get', 'remote.origin.url'], repoPath);
  const normalized = normalizePathForId(repoPath);
  const id = createHash('sha1').update(normalized).digest('hex').slice(0, 16);
  return {
    id,
    name: resolveProjectName(repoPath),
    path: repoPath,
    currentBranch: currentBranch || defaultBaseBranch,
    defaultBaseBranch,
    remoteUrl: remoteUrl || undefined,
    isGitRepo: true,
  };
};

export const resolveScopeCwd = async (
  projectPath: string | null,
  scope: ConfigScope,
): Promise<string | undefined> => {
  if (scope === 'local') {
    if (!projectPath) {
      throw new Error('读取 local 配置需要提供项目路径。');
    }
    return ensureGitRepository(projectPath);
  }
  return undefined;
};

export const parseConfigList = (output: string, scope: ConfigScope): GitConfigEntry[] => {
  const lines = output.split('\n').filter((line) => line.length > 0);
  const counts = new Map<string, number>();
  const partials: Array<{ file?: string; key: string; value: string }> = [];

  for (const line of lines) {
    const tabIdx = line.indexOf('\t');
    let origin = '';
    let rest = line;
    if (tabIdx >= 0) {
      origin = line.slice(0, tabIdx);
      rest = line.slice(tabIdx + 1);
    }
    const eqIdx = rest.indexOf('=');
    if (eqIdx < 0) {
      continue;
    }
    const key = rest.slice(0, eqIdx);
    const value = rest.slice(eqIdx + 1);
    const file = origin.startsWith('file:') ? origin.slice('file:'.length) : undefined;
    partials.push({ file: file || undefined, key, value });
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return partials.map((partial) => ({
    key: partial.key,
    value: partial.value,
    scope,
    file: partial.file,
    multiple: (counts.get(partial.key) ?? 0) > 1,
  }));
};

export const listConfig = async (
  projectPath: string | null,
  scope: ConfigScope,
): Promise<GitConfigEntry[]> => {
  const cwd = await resolveScopeCwd(projectPath, scope);
  const output = await runGit(['config', `--${scope}`, '--list', '--show-origin'], cwd);
  return parseConfigList(output, scope);
};

export const getConfigValue = async (
  projectPath: string | null,
  scope: ConfigScope,
  key: string,
): Promise<string[]> => {
  const cwd = await resolveScopeCwd(projectPath, scope);
  const output = await runGitSoft(['config', `--${scope}`, '--get-all', key], cwd);
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
};

export const setConfig = async (
  projectPath: string | null,
  scope: ConfigScope,
  key: string,
  value: string,
): Promise<void> => {
  if (!key.trim()) {
    throw new Error('配置 key 不能为空。');
  }
  const cwd = await resolveScopeCwd(projectPath, scope);
  try {
    await runGit(['config', `--${scope}`, key, value], cwd);
  } catch (error) {
    const message = toErrorMessage(error);
    if (message.includes('multiple values')) {
      throw new Error(`「${key}」存在多个值，无法直接覆盖。请先移除该项后再设置。`);
    }
    throw error;
  }
};

export const unsetConfig = async (
  projectPath: string | null,
  scope: ConfigScope,
  key: string,
): Promise<void> => {
  if (!key.trim()) {
    throw new Error('配置 key 不能为空。');
  }
  const cwd = await resolveScopeCwd(projectPath, scope);
  try {
    await runGit(['config', `--${scope}`, '--unset', key], cwd);
  } catch (error) {
    const message = toErrorMessage(error);
    if (!message.includes('not found') && !/\bexit code 5\b/.test(message)) {
      if (message.includes('multiple values')) {
        await runGit(['config', `--${scope}`, '--unset-all', key], cwd);
      } else {
        throw error;
      }
    }
  }
};

export const readConfigRaw = async (
  projectPath: string | null,
  scope: ConfigScope,
): Promise<{ content: string; file: string | null }> => {
  if (scope === 'local') {
    if (!projectPath) {
      throw new Error('读取 local 配置需要提供项目路径。');
    }
    const repoPath = await ensureGitRepository(projectPath);
    const file = path.join(repoPath, '.git', 'config');
    const content = await fs.readFile(file, 'utf8').catch(() => '');
    return { content, file };
  }

  const output = await runGit(['config', `--${scope}`, '--list', '--show-origin']);
  const firstFile = output
    .split('\n')
    .map((line) => {
      const tabIdx = line.indexOf('\t');
      const origin = tabIdx >= 0 ? line.slice(0, tabIdx) : line;
      return origin.startsWith('file:') ? origin.slice('file:'.length) : '';
    })
    .find((candidate) => candidate.length > 0);

  if (!firstFile) {
    return { content: '', file: null };
  }
  const content = await fs.readFile(firstFile, 'utf8').catch(() => '');
  return { content, file: firstFile };
};

/** 将一组配置项写入指定仓库的 local 配置 */
export const applyEntriesToRepo = async (
  entries: ConfigProfileEntry[],
  repoPath: string,
): Promise<void> => {
  const repo = await ensureGitRepository(repoPath);
  const failed: string[] = [];
  for (const entry of entries) {
    if (!entry.key.trim()) {
      continue;
    }
    try {
      await runGit(['config', '--local', entry.key, entry.value], repo);
    } catch (error) {
      failed.push(`${entry.key}: ${toErrorMessage(error)}`);
    }
  }
  if (failed.length > 0) {
    throw new Error(`部分配置应用失败：\n${failed.join('\n')}`);
  }
};
