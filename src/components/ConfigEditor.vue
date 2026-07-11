<template>
  <div class="config-editor">
    <!-- 头部信息 -->
    <div class="editor-header">
      <div class="header-left">
        <h2 class="editor-title">{{ title }}</h2>
        <div class="header-meta">
          <span v-if="project" class="meta-item mono" :title="project.path">
            {{ project.path }}
          </span>
          <a-tag v-if="project" color="blue" class="mono">{{ project.currentBranch }}</a-tag>
          <a-tag v-if="project?.remoteUrl" :title="project.remoteUrl" class="meta-remote">
            <span class="mono">{{ shortenUrl(project.remoteUrl) }}</span>
          </a-tag>
          <a-tag v-else-if="!project" color="purple">全局配置</a-tag>
        </div>
      </div>
      <div class="header-actions">
        <a-dropdown
          v-if="project && profiles.length"
          placement="bottomRight"
          :trigger="['click']"
          :menu="{ items: profileMenuItems, onClick: handleApplyProfile }"
        >
          <a-button>应用档案 <DownOutlined /></a-button>
        </a-dropdown>
        <a-button @click="loadAll" :loading="loading">刷新</a-button>
        <a-button v-if="project" @click="revealProject">在 Finder 中打开</a-button>
      </div>
    </div>

    <a-tabs v-model:activeKey="activeTab" class="editor-tabs">
      <!-- 常用配置 -->
      <a-tab-pane key="common" tab="常用配置">
        <a-spin :spinning="loading">
          <div v-for="group in groups" :key="group" class="field-group">
            <div class="group-title">{{ group }}</div>
            <a-form layout="vertical" :disabled="loading">
              <a-form-item
                v-for="field in fieldsInGroup(group)"
                :key="field.key"
                :label="field.label"
              >
                <div class="field-row">
                  <div class="field-control">
                    <a-input
                      v-if="field.type === 'text'"
                      v-model:value="drafts[field.key]"
                      :placeholder="field.placeholder"
                      allow-clear
                      class="mono"
                      @blur="commitDraft(field)"
                      @press-enter="commitDraft(field)"
                    />
                    <a-switch
                      v-else-if="field.type === 'boolean'"
                      :checked="effectiveValue(field.key) === 'true'"
                      @change="(v) => commitField(field, v ? 'true' : 'false')"
                    />
                    <a-select
                      v-else
                      v-model:value="drafts[field.key]"
                      :placeholder="`选择 ${field.label}`"
                      allow-clear
                      @change="commitDraft(field)"
                    >
                      <a-select-option
                        v-for="opt in field.options"
                        :key="opt.value"
                        :value="opt.value"
                      >
                        {{ opt.label }}
                      </a-select-option>
                    </a-select>
                  </div>
                  <a-tag :color="sourceColor(field.key)">{{ sourceLabel(field.key) }}</a-tag>
                  <a-tooltip title="清除当前作用域的值">
                    <a-button
                      type="text"
                      size="small"
                      :disabled="!hasActiveValue(field.key)"
                      @click="resetField(field)"
                    >
                      <template #icon><ReloadOutlined /></template>
                    </a-button>
                  </a-tooltip>
                </div>
                <div v-if="field.help" class="field-help">{{ field.help }}</div>
                <div v-if="field.globalOnly && !isGlobal" class="field-help">
                  该项通常在全局配置中设置。
                </div>
              </a-form-item>
            </a-form>
          </div>
          <a-empty v-if="visibleFields.length === 0" description="没有可配置的常用项" />
        </a-spin>
      </a-tab-pane>

      <!-- 全部配置 -->
      <a-tab-pane key="all" :tab="`全部配置 (${entries.length})`">
        <div class="all-toolbar">
          <a-input-search
            v-model:value="search"
            placeholder="搜索 key 或 value"
            allow-clear
            style="max-width: 320px"
          />
          <a-button type="primary" @click="openAddModal">+ 添加配置项</a-button>
        </div>
        <a-table
          :columns="allColumns"
          :data-source="filteredEntries"
          :pagination="{ pageSize: 50, size: 'small' }"
          row-key="_rk"
          size="small"
          :scroll="{ y: 'calc(100vh - 360px)' }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'key'">
              <span class="mono">{{ record.key }}</span>
              <a-tag v-if="record.multiple" color="orange" size="small">多值</a-tag>
            </template>
            <template v-else-if="column.key === 'value'">
              <span class="mono value-cell">{{ record.value }}</span>
            </template>
            <template v-else-if="column.key === 'file'">
              <a-tooltip v-if="record.file" :title="record.file">
                <span class="file-cell">{{ basename(record.file) }}</span>
              </a-tooltip>
              <span v-else class="text-tertiary">—</span>
            </template>
            <template v-else-if="column.key === 'action'">
              <a-space :size="4">
                <a-button type="link" size="small" @click="openEditModal(record)">编辑</a-button>
                <a-popconfirm title="确定移除该配置项吗？" @confirm="removeEntry(record)">
                  <a-button type="link" size="small" danger>移除</a-button>
                </a-popconfirm>
              </a-space>
            </template>
          </template>
        </a-table>
      </a-tab-pane>

      <!-- 原始文件 -->
      <a-tab-pane key="raw" tab="原始文件">
        <div class="raw-toolbar">
          <span class="text-tertiary mono">{{ raw.file || '未找到配置文件' }}</span>
          <a-button
            v-if="raw.file"
            size="small"
            @click="revealRaw"
          >在 Finder 中显示</a-button>
        </div>
        <pre class="raw-content mono">{{ raw.content || '(空)' }}</pre>
      </a-tab-pane>
    </a-tabs>

    <!-- 添加 / 编辑 自定义配置项 -->
    <a-modal
      v-model:open="modalOpen"
      :title="modalMode === 'add' ? '添加配置项' : '编辑配置项'"
      :ok-text="modalMode === 'add' ? '添加' : '保存'"
      cancel-text="取消"
      :confirm-loading="modalSaving"
      @ok="submitModal"
    >
      <a-form layout="vertical">
        <a-form-item label="Key" required>
          <a-input
            v-model:value="modalForm.key"
            placeholder="例如 user.email"
            class="mono"
            :disabled="modalMode === 'edit'"
          />
        </a-form-item>
        <a-form-item label="Value" required>
          <a-textarea
            v-model:value="modalForm.value"
            :rows="3"
            placeholder="配置值"
            class="mono"
          />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, h, reactive, ref, watch } from 'vue';
