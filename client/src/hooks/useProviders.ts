import { useCallback, useEffect, useState } from 'react';
import { omniaApi } from '../lib/api';
import type { HealthResponse, ProvidersResponse } from '../types/omnia';

export function useProviders() {
  const [data, setData] = useState<ProvidersResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (live = false) => {
    setLoading(true);
    setError(null);
    try {
      const [provRes, healthRes] = await Promise.all([
        omniaApi.getProviders(live),
        omniaApi.getHealth(),
      ]);
      setData(provRes);
      setHealth(healthRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach OMNIA AI backend server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh(false);
  }, [refresh]);

  return {
    providers: data?.providers ?? [],
    summary: data?.summary ?? { total: 0, configured: 0, textReady: 0, visionReady: 0, videoReady: 0 },
    health,
    loading,
    error,
    refresh,
  };
}
