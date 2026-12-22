import { OpenAICompatibleAdapter } from './openaiCompatible.js';

/**
 * Hugging Face Inference Providers adapter.
 * Uses the OpenAI-compatible router endpoint (`https://router.huggingface.co/v1`).
 */
export class HuggingFaceAdapter extends OpenAICompatibleAdapter {
  constructor(definition) {
    super(definition);
  }
}
