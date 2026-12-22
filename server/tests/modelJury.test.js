import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeResponsesLexically, runModelJury } from '../src/services/modelJury.js';

describe('Model Jury comparison and synthesis', () => {
  const sampleResults = [
    {
      status: 'ok',
      providerId: 'groq',
      providerName: 'Groq',
      model: 'model-a',
      latencyMs: 320,
      content:
        'Edge computing reduces latency by processing data close to users. It also improves bandwidth efficiency for IoT devices and supports local privacy controls.',
    },
    {
      status: 'ok',
      providerId: 'groq',
      providerName: 'Groq',
      model: 'model-b',
      latencyMs: 410,
      content:
        'Edge computing reduces latency and improves bandwidth efficiency. However, distributed hardware increases maintenance complexity and requires stronger device security.',
    },
    {
      status: 'ok',
      providerId: 'groq',
      providerName: 'Groq',
      model: 'model-c',
      latencyMs: 500,
      content:
        'By processing data near the source, edge computing reduces latency and lowers bandwidth usage. Reliability improves during intermittent cloud outages.',
    },
  ];

  it('computes real pairwise overlap, shared terms, and unique emphasis terms', () => {
    const analysis = analyzeResponsesLexically(sampleResults);
    assert.equal(analysis.mode, 'lexical_only');
    assert.equal(analysis.pairwiseAgreement.length, 3);
    assert.ok(analysis.commonTerms.includes('edge'));
    assert.ok(analysis.commonTerms.includes('computing'));
    assert.ok(analysis.commonTerms.includes('latency'));
    assert.ok(analysis.commonConclusions.length > 0);
    assert.ok(analysis.disagreements.length > 0);
  });

  it('uses judge adapter JSON synthesis when available', async () => {
    const mockJudge = {
      isConfigured: () => true,
      definition: { defaultModel: 'llama-3.3-70b-versatile' },
      chat: async () => ({
        providerId: 'groq',
        providerName: 'Groq',
        model: 'llama-3.3-70b-versatile',
        latencyMs: 250,
        usage: { promptTokens: 200, completionTokens: 120, totalTokens: 320 },
        estimatedCostUsd: 0.0002,
        content: JSON.stringify({
          commonConclusions: ['Edge computing reduces latency.', 'It lowers bandwidth demand.'],
          disagreements: ['Model B highlights maintenance complexity; Model C highlights offline reliability.'],
          consolidatedAnswer: 'Edge computing cuts latency and bandwidth while introducing hardware management trade-offs.',
        }),
      }),
    };

    const jury = await runModelJury({
      prompt: 'Explain benefits and trade-offs of edge computing.',
      results: sampleResults,
      judgeAdapter: mockJudge,
    });
    assert.equal(jury.method, 'llm_synthesis');
    assert.equal(jury.commonConclusions.length, 2);
    assert.match(jury.consolidatedAnswer, /Edge computing/);
    assert.equal(jury.judgeModel, 'llama-3.3-70b-versatile');
  });

  it('falls back cleanly to lexical comparison when judge fails', async () => {
    const failingJudge = {
      isConfigured: () => true,
      definition: { defaultModel: 'judge-model' },
      chat: async () => {
        throw new Error('Upstream rate limit');
      },
    };
    const jury = await runModelJury({
      prompt: 'Test prompt',
      results: sampleResults,
      judgeAdapter: failingJudge,
    });
    assert.equal(jury.method, 'lexical_fallback');
    assert.equal(jury.judgeError, 'Upstream rate limit');
    assert.ok(jury.consolidatedAnswer.length > 0);
  });
});
