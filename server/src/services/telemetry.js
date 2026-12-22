/**
 * In-memory telemetry store recording real observed latency, token usage,
 * errors, and estimated cost per `providerId:model`. Never seeds synthetic data.
 */
export class TelemetryStore {
  constructor() {
    this.stats = new Map();
  }

  key(providerId, model) {
    return `${providerId}:${model}`;
  }

  recordSuccess({ providerId, model, latencyMs, usage = null, estimatedCostUsd = null }) {
    const k = this.key(providerId, model);
    const current = this.stats.get(k) || {
      providerId,
      model,
      requests: 0,
      errors: 0,
      totalLatencyMs: 0,
      lastLatencyMs: null,
      minLatencyMs: null,
      maxLatencyMs: null,
      totalTokens: 0,
      totalKnownCostUsd: 0,
      knownCostRequests: 0,
      lastSeenAt: null,
      recentLatencies: [],
    };

    current.requests += 1;
    current.totalLatencyMs += latencyMs;
    current.lastLatencyMs = latencyMs;
    current.minLatencyMs = current.minLatencyMs === null ? latencyMs : Math.min(current.minLatencyMs, latencyMs);
    current.maxLatencyMs = current.maxLatencyMs === null ? latencyMs : Math.max(current.maxLatencyMs, latencyMs);
    current.recentLatencies = [...current.recentLatencies.slice(-19), latencyMs];
    if (usage?.totalTokens) current.totalTokens += usage.totalTokens;
    if (typeof estimatedCostUsd === 'number') {
      current.totalKnownCostUsd = Number((current.totalKnownCostUsd + estimatedCostUsd).toFixed(7));
      current.knownCostRequests += 1;
    }
    current.lastSeenAt = new Date().toISOString();
    this.stats.set(k, current);
  }

  recordError({ providerId, model }) {
    const k = this.key(providerId, model);
    const current = this.stats.get(k) || {
      providerId,
      model,
      requests: 0,
      errors: 0,
      totalLatencyMs: 0,
      lastLatencyMs: null,
      minLatencyMs: null,
      maxLatencyMs: null,
      totalTokens: 0,
      totalKnownCostUsd: 0,
      knownCostRequests: 0,
      lastSeenAt: null,
      recentLatencies: [],
    };
    current.errors += 1;
    current.lastSeenAt = new Date().toISOString();
    this.stats.set(k, current);
  }

  getModelStats(providerId, model) {
    const entry = this.stats.get(this.key(providerId, model));
    if (!entry) return null;
    return {
      ...entry,
      avgLatencyMs: entry.requests > 0 ? Math.round(entry.totalLatencyMs / entry.requests) : null,
    };
  }

  getSnapshot() {
    return Array.from(this.stats.values()).map((entry) => ({
      ...entry,
      avgLatencyMs: entry.requests > 0 ? Math.round(entry.totalLatencyMs / entry.requests) : null,
    }));
  }

  reset() {
    this.stats.clear();
  }
}

export const defaultTelemetry = new TelemetryStore();
