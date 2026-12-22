import { BaseProviderAdapter } from './base.js';
import { fetchWithTimeout, mapHttpError, parseJsonSafe, ProviderError } from '../utils/http.js';
import { estimateCostUsd } from '../config/providers.js';

export class CohereAdapter extends BaseProviderAdapter {
  async chat({ model, messages, temperature = 0.7, maxTokens = 1024 }) {
    this.assertConfigured();
    const targetModel = model || this.definition.defaultModel;
    const start = Date.now();

    const response = await fetchWithTimeout(
      `${this.definition.baseUrl}/chat`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.getApiKey()}`,
        },
        body: JSON.stringify({
          model: targetModel,
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
          temperature,
          max_tokens: maxTokens,
        }),
      },
      this.getTimeoutMs()
    );

    const payload = await parseJsonSafe(response);
    if (!response.ok) {
      throw mapHttpError(response, payload, this.id, targetModel);
    }

    const content = (payload?.message?.content || [])
      .filter((p) => p.type === 'text')
      .map((p) => p.text)
      .join('')
      .trim();

    if (!content) {
      throw new ProviderError('Cohere returned an empty text response.', {
        code: 'MALFORMED_RESPONSE',
        status: 502,
        providerId: this.id,
        model: targetModel,
      });
    }

    const billed = payload?.usage?.billed_units || payload?.usage?.tokens;
    const usage =
      billed && typeof billed.input_tokens === 'number'
        ? {
            promptTokens: billed.input_tokens,
            completionTokens: billed.output_tokens ?? 0,
            totalTokens: billed.input_tokens + (billed.output_tokens ?? 0),
          }
        : null;

    return {
      providerId: this.id,
      providerName: this.name,
      model: targetModel,
      content,
      latencyMs: Date.now() - start,
      usage,
      estimatedCostUsd: estimateCostUsd(this.id, targetModel, usage),
      finishReason: payload?.finish_reason || null,
    };
  }
}
