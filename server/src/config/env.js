import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../../.env');
const serverEnvPath = path.resolve(__dirname, '../../.env');

if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
} else if (fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath });
} else {
  dotenv.config();
}

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseList(value, fallback = []) {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  return Array.from(
    new Set(
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    )
  );
}

export function getEnv() {
  return {
    port: parsePositiveInt(process.env.PORT, 3001),
    nodeEnv: process.env.NODE_ENV || 'development',
    clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173',
    requestTimeoutMs: parsePositiveInt(process.env.REQUEST_TIMEOUT_MS, 45000),
    maxUploadMb: parsePositiveInt(process.env.MAX_UPLOAD_MB, 10),
    rateLimitWindowMs: parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 60000),
    rateLimitMaxRequests: parsePositiveInt(process.env.RATE_LIMIT_MAX_REQUESTS, 60),
    modelOverrides: {
      groqArenaModels: parseList(process.env.GROQ_ARENA_MODELS, []),
      groqDefaultModel: process.env.GROQ_DEFAULT_MODEL?.trim() || '',
      geminiMultimodalModel: process.env.GEMINI_MULTIMODAL_MODEL?.trim() || '',
    },
    keys: {
      groq: process.env.GROQ_API_KEY?.trim() || '',
      gemini: process.env.GEMINI_API_KEY?.trim() || '',
      openai: process.env.OPENAI_API_KEY?.trim() || '',
      anthropic: process.env.ANTHROPIC_API_KEY?.trim() || '',
      xai: process.env.XAI_API_KEY?.trim() || '',
      mistral: process.env.MISTRAL_API_KEY?.trim() || '',
      cohere: process.env.COHERE_API_KEY?.trim() || '',
      deepseek: process.env.DEEPSEEK_API_KEY?.trim() || '',
      openrouter: process.env.OPENROUTER_API_KEY?.trim() || '',
      huggingface: process.env.HUGGINGFACE_API_KEY?.trim() || '',
      elevenlabs: process.env.ELEVENLABS_API_KEY?.trim() || '',
      runway: process.env.RUNWAY_API_KEY?.trim() || '',
    },
  };
}

export function getApiKey(providerId) {
  const env = getEnv();
  return env.keys[providerId] || '';
}

export function isProviderConfigured(providerId) {
  return Boolean(getApiKey(providerId));
}

export function redactSecrets(input) {
  if (typeof input !== 'string') return input;
  const env = getEnv();
  let output = input;
  for (const val of Object.values(env.keys)) {
    if (val && val.length >= 6) {
      output = output.split(val).join('[REDACTED]');
    }
  }
  return output;
}
