import type { HistoryItem, UserPreferences } from '../types/omnia';

const HISTORY_KEY = 'omnia_ai_history_v1';
const PREFS_KEY = 'omnia_ai_prefs_v1';
const MAX_HISTORY = 100;

export const DEFAULT_PREFS: UserPreferences = {
  defaultProviderId: 'groq',
  defaultModel: 'openai/gpt-oss-120b',
  smartRoutePreference: 'balanced',
  enableStreaming: true,
  defaultWordLimit: 100,
};

export function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHistory(items: HistoryItem[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
