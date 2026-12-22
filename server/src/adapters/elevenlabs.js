import { BaseProviderAdapter } from './base.js';
import { fetchWithTimeout, mapHttpError, parseJsonSafe, ProviderError } from '../utils/http.js';

const DEFAULT_VOICE_ID = 'JBFqnCBsd6RMkjVDRZzb'; // George (standard ElevenLabs premade voice)

export class ElevenLabsAdapter extends BaseProviderAdapter {
  buildHeaders(extra = {}) {
    return {
      'xi-api-key': this.getApiKey(),
      ...extra,
    };
  }

  async listVoices() {
    this.assertConfigured();
    const res = await fetchWithTimeout(
      `${this.definition.baseUrl}/voices`,
      { method: 'GET', headers: this.buildHeaders() },
      Math.min(this.getTimeoutMs(), 15000)
    );
    const payload = await parseJsonSafe(res);
    if (!res.ok) {
      throw mapHttpError(res, payload, this.id, 'voices');
    }
    const voices = Array.isArray(payload?.voices)
      ? payload.voices.map((v) => ({
          id: v.voice_id,
          name: v.name,
          category: v.category || 'general',
          labels: v.labels || {},
          previewUrl: v.preview_url || null,
        }))
      : [];
    return { voices, providerId: this.id, providerName: this.name };
  }

  async synthesizeSpeech({
    text,
    voiceId = null,
    modelId = null,
    stability = 0.5,
    similarityBoost = 0.75,
  }) {
    this.assertConfigured();
    const targetVoice = voiceId || process.env.ELEVENLABS_VOICE_ID?.trim() || DEFAULT_VOICE_ID;
    const targetModel = modelId || this.definition.defaultModel;
    const start = Date.now();

    const res = await fetchWithTimeout(
      `${this.definition.baseUrl}/text-to-speech/${encodeURIComponent(targetVoice)}`,
      {
        method: 'POST',
        headers: this.buildHeaders({
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        }),
        body: JSON.stringify({
          text,
          model_id: targetModel,
          voice_settings: {
            stability,
            similarity_boost: similarityBoost,
          },
        }),
      },
      this.getTimeoutMs()
    );

    if (!res.ok) {
      const payload = await parseJsonSafe(res);
      if (res.status === 402 || /quota|credit|character limit/i.test(JSON.stringify(payload || ''))) {
        throw new ProviderError(
          'ElevenLabs quota or credits exceeded. Check your ElevenLabs billing/quota.',
          { code: 'INSUFFICIENT_CREDITS', status: 402, providerId: this.id, model: targetModel }
        );
      }
      throw mapHttpError(res, payload, this.id, targetModel);
    }

    const arrayBuffer = await res.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuffer);
    if (audioBuffer.length === 0) {
      throw new ProviderError('ElevenLabs returned an empty audio stream.', {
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
      voiceId: targetVoice,
      mimeType: res.headers.get('content-type') || 'audio/mpeg',
      audioBuffer,
      latencyMs: Date.now() - start,
    };
  }

  async transcribeAudio({ buffer, filename = 'recording.webm', mimeType = 'audio/webm', modelId = null, diarize = false }) {
    this.assertConfigured();
    const targetModel = modelId || process.env.ELEVENLABS_STT_MODEL?.trim() || 'scribe_v2';
    const start = Date.now();

    const form = new FormData();
    form.append('model_id', targetModel);
    form.append('file', new Blob([buffer], { type: mimeType }), filename);
    if (diarize) {
      form.append('diarize', 'true');
    }

    const res = await fetchWithTimeout(
      `${this.definition.baseUrl}/speech-to-text`,
      {
        method: 'POST',
        headers: this.buildHeaders(),
        body: form,
      },
      Math.max(this.getTimeoutMs(), 60000)
    );

    const payload = await parseJsonSafe(res);
    if (!res.ok) {
      throw mapHttpError(res, payload, this.id, targetModel);
    }

    const text = typeof payload?.text === 'string' ? payload.text : '';
    return {
      providerId: this.id,
      providerName: this.name,
      model: targetModel,
      text,
      languageCode: payload?.language_code || null,
      languageProbability: payload?.language_probability ?? null,
      latencyMs: Date.now() - start,
    };
  }
}
