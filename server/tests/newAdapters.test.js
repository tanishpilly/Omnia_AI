import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createAdapterRegistry } from '../src/adapters/registry.js';
import { HuggingFaceAdapter } from '../src/adapters/huggingface.js';
import { ElevenLabsAdapter } from '../src/adapters/elevenlabs.js';
import { RunwayAdapter } from '../src/adapters/runway.js';
import { createApp } from '../src/app.js';
import { TelemetryStore } from '../src/services/telemetry.js';

describe('Phase 2 completed adapters (Hugging Face, ElevenLabs, Runway)', () => {
  it('replaces all three stub adapters with real provider adapter classes', () => {
    const registry = createAdapterRegistry();
    assert.ok(registry.get('huggingface') instanceof HuggingFaceAdapter);
    assert.ok(registry.get('elevenlabs') instanceof ElevenLabsAdapter);
    assert.ok(registry.get('runway') instanceof RunwayAdapter);
    assert.equal(
      registry.list().filter((a) => a.definition.adapterType === 'stub').length,
      0
    );
  });

  it('Runway adapter maps 402/insufficient credits to INSUFFICIENT_CREDITS error', () => {
    const registry = createAdapterRegistry();
    const runway = registry.get('runway');
    const err = runway.mapRunwayError({ status: 402 }, { error: 'Insufficient credits' }, 'gen4.5');
    assert.equal(err.code, 'INSUFFICIENT_CREDITS');
    assert.equal(err.status, 402);
  });

  it('unconfigured Runway and ElevenLabs routes return clear 503 responses and validate inputs', async () => {
    const realRegistry = createAdapterRegistry();
    const mockRegistry = {
      get: (id) => (id === 'gemini' ? null : realRegistry.get(id)),
      list: () => realRegistry.list(),
      getConfiguredTextAdapters: () => [],
      getConfiguredVisionAdapter: () => null,
      getConfiguredVideoAdapter: () => null,
      getConfiguredVideoGenAdapter: () => null,
      getConfiguredAudioAdapter: () => null,
    };

    const app = createApp({ registry: mockRegistry, telemetry: new TelemetryStore() });
    let server;
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
      const genRes = await fetch(`${baseUrl}/api/video/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'text_to_video', prompt: 'Ocean sunset' }),
      });
      assert.equal(genRes.status, 503);
      assert.equal((await genRes.json()).error.code, 'RUNWAY_NOT_CONFIGURED');

      const taskRes = await fetch(`${baseUrl}/api/video/tasks/task-123`);
      assert.equal(taskRes.status, 503);

      const ttsRes = await fetch(`${baseUrl}/api/audio/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Hello' }),
      });
      assert.equal(ttsRes.status, 503);
      assert.equal((await ttsRes.json()).error.code, 'ELEVENLABS_NOT_CONFIGURED');

      const voicesRes = await fetch(`${baseUrl}/api/audio/voices`);
      assert.equal(voicesRes.status, 503);

      const uncfgImg = await fetch(`${baseUrl}/api/vision/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'A glowing cyan orb' }),
      });
      assert.equal(uncfgImg.status, 503);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('configured Runway & ElevenLabs routes validate durations, ratios, and audio MIME types', async () => {
    const mockRunway = {
      id: 'runway',
      name: 'Runway',
      isConfigured: () => true,
      definition: { id: 'runway', modalities: { videoGen: true }, defaultModel: 'gen4.5', models: [] },
      generateVideo: async ({ mode, model, duration, ratio }) => ({
        providerId: 'runway',
        providerName: 'Runway',
        taskId: 'task-abc',
        status: 'PENDING',
        mode,
        model: model || 'gen4.5',
        duration,
        ratio,
        latencyMs: 40,
        submittedAt: new Date().toISOString(),
      }),
      getVideoTask: async (id) => ({
        providerId: 'runway',
        providerName: 'Runway',
        taskId: id,
        status: 'SUCCEEDED',
        progress: 1,
        outputUrls: ['https://example.com/video.mp4'],
        failure: null,
        failureCode: null,
        createdAt: null,
      }),
      cancelVideoTask: async (id) => ({ providerId: 'runway', taskId: id, canceled: true }),
    };

    const mockEleven = {
      id: 'elevenlabs',
      name: 'ElevenLabs',
      isConfigured: () => true,
      definition: { id: 'elevenlabs', modalities: { audioIn: true, audioOut: true }, defaultModel: 'eleven_multilingual_v2', models: [] },
      listVoices: async () => ({ providerId: 'elevenlabs', providerName: 'ElevenLabs', voices: [{ id: 'v1', name: 'Test' }] }),
      synthesizeSpeech: async () => ({
        providerId: 'elevenlabs',
        providerName: 'ElevenLabs',
        model: 'eleven_multilingual_v2',
        mimeType: 'audio/mpeg',
        audioBuffer: Buffer.from('ID3'),
        latencyMs: 35,
      }),
      transcribeAudio: async () => ({
        providerId: 'elevenlabs',
        providerName: 'ElevenLabs',
        model: 'scribe_v2',
        text: 'Transcribed hello world',
        languageCode: 'en',
        languageProbability: 0.99,
        latencyMs: 50,
      }),
    };

    const realRegistry = createAdapterRegistry();
    const mockRegistry = {
      get: (id) =>
        id === 'runway'
          ? mockRunway
          : id === 'elevenlabs'
            ? mockEleven
            : id === 'gemini'
              ? { isConfigured: () => true, generateImage: async () => ({ ok: true }) }
              : realRegistry.get(id),
      list: () => realRegistry.list(),
      getConfiguredTextAdapters: () => [],
      getConfiguredVisionAdapter: () => null,
      getConfiguredVideoAdapter: () => null,
      getConfiguredVideoGenAdapter: () => mockRunway,
      getConfiguredAudioAdapter: () => mockEleven,
    };

    const app = createApp({ registry: mockRegistry, telemetry: new TelemetryStore() });
    let server;
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      // Bad duration rejected
      const badDur = await fetch(`${baseUrl}/api/video/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Test', duration: 99 }),
      });
      assert.equal(badDur.status, 400);

      // Missing image for image_to_video rejected
      const badImg = await fetch(`${baseUrl}/api/video/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'image_to_video', prompt: 'Animate' }),
      });
      assert.equal(badImg.status, 400);

      // Valid text-to-video accepted (202)
      const okGen = await fetch(`${baseUrl}/api/video/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'text_to_video', prompt: 'A futuristic city', duration: 5, ratio: '1280:720' }),
      });
      assert.equal(okGen.status, 202);
      assert.equal((await okGen.json()).taskId, 'task-abc');

      // Task poll
      const okPoll = await fetch(`${baseUrl}/api/video/tasks/task-abc`);
      assert.equal(okPoll.status, 200);
      assert.equal((await okPoll.json()).status, 'SUCCEEDED');

      // Task cancel
      const okCancel = await fetch(`${baseUrl}/api/video/tasks/task-abc`, { method: 'DELETE' });
      assert.equal(okCancel.status, 200);
      assert.equal((await okCancel.json()).canceled, true);

      // ElevenLabs TTS
      const okTts = await fetch(`${baseUrl}/api/audio/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Hello world' }),
      });
      assert.equal(okTts.status, 200);
      assert.equal(okTts.headers.get('content-type'), 'audio/mpeg');

      // ElevenLabs STT rejects non-audio MIME
      const badSttForm = new FormData();
      badSttForm.append('audio', new Blob(['text'], { type: 'text/plain' }), 'notes.txt');
      const badStt = await fetch(`${baseUrl}/api/audio/stt`, { method: 'POST', body: badSttForm });
      assert.equal(badStt.status, 400);

      // ElevenLabs STT accepts audio/webm
      const okSttForm = new FormData();
      okSttForm.append('audio', new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }), 'clip.webm');
      const okStt = await fetch(`${baseUrl}/api/audio/stt`, { method: 'POST', body: okSttForm });
      assert.equal(okStt.status, 200);
      assert.equal((await okStt.json()).text, 'Transcribed hello world');

      // Image generation validates missing Gemini key & bad model/ratio
      const badModelImg = await fetch(`${baseUrl}/api/vision/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'A glowing cyan orb', model: 'not-a-model' }),
      });
      assert.equal(badModelImg.status, 400);

      const badRatioImg = await fetch(`${baseUrl}/api/vision/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'A glowing cyan orb', aspectRatio: '99:1' }),
      });
      assert.equal(badRatioImg.status, 400);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
