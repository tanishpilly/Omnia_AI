import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { executeSummarise, isWithinTolerance } from '../src/services/summariseService.js';
import { TelemetryStore } from '../src/services/telemetry.js';

describe('Summarisation service and word-count tolerance', () => {
  it('checks ±10% target tolerance accurately', () => {
    assert.equal(isWithinTolerance(100, 100, 0.1).inTargetRange, true);
    assert.equal(isWithinTolerance(90, 100, 0.1).inTargetRange, true);
    assert.equal(isWithinTolerance(110, 100, 0.1).inTargetRange, true);
    assert.equal(isWithinTolerance(89, 100, 0.1).inTargetRange, false);
    assert.equal(isWithinTolerance(111, 100, 0.1).inTargetRange, false);
  });

  it('triggers one refinement pass when initial draft exceeds word-count tolerance', async () => {
    let calls = 0;
    const mockAdapter = {
      id: 'groq',
      name: 'Groq',
      isConfigured: () => true,
      definition: {
        defaultModel: 'llama-3.1-8b-instant',
        modalities: { text: true },
        models: [{ id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B', tier: 'fast', pricingPer1M: { input: 0.05, output: 0.08 } }],
      },
      chat: async () => {
        calls += 1;
        const text =
          calls === 1
            ? Array.from({ length: 65 }, (_, i) => `word${i}`).join(' ')
            : Array.from({ length: 30 }, (_, i) => `summary${i}`).join(' ');
        return {
          providerId: 'groq',
          providerName: 'Groq',
          model: 'llama-3.1-8b-instant',
          content: text,
          latencyMs: 120,
          usage: { promptTokens: 50, completionTokens: calls === 1 ? 65 : 30, totalTokens: calls === 1 ? 115 : 80 },
          estimatedCostUsd: 0.00001,
        };
      },
    };

    const mockRegistry = {
      get: (id) => (id === 'groq' ? mockAdapter : null),
      getConfiguredTextAdapters: () => [mockAdapter],
    };

    const result = await executeSummarise({
      text: Array.from({ length: 120 }, (_, i) => `source${i}`).join(' '),
      wordLimit: 30,
      registry: mockRegistry,
      telemetry: new TelemetryStore(),
    });

    assert.equal(calls, 2);
    assert.equal(result.refined, true);
    assert.equal(result.actualWordCount, 30);
    assert.equal(result.inTargetRange, true);
  });
});
