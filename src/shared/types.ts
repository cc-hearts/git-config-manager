// 共享类型定义 - 主进程与渲染进程共用

export type ConfigScope = 'local' | 'global' | 'system';

/** 已登记的本地 Git 项目 */
export interface GitProject {
  id: string;
  name: string;
  /** 仓库根目录绝对路径 */
  path: string;
  currentBranch: string;
  defaultBaseBranch: string;
  /** origin 远程地址（如存在） */
  remoteUrl?: string;
  isGitRepo: boolean;
}

/** 单条 git 配置项 */
export interface GitConfigEntry {
  key: string;
  value: string;
  scope: ConfigScope;
  /** 来源文件路径（去掉 `file:` 前缀），可能为空（如 command line 来源） */
  file?: string;
  /** 该 key 在当前作用域中出现多次（multivar） */
  multiple?: boolean;
}

/** 配置档案中的一条配置 */
export interface ConfigProfileEntry {
  key: string;
  value: string;
}

/** 可复用的配置档案，可一键应用到某个项目的 local 配置 */
export interface ConfigProfile {
  id: string;
  name: string;
  description?: string;
  /** 应用时写入的作用域，目前固定为 local */
  scope: ConfigScope;
  entries: ConfigProfileEntry[];
  updatedAt: string;
}

/** 常用字段表单的字段定义 */
export interface KnownField {
  key: string;
  label: string;
  group: string;
  type: 'text' | 'boolean' | 'select';
  options?: { label: string; value: string }[];
  placeholder?: string;
  help?: string;
  /** 通常只在全局配置中使用 */
  globalOnly?: boolean;
  /** 通常只在本地仓库配置中使用 */
  localOnly?: boolean;
}

/** 暴露给渲染进程的 API（通过 contextBridge 注入到 window.gitConfig） */
export interface GitConfigAPI {
  // 项目
  listProjects: () => Promise<GitProject[]>;
  addProject: () => Promise<GitProject | null>;
  removeProject: (projectId: string) => Promise<GitProject[]>;
  refreshProject: (projectId: string) => Promise<GitProject>;
  // 配置读写
  listConfig: (
    projectPath: string | null,
    scope: ConfigScope,
  ) => Promise<GitConfigEntry[]>;
  setConfig: (
    projectPath: string | null,
    scope: ConfigScope,
    key: string,
    value: string,
  ) => Promise<void>;
  unsetConfig: (
    projectPath: string | null,
    scope: ConfigScope,
    key: string,
  ) => Promise<void>;
  readConfigRaw: (
    projectPath: string | null,
    scope: ConfigScope,
  ) => Promise<{ content: string; file: string | null }>;
  // 配置档案
  listProfiles: () => Promise<ConfigProfile[]>;
  saveProfile: (profile: ConfigProfile) => Promise<ConfigProfile[]>;
  deleteProfile: (profileId: string) => Promise<ConfigProfile[]>;
  applyProfile: (projectPath: string, profileId: string) => Promise<void>;
  exportProfile: () => Promise<{ path: string; count: number } | null>;
  importProfile: () => Promise<{
    added: number;
    updated: number;
    total: number;
  } | null>;
  applyToProjects: (
    profileId: string,
    projectPaths: string[],
  ) => Promise<{
    success: string[];
    failed: Array<{ path: string; error: string }>;
  }>;
  // 系统
  revealPath: (targetPath: string) => Promise<void>;
}

/** 常用字段定义（渲染进程使用） */
export const KNOWN_FIELDS: KnownField[] = [
  // 身份
  { key: 'user.name', label: '提交用户名', group: '身份', type: 'text', placeholder: 'Carl Chen' },
  { key: 'user.email', label: '提交邮箱', group: '身份', type: 'text', placeholder: 'carl@example.com' },
  { key: 'user.signingkey', label: '签名密钥 ID', group: '身份', type: 'text', help: 'GPG key ID 或 SSH key 指纹' },
  // 签名
  { key: 'commit.gpgsign', label: '提交时签名', group: '签名', type: 'boolean' },
  { key: 'tag.gpgsign', label: '打标签时签名', group: '签名', type: 'boolean' },
  {
    key: 'gpg.format',
    label: '签名格式',
    group: '签名',
    type: 'select',
    options: [
      { label: 'openpgp（默认）', value: 'openpgp' },
      { label: 'x509', value: 'x509' },
      { label: 'ssh', value: 'ssh' },
    ],
  },
  { key: 'gpg.ssh.program', label: 'SSH 签名程序', group: '签名', type: 'text', placeholder: 'ssh-keygen' },
  // 编辑器
  { key: 'core.editor', label: '默认编辑器', group: '编辑器', type: 'text', placeholder: 'code --wait' },
  { key: 'core.pager', label: '分页器', group: '编辑器', type: 'text', placeholder: 'less' },
  // 行为
  {
    key: 'pull.rebase',
    label: 'Pull 时 Rebase',
    group: '行为',
    type: 'select',
    options: [
      { label: '关闭（merge）', value: 'false' },
      { label: '开启', value: 'true' },
      { label: 'merges', value: 'merges' },
    ],
  },
  {
    key: 'pull.ff',
    label: 'Pull 快进策略',
    group: '行为',
    type: 'select',
    options: [
      { label: '默认', value: 'true' },
      { label: '禁止创建 merge commit', value: 'false' },
      { label: '仅快进', value: 'only' },
    ],
  },
  {
    key: 'push.default',
    label: 'Push 默认行为',
    group: '行为',
    type: 'select',
    options: [
      { label: 'simple', value: 'simple' },
      { label: 'current', value: 'current' },
      { label: 'upstream', value: 'upstream' },
      { label: 'matching', value: 'matching' },
    ],
  },
  {
    key: 'core.autocrlf',
    label: '自动换行符',
    group: '行为',
    type: 'select',
    options: [
      { label: '关闭', value: 'false' },
      { label: '开启', value: 'true' },
      { label: 'input', value: 'input' },
    ],
  },
  { key: 'core.filemode', label: '记录文件权限位', group: '行为', type: 'boolean' },
  { key: 'rebase.autoStash', label: 'Rebase 自动 stash', group: '行为', type: 'boolean' },
  {
    key: 'init.defaultBranch',
    label: '初始默认分支',
    group: '行为',
    type: 'text',
    placeholder: 'main',
    globalOnly: true,
  },
  {
    key: 'credential.helper',
    label: '凭据助手',
    group: '行为',
    type: 'text',
    placeholder: 'osxkeychain',
    globalOnly: true,
  },
  // 网络
  { key: 'http.sslVerify', label: '校验 HTTPS 证书', group: '网络', type: 'boolean' },
];

export const FIELD_GROUPS = ['身份', '签名', '编辑器', '行为', '网络'];
