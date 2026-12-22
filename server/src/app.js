import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv } from './config/env.js';
import { defaultRegistry } from './adapters/registry.js';
import { defaultTelemetry } from './services/telemetry.js';
import { requestLogger } from './middleware/logger.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { executeChat } from './services/chatService.js';
import { executeComparison } from './services/compareService.js';
import { executeSummarise } from './services/summariseService.js';
import { selectSmartRoute } from './services/smartRoute.js';
import { analyzeUploadedImage, analyzeVideoFrameSet } from './services/visionService.js';
import {
  requireNonEmptyString,
  validateMaxTokens,
  validateMessages,
  validateRoutingPreference,
  validateTemperature,
  validateWordLimit,
} from './utils/validation.js';

export function createApp({ registry = defaultRegistry, telemetry = defaultTelemetry } = {}) {
  const env = getEnv();
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: env.clientOrigin.split(',').map((s) => s.trim()),
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(express.json({ limit: '16mb' }));
  app.use(requestLogger);
  app.use(
    createRateLimiter({
      windowMs: env.rateLimitWindowMs,
      maxRequests: env.rateLimitMaxRequests,
    })
  );

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: env.maxUploadMb * 1024 * 1024,
      files: 1,
    },
  });

  // Health & readiness
  app.get('/api/health', (req, res) => {
    const configuredProviders = registry
      .list()
      .filter((a) => a.isConfigured())
      .map((a) => a.id);
    res.json({
      status: 'ok',
      service: 'omnia-ai-server',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      configuredCount: configuredProviders.length,
      configuredProviders,
      capabilities: {
        textChat: registry.getConfiguredTextAdapters().length > 0,
        modelArena: registry.getConfiguredTextAdapters().length > 0,
        summarise: registry.getConfiguredTextAdapters().length > 0,
        visionImage: Boolean(registry.getConfiguredVisionAdapter()),
        imageGeneration: Boolean(registry.getConfiguredVisionAdapter()),
        visionVideoFrames: Boolean(registry.getConfiguredVideoAdapter()),
        videoGeneration: Boolean(registry.getConfiguredVideoGenAdapter()),
        sttGroq: Boolean(registry.get('groq')?.isConfigured()),
        elevenlabsAudio: Boolean(registry.getConfiguredAudioAdapter()),
        browserAudio: true,
      },
      limits: {
        maxUploadMb: env.maxUploadMb,
        requestTimeoutMs: env.requestTimeoutMs,
      },
    });
  });

  // Provider Hub & model lists
  app.get('/api/providers', async (req, res, next) => {
    try {
      const fetchLive = req.query.live === 'true';
      const providers = await Promise.all(
        registry.list().map(async (adapter) => {
          const def = adapter.definition;
          const configured = adapter.isConfigured();
          let models = def.models;
          let modelsSource = 'catalog';

          if (configured && fetchLive && def.liveModelDiscovery) {
            const fetched = await adapter.listModels();
            models = fetched.models;
            modelsSource = fetched.source;
          }

          return {
            id: def.id,
            name: def.name,
            envKey: def.envKey,
            docsUrl: def.docsUrl,
            description: def.description,
            notes: def.notes || null,
            configured,
            status: configured ? 'configured' : 'not_configured',
            adapterType: def.adapterType,
            liveModelDiscovery: def.liveModelDiscovery,
            modalities: def.modalities,
            defaultModel: def.defaultModel,
            arenaModels: def.arenaModels || null,
            modelsSource,
            models: models.map((m) => ({
              ...m,
              observed: telemetry.getModelStats(def.id, m.id),
            })),
          };
        })
      );

      res.json({
        providers,
        summary: {
          total: providers.length,
          configured: providers.filter((p) => p.configured).length,
          textReady: providers.filter((p) => p.configured && p.modalities.text).length,
          visionReady: providers.filter((p) => p.configured && p.modalities.vision).length,
          videoReady: providers.filter((p) => p.configured && p.modalities.video).length,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/models', async (req, res, next) => {
    try {
      const providerId = req.query.provider ? String(req.query.provider) : null;
      const targets = providerId ? [registry.get(providerId)].filter(Boolean) : registry.list();
      if (providerId && targets.length === 0) {
        return res.status(404).json({
          error: { code: 'UNKNOWN_PROVIDER', message: `Unknown provider "${providerId}".` },
        });
      }

      const lists = await Promise.all(
        targets.map(async (adapter) => {
          const fetched = await adapter.listModels();
          return {
            providerId: adapter.id,
            providerName: adapter.name,
            configured: adapter.isConfigured(),
            source: fetched.source,
            models: fetched.models,
          };
        })
      );
      return res.json({ providers: lists });
    } catch (err) {
      return next(err);
    }
  });

  // Telemetry snapshot (real observed runtime metrics only)
  app.get('/api/telemetry', (req, res) => {
    res.json({
      metrics: telemetry.getSnapshot(),
      timestamp: new Date().toISOString(),
    });
  });

  // SmartRoute recommendation
  app.post('/api/smart-route/recommend', (req, res, next) => {
    try {
      const preference = validateRoutingPreference(req.body?.preference);
      const decision = selectSmartRoute({ preference, registry, telemetry });
      res.json(decision);
    } catch (err) {
      next(err);
    }
  });

  // AI Chat (standard JSON response with automatic fallback)
  app.post('/api/chat', async (req, res, next) => {
    try {
      const rawMessages = req.body?.messages;
      const prompt = req.body?.prompt;
      const messages = rawMessages
        ? validateMessages(rawMessages)
        : [{ role: 'user', content: requireNonEmptyString(prompt, 'prompt') }];

      const providerId = req.body?.providerId ? String(req.body.providerId).trim() : null;
      const model = req.body?.model ? String(req.body.model).trim() : null;
      const temperature = validateTemperature(req.body?.temperature, 0.7);
      const maxTokens = validateMaxTokens(req.body?.maxTokens, 1024);
      const smartRoutePreference = req.body?.smartRoutePreference
        ? validateRoutingPreference(req.body.smartRoutePreference)
        : null;
      const allowFallback = req.body?.allowFallback !== false;

      const result = await executeChat({
        providerId,
        model,
        messages,
        temperature,
        maxTokens,
        smartRoutePreference,
        allowFallback,
        registry,
        telemetry,
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // AI Chat Streaming (Server-Sent Events)
  app.post('/api/chat/stream', async (req, res, next) => {
    try {
      const rawMessages = req.body?.messages;
      const prompt = req.body?.prompt;
      const messages = rawMessages
        ? validateMessages(rawMessages)
        : [{ role: 'user', content: requireNonEmptyString(prompt, 'prompt') }];

      const providerId = req.body?.providerId ? String(req.body.providerId).trim() : null;
      const model = req.body?.model ? String(req.body.model).trim() : null;
      const temperature = validateTemperature(req.body?.temperature, 0.7);
      const maxTokens = validateMaxTokens(req.body?.maxTokens, 1024);
      const smartRoutePreference = req.body?.smartRoutePreference
        ? validateRoutingPreference(req.body.smartRoutePreference)
        : null;

      let targetProviderId = providerId;
      let targetModel = model;
      let routingDecision = null;

      if (smartRoutePreference || !targetProviderId) {
        routingDecision = selectSmartRoute({
          preference: smartRoutePreference || 'balanced',
          registry,
          telemetry,
        });
        if (!routingDecision.available) {
          return res.status(503).json({
            error: {
              code: 'NO_PROVIDERS_CONFIGURED',
              message: 'No text-generation provider is configured. Add GROQ_API_KEY to server .env.',
            },
          });
        }
        targetProviderId = routingDecision.selected.providerId;
        targetModel = routingDecision.selected.model;
      }

      const adapter = registry.get(targetProviderId);
      if (!adapter || !adapter.isConfigured()) {
        return res.status(503).json({
          error: {
            code: 'NOT_CONFIGURED',
            message: `${adapter?.name || targetProviderId} is not configured on the server.`,
          },
        });
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const sendEvent = (event, data) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      if (routingDecision) {
        sendEvent('routing', routingDecision);
      }

      if (typeof adapter.chatStream === 'function') {
        try {
          const result = await adapter.chatStream({
            model: targetModel || adapter.definition.defaultModel,
            messages,
            temperature,
            maxTokens,
            onToken: (token) => sendEvent('token', { token }),
          });
          telemetry.recordSuccess(result);
          sendEvent('done', { ...result, fallbackUsed: false, fallbackReason: null, routingDecision });
          return res.end();
        } catch (streamErr) {
          telemetry.recordError({ providerId: targetProviderId, model: targetModel });
          // Attempt non-streaming fallback
          const fallback = await executeChat({
            providerId: targetProviderId,
            model: targetModel,
            messages,
            temperature,
            maxTokens,
            allowFallback: true,
            registry,
            telemetry,
          });
          sendEvent('token', { token: fallback.content });
          sendEvent('done', {
            ...fallback,
            fallbackReason: fallback.fallbackReason || streamErr.message,
          });
          return res.end();
        }
      }

      // Non-streaming adapters still emit cleanly through SSE
      const result = await executeChat({
        providerId: targetProviderId,
        model: targetModel,
        messages,
        temperature,
        maxTokens,
        allowFallback: true,
        registry,
        telemetry,
      });
      sendEvent('token', { token: result.content });
      sendEvent('done', result);
      return res.end();
    } catch (err) {
      if (res.headersSent) {
        res.write(`event: error\ndata: ${JSON.stringify({ code: err.code || 'STREAM_ERROR', message: err.message })}\n\n`);
        return res.end();
      }
      return next(err);
    }
  });

  // Model Arena + Model Jury
  app.post('/api/compare', async (req, res, next) => {
    try {
      const prompt = requireNonEmptyString(req.body?.prompt, 'prompt', 16000);
      const providerId = req.body?.providerId ? String(req.body.providerId).trim() : 'groq';
      const models = Array.isArray(req.body?.models)
        ? req.body.models.filter((m) => typeof m === 'string' && m.trim()).map((m) => m.trim())
        : null;
      const temperature = validateTemperature(req.body?.temperature, 0.6);
      const maxTokens = validateMaxTokens(req.body?.maxTokens, 1024);
      const runJury = req.body?.runJury !== false;

      const result = await executeComparison({
        prompt,
        providerId,
        models,
        temperature,
        maxTokens,
        runJury,
        registry,
        telemetry,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Summarisation (25 - 500 words, default 100, ±10% target)
  app.post('/api/summarise', async (req, res, next) => {
    try {
      const text = requireNonEmptyString(req.body?.text, 'text', 60000);
      const wordLimit = validateWordLimit(req.body?.wordLimit, 100);
      const providerId = req.body?.providerId ? String(req.body.providerId).trim() : null;
      const model = req.body?.model ? String(req.body.model).trim() : null;

      const result = await executeSummarise({
        text,
        wordLimit,
        providerId,
        model,
        registry,
        telemetry,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Multimodal: Image Q&A (Gemini Vision)
  app.post('/api/vision/image', upload.single('image'), async (req, res, next) => {
    try {
      const prompt = requireNonEmptyString(
        req.body?.prompt || 'Describe this image in detail and highlight key elements.',
        'prompt',
        4000
      );
      const model = req.body?.model ? String(req.body.model).trim() : null;
      const result = await analyzeUploadedImage({
        file: req.file,
        prompt,
        model,
        registry,
        telemetry,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Multimodal: Image Generation (Gemini native image generation)
  app.post('/api/vision/generate', async (req, res, next) => {
    try {
      const adapter = registry.get('gemini');
      if (!adapter || !adapter.isConfigured()) {
        return res.status(503).json({
          error: {
            code: 'GEMINI_NOT_CONFIGURED',
            providerId: 'gemini',
            message: 'Image generation requires Google Gemini. Set GEMINI_API_KEY in server .env / Vercel env vars.',
          },
        });
      }

      const prompt = requireNonEmptyString(req.body?.prompt, 'prompt', 2000);
      const allowedModels = new Set([
        'gemini-3.1-flash-lite-image',
        'gemini-3.1-flash-image',
        'gemini-2.5-flash-image',
        'gemini-nano-banana-3',
      ]);
      const model = req.body?.model ? String(req.body.model).trim() : 'gemini-3.1-flash-lite-image';
      if (!allowedModels.has(model)) {
        return res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: `Unsupported image generation model "${model}".` },
        });
      }

      const allowedRatios = new Set(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']);
      const aspectRatio = req.body?.aspectRatio ? String(req.body.aspectRatio).trim() : '1:1';
      if (!allowedRatios.has(aspectRatio)) {
        return res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: `Unsupported aspect ratio "${aspectRatio}".` },
        });
      }

      const result = await adapter.generateImage({ model, prompt, aspectRatio });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  // Multimodal: Video Frame Analysis (Gemini Vision)
  app.post('/api/vision/video', async (req, res, next) => {
    try {
      const prompt = requireNonEmptyString(
        req.body?.prompt || 'Summarize what happens across these representative video frames.',
        'prompt',
        4000
      );
      const model = req.body?.model ? String(req.body.model).trim() : null;
      const frames = req.body?.frames;
      const result = await analyzeVideoFrameSet({
        frames,
        prompt,
        model,
        registry,
        telemetry,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Video Generation (Runway API — real async tasks, never simulated)
  app.post('/api/video/generate', async (req, res, next) => {
    try {
      const adapter = registry.getConfiguredVideoGenAdapter();
      if (!adapter) {
        return res.status(503).json({
          error: {
            code: 'RUNWAY_NOT_CONFIGURED',
            providerId: 'runway',
            message:
              'Video generation requires Runway. Add RUNWAY_API_KEY (and ensure paid Runway API credits) in your server .env file, then restart the backend.',
          },
        });
      }

      const prompt = requireNonEmptyString(req.body?.prompt, 'prompt', 1000);
      const mode = req.body?.mode === 'image_to_video' ? 'image_to_video' : 'text_to_video';
      const model = req.body?.model ? String(req.body.model).trim() : null;
      const duration = Number(req.body?.duration ?? 5);
      if (![4, 5, 6, 8, 10].includes(duration)) {
        return res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'duration must be one of 4, 5, 6, 8, or 10 seconds.' },
        });
      }
      const allowedRatios = new Set(['1280:720', '720:1280', '960:960', '1104:832', '832:1104']);
      const ratio = req.body?.ratio ? String(req.body.ratio).trim() : '1280:720';
      if (!allowedRatios.has(ratio)) {
        return res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: `Unsupported aspect ratio "${ratio}".` },
        });
      }

      const promptImage =
        typeof req.body?.promptImage === 'string' && req.body.promptImage.trim()
          ? req.body.promptImage.trim()
          : null;

      if (mode === 'image_to_video' && !promptImage) {
        return res.status(400).json({
          error: { code: 'MISSING_IMAGE', message: 'Image-to-video requires a reference image upload or HTTPS URL.' },
        });
      }

      if (promptImage && !/^https:\/\/|^data:image\/(jpeg|png|webp);base64,/i.test(promptImage)) {
        return res.status(400).json({
          error: {
            code: 'INVALID_IMAGE',
            message: 'promptImage must be an HTTPS image URL or base64 JPEG/PNG/WebP data URI.',
          },
        });
      }

      const result = await adapter.generateVideo({
        mode,
        prompt,
        model,
        duration,
        ratio,
        promptImage,
      });
      return res.status(202).json(result);
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/video/tasks/:id', async (req, res, next) => {
    try {
      const adapter = registry.getConfiguredVideoGenAdapter();
      if (!adapter) {
        return res.status(503).json({
          error: { code: 'RUNWAY_NOT_CONFIGURED', providerId: 'runway', message: 'Runway is not configured on the server.' },
        });
      }
      const taskId = requireNonEmptyString(req.params.id, 'taskId', 200);
      const task = await adapter.getVideoTask(taskId);
      return res.json(task);
    } catch (err) {
      return next(err);
    }
  });

  app.delete('/api/video/tasks/:id', async (req, res, next) => {
    try {
      const adapter = registry.getConfiguredVideoGenAdapter();
      if (!adapter) {
        return res.status(503).json({
          error: { code: 'RUNWAY_NOT_CONFIGURED', providerId: 'runway', message: 'Runway is not configured on the server.' },
        });
      }
      const taskId = requireNonEmptyString(req.params.id, 'taskId', 200);
      const result = await adapter.cancelVideoTask(taskId);
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  // Audio Studio: ElevenLabs Neural TTS, Voices & Scribe STT
  app.get('/api/audio/voices', async (req, res, next) => {
    try {
      const adapter = registry.getConfiguredAudioAdapter();
      if (!adapter) {
        return res.status(503).json({
          error: {
            code: 'ELEVENLABS_NOT_CONFIGURED',
            providerId: 'elevenlabs',
            message: 'ElevenLabs is not configured. Set ELEVENLABS_API_KEY in server .env to enable neural voices.',
          },
        });
      }
      const data = await adapter.listVoices();
      return res.json(data);
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/audio/tts', async (req, res, next) => {
    try {
      const adapter = registry.getConfiguredAudioAdapter();
      if (!adapter) {
        return res.status(503).json({
          error: {
            code: 'ELEVENLABS_NOT_CONFIGURED',
            providerId: 'elevenlabs',
            message:
              'ElevenLabs TTS requires ELEVENLABS_API_KEY in server .env. Browser SpeechSynthesis remains available with no key.',
          },
        });
      }
      const text = requireNonEmptyString(req.body?.text, 'text', 5000);
      const voiceId = req.body?.voiceId ? String(req.body.voiceId).trim() : null;
      const modelId = req.body?.modelId ? String(req.body.modelId).trim() : null;
      const result = await adapter.synthesizeSpeech({ text, voiceId, modelId });

      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('X-Provider', result.providerId);
      res.setHeader('X-Model', result.model);
      res.setHeader('X-Latency-Ms', String(result.latencyMs));
      return res.send(result.audioBuffer);
    } catch (err) {
      return next(err);
    }
  });

  const audioUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: Math.max(env.maxUploadMb, 15) * 1024 * 1024,
      files: 1,
    },
  });

  app.post('/api/audio/stt', audioUpload.single('audio'), async (req, res, next) => {
    try {
      const requestedProvider = req.body?.provider ? String(req.body.provider).trim().toLowerCase() : 'auto';
      const groqAdapter = registry.get('groq');
      const elevenAdapter = registry.getConfiguredAudioAdapter();

      let adapter = null;
      if (requestedProvider === 'elevenlabs') {
        adapter = elevenAdapter;
        if (!adapter) {
          return res.status(503).json({
            error: {
              code: 'ELEVENLABS_NOT_CONFIGURED',
              providerId: 'elevenlabs',
              message:
                'ElevenLabs Scribe STT requires ELEVENLABS_API_KEY in server env vars. Switch to Groq Whisper STT (already configured) or add your ElevenLabs key.',
            },
          });
        }
      } else if (requestedProvider === 'groq') {
        adapter = groqAdapter?.isConfigured() ? groqAdapter : null;
        if (!adapter) {
          return res.status(503).json({
            error: {
              code: 'GROQ_NOT_CONFIGURED',
              providerId: 'groq',
              message: 'Groq Whisper STT requires GROQ_API_KEY in server env vars.',
            },
          });
        }
      } else {
        // auto: prefer ElevenLabs if configured, otherwise Groq Whisper
        adapter = elevenAdapter || (groqAdapter?.isConfigured() ? groqAdapter : null);
        if (!adapter) {
          return res.status(503).json({
            error: {
              code: 'STT_NOT_CONFIGURED',
              message:
                'No cloud speech-to-text provider is configured. Set GROQ_API_KEY (Whisper) or ELEVENLABS_API_KEY (Scribe) in server env vars.',
            },
          });
        }
      }

      if (!req.file) {
        return res.status(400).json({
          error: { code: 'MISSING_FILE', message: 'An audio file is required.' },
        });
      }
      if (!req.file.mimetype.startsWith('audio/') && req.file.mimetype !== 'video/webm') {
        return res.status(400).json({
          error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: `Unsupported audio MIME type "${req.file.mimetype}".` },
        });
      }
      const modelId = req.body?.modelId ? String(req.body.modelId).trim() : null;
      const result = await adapter.transcribeAudio({
        buffer: req.file.buffer,
        filename: req.file.originalname || 'recording.webm',
        mimeType: req.file.mimetype,
        modelId,
        diarize: req.body?.diarize === 'true',
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  // Serve built React frontend when running as a standalone Node server (Render/local prod).
  // On Vercel, static assets & SPA fallback are served directly by Vercel CDN via vercel.json.
  if (process.env.VERCEL !== '1') {
    const appDir = path.dirname(fileURLToPath(import.meta.url));
    const clientDistDir = path.resolve(appDir, '../../client/dist');
    if (fs.existsSync(clientDistDir)) {
      app.use(express.static(clientDistDir));
      app.get(/^\/(?!api(\/|$)).*/, (req, res) => {
        res.sendFile(path.join(clientDistDir, 'index.html'));
      });
    }
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
