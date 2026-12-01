import { DEFAULT_RULES, Rules } from '../engine/rules';
import { Lang } from './i18n';

export interface Settings {
  lang: Lang;
  showPartnerHand: boolean;
  botSpeed: 'slow' | 'normal' | 'fast';
  trackerEnabled: boolean;
  rules: Rules;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'bilingual',
  showPartnerHand: true,
  botSpeed: 'normal',
  trackerEnabled: true,
  rules: DEFAULT_RULES,
};

const KEY = 'guandan.settings.v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const s = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...s, rules: { ...DEFAULT_RULES, ...(s.rules ?? {}) } };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings just won't persist */
  }
}
