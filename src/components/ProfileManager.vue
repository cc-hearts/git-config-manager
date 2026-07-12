<template>
  <div class="profile-manager">
    <div class="pm-header">
      <div>
        <h2 class="pm-title">配置档案</h2>
        <p class="pm-subtitle">
          将常用的 git 配置（如工作账号 / 个人账号 / 签名设置）保存为档案，可一键应用到任意项目的本地配置。
        </p>
      </div>
      <a-space>
        <a-button @click="handleExport">导出</a-button>
        <a-button @click="handleImport">导入</a-button>
        <a-button type="primary" @click="openCreate">
          <template #icon><PlusOutlined /></template>
          新建档案
        </a-button>
      </a-space>
    </div>

    <a-spin :spinning="loading">
      <div v-if="profiles.length === 0" class="pm-empty">
        <a-empty description="还没有配置档案，点击「新建档案」创建第一个" />
      </div>
      <div v-else class="profile-grid">
        <div v-for="profile in profiles" :key="profile.id" class="profile-card">
          <div class="card-head">
            <div class="card-title">{{ profile.name }}</div>
            <div class="card-actions">
              <a-button type="link" size="small" @click="openApply(profile)">应用</a-button>
              <a-button type="text" size="small" @click="openEdit(profile)">
                <template #icon><EditOutlined /></template>
              </a-button>
              <a-popconfirm title="确定删除该档案？" @confirm="remove(profile)">
                <a-button type="text" size="small" danger>
                  <template #icon><DeleteOutlined /></template>
                </a-button>
              </a-popconfirm>
            </div>
          </div>
          <div v-if="profile.description" class="card-desc">{{ profile.description }}</div>
          <div class="card-entries">
            <a-tag v-for="entry in profile.entries.slice(0, 6)" :key="entry.key" class="entry-tag">
              <span class="mono">{{ entry.key }}</span>
            </a-tag>
            <a-tag v-if="profile.entries.length > 6" class="entry-tag">
              +{{ profile.entries.length - 6 }}
            </a-tag>
            <span v-if="profile.entries.length === 0" class="text-tertiary">（空档案）</span>
          </div>
          <div class="card-footer">
            <span class="text-tertiary">{{ profile.entries.length }} 项 · 更新于 {{ formatDate(profile.updatedAt) }}</span>
          </div>
        </div>
      </div>
    </a-spin>

    <!-- 编辑 / 新建 弹窗 -->
    <a-modal
      v-model:open="modalOpen"
      :title="modalForm.id ? '编辑档案' : '新建档案'"
      width="640px"
      ok-text="保存"
      cancel-text="取消"
      :confirm-loading="saving"
      @ok="submit"
    >
      <a-form layout="vertical">
        <div class="modal-row">
          <a-form-item label="名称" required class="flex-1">
            <a-input v-model:value="modalForm.name" placeholder="例如：公司账号" />
          </a-form-item>
          <a-form-item label="从项目导入" class="import-col">
            <a-select
              v-model:value="importProjectId"
              placeholder="选择项目后导入"
              allow-clear
              style="width: 200px"
              @change="handleImportFromProject"
            >
              <a-select-option v-for="p in projects" :key="p.id" :value="p.id">
                {{ p.name }}
              </a-select-option>
            </a-select>
          </a-form-item>
        </div>
        <a-form-item label="描述">
          <a-input v-model:value="modalForm.description" placeholder="可选说明" />
        </a-form-item>

        <div class="entries-head">
          <span>配置项 ({{ modalForm.entries.length }})</span>
          <a-button type="link" size="small" @click="addEntry">
            <template #icon><PlusOutlined /></template>
            添加一项
          </a-button>
        </div>
        <div class="entries-list">
          <div v-for="(entry, index) in modalForm.entries" :key="index" class="entry-row">
            <a-input
              v-model:value="entry.key"
              placeholder="key，例如 user.email"
              class="mono entry-key"
            />
            <a-input
              v-model:value="entry.value"
              placeholder="value"
              class="mono entry-value"
            />
            <a-button type="text" size="small" danger @click="removeEntry(index)">
              <template #icon><DeleteOutlined /></template>
            </a-button>
          </div>
          <div v-if="modalForm.entries.length === 0" class="entries-empty">
            暂无配置项，点击「添加一项」或从项目导入。
          </div>
        </div>
      </a-form>
    </a-modal>

    <!-- 批量应用到多个项目 -->
    <a-modal
      v-model:open="applyModalOpen"
      :title="`应用档案「${applyingProfile?.name ?? ''}」`"
      ok-text="应用"
      cancel-text="取消"
      :confirm-loading="applying"
      @ok="confirmApply"
    >
      <p class="apply-tip">
        选择要应用到的项目（已选 {{ applySelected.length }} / {{ projects.length }}）：
      </p>
      <a-checkbox-group v-model:value="applySelected" class="apply-checks">
        <div v-for="p in projects" :key="p.id" class="apply-row">
          <a-checkbox :value="p.path">
            <span class="apply-name">{{ p.name }}</span>
            <span class="mono apply-branch">{{ p.currentBranch }}</span>
          </a-checkbox>
        </div>
      </a-checkbox-group>
      <a-empty v-if="projects.length === 0" description="还没有项目，先在侧边栏添加" />
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { message } from 'antdv-next';
import { DeleteOutlined, EditOutlined, PlusOutlined } from './icons';
import type { ConfigProfile, ConfigProfileEntry, GitProject } from '../shared/types';
import { api } from '../api';

