import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createAdapterRegistry } from '../src/adapters/registry.js';
import { TelemetryStore } from '../src/services/telemetry.js';

describe('OMNIA AI HTTP API integration tests', () => {
  let server;
  let baseUrl;
  let failPrimary = false;

  before(async () => {
    const mockGroq = {
      id: 'groq',
      name: 'Groq',
      envKey: 'GROQ_API_KEY',
      isConfigured: () => true,
      definition: {
        id: 'groq',
        name: 'Groq',
        envKey: 'GROQ_API_KEY',
        docsUrl: 'https://console.groq.com/docs',
        description: 'Mock Groq for integration tests',
        adapterType: 'groq',
        liveModelDiscovery: false,
        modalities: { text: true, vision: false, video: false, audioIn: false, audioOut: false, streaming: false },
        defaultModel: 'llama-3.3-70b-versatile',
        arenaModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b'],
        models: [
          { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B', tier: 'flagship', contextWindow: 131072, pricingPer1M: { input: 0.59, output: 0.79 } },
          { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B', tier: 'fast', contextWindow: 131072, pricingPer1M: { input: 0.05, output: 0.08 } },
          { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', tier: 'flagship', contextWindow: 131072, pricingPer1M: { input: 0.33, output: 0.71 } },
        ],
      },
      listModels: async function () {
        return { models: this.definition.models, source: 'mock' };
      },
      chat: async ({ model }) => {
        if (failPrimary && model === 'llama-3.3-70b-versatile') {
          const err = new Error('Simulated primary rate limit');
          err.status = 429;
          err.code = 'RATE_LIMIT';
          throw err;
        }
        return {
          providerId: 'groq',
          providerName: 'Groq',
          model,
          content: `Response from ${model} confirming modular architecture improves testability and resilience.`,
          latencyMs: model.includes('8b') ? 110 : 240,
          usage: { promptTokens: 20, completionTokens: 15, totalTokens: 35 },
          estimatedCostUsd: model.includes('8b') ? 0.0000022 : 0.0000237,
        };
      },
    };

    const realRegistry = createAdapterRegistry();
    const hybridRegistry = {
      get: (id) => (id === 'groq' ? mockGroq : realRegistry.get(id)),
      list: () => realRegistry.list().map((a) => (a.id === 'groq' ? mockGroq : a)),
      getConfiguredTextAdapters: () => [mockGroq],
      getConfiguredVisionAdapter: () => null,
      getConfiguredVideoAdapter: () => null,
      getConfiguredVideoGenAdapter: () => null,
      getConfiguredAudioAdapter: () => null,
    };

    const app = createApp({ registry: hybridRegistry, telemetry: new TelemetryStore() });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('GET /api/health returns service status and capabilities', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'ok');
    assert.equal(data.capabilities.textChat, true);
    assert.equal(data.capabilities.visionImage, false);
  });

  it('GET /api/providers returns all 12 providers with configuration flags', async () => {
    const res = await fetch(`${baseUrl}/api/providers`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.providers.length, 12);
    const groq = data.providers.find((p) => p.id === 'groq');
    assert.equal(groq.configured, true);
  });

  it('POST /api/chat validates empty prompt with 400', async () => {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '   ' }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error.code, 'VALIDATION_ERROR');
  });

  it('POST /api/chat executes graceful fallback and explains why', async () => {
    failPrimary = true;
    try {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: 'groq',
          model: 'llama-3.3-70b-versatile',
          prompt: 'Explain modular architecture.',
        }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.fallbackUsed, true);
      assert.equal(data.originalSelection.model, 'llama-3.3-70b-versatile');
      assert.equal(data.model, 'llama-3.1-8b-instant');
      assert.match(data.fallbackReason, /rate limit/i);
    } finally {
      failPrimary = false;
    }
  });

  it('POST /api/compare returns 3 distinct concurrent model responses and a Model Jury panel', async () => {
    const res = await fetch(`${baseUrl}/api/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Why is modularity useful?' }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.results.length, 3);
    assert.equal(new Set(data.results.map((r) => r.model)).size, 3);
    assert.ok(data.results.every((r) => r.status === 'ok'));
    assert.ok(data.jury);
    assert.ok(Array.isArray(data.jury.commonConclusions));
    assert.ok(data.jury.consolidatedAnswer);
  });

  it('POST /api/compare deduplicates duplicate requested model IDs', async () => {
    const res = await fetch(`${baseUrl}/api/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Dedup test',
        models: ['llama-3.3-70b-versatile', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.deepEqual(
      data.results.map((r) => r.model),
      ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
    );
  });

  it('POST /api/vision/image validates bad MIME uploads under Multer 2.x', async () => {
    const form = new FormData();
    form.append('image', new Blob(['not an image'], { type: 'text/plain' }), 'note.txt');
    form.append('prompt', 'Describe');
    const res = await fetch(`${baseUrl}/api/vision/image`, {
      method: 'POST',
      body: form,
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error.code, 'UNSUPPORTED_MEDIA_TYPE');
  });

  it('POST /api/summarise enforces wordLimit bounds (25-500)', async () => {
    const res = await fetch(`${baseUrl}/api/summarise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'A sample paragraph to summarize.', wordLimit: 10 }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error.code, 'VALIDATION_ERROR');
  });

  it('POST /api/vision/video returns 503 clearly when Gemini is not configured', async () => {
    const res = await fetch(`${baseUrl}/api/vision/video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'What happens in these frames?',
        frames: [{ mimeType: 'image/jpeg', base64Data: 'AAAA', timestampSec: 1.0 }],
      }),
    });
    assert.equal(res.status, 503);
    const data = await res.json();
    assert.equal(data.error.code, 'GEMINI_NOT_CONFIGURED');
  });

  it('POST /api/smart-route/recommend returns an explainable decision', async () => {
    const res = await fetch(`${baseUrl}/api/smart-route/recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preference: 'cheapest' }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.available, true);
    assert.equal(data.selected.model, 'llama-3.1-8b-instant');
  });
});
