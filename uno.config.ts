import { presetAntd } from '@antdv-next/unocss';
import transformerDirectives from '@unocss/transformer-directives';
import { defineConfig, presetIcons, presetUno } from 'unocss';

export default defineConfig({
  transformers: [transformerDirectives()],
  presets: [
    presetUno(),
    presetIcons({
      scale: 1.2,
      warn: true,
    }),
    presetAntd({
      prefix: 'a',
      allowUnprefixed: true,
      antPrefix: 'ant',
    }),
  ],
  theme: {
    colors: {
      background: {
        DEFAULT: '#0b0c0d',
        panel: '#15171a',
        surface: '#171a1d',
        elevated: '#202327',
      },
      text: {
        primary: '#f5f5f5',
        secondary: '#c2c2c2',
        tertiary: '#8e8e8e',
        quaternary: '#696969',
      },
      border: {
        DEFAULT: 'rgba(255,255,255,0.12)',
        secondary: 'rgba(255,255,255,0.07)',
      },
      accent: {
        DEFAULT: '#3b82f6',
        hover: '#60a5fa',
      },
    },
  },
});
