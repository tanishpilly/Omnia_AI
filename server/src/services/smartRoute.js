import { defaultRegistry } from '../adapters/registry.js';
import { defaultTelemetry } from './telemetry.js';

const TIER_RANK = {
  flagship: 3,
  balanced: 2,
  fast: 1,
  unknown: 0,
};

function avgPricePer1M(model) {
  if (!model?.pricingPer1M) return null;
  const { input, output } = model.pricingPer1M;
  if (typeof input !== 'number' || typeof output !== 'number') return null;
  return (input + output) / 2;
}

/**
 * Collects candidate models strictly from configured text providers.
 */
export function getConfiguredCandidates(registry = defaultRegistry, telemetry = defaultTelemetry) {
  const configuredAdapters = registry.getConfiguredTextAdapters();
  const candidates = [];

  for (const adapter of configuredAdapters) {
    for (const model of adapter.definition.models) {
      const observed = telemetry.getModelStats(adapter.id, model.id);
      candidates.push({
        providerId: adapter.id,
        providerName: adapter.name,
        model: model.id,
        label: model.label,
        tier: model.tier || 'unknown',
        contextWindow: model.contextWindow ?? null,
        pricingPer1M: model.pricingPer1M ?? null,
        avgPricePer1M: avgPricePer1M(model),
        observedAvgLatencyMs: observed?.avgLatencyMs ?? null,
        observedRequests: observed?.requests ?? 0,
        observedErrors: observed?.errors ?? 0,
      });
    }
  }
  return candidates;
}

/**
 * Explainable SmartRoute decision engine.
 * Never fabricates rankings, quality scores, or pricing.
 */
