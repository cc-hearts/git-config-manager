import path from 'node:path';

export const toErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};

export const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

export const normalizePathForId = (projectPath: string): string => {
  return path.resolve(projectPath).toLowerCase();
};

export const resolveProjectName = (
  projectPath: string,
  preferredName?: string,
): string => {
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

export const createProfileId = (): string => {
  return `profile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
};
