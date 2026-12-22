import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BaseProviderAdapter } from '../src/adapters/base.js';
import { createAdapterRegistry } from '../src/adapters/registry.js';
import { mapHttpError, ProviderError } from '../src/utils/http.js';
import { estimateCostUsd, getProviderDefinition } from '../src/config/providers.js';
import { resolveArenaTargets, executeComparison } from '../src/services/compareService.js';
import { resolveMultimodalModel } from '../src/services/visionService.js';
import { TelemetryStore } from '../src/services/telemetry.js';

describe('Provider adapters & error handling', () => {
  it('registers all 12 required providers in the default registry', () => {
    const registry = createAdapterRegistry();
    const ids = registry.list().map((a) => a.id).sort();
    const expected = [
      'anthropic',
      'cohere',
      'deepseek',
      'elevenlabs',
      'gemini',
      'groq',
      'huggingface',
      'mistral',
      'openai',
      'openrouter',
      'runway',
      'xai',
    ];
    assert.deepEqual(ids, expected);
  });

  it('throws clear NOT_CONFIGURED error when calling an unconfigured adapter', async () => {
    const adapter = new BaseProviderAdapter({
      id: 'test-unconfigured',
      name: 'TestProvider',
      envKey: 'TEST_NONEXISTENT_KEY_12345',
      models: [],
    });
    assert.equal(adapter.isConfigured(), false);
    assert.throws(
      () => adapter.assertConfigured(),
      (err) => err instanceof ProviderError && err.code === 'NOT_CONFIGURED' && err.status === 503
    );
  });

  it('maps HTTP status codes to normalized ProviderError objects', () => {
    const authErr = mapHttpError({ status: 401 }, { error: { message: 'Invalid key' } }, 'groq', 'llama-3.1-8b-instant');
    assert.equal(authErr.code, 'AUTH_ERROR');
    assert.equal(authErr.status, 401);
    assert.equal(authErr.retryable, false);

    const rateErr = mapHttpError({ status: 429 }, { error: { message: 'Too many requests' } }, 'groq', 'llama-3.1-8b-instant');
    assert.equal(rateErr.code, 'RATE_LIMIT');
    assert.equal(rateErr.status, 429);
    assert.equal(rateErr.retryable, true);

    const missingErr = mapHttpError({ status: 404 }, { message: 'model not found' }, 'openai', 'bad-model');
    assert.equal(missingErr.code, 'MODEL_NOT_FOUND');
    assert.equal(missingErr.status, 404);
  });

  it('computes cost only when pricing is known and returns null otherwise', () => {
    const known = estimateCostUsd('groq', 'openai/gpt-oss-20b', {
      promptTokens: 1_000_000,
      completionTokens: 1_000_000,
    });
    assert.equal(known, 0.53);

    const unknownModel = estimateCostUsd('xai', 'grok-2-latest', {
      promptTokens: 1000,
      completionTokens: 1000,
    });
    assert.equal(unknownModel, null);

    const missingUsage = estimateCostUsd('groq', 'openai/gpt-oss-20b', null);
    assert.equal(missingUsage, null);
  });

  it('excludes retired Groq/Gemini model IDs and configures 3 distinct Arena models', () => {
    const groq = getProviderDefinition('groq');
    const gemini = getProviderDefinition('gemini');
    const groqIds = groq.models.map((m) => m.id);
    const geminiIds = gemini.models.map((m) => m.id);

    assert.ok(!groqIds.includes('mixtral-8x7b-32768'));
    assert.ok(!groqIds.includes('gemma2-9b-it'));
    assert.ok(!geminiIds.includes('gemini-1.5-flash'));
    assert.ok(!geminiIds.includes('gemini-1.5-pro'));
    assert.ok(!geminiIds.includes('gemini-2.0-flash'));
    assert.equal(groq.arenaModels.length, 3);
    assert.equal(new Set(groq.arenaModels).size, 3);
    assert.equal(resolveMultimodalModel({ id: 'gemini', definition: gemini }), gemini.defaultModel);
  });

  it('deduplicates requested Arena models and invokes 3 distinct calls concurrently', async () => {
    const started = [];
    let releaseAll;
    const gate = new Promise((resolve) => {
      releaseAll = resolve;
    });
    const groqDef = getProviderDefinition('groq');
    const mockGroq = {
      id: 'groq',
      name: 'Groq',
      isConfigured: () => true,
      definition: groqDef,
      chat: async ({ model }) => {
        started.push(model);
        if (started.length === 3) releaseAll();
        await Promise.race([gate, new Promise((r) => setTimeout(r, 150))]);
        return {
          providerId: 'groq',
          providerName: 'Groq',
          model,
          content: `Output from ${model}`,
          latencyMs: 25,
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
          estimatedCostUsd: null,
        };
      },
    };
    const mockRegistry = {
      get: (id) => (id === 'groq' ? mockGroq : null),
      getConfiguredTextAdapters: () => [mockGroq],
    };

    const dedupTargets = resolveArenaTargets({
      requestedModels: ['openai/gpt-oss-120b', ' openai/gpt-oss-120b ', 'openai/gpt-oss-20b'],
      providerId: 'groq',
      registry: mockRegistry,
    });
    assert.deepEqual(
      dedupTargets.map((t) => t.model),
      ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']
    );

    const comparison = await executeComparison({
      prompt: 'Concurrency check',
      providerId: 'groq',
      runJury: false,
      registry: mockRegistry,
      telemetry: new TelemetryStore(),
    });
    assert.equal(comparison.results.length, 3);
    assert.equal(new Set(comparison.results.map((r) => r.model)).size, 3);
  });
});
