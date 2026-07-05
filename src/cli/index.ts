import { Command, Option } from 'commander';
import { promises as fs } from 'node:fs';
import * as core from '../core';
import {
  KNOWN_FIELDS,
  type ConfigProfile,
  type ConfigProfileEntry,
  type ConfigScope,
} from '../shared/types';
import { color, paint } from './color';

const program = new Command();
program
  .name('gcm')
  .description('Git Config Manager — 管理多项目 Git 配置 / 配置档案')
  .version('0.1.0');

// ---------------------------------------------------------------------------
// 公共工具
// ---------------------------------------------------------------------------

const scopeOption = new Option('-s, --scope <scope>', '配置作用域')
  .choices(['local', 'global', 'system'])
  .default('local');

const collect = (value: string, previous: string[]): string[] => [...previous, value];

const run = async (fn: () => Promise<void>): Promise<void> => {
  try {
    await fn();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error(paint(color.red, '✗ ') + msg);
    process.exit(1);
  }
};

const resolveScope = (
  globalFlag: boolean | undefined,
  scope: string | undefined,
): ConfigScope => {
  if (globalFlag) return 'global';
  if (scope === 'global' || scope === 'system') return scope;
  return 'local';
};

/** 将 --project / 位置参数解析为仓库绝对路径（'.' = 当前目录；也接受项目 ID） */
const resolveProjectTarget = async (target?: string): Promise<string> => {
  const value = target && target.trim() ? target.trim() : '.';
  if (value === '.') {
    try {
      return await core.ensureGitRepository(process.cwd());
    } catch {
      throw new Error('当前目录不是 Git 仓库（可用 -p 指定路径或项目 ID）');
    }
  }
  try {
    return await core.ensureGitRepository(value);
  } catch {
    // 不是路径，再尝试作为已登记项目 ID
  }
  const project = await core.findProjectById(value);
  if (project) return project.path;
  throw new Error(`找不到项目：${value}`);
};

const fmtScope = (scope: ConfigScope): string =>
  scope === 'global' ? paint(color.yellow, 'global') : scope === 'system' ? paint(color.gray, 'system') : 'local';

// ---------------------------------------------------------------------------
// projects
// ---------------------------------------------------------------------------

const projects = program.command('projects').description('管理已登记的项目');

projects
  .command('list')
  .description('列出所有已登记项目')
  .action(() =>
    run(async () => {
      const list = await core.readProjects();
      if (list.length === 0) {
        console.log(paint(color.gray, '（暂无项目，使用 gcm projects add 登记）'));
        return;
      }
      for (const p of list) {
        const id = paint(color.gray, p.id);
        const name = paint(color.bold, p.name);
        const branch = paint(color.cyan, p.currentBranch);
        console.log(`${name}  ${branch}  ${id}`);
        console.log(paint(color.gray, `  ${p.path}`));
      }
    }),
  );

projects
  .command('add [path]')
  .description('登记一个本地 Git 项目（默认当前目录）')
  .action((pathArg: string | undefined) =>
    run(async () => {
      const repo = await resolveProjectTarget(pathArg);
      const project = await core.resolveLocalGitProject(repo);
      await core.upsertProject(project);
      console.log(paint(color.green, '✓ ') + `已登记项目「${project.name}」`);
      console.log(paint(color.gray, `  ${project.path}  (${project.currentBranch})`));
    }),
  );

projects
  .command('remove <target>')
  .description('移除已登记项目（target 为路径 / 项目 ID / .）')
  .action((target: string) =>
    run(async () => {
      const repo = await resolveProjectTarget(target);
      const list = await core.readProjects();
      const found = list.find((p) => p.path === repo || p.id === target);
      if (!found) {
        throw new Error(`未登记该项目：${repo}`);
      }
      await core.removeProjectById(found.id);
      console.log(paint(color.green, '✓ ') + `已移除项目「${found.name}」`);
    }),
  );

projects
  .command('refresh [target]')
  .description('刷新项目分支/远端信息（默认当前目录）')
  .action((target: string | undefined) =>
    run(async () => {
      const repo = await resolveProjectTarget(target);
      const list = await core.readProjects();
      const found = list.find((p) => p.path === repo);
      if (!found) {
        throw new Error(`该项目未登记：${repo}（请先 gcm projects add）`);
      }
      const refreshed = await core.resolveLocalGitProject(found.path);
      const merged = list.map((p) => (p.id === refreshed.id ? { ...p, ...refreshed } : p));
      await core.writeProjects(merged);
      console.log(paint(color.green, '✓ ') + `已刷新「${refreshed.name}」`);
      console.log(
        paint(color.gray, `  分支 ${refreshed.currentBranch} · 默认 ${refreshed.defaultBaseBranch}`),
      );
    }),
  );

// ---------------------------------------------------------------------------
// config
// ---------------------------------------------------------------------------

