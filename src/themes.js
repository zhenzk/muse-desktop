'use strict';

// Window themes for the shell's own UI (welcome page, window chrome
// background). Themes never touch the muse.ai page itself — its look
// is Meta's, not ours. Theme names and palettes are original to this
// project.

const THEMES = {
  ink: {
    id: 'ink',
    label: '墨青',
    labelEn: 'Ink Teal',
    vars: {
      '--bg': '#f7f7f5',
      '--card': '#ffffff',
      '--text': '#1c1c1e',
      '--lead': '#3f3f46',
      '--muted': '#6b7280',
      '--accent': '#0f766e',
      '--accent-hover': '#0d5c56',
      '--accent-soft': '#e6f4f1',
      '--border': '#e5e7eb',
    },
    windowBg: '#F7F7F5',
  },
  midnight: {
    id: 'midnight',
    label: '午夜',
    labelEn: 'Midnight',
    vars: {
      '--bg': '#111827',
      '--card': '#1f2937',
      '--text': '#f3f4f6',
      '--lead': '#d1d5db',
      '--muted': '#9ca3af',
      '--accent': '#2dd4bf',
      '--accent-hover': '#5eead4',
      '--accent-soft': '#134e4a',
      '--border': '#374151',
    },
    windowBg: '#111827',
  },
  sand: {
    id: 'sand',
    label: '暖沙',
    labelEn: 'Warm Sand',
    vars: {
      '--bg': '#faf6f0',
      '--card': '#fffdf8',
      '--text': '#292524',
      '--lead': '#44403c',
      '--muted': '#78716c',
      '--accent': '#b45309',
      '--accent-hover': '#92400e',
      '--accent-soft': '#fef3c7',
      '--border': '#e7e5e4',
    },
    windowBg: '#FAF6F0',
  },
  mist: {
    id: 'mist',
    label: '雾蓝',
    labelEn: 'Mist Blue',
    vars: {
      '--bg': '#f1f5f9',
      '--card': '#ffffff',
      '--text': '#0f172a',
      '--lead': '#334155',
      '--muted': '#64748b',
      '--accent': '#0369a1',
      '--accent-hover': '#075985',
      '--accent-soft': '#e0f2fe',
      '--border': '#e2e8f0',
    },
    windowBg: '#F1F5F9',
  },
};

const DEFAULT_THEME_ID = 'ink';

function isThemeId(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(THEMES, id);
}

function resolveTheme(id) {
  return THEMES[isThemeId(id) ? id : DEFAULT_THEME_ID];
}

function themeList() {
  return Object.values(THEMES);
}

module.exports = { THEMES, DEFAULT_THEME_ID, isThemeId, resolveTheme, themeList };
