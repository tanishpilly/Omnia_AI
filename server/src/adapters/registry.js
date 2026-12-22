import { PROVIDERS } from '../config/providers.js';
import { GroqAdapter } from './groq.js';
import { GeminiAdapter } from './gemini.js';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';
import { AnthropicAdapter } from './anthropic.js';
import { CohereAdapter } from './cohere.js';
import { HuggingFaceAdapter } from './huggingface.js';
import { ElevenLabsAdapter } from './elevenlabs.js';
import { RunwayAdapter } from './runway.js';
import { CatalogStubAdapter } from './stub.js';

function createAdapter(definition) {
  switch (definition.adapterType) {
    case 'groq':
      return new GroqAdapter(definition);
    case 'gemini':
      return new GeminiAdapter(definition);
    case 'anthropic':
      return new AnthropicAdapter(definition);
    case 'cohere':
      return new CohereAdapter(definition);
    case 'huggingface':
      return new HuggingFaceAdapter(definition);
    case 'elevenlabs':
      return new ElevenLabsAdapter(definition);
    case 'runway':
      return new RunwayAdapter(definition);
    case 'openaiCompatible': {
      const headers =
        definition.id === 'openrouter'
          ? { 'HTTP-Referer': 'http://localhost:5173', 'X-Title': 'OMNIA AI' }
          : {};
      return new OpenAICompatibleAdapter(definition, headers);
    }
    default:
      return new CatalogStubAdapter(definition);
  }
}

export function createAdapterRegistry(definitions = PROVIDERS) {
  const adapters = new Map();
  for (const def of definitions) {
    adapters.set(def.id, createAdapter(def));
  }
  return {
    get(providerId) {
      return adapters.get(providerId) || null;
    },
    list() {
      return Array.from(adapters.values());
    },
    getConfiguredTextAdapters() {
      return Array.from(adapters.values()).filter(
        (adapter) => adapter.isConfigured() && adapter.definition.modalities.text
      );
    },
    getConfiguredVisionAdapter() {
      return (
        Array.from(adapters.values()).find(
          (adapter) => adapter.isConfigured() && adapter.definition.modalities.vision
        ) || null
      );
    },
    getConfiguredVideoAdapter() {
      return (
        Array.from(adapters.values()).find(
          (adapter) => adapter.isConfigured() && adapter.definition.modalities.video
        ) || null
      );
    },
    getConfiguredVideoGenAdapter() {
      return (
        Array.from(adapters.values()).find(
          (adapter) => adapter.isConfigured() && adapter.definition.modalities.videoGen
        ) || null
      );
    },
    getConfiguredAudioAdapter() {
      return (
        Array.from(adapters.values()).find(
          (adapter) =>
            adapter.isConfigured() &&
            (adapter.definition.modalities.audioOut || adapter.definition.modalities.audioIn)
        ) || null
      );
    },
  };
}

export const defaultRegistry = createAdapterRegistry();
