export type PageId =
  | 'dashboard'
  | 'chat'
  | 'arena'
  | 'summarise'
  | 'audio'
  | 'image'
  | 'video'
  | 'smartroute'
  | 'providers'
  | 'history';

export type RoutingPreference = 'cheapest' | 'fastest' | 'best_quality' | 'balanced';

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ModelStats {
  providerId: string;
  model: string;
  requests: number;
  errors: number;
  avgLatencyMs: number | null;
  lastLatencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  totalTokens: number;
  totalKnownCostUsd: number;
  knownCostRequests: number;
  lastSeenAt: string | null;
}

export interface ModelInfo {
  id: string;
  label: string;
  contextWindow: number | null;
  modalities: string[];
  pricingPer1M: { input: number; output: number } | null;
  tier: 'flagship' | 'balanced' | 'fast' | 'unknown' | string;
  notes?: string;
  live?: boolean;
  observed?: ModelStats | null;
}

export interface ProviderInfo {
  id: string;
  name: string;
  envKey: string;
  docsUrl: string;
  description: string;
  notes?: string | null;
  configured: boolean;
  status: 'configured' | 'not_configured';
  adapterType: string;
  liveModelDiscovery: boolean;
  modalities: {
    text: boolean;
    vision: boolean;
    video: boolean;
    imageGen?: boolean;
    videoGen?: boolean;
    audioIn: boolean;
    audioOut: boolean;
    streaming: boolean;
  };
  defaultModel: string;
  arenaModels: string[] | null;
  modelsSource: string;
  models: ModelInfo[];
}

export interface ProvidersResponse {
  providers: ProviderInfo[];
  summary: {
    total: number;
    configured: number;
    textReady: number;
    visionReady: number;
    videoReady: number;
  };
}

export interface HealthResponse {
  status: string;
  service: string;
  uptimeSec: number;
  timestamp: string;
  configuredCount: number;
  configuredProviders: string[];
  capabilities: {
    textChat: boolean;
    modelArena: boolean;
    summarise: boolean;
    visionImage: boolean;
    imageGeneration?: boolean;
    visionVideoFrames: boolean;
    videoGeneration?: boolean;
    sttGroq?: boolean;
    elevenlabsAudio?: boolean;
    browserAudio: boolean;
  };
  limits: {
    maxUploadMb: number;
    requestTimeoutMs: number;
  };
}

export interface RouteCandidate {
  providerId: string;
  providerName: string;
  model: string;
  label: string;
  tier: string;
  contextWindow: number | null;
  pricingPer1M: { input: number; output: number } | null;
  avgPricePer1M: number | null;
  observedAvgLatencyMs: number | null;
  observedRequests: number;
  observedErrors: number;
}

export interface SmartRouteDecision {
  available: boolean;
  preference: RoutingPreference;
  selected: RouteCandidate | null;
  alternatives: RouteCandidate[];
  candidates: RouteCandidate[];
  explanation: string;
  decisionFactors: string[];
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResponse {
  providerId: string;
  providerName: string;
  model: string;
  content: string;
  latencyMs: number;
  usage: TokenUsage | null;
  estimatedCostUsd: number | null;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  originalSelection?: { providerId: string; model: string } | null;
  routingDecision?: SmartRouteDecision | null;
}

export interface ArenaModelResult {
  status: 'ok' | 'error';
  providerId: string;
  providerName: string;
  model: string;
  content: string | null;
  latencyMs: number | null;
  usage: TokenUsage | null;
  estimatedCostUsd: number | null;
  wordCount: number;
  error: { code: string; message: string } | null;
}

export interface JuryReport {
  method: string;
  judgeProviderId?: string | null;
  judgeModel?: string | null;
  judgeLatencyMs?: number;
  judgeError?: string | null;
  avgTermOverlapPct?: number;
  pairwiseAgreement?: { modelA: string; modelB: string; termOverlapPct: number }[];
  commonTerms?: string[];
  commonConclusions: string[];
  disagreements: string[];
  consolidatedAnswer: string;
  synthesisNote: string;
}

export interface CompareResponse {
  prompt: string;
  timestamp: string;
  results: ArenaModelResult[];
  jury: JuryReport | null;
}

export interface SummariseResponse {
  summary: string;
  inputWordCount: number;
  targetWordLimit: number;
  actualWordCount: number;
  minWords: number;
  maxWords: number;
  inTargetRange: boolean;
  refined: boolean;
  providerId: string;
  providerName: string;
  model: string;
  latencyMs: number;
  usage: TokenUsage | null;
  estimatedCostUsd: number | null;
  fallbackUsed: boolean;
  fallbackReason: string | null;
}

export interface VisionResponse {
  providerId: string;
  providerName: string;
  model: string;
  content: string;
  latencyMs: number;
  usage: TokenUsage | null;
  estimatedCostUsd: number | null;
  imageMeta?: { originalName: string; mimeType: string; sizeBytes: number };
  framesAnalyzed?: number;
}

export type HistoryItemType = 'chat' | 'arena' | 'summarise' | 'image' | 'video' | 'audio';

export interface HistoryItem {
  id: string;
  type: HistoryItemType;
  title: string;
  prompt: string;
  responsePreview: string;
  timestamp: string;
  meta?: {
    provider?: string;
    model?: string;
    latencyMs?: number;
    estimatedCostUsd?: number | null;
    wordCount?: number;
    targetWordLimit?: number;
  };
  payload: unknown;
}

export interface ImageGenResponse {
  providerId: string;
  providerName: string;
  model: string;
  aspectRatio: string;
  mimeType: string;
  base64Data: string;
  dataUrl: string;
  latencyMs: number;
  usage: TokenUsage | null;
}

export interface VideoGenSubmitResponse {
  providerId: string;
  providerName: string;
  taskId: string;
  status: string;
  mode: 'text_to_video' | 'image_to_video';
  model: string;
  duration: number;
  ratio: string;
  latencyMs: number;
  submittedAt: string;
}

export interface VideoGenTaskStatus {
  providerId: string;
  providerName: string;
  taskId: string;
  status: 'PENDING' | 'THROTTLED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | string;
  progress: number | null;
  outputUrls: string[];
  failure: string | null;
  failureCode: string | null;
  createdAt: string | null;
}

export interface ElevenLabsVoice {
  id: string;
  name: string;
  category: string;
  previewUrl: string | null;
}

export interface AudioTranscribeResponse {
  providerId: string;
  providerName: string;
  model: string;
  text: string;
  languageCode: string | null;
  languageProbability: number | null;
  latencyMs: number;
}

export interface UserPreferences {
  defaultProviderId: string;
  defaultModel: string;
  smartRoutePreference: RoutingPreference;
  enableStreaming: boolean;
  defaultWordLimit: number;
}
