import { defaultRegistry } from '../adapters/registry.js';
import { defaultTelemetry } from './telemetry.js';
import { selectSmartRoute } from './smartRoute.js';
import { ProviderError } from '../utils/http.js';

function pickFallbackCandidates(primaryProviderId, primaryModel, registry) {
  const fallbacks = [];
  const configured = registry.getConfiguredTextAdapters();

  // First try alternative models on the same provider if configured
  const sameAdapter = configured.find((a) => a.id === primaryProviderId);
  if (sameAdapter) {
    for (const model of sameAdapter.definition.models) {
      if (model.id !== primaryModel) {
        fallbacks.push({ adapter: sameAdapter, model: model.id });
      }
    }
  }

  // Then try other configured text providers
  for (const adapter of configured) {
    if (adapter.id !== primaryProviderId) {
      fallbacks.push({ adapter, model: adapter.definition.defaultModel });
    }
  }

  return fallbacks.slice(0, 3);
}

export async function executeChat({
  providerId = null,
  model = null,
  messages,
  temperature = 0.7,
  maxTokens = 1024,
  smartRoutePreference = null,
  allowFallback = true,
  registry = defaultRegistry,
  telemetry = defaultTelemetry,
}) {
  let routingDecision = null;
  let targetProviderId = providerId;
  let targetModel = model;

  if (smartRoutePreference || !targetProviderId) {
    routingDecision = selectSmartRoute({
      preference: smartRoutePreference || 'balanced',
      registry,
      telemetry,
    });
    if (!routingDecision.available || !routingDecision.selected) {
      throw new ProviderError(
        'No text-generation provider is configured. Add GROQ_API_KEY (or another provider key) to server .env.',
        { code: 'NO_PROVIDERS_CONFIGURED', status: 503 }
      );
    }
    targetProviderId = routingDecision.selected.providerId;
    targetModel = routingDecision.selected.model;
  }

  const primaryAdapter = registry.get(targetProviderId);
  if (!primaryAdapter) {
    throw new ProviderError(`Unknown provider: "${targetProviderId}".`, {
      code: 'UNKNOWN_PROVIDER',
      status: 400,
      providerId: targetProviderId,
    });
  }

  const resolvedModel = targetModel || primaryAdapter.definition.defaultModel;
  let primaryError = null;

  try {
    const result = await primaryAdapter.chat({
      model: resolvedModel,
      messages,
      temperature,
      maxTokens,
    });
    telemetry.recordSuccess(result);
    return {
      ...result,
      fallbackUsed: false,
      fallbackReason: null,
      originalSelection: null,
      routingDecision,
    };
  } catch (err) {
    primaryError = err;
    telemetry.recordError({ providerId: targetProviderId, model: resolvedModel });
    if (!allowFallback) {
      throw err;
    }
  }

  // Attempt graceful fallback to configured alternatives
  const candidates = pickFallbackCandidates(targetProviderId, resolvedModel, registry);
  for (const candidate of candidates) {
    try {
      const result = await candidate.adapter.chat({
        model: candidate.model,
        messages,
        temperature,
        maxTokens,
      });
      telemetry.recordSuccess(result);
      return {
        ...result,
        fallbackUsed: true,
        fallbackReason: primaryError?.message || 'Primary model failed',
        originalSelection: {
          providerId: targetProviderId,
          model: resolvedModel,
        },
        routingDecision,
      };
    } catch {
      telemetry.recordError({ providerId: candidate.adapter.id, model: candidate.model });
    }
  }

  throw primaryError || new ProviderError('All configured providers failed to respond.', {
    code: 'ALL_PROVIDERS_FAILED',
    status: 502,
  });
}
