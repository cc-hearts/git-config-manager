/// <reference types="vite/client" />

import type { GitConfigAPI } from './shared/types';

declare global {
  interface Window {
    gitConfig: GitConfigAPI;
  }
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<
    Record<string, unknown>,
    Record<string, unknown>,
    unknown
  >;
  export default component;
}

export {};