import { message } from 'antdv-next';
import type { TableColumnsType } from 'antdv-next';
import { DownOutlined, ReloadOutlined } from './icons';
import {
  FIELD_GROUPS,
  KNOWN_FIELDS,
  type ConfigProfile,
  type ConfigScope,
  type GitConfigEntry,
  type GitProject,
  type KnownField,
} from '../shared/types';

const props = defineProps<{
  project: GitProject | null;
  scope: ConfigScope;
  profiles: ConfigProfile[];
}>();

const emit = defineEmits<{ (e: 'refresh-project'): void }>();

const api = window.gitConfig;

const isGlobal = computed(() => props.scope !== 'local');
const title = computed(() =>
  props.project ? `项目配置 · ${props.project.name}` : '全局 Git 配置',
);

const loading = ref(false);
const activeTab = ref<'common' | 'all' | 'raw'>('common');
const entries = ref<GitConfigEntry[]>([]);
const globalEntries = ref<GitConfigEntry[]>([]);
const raw = reactive<{ content: string; file: string | null }>({
  content: '',
  file: null,
});
const drafts = reactive<Record<string, string>>({});
const search = ref('');

const localMap = computed<Map<string, string>>(() => toValueMap(entries.value));
const globalMap = computed<Map<string, string>>(() => toValueMap(globalEntries.value));

const visibleFields = computed(() =>
  KNOWN_FIELDS.filter((field) => !(isGlobal.value && field.localOnly)),
);

const groups = computed(() =>
  FIELD_GROUPS.filter((group) =>
    visibleFields.value.some((field) => field.group === group),
  ),
);

const fieldsInGroup = (group: string) =>
  visibleFields.value.filter((field) => field.group === group);

