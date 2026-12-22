import { defaultRegistry } from '../adapters/registry.js';
import { defaultTelemetry } from './telemetry.js';
import { ProviderError } from '../utils/http.js';
import { getEnv } from '../config/env.js';

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export function resolveMultimodalModel(adapter, requestedModel = null) {
  if (typeof requestedModel === 'string' && requestedModel.trim()) {
    return requestedModel.trim();
  }
  const envOverride = getEnv().modelOverrides.geminiMultimodalModel;
  if (adapter?.id === 'gemini' && envOverride) {
    return envOverride;
  }
  return adapter.definition.defaultModel;
}

export function validateImageUpload(file) {
  if (!file) {
    throw new ProviderError('An image file is required.', { code: 'MISSING_FILE', status: 400 });
  }
  if (!ALLOWED_IMAGE_MIME.has(file.mimetype)) {
    throw new ProviderError(
      `Unsupported image type "${file.mimetype}". Accepted formats: JPEG, PNG, WebP, GIF.`,
      { code: 'UNSUPPORTED_MEDIA_TYPE', status: 400 }
    );
  }
}

export async function analyzeUploadedImage({ file, prompt, model = null, registry = defaultRegistry, telemetry = defaultTelemetry }) {
  validateImageUpload(file);
  const adapter = registry.getConfiguredVisionAdapter();
  if (!adapter) {
    throw new ProviderError(
      'Image understanding requires Google Gemini. Set GEMINI_API_KEY in your server .env file and restart the backend.',
      { code: 'GEMINI_NOT_CONFIGURED', status: 503, providerId: 'gemini' }
    );
  }

  const base64Data = file.buffer.toString('base64');
  const result = await adapter.analyzeImage({
    model: resolveMultimodalModel(adapter, model),
    prompt,
    base64Data,
    mimeType: file.mimetype,
  });
  telemetry.recordSuccess(result);
  return {
    ...result,
    imageMeta: {
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    },
  };
}

export async function analyzeVideoFrameSet({ frames, prompt, model = null, registry = defaultRegistry, telemetry = defaultTelemetry }) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new ProviderError('At least one extracted video frame is required.', {
      code: 'MISSING_FRAMES',
      status: 400,
    });
  }
  if (frames.length > 8) {
    throw new ProviderError('Maximum of 8 representative video frames allowed per request.', {
      code: 'TOO_MANY_FRAMES',
      status: 400,
    });
  }

  const normalizedFrames = frames.map((frame, idx) => {
    const mimeType = frame?.mimeType || 'image/jpeg';
    if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
      throw new ProviderError(`Frame ${idx + 1} has unsupported mimeType "${mimeType}".`, {
        code: 'UNSUPPORTED_MEDIA_TYPE',
        status: 400,
      });
    }
    const rawData = typeof frame?.dataUrl === 'string'
      ? frame.dataUrl.replace(/^data:image\/[a-zA-Z+]+;base64,/, '')
      : typeof frame?.base64Data === 'string'
        ? frame.base64Data
        : '';
    if (!rawData || rawData.length > 4_000_000) {
      throw new ProviderError(`Frame ${idx + 1} is empty or exceeds the per-frame size limit.`, {
        code: 'INVALID_FRAME',
        status: 400,
      });
    }
    return {
      mimeType,
      base64Data: rawData,
      timestampSec: typeof frame?.timestampSec === 'number' ? frame.timestampSec : null,
    };
  });

  const adapter = registry.getConfiguredVideoAdapter();
  if (!adapter) {
    throw new ProviderError(
      'Video frame analysis requires Google Gemini. Set GEMINI_API_KEY in your server .env file and restart the backend.',
      { code: 'GEMINI_NOT_CONFIGURED', status: 503, providerId: 'gemini' }
    );
  }

  const result = await adapter.analyzeVideoFrames({
    model: resolveMultimodalModel(adapter, model),
    prompt,
    frames: normalizedFrames,
  });
  telemetry.recordSuccess(result);
  return {
    ...result,
    framesAnalyzed: normalizedFrames.length,
  };
}
