import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import * as core from './core';
import type { ConfigProfile, ConfigScope } from './shared/types';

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

// ---------------------------------------------------------------------------
// IPC handlers（逻辑全部委托给 core，这里只做 Electron 特有的 dialog/shell）
// ---------------------------------------------------------------------------

const registerIpcHandlers = (): void => {
  // ---- 项目 ----
  ipcMain.handle('projects:list', async () => {
    return core.readProjects();
  });

  ipcMain.handle('projects:add', async () => {
    const picked = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: '选择本地 Git 项目目录',
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return null;
    }
    const project = await core.resolveLocalGitProject(picked.filePaths[0]);
    await core.upsertProject(project);
    return project;
  });

  ipcMain.handle('projects:remove', async (_event, projectId: string) => {
    return core.removeProjectById(projectId);
  });

  ipcMain.handle('projects:refresh', async (_event, projectId: string) => {
    const current = await core.readProjects();
    const existing = current.find((item) => item.id === projectId);
    if (!existing) {
      throw new Error('项目不存在，可能已被移除。');
    }
    const refreshed = await core.resolveLocalGitProject(existing.path);
    const merged = current.map((item) =>
      item.id === refreshed.id ? { ...item, ...refreshed } : item,
    );
    await core.writeProjects(merged);
    return refreshed;
  });

  // ---- 配置读写 ----
  ipcMain.handle(
    'config:list',
    async (_event, projectPath: string | null, scope: ConfigScope) => {
      return core.listConfig(projectPath, scope);
    },
  );

  ipcMain.handle(
    'config:set',
    async (
      _event,
      projectPath: string | null,
      scope: ConfigScope,
      key: string,
      value: string,
    ) => {
      return core.setConfig(projectPath, scope, key, value);
    },
  );

  ipcMain.handle(
    'config:unset',
    async (_event, projectPath: string | null, scope: ConfigScope, key: string) => {
      return core.unsetConfig(projectPath, scope, key);
    },
  );

  ipcMain.handle(
    'config:readRaw',
    async (_event, projectPath: string | null, scope: ConfigScope) => {
      return core.readConfigRaw(projectPath, scope);
    },
  );

  // ---- 配置档案 ----
  ipcMain.handle('profiles:list', async () => {
    return core.readProfiles();
  });

  ipcMain.handle('profiles:save', async (_event, profile: ConfigProfile) => {
    return core.upsertProfile(profile);
  });

  ipcMain.handle('profiles:delete', async (_event, profileId: string) => {
    return core.deleteProfileById(profileId);
  });

  ipcMain.handle(
    'profiles:apply',
    async (_event, projectPath: string, profileId: string) => {
      const profile = await core.findProfileById(profileId);
      if (!profile) {
        throw new Error('配置档案不存在。');
      }
      await core.applyEntriesToRepo(profile.entries, projectPath);
    },
  );

  ipcMain.handle('profiles:exportToFile', async () => {
    const profiles = await core.readProfiles();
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
    const imported = core.extractProfiles(parsed);
    if (imported.length === 0) {
      throw new Error('文件中未找到有效的配置档案。');
    }
    const result = await core.mergeImportedProfiles(imported);
    return { added: result.added, updated: result.updated, total: result.total };
  });

  ipcMain.handle(
    'profiles:applyToProjects',
    async (_event, profileId: string, projectPaths: string[]) => {
      const profile = await core.findProfileById(profileId);
      if (!profile) {
        throw new Error('配置档案不存在。');
      }
      const success: string[] = [];
      const failed: Array<{ path: string; error: string }> = [];
      for (const projectPath of projectPaths) {
        try {
          await core.applyEntriesToRepo(profile.entries, projectPath);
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
