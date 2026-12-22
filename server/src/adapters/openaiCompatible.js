import { BaseProviderAdapter } from './base.js';
import { fetchWithTimeout, mapHttpError, parseJsonSafe, ProviderError } from '../utils/http.js';
import { estimateCostUsd } from '../config/providers.js';

export class OpenAICompatibleAdapter extends BaseProviderAdapter {
  constructor(definition, extraHeaders = {}) {
    super(definition);
    this.extraHeaders = extraHeaders;
  }

  buildHeaders() {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.getApiKey()}`,
      ...this.extraHeaders,
    };
  }

  async listModels() {
    if (!this.isConfigured() || !this.definition.liveModelDiscovery) {
      return { models: this.definition.models, source: 'catalog' };
    }
    try {
      const res = await fetchWithTimeout(
        `${this.definition.baseUrl}/models`,
        { method: 'GET', headers: this.buildHeaders() },
        Math.min(this.getTimeoutMs(), 10000)
      );
      const data = await parseJsonSafe(res);
      if (!res.ok || !Array.isArray(data?.data)) {
        return { models: this.definition.models, source: 'catalog' };
      }

      const catalogMap = new Map(this.definition.models.map((m) => [m.id, m]));
      const merged = [];
      const seen = new Set();

      // Keep catalog models first if present upstream
      for (const catModel of this.definition.models) {
        if (data.data.some((d) => d.id === catModel.id)) {
          merged.push({ ...catModel, live: true });
          seen.add(catModel.id);
        }
      }

      for (const item of data.data) {
        if (!item?.id || seen.has(item.id)) continue;
        // Skip clearly non-chat utility models on OpenAI/Groq
        if (/whisper|tts|orpheus|embedding|moderation|guard|dall-e|audio/i.test(item.id)) continue;
        const cat = catalogMap.get(item.id);
        merged.push(
          cat
            ? { ...cat, live: true }
            : {
                id: item.id,
                label: item.id,
                contextWindow: item.context_window ?? null,
                modalities: ['text'],
                pricingPer1M: null,
                tier: 'unknown',
                notes: 'Discovered from live provider /models endpoint; pricing unknown.',
                live: true,
              }
        );
        seen.add(item.id);
      }

      return merged.length > 0
        ? { models: merged, source: 'live' }
        : { models: this.definition.models, source: 'catalog' };
    } catch {
      return { models: this.definition.models, source: 'catalog' };
    }
  }

  async chat({ model, messages, temperature = 0.7, maxTokens = 1024 }) {
    this.assertConfigured();
    const targetModel = model || this.definition.defaultModel;
    const start = Date.now();

    const response = await fetchWithTimeout(
      `${this.definition.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({
          model: targetModel,
          messages,
          temperature,
          max_tokens: maxTokens,
          ...(this.id === 'groq' && /gpt-oss/i.test(targetModel) ? { reasoning_effort: 'low' } : {}),
        }),
      },
      this.getTimeoutMs()
    );

    const payload = await parseJsonSafe(response);
    if (!response.ok) {
      throw mapHttpError(response, payload, this.id, targetModel);
    }

    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new ProviderError(`${this.name} returned an empty or unexpected completion payload.`, {
        code: 'MALFORMED_RESPONSE',
        status: 502,
        providerId: this.id,
        model: targetModel,
      });
    }

    const latencyMs = Date.now() - start;
    const usageRaw = payload?.usage;
    const usage =
      usageRaw && typeof usageRaw.prompt_tokens === 'number' && typeof usageRaw.completion_tokens === 'number'
        ? {
            promptTokens: usageRaw.prompt_tokens,
            completionTokens: usageRaw.completion_tokens,
            totalTokens: usageRaw.total_tokens ?? usageRaw.prompt_tokens + usageRaw.completion_tokens,
          }
        : null;

    return {
      providerId: this.id,
      providerName: this.name,
      model: payload?.model || targetModel,
      content,
      latencyMs,
      usage,
      estimatedCostUsd: estimateCostUsd(this.id, payload?.model || targetModel, usage),
      finishReason: payload?.choices?.[0]?.finish_reason || null,
    };
  }

  async chatStream({ model, messages, temperature = 0.7, maxTokens = 1024, onToken }) {
    this.assertConfigured();
    const targetModel = model || this.definition.defaultModel;
    const start = Date.now();

    const response = await fetchWithTimeout(
      `${this.definition.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({
          model: targetModel,
          messages,
          temperature,
          max_tokens: maxTokens,
          stream: true,
          ...(this.id === 'groq' && /gpt-oss/i.test(targetModel) ? { reasoning_effort: 'low' } : {}),
        }),
      },
      this.getTimeoutMs()
    );

    if (!response.ok) {
      const payload = await parseJsonSafe(response);
      throw mapHttpError(response, payload, this.id, targetModel);
    }

    if (!response.body) {
      throw new ProviderError(`${this.name} did not return a readable stream.`, {
        code: 'STREAM_UNAVAILABLE',
        status: 502,
        providerId: this.id,
        model: targetModel,
      });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';
    let usage = null;
    let resolvedModel = targetModel;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.model) resolvedModel = parsed.model;
          const delta = parsed.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            fullContent += delta;
            if (onToken) onToken(delta);
          }
          if (parsed.usage && typeof parsed.usage.prompt_tokens === 'number') {
            usage = {
              promptTokens: parsed.usage.prompt_tokens,
              completionTokens: parsed.usage.completion_tokens ?? 0,
              totalTokens: parsed.usage.total_tokens ?? parsed.usage.prompt_tokens + (parsed.usage.completion_tokens ?? 0),
            };
          }
        } catch {
          // Ignore incomplete JSON fragments safely
        }
      }
    }

    return {
      providerId: this.id,
      providerName: this.name,
      model: resolvedModel,
      content: fullContent,
      latencyMs: Date.now() - start,
      usage,
      estimatedCostUsd: estimateCostUsd(this.id, resolvedModel, usage),
    };
  }
}
