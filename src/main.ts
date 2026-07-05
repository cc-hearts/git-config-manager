import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import started from 'electron-squirrel-startup';
import type {
  ConfigProfile,
  ConfigScope,
  GitConfigEntry,
  GitProject,
} from './shared/types';

const execFileAsync = promisify(execFile);

const PROJECT_STORE_FILE = 'git-config-manager-projects.json';
const PROFILE_STORE_FILE = 'git-config-manager-profiles.json';

// Windows 安装/卸载时创建/移除快捷方式
if (started) {
  app.quit();
}

const toErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};

/** 在指定目录（或无目录）运行 git，返回去尾换行的 stdout */
const runGit = async (args: string[], cwd?: string): Promise<string> => {
  const { stdout } = await execFileAsync('git', args, { cwd, maxBuffer: 1024 * 1024 * 4 });
  return stdout.trim();
};

/** 像 runGit，但失败时返回空串而不是抛错（用于可选的查询） */
const runGitSoft = async (args: string[], cwd?: string): Promise<string> => {
  try {
    return await runGit(args, cwd);
  } catch {
    return '';
  }
};

const getStorePath = (fileName: string): string => {
  return path.join(app.getPath('userData'), fileName);
};

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

// ---------------------------------------------------------------------------
// 项目持久化
// ---------------------------------------------------------------------------

const normalizePathForId = (projectPath: string): string => {
  return path.resolve(projectPath).toLowerCase();
};

const resolveProjectName = (projectPath: string, preferredName?: string): string => {
  const picked = preferredName?.trim();
  if (picked) {
    return picked;
  }
  const base = path.basename(projectPath).trim();
  if (base) {
    return base;
  }
  const trimmed = projectPath.trim().replace(/[\\/]+$/, '');
  const fallback = trimmed.split(/[\\/]/).filter(Boolean).pop();
  return fallback || 'Unnamed Project';
};

const readProjects = async (): Promise<GitProject[]> => {
  const filePath = getStorePath(PROJECT_STORE_FILE);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((item): GitProject | null => {
        if (!isRecord(item) || typeof item.id !== 'string') {
          return null;
        }
        const projectPath =
          typeof item.path === 'string' ? item.path.trim() : '';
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
      })
      .filter((item): item is GitProject => item !== null);
  } catch {
    return [];
  }
};

const writeProjects = async (projects: GitProject[]): Promise<void> => {
  const filePath = getStorePath(PROJECT_STORE_FILE);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(projects, null, 2), 'utf8');
};

const ensureGitRepository = async (inputPath: string): Promise<string> => {
  try {
    return await runGit(['rev-parse', '--show-toplevel'], inputPath);
  } catch {
    throw new Error(`路径不是 Git 仓库：${inputPath}`);
  }
};

const detectDefaultBaseBranch = async (repoPath: string): Promise<string> => {
  const branches = await runGitSoft(['branch', '--format=%(refname:short)'], repoPath);
  const list = branches.split('\n').map((line) => line.trim()).filter(Boolean);
  if (list.includes('main')) {
    return 'main';
  }
  if (list.includes('master')) {
    return 'master';
  }
  const current = await runGitSoft(['branch', '--show-current'], repoPath);
  return current || 'main';
};