const props = defineProps<{
  profiles: ConfigProfile[];
  projects: GitProject[];
}>();

const emit = defineEmits<{ (e: 'changed'): void }>();

const loading = ref(false);
const saving = ref(false);
const modalOpen = ref(false);
const importProjectId = ref<string | undefined>(undefined);

const applyModalOpen = ref(false);
const applying = ref(false);
const applyingProfile = ref<ConfigProfile | null>(null);
const applySelected = ref<string[]>([]);

interface ModalForm {
  id: string;
  name: string;
  description: string;
  entries: ConfigProfileEntry[];
}

const modalForm = reactive<ModalForm>({
  id: '',
  name: '',
  description: '',
  entries: [],
});

const openCreate = () => {
  modalForm.id = '';
  modalForm.name = '';
  modalForm.description = '';
  modalForm.entries = [];
  importProjectId.value = undefined;
  modalOpen.value = true;
};

const openEdit = (profile: ConfigProfile) => {
  modalForm.id = profile.id;
  modalForm.name = profile.name;
  modalForm.description = profile.description ?? '';
  modalForm.entries = profile.entries.map((entry) => ({ ...entry }));
  importProjectId.value = undefined;
  modalOpen.value = true;
};

const addEntry = () => {
  modalForm.entries.push({ key: '', value: '' });
};

const removeEntry = (index: number) => {
  modalForm.entries.splice(index, 1);
};

const handleImportFromProject = async (projectId: string | undefined) => {
  if (!projectId) {
    return;
  }
  const project = props.projects.find((p) => p.id === projectId);
  if (!project) {
    return;
  }
  try {
    const list = await api.listConfig(project.path, 'local');
    const existing = new Set(modalForm.entries.map((e) => e.key));
    let added = 0;
    for (const entry of list) {
      if (existing.has(entry.key)) {
        const target = modalForm.entries.find((e) => e.key === entry.key);
        if (target) {
          target.value = entry.value;
        }
      } else {
        modalForm.entries.push({ key: entry.key, value: entry.value });
        existing.add(entry.key);
        added += 1;
      }
    }
    message.success(`已从「${project.name}」导入配置（新增 ${added} 项，覆盖 ${list.length - added} 项）`);
  } catch (error) {
    message.error(getErrorMessage(error));
  } finally {
    importProjectId.value = undefined;
  }
};

const submit = async () => {
  const name = modalForm.name.trim();
  if (!name) {
    message.warning('请填写档案名称');
    return;
  }
  const entries = modalForm.entries
    .map((entry) => ({ key: entry.key.trim(), value: entry.value }))
    .filter((entry) => entry.key.length > 0);

  saving.value = true;
  try {
    await api.saveProfile({
      id: modalForm.id,
      name,
      description: modalForm.description.trim() || undefined,
      scope: 'local',
      entries,
      updatedAt: new Date().toISOString(),
    });
    message.success(modalForm.id ? '档案已更新' : '档案已创建');
    modalOpen.value = false;
    emit('changed');
  } catch (error) {
    message.error(getErrorMessage(error));
  } finally {
    saving.value = false;
  }
};