const config = program.command('config').description('读写 git 配置');

config
  .command('list')
  .description('列出配置项（默认当前仓库 local）')
  .option('-g, --global', '使用全局配置')
  .addOption(scopeOption)
  .option('-p, --project <path|id|.>', '目标项目（默认当前目录）')
  .action((opts: { global?: boolean; scope: string; project?: string }) =>
    run(async () => {
      const scope = resolveScope(opts.global, opts.scope);
      const projectPath = scope === 'local' ? await resolveProjectTarget(opts.project) : null;
      const entries = await core.listConfig(projectPath, scope);
      if (entries.length === 0) {
        console.log(paint(color.gray, `（无 ${fmtScope(scope)} 配置）`));
        return;
      }
      for (const e of entries) {
        const key = paint(color.cyan, e.key);
        const mark = e.multiple ? paint(color.yellow, '*') : ' ';
        console.log(`${mark}${key} = ${e.value}`);
      }
    }),
  );

config
  .command('get <key>')
  .description('读取单个配置值（仅输出值，便于管道）')
  .option('-g, --global', '使用全局配置')
  .addOption(scopeOption)
  .option('-p, --project <path|id|.>', '目标项目（默认当前目录）')
  .action((key: string, opts: { global?: boolean; scope: string; project?: string }) =>
    run(async () => {
      const scope = resolveScope(opts.global, opts.scope);
      const projectPath = scope === 'local' ? await resolveProjectTarget(opts.project) : null;
      const values = await core.getConfigValue(projectPath, scope, key);
      if (values.length === 0) {
        console.error(paint(color.gray, `（未设置：${key}）`));
        process.exit(1);
      }
      for (const v of values) console.log(v);
    }),
  );

config
  .command('set <key> <value>')
  .description('设置配置项')
  .option('-g, --global', '使用全局配置')
  .addOption(scopeOption)
  .option('-p, --project <path|id|.>', '目标项目（默认当前目录）')
  .action(
    (key: string, value: string, opts: { global?: boolean; scope: string; project?: string }) =>
      run(async () => {
        const scope = resolveScope(opts.global, opts.scope);
        const projectPath = scope === 'local' ? await resolveProjectTarget(opts.project) : null;
        await core.setConfig(projectPath, scope, key, value);
        console.log(
          paint(color.green, '✓ ') + `已设置 ${paint(color.cyan, key)} = ${value}  [${fmtScope(scope)}]`,
        );
      }),
  );

config
  .command('unset <key>')
  .description('移除配置项')
  .option('-g, --global', '使用全局配置')
  .addOption(scopeOption)
  .option('-p, --project <path|id|.>', '目标项目（默认当前目录）')
  .action((key: string, opts: { global?: boolean; scope: string; project?: string }) =>
    run(async () => {
      const scope = resolveScope(opts.global, opts.scope);
      const projectPath = scope === 'local' ? await resolveProjectTarget(opts.project) : null;
      await core.unsetConfig(projectPath, scope, key);
      console.log(
        paint(color.green, '✓ ') + `已移除 ${paint(color.cyan, key)}  [${fmtScope(scope)}]`,
      );
    }),
  );

config
  .command('fields')
  .description('列出常用配置字段参考')
  .action(() =>
    run(async () => {
      for (const field of KNOWN_FIELDS) {
        const key = paint(color.cyan, field.key);
        const type = paint(color.gray, `<${field.type}>`);
        const placeholder = field.placeholder ? paint(color.gray, ` 默认/示例=${field.placeholder}`) : '';
        console.log(`${key}  ${type}${placeholder}`);
        console.log(paint(color.dim, `  ${field.label}`));
      }
    }),
  );

// ---------------------------------------------------------------------------
// profile
// ---------------------------------------------------------------------------

const profile = program.command('profile').alias('pf').description('管理配置档案');

profile
  .command('list')
  .description('列出所有配置档案')
  .action(() =>
    run(async () => {
      const list = await core.readProfiles();
      if (list.length === 0) {
        console.log(paint(color.gray, '（暂无档案，使用 gcm profile create 创建）'));
        return;
      }
      for (const p of list) {
        const name = paint(color.bold, p.name);
        const count = paint(color.cyan, `${p.entries.length} 项`);
        const desc = p.description ? paint(color.gray, `  ${p.description}`) : '';
        console.log(`${name}  ${count}${desc}`);
      }
    }),
  );

profile
  .command('show <name>')
  .description('查看档案详情')
  .action((name: string) =>
    run(async () => {
      const p = await core.findProfileByName(name);
      if (!p) throw new Error(`档案不存在：${name}`);
      console.log(paint(color.bold, p.name) + paint(color.gray, `  [${p.scope}]`));
      if (p.description) console.log(paint(color.gray, `  ${p.description}`));
      console.log(paint(color.gray, `  更新于 ${p.updatedAt} · ${p.entries.length} 项`));
      for (const e of p.entries) {
        console.log(`  ${paint(color.cyan, e.key)} = ${e.value}`);
      }
    }),
  );

