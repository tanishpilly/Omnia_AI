import { getApiKey, getEnv } from '../config/env.js';
import { ProviderError } from '../utils/http.js';

/**
 * Contract for all OMNIA AI provider adapters.
 * Implementing a new provider only requires subclassing BaseProviderAdapter
 * and registering it in `src/adapters/registry.js`.
 */
export class BaseProviderAdapter {
  constructor(definition) {
    this.definition = definition;
    this.id = definition.id;
    this.name = definition.name;
    this.envKey = definition.envKey;
  }

  getApiKey() {
    return getApiKey(this.id);
  }

  isConfigured() {
    return Boolean(this.getApiKey());
  }

  getTimeoutMs() {
    return getEnv().requestTimeoutMs;
  }

  assertConfigured() {
    if (!this.isConfigured()) {
      throw new ProviderError(
        `${this.name} is not configured. Set ${this.envKey} in your server .env file.`,
        {
          code: 'NOT_CONFIGURED',
          status: 503,
          providerId: this.id,
          retryable: false,
        }
      );
    }
  }

  async listModels() {
    return {
      models: this.definition.models,
      source: 'catalog',
    };
  }

  async chat() {
    throw new ProviderError(`${this.name} does not implement text chat in this adapter.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }

  async analyzeImage() {
    throw new ProviderError(`${this.name} does not support image analysis.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }

  async generateImage() {
    throw new ProviderError(`${this.name} does not support image generation.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }

  async analyzeVideoFrames() {
    throw new ProviderError(`${this.name} does not support video frame analysis.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }

  async generateVideo() {
    throw new ProviderError(`${this.name} does not support video generation.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }

  async getVideoTask() {
    throw new ProviderError(`${this.name} does not support video task polling.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }

  async cancelVideoTask() {
    throw new ProviderError(`${this.name} does not support canceling video tasks.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }

  async synthesizeSpeech() {
    throw new ProviderError(`${this.name} does not support text-to-speech.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }

  async transcribeAudio() {
    throw new ProviderError(`${this.name} does not support speech-to-text.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }

  async listVoices() {
    throw new ProviderError(`${this.name} does not support listing voices.`, {
      code: 'UNSUPPORTED_MODALITY',
      status: 501,
      providerId: this.id,
    });
  }
}