const allColumns: TableColumnsType = [
  { title: 'Key', key: 'key', width: 280, ellipsis: true },
  { title: 'Value', key: 'value', ellipsis: true },
  { title: '来源', key: 'file', width: 200, ellipsis: true },
  { title: '操作', key: 'action', width: 140, align: 'right' as const },
];

const filteredEntries = computed(() => {
  const keyword = search.value.trim().toLowerCase();
  const list = keyword
    ? entries.value.filter(
        (entry) =>
          entry.key.toLowerCase().includes(keyword) ||
          entry.value.toLowerCase().includes(keyword),
      )
    : entries.value;
  return list.map((entry, index) => ({ ...entry, _rk: `${entry.key}#${index}` }));
});

// ----- 加载 -----
const loadAll = async () => {
  loading.value = true;
  try {
    const projectPath = props.project?.path ?? null;
    const [list, rawResult] = await Promise.all([
      api.listConfig(projectPath, props.scope),
      api.readConfigRaw(projectPath, props.scope).catch(() => ({ content: '', file: null })),
    ]);
    entries.value = list;
    raw.content = rawResult.content;
    raw.file = rawResult.file;

    if (!isGlobal.value && props.project) {
      globalEntries.value = await api.listConfig(null, 'global').catch(() => []);
    } else {
      globalEntries.value = [];
    }
    syncDrafts();
  } catch (error) {
    message.error(getErrorMessage(error));
  } finally {
    loading.value = false;
  }
};

const syncDrafts = () => {
  for (const field of KNOWN_FIELDS) {
    drafts[field.key] = effectiveValue(field.key) ?? '';
  }
};

// ----- 取值 -----
const effectiveValue = (key: string): string | undefined => {
  if (isGlobal.value) {
    return globalMap.value.get(key);
  }
  return localMap.value.get(key) ?? globalMap.value.get(key);
};

const sourceLabel = (key: string): string => {
  if (isGlobal.value) {
    return globalMap.value.has(key) ? '全局' : '未设置';
  }
  if (localMap.value.has(key)) {
    return '本地';
  }
  return globalMap.value.has(key) ? '继承全局' : '未设置';
};

const sourceColor = (key: string): string => {
  const label = sourceLabel(key);
  if (label === '本地') {
    return 'blue';
  }
  if (label === '继承全局') {
    return 'default';
  }
  if (label === '全局') {
    return 'purple';
  }
  return 'default';
};

const hasActiveValue = (key: string): boolean => {
  if (isGlobal.value) {
    return globalMap.value.has(key);
  }
  return localMap.value.has(key);
};

// ----- 提交 -----
const commitField = async (field: KnownField, nextValue: string) => {
  const projectPath = props.project?.path ?? null;
  try {
    await api.setConfig(projectPath, props.scope, field.key, nextValue);
    message.success(`已更新 ${field.key}`);
    await loadAll();
    emit('refresh-project');
  } catch (error) {
    message.error(getErrorMessage(error));
    syncDrafts();
  }
};

const commitDraft = async (field: KnownField) => {
  const next = drafts[field.key] ?? '';
  const current = effectiveValue(field.key) ?? '';
  if (next === current) {
    return;
  }
  if (next.trim() === '') {
    await resetField(field);
    return;
  }
  await commitField(field, next);
};

