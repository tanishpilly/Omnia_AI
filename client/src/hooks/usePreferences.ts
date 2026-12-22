import { useCallback, useState } from 'react';
import type { UserPreferences } from '../types/omnia';
import { loadPreferences, savePreferences } from '../lib/storage';

export function usePreferences() {
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      return next;
    });
  }, []);

  return { prefs, updatePrefs };
}