const openApply = (profile: ConfigProfile) => {
  applyingProfile.value = profile;
  applySelected.value = [];
  applyModalOpen.value = true;
};

const confirmApply = async () => {
  if (!applyingProfile.value) {
    return;
  }
  if (applySelected.value.length === 0) {
    message.warning('请至少选择一个项目');
    return;
  }
  applying.value = true;
  try {
    const result = await api.applyToProjects(
      applyingProfile.value.id,
      applySelected.value,
    );
    if (result.failed.length === 0) {
      message.success(`已应用到 ${result.success.length} 个项目`);
    } else {
      const names = result.failed
        .map((f) => f.path.split(/[\\/]/).filter(Boolean).pop() || f.path)
        .join('、');
      message.warning(
        `成功 ${result.success.length} 个，失败 ${result.failed.length} 个：${names}`,
      );
    }
    applyModalOpen.value = false;
    emit('changed');
  } catch (error) {
    message.error(getErrorMessage(error));
  } finally {
    applying.value = false;
  }
};

const handleExport = async () => {
  try {
    const result = await api.exportProfile();
    if (!result) {
      return;
    }
    message.success(`已导出 ${result.count} 个档案到\n${result.path}`);
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

const handleImport = async () => {
  try {
    const result = await api.importProfile();
    if (!result) {
      return;
    }
    message.success(
      `导入完成：新增 ${result.added}，更新 ${result.updated}，共 ${result.total} 个档案`,
    );
    emit('changed');
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

const remove = async (profile: ConfigProfile) => {
  try {
    await api.deleteProfile(profile.id);
    message.success(`已删除「${profile.name}」`);
    emit('changed');
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

const formatDate = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const getErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};
</script>

<style scoped>
.profile-manager {
  padding: 24px;
  height: 100%;
  overflow-y: auto;
}

.pm-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}

.pm-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: #f5f5f5;
}

.pm-subtitle {
  margin: 6px 0 0;
  font-size: 13px;
  color: #8e8e8e;
  max-width: 560px;
  line-height: 1.6;
}

.pm-empty {
  padding: 60px 0;
}

.profile-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 14px;
}

.profile-card {
  background: #15171a;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.card-title {
  font-size: 14px;
  font-weight: 600;
  color: #f5f5f5;
}

.card-actions {
  display: flex;
  gap: 2px;
  opacity: 0.6;
}

.profile-card:hover .card-actions {
  opacity: 1;
}

.card-desc {
  font-size: 12px;
  color: #8e8e8e;
  line-height: 1.5;
}

.card-entries {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 24px;
}

.entry-tag {
  margin: 0;
  font-size: 11px;
}

.card-footer {
  font-size: 11px;
  color: #696969;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  padding-top: 8px;
}

.text-tertiary {
  color: #696969;
  font-size: 12px;
}

.modal-row {
  display: flex;
  gap: 12px;
}

.flex-1 {
  flex: 1;
}

.import-col {
  flex-shrink: 0;
}

.entries-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: #c2c2c2;
  margin: 8px 0 8px;
}

.entries-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 280px;
  overflow-y: auto;
  padding: 4px;
  background: rgba(255, 255, 255, 0.02);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 8px;
}

.entry-row {
  display: flex;
  gap: 6px;
  align-items: center;
}

.entry-key {
  flex: 1.1;
}

.entry-value {
  flex: 1.4;
}

.entries-empty {
  padding: 16px;
  text-align: center;
  font-size: 12px;
  color: #696969;
}

.apply-tip {
  margin: 0 0 12px;
  font-size: 13px;
  color: #c2c2c2;
}

.apply-checks {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-height: 320px;
  overflow-y: auto;
  gap: 4px;
}

.apply-row {
  padding: 6px 8px;
  border-radius: 6px;
}

.apply-row:hover {
  background: rgba(255, 255, 255, 0.04);
}

.apply-name {
  margin-right: 8px;
  color: #f5f5f5;
}

.apply-branch {
  font-size: 11px;
  color: #60a5fa;
}
</style>