export function selectSmartRoute({ preference = 'balanced', registry = defaultRegistry, telemetry = defaultTelemetry } = {}) {
  const candidates = getConfiguredCandidates(registry, telemetry);

  if (candidates.length === 0) {
    return {
      available: false,
      preference,
      selected: null,
      candidates: [],
      alternatives: [],
      explanation:
        'No text-generation providers are currently configured. Add at least one API key (e.g. GROQ_API_KEY) to server .env to enable SmartRoute.',
      decisionFactors: ['No configured text providers detected'],
    };
  }

  let selected = null;
  let explanation = '';
  const decisionFactors = [];
  const sorted = [...candidates];

  if (preference === 'cheapest') {
    const priced = sorted.filter((c) => c.avgPricePer1M !== null);
    if (priced.length > 0) {
      priced.sort((a, b) => a.avgPricePer1M - b.avgPricePer1M);
      selected = priced[0];
      const unpricedCount = candidates.length - priced.length;
      explanation = `Selected ${selected.providerName} / ${selected.label} because it has the lowest known average token price ($${selected.avgPricePer1M.toFixed(3)} per 1M blended tokens) among ${priced.length} priced configured model(s).`;
      decisionFactors.push(`Known input pricing: $${selected.pricingPer1M.input.toFixed(3)}/1M`);
      decisionFactors.push(`Known output pricing: $${selected.pricingPer1M.output.toFixed(3)}/1M`);
      if (unpricedCount > 0) {
        decisionFactors.push(`Excluded ${unpricedCount} configured model(s) without published pricing to avoid guessing`);
      }
      sorted.sort((a, b) => (a.avgPricePer1M ?? Number.POSITIVE_INFINITY) - (b.avgPricePer1M ?? Number.POSITIVE_INFINITY));
    } else {
      selected = candidates[0];
      explanation = `No configured model has known published pricing, so SmartRoute selected ${selected.providerName} / ${selected.label} as the first available configured model. No cost figures were fabricated.`;
      decisionFactors.push('Pricing unavailable for all configured models');
    }
  } else if (preference === 'fastest') {
    const measured = sorted.filter((c) => c.observedAvgLatencyMs !== null);
    if (measured.length > 0) {
      measured.sort((a, b) => a.observedAvgLatencyMs - b.observedAvgLatencyMs);
      selected = measured[0];
      explanation = `Selected ${selected.providerName} / ${selected.label} based on the lowest observed average latency (${selected.observedAvgLatencyMs} ms across ${selected.observedRequests} recorded request(s)).`;
      decisionFactors.push(`Observed avg latency: ${selected.observedAvgLatencyMs} ms`);
      decisionFactors.push(`Sample size: ${selected.observedRequests} request(s)`);
      const unmeasuredCount = candidates.length - measured.length;
      if (unmeasuredCount > 0) {
        decisionFactors.push(`${unmeasuredCount} configured model(s) have no observed latency data yet`);
      }
      sorted.sort(
        (a, b) => (a.observedAvgLatencyMs ?? Number.POSITIVE_INFINITY) - (b.observedAvgLatencyMs ?? Number.POSITIVE_INFINITY)
      );
    } else {
      sorted.sort((a, b) => {
        const aFast = a.tier === 'fast' ? 0 : a.tier === 'balanced' ? 1 : 2;
        const bFast = b.tier === 'fast' ? 0 : b.tier === 'balanced' ? 1 : 2;
        return aFast - bFast;
      });
      selected = sorted[0];
      explanation = `No runtime latency has been observed yet in this session. SmartRoute fell back to catalog tier metadata and selected ${selected.providerName} / ${selected.label} (tier: ${selected.tier}). Send a few requests to switch to real measured latency.`;
      decisionFactors.push('No observed latency samples yet — using declared model tier');
      decisionFactors.push(`Declared tier: ${selected.tier}`);
    }
  } else if (preference === 'best_quality') {
    sorted.sort((a, b) => {
      const rankDiff = (TIER_RANK[b.tier] ?? 0) - (TIER_RANK[a.tier] ?? 0);
      if (rankDiff !== 0) return rankDiff;
      return (b.contextWindow ?? 0) - (a.contextWindow ?? 0);
    });
    selected = sorted[0];
    explanation = `Selected ${selected.providerName} / ${selected.label} based on its catalog capability tier (${selected.tier}) and context window (${selected.contextWindow ? `${selected.contextWindow.toLocaleString()} tokens` : 'unknown'}). Note: OMNIA AI does not fabricate synthetic benchmark scores.`;
    decisionFactors.push(`Catalog tier: ${selected.tier}`);
    decisionFactors.push(`Context window: ${selected.contextWindow ? `${selected.contextWindow.toLocaleString()} tokens` : 'not published'}`);
  } else {
    // Balanced: prefers known price + measured latency when available, otherwise balanced tier
    sorted.sort((a, b) => {
      const aTierPref = a.tier === 'balanced' ? 0 : a.tier === 'flagship' ? 1 : a.tier === 'fast' ? 1 : 2;
      const bTierPref = b.tier === 'balanced' ? 0 : b.tier === 'flagship' ? 1 : b.tier === 'fast' ? 1 : 2;
      const aPrice = a.avgPricePer1M;
      const bPrice = b.avgPricePer1M;
      const aLatency = a.observedAvgLatencyMs;
      const bLatency = b.observedAvgLatencyMs;

      // Compare using simple transparent normalized rank across available signals
      let aPenalty = aTierPref;
      let bPenalty = bTierPref;
      if (aPrice !== null && bPrice !== null) {
        aPenalty += aPrice > bPrice ? 1 : aPrice < bPrice ? -0.5 : 0;
        bPenalty += bPrice > aPrice ? 1 : bPrice < aPrice ? -0.5 : 0;
      }
      if (aLatency !== null && bLatency !== null) {
        aPenalty += aLatency > bLatency ? 1 : aLatency < bLatency ? -0.5 : 0;
        bPenalty += bLatency > aLatency ? 1 : bLatency < aLatency ? -0.5 : 0;
      }
      return aPenalty - bPenalty;
    });
    selected = sorted[0];
    const signals = ['declared tier'];
    if (candidates.some((c) => c.avgPricePer1M !== null)) signals.push('known pricing');
    if (candidates.some((c) => c.observedAvgLatencyMs !== null)) signals.push('observed latency');
    explanation = `Selected ${selected.providerName} / ${selected.label} as a balanced choice using available signals (${signals.join(', ')}).`;
    decisionFactors.push(`Signals evaluated: ${signals.join(', ')}`);
    decisionFactors.push(`Catalog tier: ${selected.tier}`);
    if (selected.avgPricePer1M !== null) {
      decisionFactors.push(`Blended price: $${selected.avgPricePer1M.toFixed(3)}/1M tokens`);
    }
    if (selected.observedAvgLatencyMs !== null) {
      decisionFactors.push(`Observed avg latency: ${selected.observedAvgLatencyMs} ms`);
    }
  }

  const alternatives = sorted
    .filter((c) => !(c.providerId === selected.providerId && c.model === selected.model))
    .slice(0, 4);

  return {
    available: true,
    preference,
    selected,
    alternatives,
    candidates: sorted,
    explanation,
    decisionFactors,
  };
}
