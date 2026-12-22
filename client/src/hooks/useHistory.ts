import { useCallback, useState } from 'react';
import type { HistoryItem } from '../types/omnia';
import { loadHistory, saveHistory } from '../lib/storage';

export function useHistory() {
  const [items, setItems] = useState<HistoryItem[]>(() => loadHistory());

  const addItem = useCallback((item: Omit<HistoryItem, 'id' | 'timestamp'>) => {
    const entry: HistoryItem = {
      ...item,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
    };
    setItems((prev) => {
      const next = [entry, ...prev].slice(0, 100);
      saveHistory(next);
      return next;
    });
    return entry;
  }, []);

  const removeItem = useCallback((id: string) => {
    setItems((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveHistory(next);
      return next;
    });
  }, []);

  const clearAll = useCallback(() => {
    setItems([]);
    saveHistory([]);
  }, []);

  return { items, addItem, removeItem, clearAll };
}
