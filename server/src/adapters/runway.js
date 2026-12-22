import { BaseProviderAdapter } from './base.js';
import { fetchWithTimeout, mapHttpError, parseJsonSafe, ProviderError } from '../utils/http.js';

const RUNWAY_API_VERSION = '2024-11-06';

export const RUNWAY_TEXT_MODELS = ['gen4.5', 'veo3.1_fast', 'veo3.1', 'veo3'];
export const RUNWAY_IMAGE_MODELS = ['gen4_turbo', 'gen4.5', 'gen3a_turbo', 'veo3.1_fast', 'veo3.1'];
export const RUNWAY_RATIOS = ['1280:720', '720:1280', '960:960', '1104:832', '832:1104'];

export class RunwayAdapter extends BaseProviderAdapter {
  buildHeaders(extra = {}) {
    return {
      Authorization: `Bearer ${this.getApiKey()}`,
      'X-Runway-Version': RUNWAY_API_VERSION,
      ...extra,
    };
  }

  mapRunwayError(res, payload, model) {
    const rawMsg =
      payload?.error ||
      payload?.message ||
      (typeof payload?.raw === 'string' ? payload.raw : '');
    const text = String(rawMsg || '');
    if (res.status === 402 || /credit|insufficient|billing|quota/i.test(text)) {
      return new ProviderError(
        `Runway credits insufficient or billing required: ${text || 'Add credits in your Runway Developer Portal.'}`,
        { code: 'INSUFFICIENT_CREDITS', status: 402, providerId: this.id, model }
      );
    }
    return mapHttpError(res, payload, this.id, model);
  }

  async generateVideo({
    mode = 'text_to_video',
    prompt,
    model = null,
    duration = 5,
    ratio = '1280:720',
    promptImage = null,
  }) {
    this.assertConfigured();
    const isImageToVideo = mode === 'image_to_video' || Boolean(promptImage);
    const endpoint = isImageToVideo ? '/image_to_video' : '/text_to_video';
    const defaultModel = isImageToVideo
      ? 'gen4_turbo'
      : process.env.RUNWAY_MODEL?.trim() || this.definition.defaultModel || 'gen4.5';
    const targetModel = model || defaultModel;

    const body = {
      model: targetModel,
      promptText: prompt,
      ratio,
      duration: Number(duration) || 5,
    };

    if (isImageToVideo) {
      if (!promptImage) {
        throw new ProviderError('An input image (upload or HTTPS URL) is required for image-to-video generation.', {
          code: 'MISSING_IMAGE',
          status: 400,
          providerId: this.id,
          model: targetModel,
        });
      }
      body.promptImage = promptImage;
    }

    const start = Date.now();
    const res = await fetchWithTimeout(
      `${this.definition.baseUrl}${endpoint}`,
      {
        method: 'POST',
        headers: this.buildHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      },
      this.getTimeoutMs()
    );

    const payload = await parseJsonSafe(res);
    if (!res.ok) {
      throw this.mapRunwayError(res, payload, targetModel);
    }

    if (!payload?.id) {
      throw new ProviderError('Runway did not return a generation task ID.', {
        code: 'MALFORMED_RESPONSE',
        status: 502,
        providerId: this.id,
        model: targetModel,
      });
    }

    return {
      providerId: this.id,
      providerName: this.name,
      taskId: payload.id,
      status: payload.status || 'PENDING',
      mode: isImageToVideo ? 'image_to_video' : 'text_to_video',
      model: targetModel,
      duration: body.duration,
      ratio: body.ratio,
      latencyMs: Date.now() - start,
      submittedAt: new Date().toISOString(),
    };
  }

  async getVideoTask(taskId) {
    this.assertConfigured();
    const res = await fetchWithTimeout(
      `${this.definition.baseUrl}/tasks/${encodeURIComponent(taskId)}`,
      { method: 'GET', headers: this.buildHeaders() },
      Math.min(this.getTimeoutMs(), 20000)
    );
    const payload = await parseJsonSafe(res);
    if (!res.ok) {
      throw this.mapRunwayError(res, payload, 'task');
    }

    return {
      providerId: this.id,
      providerName: this.name,
      taskId: payload?.id || taskId,
      status: payload?.status || 'UNKNOWN',
      progress: typeof payload?.progress === 'number' ? payload.progress : null,
      outputUrls: Array.isArray(payload?.output) ? payload.output : [],
      failure: payload?.failure || null,
      failureCode: payload?.failureCode || null,
      createdAt: payload?.createdAt || null,
    };
  }

  async cancelVideoTask(taskId) {
    this.assertConfigured();
    const res = await fetchWithTimeout(
      `${this.definition.baseUrl}/tasks/${encodeURIComponent(taskId)}`,
      { method: 'DELETE', headers: this.buildHeaders() },
      Math.min(this.getTimeoutMs(), 15000)
    );
    if (!res.ok && res.status !== 204) {
      const payload = await parseJsonSafe(res);
      throw this.mapRunwayError(res, payload, 'task');
    }
    return { providerId: this.id, taskId, canceled: true };
  }
}
