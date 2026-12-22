import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { selectSmartRoute } from '../src/services/smartRoute.js';
import { TelemetryStore } from '../src/services/telemetry.js';

function createMockRegistry(adapters) {
  return {
    getConfiguredTextAdapters: () => adapters,
  };
}

describe('SmartRoute explainable routing engine', () => {
  const mockAdapters = [
    {
      id: 'groq',
      name: 'Groq',
      definition: {
        models: [
          {
            id: 'llama-3.1-8b-instant',
            label: 'Llama 3.1 8B',
            tier: 'fast',
            contextWindow: 131072,
            pricingPer1M: { input: 0.05, output: 0.08 },
          },
          {
            id: 'llama-3.3-70b-versatile',
            label: 'Llama 3.3 70B',
            tier: 'flagship',
            contextWindow: 131072,
            pricingPer1M: { input: 0.59, output: 0.79 },
          },
          {
            id: 'unpriced-model',
            label: 'Unpriced Model',
            tier: 'balanced',
            contextWindow: 32768,
            pricingPer1M: null,
          },
        ],
      },
    },
  ];

  it('returns unavailable cleanly when no providers are configured', () => {
    const decision = selectSmartRoute({
      preference: 'balanced',
      registry: createMockRegistry([]),
      telemetry: new TelemetryStore(),
    });
    assert.equal(decision.available, false);
    assert.equal(decision.selected, null);
  });

  it('selects the lowest known-price model for cheapest and excludes unpriced models', () => {
    const decision = selectSmartRoute({
      preference: 'cheapest',
      registry: createMockRegistry(mockAdapters),
      telemetry: new TelemetryStore(),
    });
    assert.equal(decision.available, true);
    assert.equal(decision.selected.model, 'llama-3.1-8b-instant');
    assert.match(decision.explanation, /lowest known average token price/i);
    assert.ok(decision.decisionFactors.some((f) => f.includes('Excluded 1')));
  });

  it('selects based on real observed latency when available for fastest', () => {
    const telemetry = new TelemetryStore();
    telemetry.recordSuccess({ providerId: 'groq', model: 'llama-3.1-8b-instant', latencyMs: 650 });
    telemetry.recordSuccess({ providerId: 'groq', model: 'llama-3.3-70b-versatile', latencyMs: 280 });

    const decision = selectSmartRoute({
      preference: 'fastest',
      registry: createMockRegistry(mockAdapters),
      telemetry,
    });
    assert.equal(decision.selected.model, 'llama-3.3-70b-versatile');
    assert.match(decision.explanation, /280 ms/);
  });

  it('transparently notes fallback to catalog tier when no latency samples exist', () => {
    const decision = selectSmartRoute({
      preference: 'fastest',
      registry: createMockRegistry(mockAdapters),
      telemetry: new TelemetryStore(),
    });
    assert.equal(decision.selected.model, 'llama-3.1-8b-instant');
    assert.match(decision.explanation, /No runtime latency has been observed yet/i);
  });

  it('selects flagship tier for best_quality without fabricating benchmark scores', () => {
    const decision = selectSmartRoute({
      preference: 'best_quality',
      registry: createMockRegistry(mockAdapters),
      telemetry: new TelemetryStore(),
    });
    assert.equal(decision.selected.model, 'llama-3.3-70b-versatile');
    assert.match(decision.explanation, /does not fabricate synthetic benchmark scores/i);
  });
});
