import { BaseProviderAdapter } from './base.js';
import { fetchWithTimeout, mapHttpError, parseJsonSafe, ProviderError } from '../utils/http.js';
import { estimateCostUsd } from '../config/providers.js';

export class GeminiAdapter extends BaseProviderAdapter {
  constructor(definition) {
    super(definition);
  }

  async listModels() {
    if (!this.isConfigured()) {
      return { models: this.definition.models, source: 'catalog' };
    }
    try {
      const url = `${this.definition.baseUrl}/models?key=${encodeURIComponent(this.getApiKey())}`;
      const res = await fetchWithTimeout(url, { method: 'GET' }, Math.min(this.getTimeoutMs(), 10000));
      const data = await parseJsonSafe(res);
      if (!res.ok || !Array.isArray(data?.models)) {
        return { models: this.definition.models, source: 'catalog' };
      }

      const liveIds = new Set(
        data.models
          .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map((m) => m.name?.replace(/^models\//, ''))
          .filter(Boolean)
      );

      const merged = this.definition.models
        .filter((m) => liveIds.size === 0 || liveIds.has(m.id))
        .map((m) => ({ ...m, live: liveIds.has(m.id) }));

      return merged.length > 0
        ? { models: merged, source: 'live' }
        : { models: this.definition.models, source: 'catalog' };
    } catch {
      return { models: this.definition.models, source: 'catalog' };
    }
  }

  async generateContent({ model, contents, systemInstruction = null, temperature = 0.7, maxTokens = 1024 }) {
    this.assertConfigured();
    const targetModel = model || this.definition.defaultModel;
    const url = `${this.definition.baseUrl}/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(this.getApiKey())}`;
    const body = {
      contents,
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens,
      },
    };
    if (systemInstruction) {
      body.systemInstruction = { parts: [{ text: systemInstruction }] };
    }

    const start = Date.now();
    const response = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      this.getTimeoutMs()
    );

    const payload = await parseJsonSafe(response);
    if (!response.ok) {
      throw mapHttpError(response, payload, this.id, targetModel);
    }

    const candidate = payload?.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const content = parts.map((p) => p.text || '').join('').trim();

    if (!content) {
      const reason = candidate?.finishReason || 'EMPTY_RESPONSE';
      throw new ProviderError(`Gemini returned no text output (${reason}).`, {
        code: 'MALFORMED_RESPONSE',
        status: 502,
        providerId: this.id,
        model: targetModel,
      });
    }

    const meta = payload?.usageMetadata;
    const usage =
      meta && typeof meta.promptTokenCount === 'number'
        ? {
            promptTokens: meta.promptTokenCount,
            completionTokens: meta.candidatesTokenCount ?? 0,
            totalTokens: meta.totalTokenCount ?? meta.promptTokenCount + (meta.candidatesTokenCount ?? 0),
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
      finishReason: candidate?.finishReason || null,
    };
  }

  async chat({ model, messages, temperature = 0.7, maxTokens = 1024 }) {
    const systemMsg = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n') || null;
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
    return this.generateContent({ model, contents, systemInstruction: systemMsg, temperature, maxTokens });
  }

  async analyzeImage({ model, prompt, base64Data, mimeType }) {
    const contents = [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ];
    return this.generateContent({
      model: model || this.definition.defaultModel,
      contents,
      temperature: 0.4,
      maxTokens: 1200,
    });
  }

  async analyzeVideoFrames({ model, prompt, frames }) {
    const parts = [
      {
        text: `${prompt}\n\nNote: You are inspecting ${frames.length} representative frames extracted chronologically from an uploaded video. Base your answer only on what is visible across these frames and explicitly mention any limits from sampling.`,
      },
    ];

    for (const frame of frames) {
      if (typeof frame.timestampSec === 'number') {
        parts.push({ text: `Frame at ~${frame.timestampSec.toFixed(1)}s:` });
      }
      parts.push({
        inline_data: {
          mime_type: frame.mimeType,
          data: frame.base64Data,
        },
      });
    }

    return this.generateContent({
      model: model || this.definition.defaultModel,
      contents: [{ role: 'user', parts }],
      temperature: 0.4,
      maxTokens: 1400,
    });
  }
}
