import type {
  AudioTranscribeResponse,
  ChatMessage,
  ChatResponse,
  CompareResponse,
  ElevenLabsVoice,
  HealthResponse,
  ImageGenResponse,
  ModelStats,
  ProvidersResponse,
  RoutingPreference,
  SmartRouteDecision,
  SummariseResponse,
  VideoGenSubmitResponse,
  VideoGenTaskStatus,
  VisionResponse,
} from '../types/omnia';

export class ApiError extends Error {
  code: string;
  status: number;
  providerId?: string;

  constructor(message: string, { code = 'API_ERROR', status = 500, providerId }: { code?: string; status?: number; providerId?: string } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.providerId = providerId;
  }
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(err?.message || `Request failed with HTTP ${res.status}`, {
      code: err?.code || 'API_ERROR',
      status: res.status,
      providerId: err?.providerId,
    });
  }
  return data as T;
}

export const omniaApi = {
  getHealth(): Promise<HealthResponse> {
    return fetch('/api/health').then((r) => handleJson<HealthResponse>(r));
  },

  getProviders(live = false): Promise<ProvidersResponse> {
    return fetch(`/api/providers${live ? '?live=true' : ''}`).then((r) => handleJson<ProvidersResponse>(r));
  },

  getTelemetry(): Promise<{ metrics: ModelStats[]; timestamp: string }> {
    return fetch('/api/telemetry').then((r) => handleJson(r));
  },

  recommendRoute(preference: RoutingPreference): Promise<SmartRouteDecision> {
    return fetch('/api/smart-route/recommend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preference }),
    }).then((r) => handleJson<SmartRouteDecision>(r));
  },

  chat(payload: {
    providerId?: string | null;
    model?: string | null;
    messages: ChatMessage[];
    temperature?: number;
    maxTokens?: number;
    smartRoutePreference?: RoutingPreference | null;
  }): Promise<ChatResponse> {
    return fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then((r) => handleJson<ChatResponse>(r));
  },

  async chatStream(
    payload: {
      providerId?: string | null;
      model?: string | null;
      messages: ChatMessage[];
      temperature?: number;
      maxTokens?: number;
      smartRoutePreference?: RoutingPreference | null;
    },
    handlers: {
      onToken: (token: string) => void;
      onRouting?: (decision: SmartRouteDecision) => void;
      onDone: (result: ChatResponse) => void;
      signal?: AbortSignal;
    }
  ): Promise<void> {
    const res = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: handlers.signal,
    });

    if (!res.ok || !res.body) {
      await handleJson(res);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() || '';

      for (const chunk of chunks) {
        let event = 'message';
        let dataRaw = '';
        for (const line of chunk.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
        }
        if (!dataRaw) continue;
        const parsed = JSON.parse(dataRaw);
        if (event === 'token' && typeof parsed.token === 'string') {
          handlers.onToken(parsed.token);
        } else if (event === 'routing' && handlers.onRouting) {
          handlers.onRouting(parsed as SmartRouteDecision);
        } else if (event === 'done') {
          handlers.onDone(parsed as ChatResponse);
        } else if (event === 'error') {
          throw new ApiError(parsed.message || 'Streaming error', { code: parsed.code || 'STREAM_ERROR', status: 502 });
        }
      }
    }
  },

  compare(payload: {
    prompt: string;
    providerId?: string;
    models?: string[];
    runJury?: boolean;
    temperature?: number;
  }): Promise<CompareResponse> {
    return fetch('/api/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then((r) => handleJson<CompareResponse>(r));
  },

  summarise(payload: {
    text: string;
    wordLimit: number;
    providerId?: string | null;
    model?: string | null;
  }): Promise<SummariseResponse> {
    return fetch('/api/summarise', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then((r) => handleJson<SummariseResponse>(r));
  },

  analyzeImage(file: File, prompt: string, model?: string): Promise<VisionResponse> {
    const form = new FormData();
    form.append('image', file);
    form.append('prompt', prompt);
    if (model) form.append('model', model);
    return fetch('/api/vision/image', {
      method: 'POST',
      body: form,
    }).then((r) => handleJson<VisionResponse>(r));
  },

  generateImage(payload: {
    prompt: string;
    model?: string;
    aspectRatio?: string;
  }): Promise<ImageGenResponse> {
    return fetch('/api/vision/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then((r) => handleJson<ImageGenResponse>(r));
  },

  analyzeVideoFrames(payload: {
    prompt: string;
    model?: string;
    frames: { mimeType: string; dataUrl: string; timestampSec: number }[];
  }): Promise<VisionResponse> {
    return fetch('/api/vision/video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then((r) => handleJson<VisionResponse>(r));
  },

  generateVideo(payload: {
    mode: 'text_to_video' | 'image_to_video';
    prompt: string;
    model?: string;
    duration?: number;
    ratio?: string;
    promptImage?: string | null;
  }): Promise<VideoGenSubmitResponse> {
    return fetch('/api/video/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then((r) => handleJson<VideoGenSubmitResponse>(r));
  },

  getVideoTask(taskId: string): Promise<VideoGenTaskStatus> {
    return fetch(`/api/video/tasks/${encodeURIComponent(taskId)}`).then((r) =>
      handleJson<VideoGenTaskStatus>(r)
    );
  },

  cancelVideoTask(taskId: string): Promise<{ providerId: string; taskId: string; canceled: boolean }> {
    return fetch(`/api/video/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' }).then((r) =>
      handleJson(r)
    );
  },

  getElevenLabsVoices(): Promise<{ voices: ElevenLabsVoice[]; providerId: string; providerName: string }> {
    return fetch('/api/audio/voices').then((r) => handleJson(r));
  },

  async synthesizeElevenLabs(payload: {
    text: string;
    voiceId?: string;
    modelId?: string;
  }): Promise<{ blob: Blob; model: string; latencyMs: number }> {
    const res = await fetch('/api/audio/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      await handleJson(res);
    }
    const blob = await res.blob();
    return {
      blob,
      model: res.headers.get('x-model') || 'eleven_multilingual_v2',
      latencyMs: Number(res.headers.get('x-latency-ms') || 0),
    };
  },

  transcribeAudio(
    file: Blob,
    filename = 'recording.webm',
    provider: 'auto' | 'groq' | 'elevenlabs' = 'auto',
    modelId?: string
  ): Promise<AudioTranscribeResponse> {
    const form = new FormData();
    form.append('audio', file, filename);
    form.append('provider', provider);
    if (modelId) form.append('modelId', modelId);
    return fetch('/api/audio/stt', {
      method: 'POST',
      body: form,
    }).then((r) => handleJson<AudioTranscribeResponse>(r));
  },
};
