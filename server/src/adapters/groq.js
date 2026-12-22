import { OpenAICompatibleAdapter } from './openaiCompatible.js';
import { fetchWithTimeout, mapHttpError, parseJsonSafe, ProviderError } from '../utils/http.js';

export class GroqAdapter extends OpenAICompatibleAdapter {
  constructor(definition) {
    super(definition);
  }

  async transcribeAudio({ buffer, filename = 'recording.webm', mimeType = 'audio/webm', modelId = null }) {
    this.assertConfigured();
    const targetModel = modelId || process.env.GROQ_STT_MODEL?.trim() || 'whisper-large-v3-turbo';
    const start = Date.now();

    const form = new FormData();
    form.append('model', targetModel);
    form.append('file', new Blob([buffer], { type: mimeType }), filename);

    const res = await fetchWithTimeout(
      `${this.definition.baseUrl}/audio/transcriptions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.getApiKey()}`,
        },
        body: form,
      },
      Math.max(this.getTimeoutMs(), 45000)
    );

    const payload = await parseJsonSafe(res);
    if (!res.ok) {
      throw mapHttpError(res, payload, this.id, targetModel);
    }

    const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
    if (!text && payload?.text === undefined) {
      throw new ProviderError('Groq Whisper returned an unexpected transcription payload.', {
        code: 'MALFORMED_RESPONSE',
        status: 502,
        providerId: this.id,
        model: targetModel,
      });
    }

    return {
      providerId: this.id,
      providerName: this.name,
      model: targetModel,
      text,
      languageCode: payload?.language || null,
      languageProbability: null,
      latencyMs: Date.now() - start,
    };
  }
}