const resetField = async (field: KnownField) => {
  const projectPath = props.project?.path ?? null;
  try {
    await api.unsetConfig(projectPath, props.scope, field.key);
    message.success(`已清除 ${field.key}`);
    await loadAll();
    emit('refresh-project');
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

// ----- 档案 -----
const profileIdMap = computed(
  () => new Map(props.profiles.map((p) => [p.id, p])),
);

const profileMenuItems = computed(() =>
  props.profiles.map((p) => ({
    key: p.id,
    label: h('div', { class: 'profile-menu-item' }, [
      h('span', null, p.name),
      h('span', { class: 'profile-menu-count' }, `${p.entries.length} 项`),
    ]),
  })),
);

const handleApplyProfile = async (menu: { key: string }) => {
  if (!props.project) {
    return;
  }
  const profile = profileIdMap.value.get(menu.key);
  if (!profile) {
    return;
  }
  try {
    await api.applyProfile(props.project.path, profile.id);
    message.success(`已应用档案「${profile.name}」`);
    await loadAll();
    emit('refresh-project');
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

// ----- 全部配置：增删改 -----
const modalOpen = ref(false);
const modalMode = ref<'add' | 'edit'>('add');
const modalSaving = ref(false);
const modalForm = reactive<{ key: string; value: string }>({ key: '', value: '' });

const openAddModal = () => {
  modalMode.value = 'add';
  modalForm.key = '';
  modalForm.value = '';
  modalOpen.value = true;
};

const openEditModal = (record: GitConfigEntry) => {
  modalMode.value = 'edit';
  modalForm.key = record.key;
  modalForm.value = record.value;
  modalOpen.value = true;
};

const submitModal = async () => {
  const key = modalForm.key.trim();
  const value = modalForm.value;
  if (!key) {
    message.warning('请填写 Key');
    return;
  }
  modalSaving.value = true;
  try {
    const projectPath = props.project?.path ?? null;
    await api.setConfig(projectPath, props.scope, key, value);
    message.success(modalMode.value === 'add' ? '已添加' : '已更新');
    modalOpen.value = false;
    await loadAll();
  } catch (error) {
    message.error(getErrorMessage(error));
  } finally {
    modalSaving.value = false;
  }
};

const removeEntry = async (record: GitConfigEntry) => {
  const projectPath = props.project?.path ?? null;
  try {
    await api.unsetConfig(projectPath, props.scope, record.key);
    message.success(`已移除 ${record.key}`);
    await loadAll();
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

// ----- 原始文件 / Finder -----
const revealRaw = async () => {
  if (!raw.file) {
    return;
  }
  try {
    await api.revealPath(raw.file);
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

const revealProject = async () => {
  if (!props.project) {
    return;
  }
  try {
    await api.revealPath(props.project.path);
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

// ----- 工具 -----
const basename = (filePath: string): string => {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  return parts.slice(-2).join('/') || filePath;
};

const shortenUrl = (url: string): string => {
  return url.replace(/^git@([^:]+):/, '$1/').replace(/^https?:\/\//, '').replace(/\.git$/, '');
};

const toValueMap = (list: GitConfigEntry[]): Map<string, string> => {
  const map = new Map<string, string>();
  for (const entry of list) {
    if (!map.has(entry.key)) {
      map.set(entry.key, entry.value);
    }
  }
  return map;
};

const getErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};

watch(
  () => [props.project?.id, props.scope] as const,
  () => {
    activeTab.value = 'common';
    loadAll();
  },
  { immediate: true },
);
</script>

<style scoped>
.config-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.editor-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 24px 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}

.editor-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: #f5f5f5;
}

.header-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
  font-size: 12px;
  color: #8e8e8e;
}

.meta-item {
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.editor-tabs {
  flex: 1;
  min-height: 0;
  padding: 0 24px;
}

.editor-tabs :deep(.ant-tabs-body-holder) {
  overflow: auto;
  min-height: 0;
}

.field-group {
  margin-bottom: 8px;
}

.group-title {
  font-size: 12px;
  font-weight: 600;
  color: #8e8e8e;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  margin: 16px 0 4px;
}

.field-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.field-control {
  flex: 1;
  max-width: 460px;
}

.field-help {
  margin-top: 4px;
  font-size: 12px;
  color: #696969;
}

.all-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 12px 0;
}

.value-cell {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}

.file-cell {
  color: #8e8e8e;
  font-size: 12px;
}

.text-tertiary {
  color: #696969;
}

.profile-menu-item {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  min-width: 180px;
}

.profile-menu-count {
  color: #8e8e8e;
  font-size: 12px;
}

.raw-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 12px 0;
}

.raw-content {
  margin: 0;
  padding: 16px;
  background: #0b0c0d;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  font-size: 12.5px;
  line-height: 1.6;
  color: #c2c2c2;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: calc(100vh - 320px);
  overflow: auto;
}
</style>
