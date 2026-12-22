import { BaseProviderAdapter } from './base.js';
import { fetchWithTimeout, mapHttpError, parseJsonSafe, ProviderError } from '../utils/http.js';
import { estimateCostUsd } from '../config/providers.js';

export class AnthropicAdapter extends BaseProviderAdapter {
  async chat({ model, messages, temperature = 0.7, maxTokens = 1024 }) {
    this.assertConfigured();
    const targetModel = model || this.definition.defaultModel;
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n') || undefined;
    const convo = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));

    const start = Date.now();
    const response = await fetchWithTimeout(
      `${this.definition.baseUrl}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.getApiKey(),
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: targetModel,
          max_tokens: maxTokens,
          temperature,
          ...(system ? { system } : {}),
          messages: convo,
        }),
      },
      this.getTimeoutMs()
    );

    const payload = await parseJsonSafe(response);
    if (!response.ok) {
      throw mapHttpError(response, payload, this.id, targetModel);
    }

    const content = (payload?.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();

    if (!content) {
      throw new ProviderError('Anthropic returned an empty text response.', {
        code: 'MALFORMED_RESPONSE',
        status: 502,
        providerId: this.id,
        model: targetModel,
      });
    }

    const usage = payload?.usage
      ? {
          promptTokens: payload.usage.input_tokens ?? 0,
          completionTokens: payload.usage.output_tokens ?? 0,
          totalTokens: (payload.usage.input_tokens ?? 0) + (payload.usage.output_tokens ?? 0),
        }
      : null;

    return {
      providerId: this.id,
      providerName: this.name,
      model: payload?.model || targetModel,
      content,
      latencyMs: Date.now() - start,
      usage,
      estimatedCostUsd: estimateCostUsd(this.id, payload?.model || targetModel, usage),
      finishReason: payload?.stop_reason || null,
    };
  }
}