profile
  .command('create <name>')
  .description('创建配置档案')
  .option('-e, --entry <key=value>', '新增一条配置项（可多次）', collect, [])
  .option('--from-project <path|id|.>', '从指定项目的 local 配置导入全部条目')
  .option('-d, --description <text>', '档案描述')
  .action(
    (name: string, opts: { entry: string[]; fromProject?: string; description?: string }) =>
      run(async () => {
        const entries: ConfigProfileEntry[] = [];
        for (const raw of opts.entry) {
          const eq = raw.indexOf('=');
          if (eq < 0) throw new Error(`无效的 --entry：${raw}（应为 key=value）`);
          const key = raw.slice(0, eq).trim();
          if (!key) throw new Error(`无效的 --entry：${raw}`);
          entries.push({ key, value: raw.slice(eq + 1) });
        }
        if (opts.fromProject) {
          const repo = await resolveProjectTarget(opts.fromProject);
          const list = await core.listConfig(repo, 'local');
          for (const e of list) entries.push({ key: e.key, value: e.value });
        }
        if (entries.length === 0) {
          throw new Error('档案为空：请用 -e 或 --from-project 添加条目');
        }
        if (await core.findProfileByName(name)) {
          throw new Error(`档案「${name}」已存在，请换一个名称`);
        }
        const created: ConfigProfile = {
          id: '',
          name,
          description: opts.description,
          scope: 'local',
          entries,
          updatedAt: new Date().toISOString(),
        };
        await core.upsertProfile(created);
        console.log(paint(color.green, '✓ ') + `已创建档案「${name}」(${entries.length} 项)`);
      }),
  );

profile
  .command('delete <name>')
  .description('删除配置档案')
  .action((name: string) =>
    run(async () => {
      const p = await core.findProfileByName(name);
      if (!p) throw new Error(`档案不存在：${name}`);
      await core.deleteProfileById(p.id);
      console.log(paint(color.green, '✓ ') + `已删除档案「${name}」`);
    }),
  );

profile
  .command('apply <name> [targets...]')
  .description('将档案应用到多个项目（默认当前目录）')
  .action((name: string, targets: string[]) =>
    run(async () => {
      const p = await core.findProfileByName(name);
      if (!p) throw new Error(`档案不存在：${name}`);
      const list = targets.length > 0 ? targets : ['.'];
      const success: string[] = [];
      const failed: Array<{ path: string; error: string }> = [];
      for (const t of list) {
        try {
          const repo = await resolveProjectTarget(t);
          await core.applyEntriesToRepo(p.entries, repo);
          success.push(repo);
        } catch (error) {
          failed.push({
            path: t,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      for (const r of success) {
        console.log(paint(color.green, '✓ ') + `已应用「${name}」到 ${r}`);
      }
      for (const f of failed) {
        console.error(paint(color.red, '✗ ') + `${f.path}：${f.error}`);
      }
      if (failed.length > 0) process.exit(1);
    }),
  );

profile
  .command('export [file]')
  .description('导出全部档案为 JSON（缺省输出到 stdout）')
  .action((file: string | undefined) =>
    run(async () => {
      const profiles = await core.readProfiles();
      if (profiles.length === 0) throw new Error('没有可导出的档案');
      const payload = {
        app: 'git-config-manager',
        version: 1,
        exportedAt: new Date().toISOString(),
        profiles,
      };
      const json = JSON.stringify(payload, null, 2);
      if (file) {
        await fs.writeFile(file, json, 'utf8');
        console.log(paint(color.green, '✓ ') + `已导出 ${profiles.length} 个档案到 ${file}`);
      } else {
        process.stdout.write(json + '\n');
      }
    }),
  );

profile
  .command('import <file>')
  .description('从 JSON 导入档案（按名称合并）')
  .action((file: string) =>
    run(async () => {
      let parsed: unknown;
      try {
        const raw = await fs.readFile(file, 'utf8');
        parsed = JSON.parse(raw);
      } catch (error) {
        throw new Error(`无法解析文件：${error instanceof Error ? error.message : String(error)}`);
      }
      const imported = core.extractProfiles(parsed);
      if (imported.length === 0) throw new Error('文件中未找到有效的配置档案');
      const result = await core.mergeImportedProfiles(imported);
      console.log(
        paint(color.green, '✓ ') +
          `导入完成：新增 ${result.added} · 更新 ${result.updated} · 共 ${result.total}`,
      );
    }),
  );

program.parseAsync(process.argv).catch((error) => {
  console.error(paint(color.red, '✗ ') + (error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
