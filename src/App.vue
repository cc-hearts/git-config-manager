<template>
  <a-config-provider :theme="darkTheme">
    <div class="app-frame">
      <ProjectSidebar
        :projects="projects"
        :profiles="profiles"
        :selected="selected"
        @add="handleAdd"
        @select-project="handleSelectProject"
        @select-global="handleSelectGlobal"
        @select-profiles="handleSelectProfiles"
        @remove="handleRemove"
        @refresh="handleRefresh"
      />

      <main class="app-content">
        <ConfigEditor
          v-if="selected.type === 'project' && selectedProject"
          :key="selectedProject.id"
          :project="selectedProject"
          scope="local"
          :profiles="profiles"
          @refresh-project="handleProjectMetaRefresh"
        />
        <ConfigEditor
          v-else-if="selected.type === 'global'"
          :key="'global'"
          :project="null"
          scope="global"
          :profiles="profiles"
        />
        <ProfileManager
          v-else-if="selected.type === 'profiles'"
          :profiles="profiles"
          :projects="projects"
          @changed="loadProfiles"
        />
        <div v-else class="placeholder">
          <a-empty description="选择左侧的项目或全局配置开始管理" />
        </div>
      </main>
    </div>
  </a-config-provider>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { message } from 'antdv-next';
import ProjectSidebar from './components/ProjectSidebar.vue';
import ConfigEditor from './components/ConfigEditor.vue';
import ProfileManager from './components/ProfileManager.vue';
import { darkTheme } from './theme/antd-theme';
import type { ConfigProfile, GitProject } from './shared/types';

const api = window.gitConfig;

const projects = ref<GitProject[]>([]);
const profiles = ref<ConfigProfile[]>([]);
const selected = reactive<{
  type: 'project' | 'global' | 'profiles';
  projectId?: string;
}>({ type: 'global' });

const selectedProject = computed(() =>
  selected.projectId
    ? projects.value.find((p) => p.id === selected.projectId) ?? null
    : null,
);

const loadProjects = async () => {
  try {
    projects.value = await api.listProjects();
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

const loadProfiles = async () => {
  try {
    profiles.value = await api.listProfiles();
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

const handleAdd = async () => {
  try {
    const project = await api.addProject();
    if (!project) {
      return;
    }
    await loadProjects();
    selected.type = 'project';
    selected.projectId = project.id;
    message.success(`已添加项目「${project.name}」`);
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

const handleSelectProject = (project: GitProject) => {
  selected.type = 'project';
  selected.projectId = project.id;
};

const handleSelectGlobal = () => {
  selected.type = 'global';
  selected.projectId = undefined;
};

const handleSelectProfiles = () => {
  selected.type = 'profiles';
  selected.projectId = undefined;
};

const handleRemove = async (projectId: string) => {
  try {
    const next = await api.removeProject(projectId);
    projects.value = next;
    if (selected.type === 'project' && selected.projectId === projectId) {
      selected.type = next.length ? 'project' : 'global';
      selected.projectId = next[0]?.id;
    }
    message.success('已移除项目');
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

const handleRefresh = async (projectId: string) => {
  try {
    const refreshed = await api.refreshProject(projectId);
    projects.value = projects.value.map((p) =>
      p.id === refreshed.id ? { ...p, ...refreshed } : p,
    );
    message.success('已刷新项目信息');
  } catch (error) {
    message.error(getErrorMessage(error));
  }
};

const handleProjectMetaRefresh = async () => {
  if (selected.type !== 'project' || !selected.projectId) {
    return;
  }
  try {
    const refreshed = await api.refreshProject(selected.projectId);
    projects.value = projects.value.map((p) =>
      p.id === refreshed.id ? { ...p, ...refreshed } : p,
    );
  } catch {
    // 元信息刷新失败不影响配置编辑，静默处理
  }
};

const getErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};

onMounted(async () => {
  await Promise.all([loadProjects(), loadProfiles()]);
  if (projects.value.length > 0) {
    selected.type = 'project';
    selected.projectId = projects.value[0].id;
  }
});
</script>

<style scoped>
.app-frame {
  display: flex;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: #0b0c0d;
}

.app-content {
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.placeholder {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
