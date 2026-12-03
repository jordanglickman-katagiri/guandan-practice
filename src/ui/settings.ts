import { DEFAULT_RULES, Rules } from '../engine/rules';
import { Lang } from './i18n';
import type { Difficulty } from '../ai/expert';

export interface Settings {
  lang: Lang;
  showPartnerHand: boolean;
  botSpeed: 'slow' | 'normal' | 'fast';
  trackerEnabled: boolean;
  /** Turn timer in seconds (0 = off). */
  turnTimer: 0 | 15 | 30 | 45;
  /** Opponents' difficulty. */
  difficulty: Difficulty;
  /** Partner's difficulty (can differ). */
  partnerDifficulty: Difficulty;
  /** Varied: each match the bots get play styles (aggressive, patient, …). Standard: all play the same way. */
  botStyles: 'varied' | 'standard';
  /** Coach mode: point out meaningfully better moves after I play. */
  coach: boolean;
  /** Real match mode: no hints, coach, undo or tracker; realistic counts. */
  realMatch: boolean;
  rules: Rules;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'bilingual',
  showPartnerHand: true,
  botSpeed: 'normal',
  trackerEnabled: true,
  turnTimer: 0,
  difficulty: 'expert',
  partnerDifficulty: 'expert',
  botStyles: 'varied',
  coach: true,
  realMatch: false,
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
