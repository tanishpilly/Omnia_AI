import { defaultRegistry } from '../adapters/registry.js';
import { defaultTelemetry } from './telemetry.js';
import { runModelJury } from './modelJury.js';
import { countWords } from '../utils/text.js';
import { ProviderError } from '../utils/http.js';
import { getEnv } from '../config/env.js';

function deduplicateStrings(values) {
  const seen = new Set();
  const out = [];
  for (const val of values) {
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function resolveArenaTargets({ requestedModels = null, providerId = 'groq', registry = defaultRegistry }) {
  const groq = registry.get(providerId);
  if (groq && groq.isConfigured() && groq.definition.modalities.text) {
    const envArena = providerId === 'groq' ? getEnv().modelOverrides.groqArenaModels : [];
    const configuredDefaults = deduplicateStrings([
      ...envArena,
      ...(groq.definition.arenaModels || []),
      ...groq.definition.models.map((m) => m.id),
    ]);
    const requestedUnique = Array.isArray(requestedModels) ? deduplicateStrings(requestedModels) : [];

    // Prefer unique requested models; top up with distinct catalog defaults if caller sent fewer than 3
    // (or duplicates) when a model list wasn't explicitly locked to a single entry.
    const chosen =
      requestedUnique.length > 0
        ? requestedUnique.slice(0, 3)
        : configuredDefaults.slice(0, 3);

    return chosen.map((model) => ({ providerId: groq.id, adapter: groq, model }));
  }

  // Fallback across any configured text providers if Groq is not configured
  const configured = registry.getConfiguredTextAdapters();
  if (configured.length === 0) {
    throw new ProviderError(
      'Model Arena requires at least one configured text provider (recommended: GROQ_API_KEY in server .env).',
      { code: 'NO_PROVIDERS_CONFIGURED', status: 503 }
    );
  }

  const seenKeys = new Set();
  const targets = [];
  for (const adapter of configured) {
    for (const m of adapter.definition.models) {
      const targetKey = `${adapter.id}:${m.id}`;
      if (seenKeys.has(targetKey)) continue;
      if (targets.length < 3) {
        seenKeys.add(targetKey);
        targets.push({ providerId: adapter.id, adapter, model: m.id });
      }
    }
  }
  return targets;
}

export async function executeComparison({
  prompt,
  providerId = 'groq',
  models = null,
  temperature = 0.6,
  maxTokens = 1024,
  runJury = true,
  registry = defaultRegistry,
  telemetry = defaultTelemetry,
}) {
  const targets = resolveArenaTargets({ requestedModels: models, providerId, registry });
  const messages = [{ role: 'user', content: prompt }];

  const settled = await Promise.all(
    targets.map(async (target) => {
      try {
        const res = await target.adapter.chat({
          model: target.model,
          messages,
          temperature,
          maxTokens,
        });
        telemetry.recordSuccess(res);
        return {
          status: 'ok',
          providerId: res.providerId,
          providerName: res.providerName,
          model: res.model,
          content: res.content,
          latencyMs: res.latencyMs,
          usage: res.usage,
          estimatedCostUsd: res.estimatedCostUsd,
          wordCount: countWords(res.content),
          error: null,
        };
      } catch (err) {
        telemetry.recordError({ providerId: target.providerId, model: target.model });
        return {
          status: 'error',
          providerId: target.providerId,
          providerName: target.adapter.name,
          model: target.model,
          content: null,
          latencyMs: null,
          usage: null,
          estimatedCostUsd: null,
          wordCount: 0,
          error: {
            code: err.code || 'PROVIDER_ERROR',
            message: err.message,
          },
        };
      }
    })
  );

  let jury = null;
  if (runJury) {
    const judgeTarget = targets.find((t) => t.providerId === 'groq') || targets[0];
    jury = await runModelJury({
      prompt,
      results: settled,
      judgeAdapter: judgeTarget?.adapter || null,
      judgeModel: judgeTarget?.adapter?.definition?.defaultModel || null,
    });
  }

  return {
    prompt,
    timestamp: new Date().toISOString(),
    results: settled,
    jury,
  };
}