const resolveLocalGitProject = async (inputPath: string): Promise<GitProject> => {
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

// ---------------------------------------------------------------------------
// 配置档案持久化
// ---------------------------------------------------------------------------

const createProfileId = (): string => {
  return `profile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
};

const normalizeProfile = (item: unknown): ConfigProfile | null => {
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
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
  };
};

/** 从导入的 JSON 中提取档案列表，兼容裸数组与 { profiles: [] } 两种结构 */
const extractProfiles = (data: unknown): ConfigProfile[] => {
  const arr = Array.isArray(data)
    ? data
    : isRecord(data) && Array.isArray(data.profiles)
      ? data.profiles
      : [];
  return arr
    .map(normalizeProfile)
    .filter((item): item is ConfigProfile => item !== null);
};

const readProfiles = async (): Promise<ConfigProfile[]> => {
  const filePath = getStorePath(PROFILE_STORE_FILE);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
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

const writeProfiles = async (profiles: ConfigProfile[]): Promise<void> => {
  const filePath = getStorePath(PROFILE_STORE_FILE);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(profiles, null, 2), 'utf8');
};

// ---------------------------------------------------------------------------
// git config 解析
// ---------------------------------------------------------------------------

const resolveScopeCwd = async (
  projectPath: string | null,
  scope: ConfigScope,
): Promise<string | undefined> => {
  if (scope === 'local') {
    if (!projectPath) {
      throw new Error('读取 local 配置需要提供项目路径。');
    }
    return ensureGitRepository(projectPath);
  }
  // global / system 不依赖仓库目录
  return undefined;
};

const parseConfigList = (output: string, scope: ConfigScope): GitConfigEntry[] => {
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

// ---------------------------------------------------------------------------
// IPC handlers
// ---------------------------------------------------------------------------

const registerIpcHandlers = (): void => {
  // ---- 项目 ----
  ipcMain.handle('projects:list', async () => {
    return readProjects();
  });

  ipcMain.handle('projects:add', async () => {
    const picked = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: '选择本地 Git 项目目录',
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return null;
    }
    const project = await resolveLocalGitProject(picked.filePaths[0]);
    const current = await readProjects();
    const merged = [
      ...current.filter((item) => item.id !== project.id && item.path !== project.path),
      project,
    ];
    await writeProjects(merged);
    return project;
  });

  ipcMain.handle('projects:remove', async (_event, projectId: string) => {
    const current = await readProjects();
    const next = current.filter((item) => item.id !== projectId);
    await writeProjects(next);
    return next;
  });

  ipcMain.handle('projects:refresh', async (_event, projectId: string) => {
    const current = await readProjects();
    const existing = current.find((item) => item.id === projectId);
    if (!existing) {
      throw new Error('项目不存在，可能已被移除。');
    }
    const refreshed = await resolveLocalGitProject(existing.path);
    const merged = current.map((item) =>
      item.id === refreshed.id ? { ...item, ...refreshed } : item,
    );
    await writeProjects(merged);
    return refreshed;
  });

  // ---- 配置读写 ----
  ipcMain.handle(
    'config:list',
    async (_event, projectPath: string | null, scope: ConfigScope) => {
      const cwd = await resolveScopeCwd(projectPath, scope);
      const output = await runGit(
        ['config', `--${scope}`, '--list', '--show-origin'],
        cwd,
      );
      return parseConfigList(output, scope);
    },
  );

  ipcMain.handle(
    'config:set',
    async (_event, projectPath: string | null, scope: ConfigScope, key: string, value: string) => {
      if (!key.trim()) {
        throw new Error('配置 key 不能为空。');
      }
      const cwd = await resolveScopeCwd(projectPath, scope);
      try {
        await runGit(['config', `--${scope}`, key, value], cwd);
      } catch (error) {
        const message = toErrorMessage(error);
        if (message.includes('multiple values')) {
          throw new Error(`「${key}」存在多个值，无法直接覆盖。请先在「全部配置」中移除该项后再设置。`);
        }
        throw error;
      }
    },
  );

  ipcMain.handle(
    'config:unset',
    async (_event, projectPath: string | null, scope: ConfigScope, key: string) => {
      if (!key.trim()) {
        throw new Error('配置 key 不能为空。');
      }
      const cwd = await resolveScopeCwd(projectPath, scope);
      try {
        await runGit(['config', `--${scope}`, '--unset', key], cwd);
      } catch (error) {
        // exit code 5 表示 key 不存在，视为成功
        const message = toErrorMessage(error);
        if (!message.includes('not found') && !/\bexit code 5\b/.test(message)) {
          if (message.includes('multiple values')) {
            // 多值时使用 --unset-all
            await runGit(['config', `--${scope}`, '--unset-all', key], cwd);
          } else {
            throw error;
          }
        }
      }
    },
  );

  ipcMain.handle(
    'config:readRaw',
    async (_event, projectPath: string | null, scope: ConfigScope) => {
      if (scope === 'local') {
        if (!projectPath) {
          throw new Error('读取 local 配置需要提供项目路径。');
        }
        const repoPath = await ensureGitRepository(projectPath);
        const file = path.join(repoPath, '.git', 'config');
        const content = await fs.readFile(file, 'utf8').catch(() => '');
        return { content, file };
      }

      // global / system：从 --show-origin 中拿到文件路径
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
    },
  );

  // ---- 配置档案 ----
  ipcMain.handle('profiles:list', async () => {
    return readProfiles();
  });

  ipcMain.handle('profiles:save', async (_event, profile: ConfigProfile) => {
    const current = await readProfiles();
    const now = new Date().toISOString();
    const existingIndex = current.findIndex((item) => item.id === profile.id);
    if (existingIndex >= 0) {
      current[existingIndex] = { ...profile, updatedAt: now };
    } else {
      current.push({
        ...profile,
        id: profile.id || createProfileId(),
        updatedAt: now,
      });
    }
    await writeProfiles(current);
    return readProfiles();
  });

  ipcMain.handle('profiles:delete', async (_event, profileId: string) => {
    const current = await readProfiles();
    const next = current.filter((item) => item.id !== profileId);
    await writeProfiles(next);
    return next;
  });

  ipcMain.handle(
    'profiles:apply',
    async (_event, projectPath: string, profileId: string) => {
      const profiles = await readProfiles();
      const profile = profiles.find((item) => item.id === profileId);
      if (!profile) {
        throw new Error('配置档案不存在。');
      }
      const repoPath = await ensureGitRepository(projectPath);
      const failed: string[] = [];
      for (const entry of profile.entries) {
        if (!entry.key.trim()) {
          continue;
        }
        try {
          await runGit(['config', '--local', entry.key, entry.value], repoPath);
        } catch (error) {
          failed.push(`${entry.key}: ${toErrorMessage(error)}`);
        }
      }
      if (failed.length > 0) {
        throw new Error(`部分配置应用失败：\n${failed.join('\n')}`);
      }
    },
  );

  ipcMain.handle('profiles:exportToFile', async () => {
    const profiles = await readProfiles();
    if (profiles.length === 0) {
      throw new Error('没有可导出的档案。');
    }
    const picked = await dialog.showSaveDialog({
      title: '导出配置档案',
      defaultPath: 'git-config-profiles.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (picked.canceled || !picked.filePath) {
      return null;
    }
    const payload = {
      app: 'git-config-manager',
      version: 1,
      exportedAt: new Date().toISOString(),
      profiles,
    };
    await fs.writeFile(picked.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { path: picked.filePath, count: profiles.length };
  });

  ipcMain.handle('profiles:importFromFile', async () => {
    const picked = await dialog.showOpenDialog({
      title: '导入配置档案',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return null;
    }
    let parsed: unknown;
    try {
      const raw = await fs.readFile(picked.filePaths[0], 'utf8');
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error(`无法解析文件：${toErrorMessage(error)}`);
    }
    const imported = extractProfiles(parsed);
    if (imported.length === 0) {
      throw new Error('文件中未找到有效的配置档案。');
    }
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
    return { added, updated, total: current.length };
  });

  ipcMain.handle(
    'profiles:applyToProjects',
    async (_event, profileId: string, projectPaths: string[]) => {
      const profiles = await readProfiles();
      const profile = profiles.find((item) => item.id === profileId);
      if (!profile) {
        throw new Error('配置档案不存在。');
      }
      const success: string[] = [];
      const failed: Array<{ path: string; error: string }> = [];
      for (const projectPath of projectPaths) {
        try {
          const repoPath = await ensureGitRepository(projectPath);
          for (const entry of profile.entries) {
            if (!entry.key.trim()) {
              continue;
            }
            await runGit(['config', '--local', entry.key, entry.value], repoPath);
          }
          success.push(projectPath);
        } catch (error) {
          failed.push({ path: projectPath, error: toErrorMessage(error) });
        }
      }
      return { success, failed };
    },
  );

  // ---- 系统 ----
  ipcMain.handle('shell:revealPath', async (_event, targetPath: string) => {
    const trimmed = targetPath?.trim();
    if (!trimmed) {
      throw new Error('路径不能为空。');
    }
    const stat = await fs.stat(trimmed).catch(() => null);
    if (stat && stat.isDirectory()) {
      const err = await shell.openPath(trimmed);
      if (err) {
        throw new Error(`打开失败：${err}`);
      }
      return;
    }
    shell.showItemInFolder(trimmed);
  });
};

// ---------------------------------------------------------------------------
// 窗口
// ---------------------------------------------------------------------------

const createWindow = (): void => {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0b0c0d',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  // 将渲染进程的 console 转发到主进程 stdout，便于调试
  mainWindow.webContents.on('console-message', (_event, level, message) => {
    const tag = ['LOG', 'WARN', 'ERROR'][level] ?? 'LOG';
    console.log(`[renderer:${tag}] ${message}`);
  });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[git-config-manager] render-process-gone:', details.reason);
  });
};

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

process.on('unhandledRejection', (error) => {
  console.error('[git-config-manager] unhandledRejection:', toErrorMessage(error));
});
