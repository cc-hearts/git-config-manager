<template>
  <aside class="sidebar">
    <div class="sidebar-header">
      <div class="brand">
        <GithubOutlined class="brand-icon" />
        <span class="brand-title">Git Config Manager</span>
      </div>
      <a-tooltip title="添加项目目录">
        <a-button type="text" size="small" class="add-btn" @click="emit('add')">
          <template #icon><PlusOutlined /></template>
        </a-button>
      </a-tooltip>
    </div>

    <div class="sidebar-body">
      <div class="section-label">快捷</div>
      <button
        type="button"
        :class="['nav-item', selected.type === 'global' ? 'nav-item-active' : '']"
        @click="emit('select-global')"
      >
        <GlobalOutlined class="nav-icon" />
        <span class="nav-text">全局配置</span>
      </button>
      <button
        type="button"
        :class="['nav-item', selected.type === 'profiles' ? 'nav-item-active' : '']"
        @click="emit('select-profiles')"
      >
        <ProfileOutlined class="nav-icon" />
        <span class="nav-text">配置档案</span>
        <span v-if="profiles.length" class="nav-badge">{{ profiles.length }}</span>
      </button>

      <div class="section-label section-label-row">
        <span>项目</span>
        <span class="section-count">{{ projects.length }}</span>
      </div>

      <div v-if="projects.length === 0" class="empty-tip">
        还没有项目，点击右上角 <PlusOutlined /> 添加本地 Git 仓库。
      </div>

      <div
        v-for="project in projects"
        :key="project.id"
        :class="[
          'nav-item project-item',
          selected.type === 'project' && selected.projectId === project.id
            ? 'nav-item-active'
            : '',
        ]"
        @click="emit('select-project', project)"
      >
        <div class="project-main">
          <div class="project-name">{{ project.name }}</div>
          <div class="project-sub">
            <span class="mono branch">{{ project.currentBranch }}</span>
            <span v-if="project.remoteUrl" class="mono remote" :title="project.remoteUrl">
              · {{ shortenUrl(project.remoteUrl) }}
            </span>
          </div>
        </div>
        <div class="project-actions" @click.stop>
          <a-tooltip title="刷新">
            <a-button type="text" size="small" @click="emit('refresh', project.id)">
              <template #icon><ReloadOutlined /></template>
            </a-button>
          </a-tooltip>
          <a-popconfirm
            title="从列表移除该项目？"
            placement="right"
            @confirm="emit('remove', project.id)"
          >
            <a-button type="text" size="small" danger>
              <template #icon><DeleteOutlined /></template>
            </a-button>
          </a-popconfirm>
        </div>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import type { ConfigProfile, GitProject } from '../shared/types';
import {
  DeleteOutlined,
  GithubOutlined,
  GlobalOutlined,
  PlusOutlined,
  ProfileOutlined,
  ReloadOutlined,
} from './icons';

defineProps<{
  projects: GitProject[];
  profiles: ConfigProfile[];
  selected: { type: 'project' | 'global' | 'profiles'; projectId?: string };
}>();

const emit = defineEmits<{
  (e: 'add'): void;
  (e: 'select-project', project: GitProject): void;
  (e: 'select-global'): void;
  (e: 'select-profiles'): void;
  (e: 'remove', projectId: string): void;
  (e: 'refresh', projectId: string): void;
}>();

const shortenUrl = (url: string): string => {
  return url
    .replace(/^git@([^:]+):/, '$1/')
    .replace(/^https?:\/\//, '')
    .replace(/\.git$/, '');
};
</script>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  width: 280px;
  height: 100%;
  background: #0b0c0d;
  border-right: 1px solid rgba(255, 255, 255, 0.07);
}

.sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}

.add-btn {
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
}

.brand-icon {
  font-size: 18px;
  color: #f5f5f5;
}

.brand-title {
  font-size: 13px;
  font-weight: 600;
  color: #f5f5f5;
  letter-spacing: 0.01em;
}

.sidebar-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 8px 16px;
}

.section-label {
  padding: 12px 12px 6px;
  font-size: 11px;
  font-weight: 600;
  color: #696969;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.section-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.section-count {
  color: #696969;
  font-size: 11px;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 12px;
  border: none;
  background: transparent;
  color: #c2c2c2;
  font-size: 13px;
  border-radius: 7px;
  cursor: pointer;
  text-align: left;
  transition: background 0.12s ease, color 0.12s ease;
}

.nav-item:hover {
  background: rgba(255, 255, 255, 0.05);
  color: #f5f5f5;
}

.nav-item-active {
  background: rgba(59, 130, 246, 0.16);
  color: #f5f5f5;
}

.nav-item-active:hover {
  background: rgba(59, 130, 246, 0.22);
}

.nav-icon {
  font-size: 15px;
  color: #8e8e8e;
}

.nav-item-active .nav-icon {
  color: #60a5fa;
}

.nav-text {
  flex: 1;
}

.nav-badge {
  min-width: 18px;
  height: 18px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  color: #c2c2c2;
  background: rgba(255, 255, 255, 0.08);
  border-radius: 9px;
}

.project-item {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
}

.project-main {
  min-width: 0;
  flex: 1;
}

.project-name {
  font-size: 13px;
  font-weight: 500;
  color: #f5f5f5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-sub {
  margin-top: 2px;
  font-size: 11px;
  color: #696969;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-sub .branch {
  color: #60a5fa;
}

.project-actions {
  display: none;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.project-item:hover .project-actions {
  display: flex;
}

.empty-tip {
  padding: 16px 14px;
  font-size: 12px;
  color: #696969;
  line-height: 1.6;
}
</style>
