import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Film,
  Image as ImageIcon,
  ShieldAlert,
  Sparkles,
  StopCircle,
  UploadCloud,
  Video,
} from 'lucide-react';
import type { HistoryItem, ProviderInfo, VideoGenTaskStatus, VisionResponse } from '../types/omnia';
import { omniaApi } from '../lib/api';
import { extractRepresentativeFrames, type ExtractedVideoFrame } from '../lib/videoFrames';
import { formatBytes, formatCostUsd, formatLatency } from '../lib/format';
import { GlassCard } from '../components/ui/GlassCard';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { CopyButton, EmptyState, ErrorBanner } from '../components/ui/Feedback';
import { MarkdownBlock } from '../components/ui/MarkdownBlock';

interface VideoStudioProps {
  providers: ProviderInfo[];
  onSaveHistory: (item: Omit<HistoryItem, 'id' | 'timestamp'>) => void;
}

type StudioTab = 'analyze' | 'generate';

const TEXT_TO_VIDEO_MODELS = [
  { id: 'gen4.5', label: 'Gen-4.5 (Flagship)' },
  { id: 'veo3.1_fast', label: 'Veo 3.1 Fast' },
  { id: 'veo3.1', label: 'Veo 3.1' },
];

const IMAGE_TO_VIDEO_MODELS = [
  { id: 'gen4_turbo', label: 'Gen-4 Turbo (Fast)' },
  { id: 'gen4.5', label: 'Gen-4.5 (Flagship)' },
  { id: 'gen3a_turbo', label: 'Gen-3 Alpha Turbo' },
  { id: 'veo3.1_fast', label: 'Veo 3.1 Fast' },
];

const RATIOS = [
  { id: '1280:720', label: '16:9 Landscape (1280×720)' },
  { id: '720:1280', label: '9:16 Portrait (720×1280)' },
  { id: '960:960', label: '1:1 Square (960×960)' },
  { id: '1104:832', label: '4:3 Classic (1104×832)' },
];

const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg']);

export function VideoStudio({ providers, onSaveHistory }: VideoStudioProps) {
  const gemini = providers.find((p) => p.id === 'gemini');
  const runway = providers.find((p) => p.id === 'runway');
  const [tab, setTab] = useState<StudioTab>('analyze');

  // --- Video Analysis (Gemini) state ---
  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number | null>(null);
  const [frames, setFrames] = useState<ExtractedVideoFrame[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [prompt, setPrompt] = useState('Summarize the sequence of events and visual details visible across these frames.');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisionResponse | null>(null);

  // --- Video Generation (Runway) state ---
  const [genMode, setGenMode] = useState<'text_to_video' | 'image_to_video'>('text_to_video');
  const [genPrompt, setGenPrompt] = useState('');
  const [genModel, setGenModel] = useState('gen4.5');
  const [genDuration, setGenDuration] = useState(5);
  const [genRatio, setGenRatio] = useState('1280:720');
  const [refImageName, setRefImageName] = useState<string | null>(null);
  const [refImageDataUrl, setRefImageDataUrl] = useState<string | null>(null);
  const [genLoading, setGenLoading] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [taskStatus, setTaskStatus] = useState<VideoGenTaskStatus | null>(null);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    setGenModel(genMode === 'image_to_video' ? 'gen4_turbo' : 'gen4.5');
  }, [genMode]);

  useEffect(() => {
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const stopPolling = () => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const handleVideoFile = async (selected: File | null) => {
    setError(null);
    setResult(null);
    setFrames([]);
    setDurationSec(null);
    if (videoUrl) URL.revokeObjectURL(videoUrl);

    if (!selected) {
      setFile(null);
      setVideoUrl(null);
      return;
    }

    if (!selected.type.startsWith('video/') || (!ALLOWED_VIDEO_TYPES.has(selected.type) && !selected.name.match(/\.(mp4|webm|mov|ogv)$/i))) {
      setError(`Unsupported video MIME type "${selected.type || 'unknown'}". Upload MP4, WebM, MOV, or OGV.`);
      return;
    }

    if (selected.size > 50 * 1024 * 1024) {
      setError('Video exceeds the 50 MB local frame-extraction safety limit. Try a shorter clip.');
      return;
    }

    setFile(selected);
    setVideoUrl(URL.createObjectURL(selected));
    setExtracting(true);
    try {
      const extracted = await extractRepresentativeFrames(selected, 6, 768);
      setDurationSec(extracted.durationSec);
      setFrames(extracted.frames);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to extract frames from this video file.');
    } finally {
      setExtracting(false);
    }
  };

  const handleAnalyze = async () => {
    if (frames.length === 0 || !prompt.trim() || loading) return;
    setError(null);
    setLoading(true);
    try {
      const data = await omniaApi.analyzeVideoFrames({
        prompt: prompt.trim(),
        frames: frames.map((f) => ({
          mimeType: f.mimeType,
          dataUrl: f.dataUrl,
          timestampSec: f.timestampSec,
        })),
      });
      setResult(data);
      onSaveHistory({
        type: 'video',
        title: `Video Analysis: ${file?.name || 'Clip'}`,
        prompt: prompt.trim(),
        responsePreview: data.content.slice(0, 140),
        meta: {
          provider: data.providerName,
          model: data.model,
          latencyMs: data.latencyMs,
          estimatedCostUsd: data.estimatedCostUsd,
        },
        payload: data,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Video frame analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRefImage = (selected: File | null) => {
    setGenError(null);
    if (!selected) {
      setRefImageName(null);
      setRefImageDataUrl(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) {
      setGenError('Reference image must be JPEG, PNG, or WebP.');
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      setGenError('Reference image exceeds 5 MB limit for inline data URI upload.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setRefImageName(selected.name);
      setRefImageDataUrl(typeof reader.result === 'string' ? reader.result : null);
    };
    reader.readAsDataURL(selected);
  };

  const handleGenerate = async () => {
    if (!genPrompt.trim() || genLoading) return;
    setGenError(null);
    setTaskStatus(null);
    stopPolling();
    setGenLoading(true);
    try {
      const submitted = await omniaApi.generateVideo({
        mode: genMode,
        prompt: genPrompt.trim(),
        model: genModel,
        duration: genDuration,
        ratio: genRatio,
        promptImage: genMode === 'image_to_video' ? refImageDataUrl : null,
      });
      setActiveTaskId(submitted.taskId);
      setTaskStatus({
        providerId: submitted.providerId,
        providerName: submitted.providerName,
        taskId: submitted.taskId,
        status: submitted.status,
        progress: 0,
        outputUrls: [],
        failure: null,
        failureCode: null,
        createdAt: submitted.submittedAt,
      });

      pollRef.current = window.setInterval(async () => {
        try {
          const status = await omniaApi.getVideoTask(submitted.taskId);
          setTaskStatus(status);
          if (status.status === 'SUCCEEDED' || status.status === 'FAILED' || status.status === 'CANCELLED') {
            stopPolling();
            setGenLoading(false);
            if (status.status === 'SUCCEEDED' && status.outputUrls.length > 0) {
              onSaveHistory({
                type: 'video',
                title: `Generated Video (${submitted.model})`,
                prompt: genPrompt.trim(),
                responsePreview: `Runway ${submitted.mode} • ${submitted.duration}s • ${submitted.ratio}`,
                meta: {
                  provider: 'Runway',
                  model: submitted.model,
                },
                payload: status,
              });
            } else if (status.status === 'FAILED') {
              setGenError(status.failure || `Runway task failed (${status.failureCode || 'UNKNOWN'}).`);
            }
          }
        } catch (pollErr) {
          stopPolling();
          setGenLoading(false);
          setGenError(pollErr instanceof Error ? pollErr.message : 'Failed while polling Runway task.');
        }
      }, 4000);
    } catch (err) {
      setGenLoading(false);
      setGenError(err instanceof Error ? err.message : 'Video generation failed.');
    }
  };

  const handleCancel = async () => {
    if (!activeTaskId) return;
    stopPolling();
    try {
      await omniaApi.cancelVideoTask(activeTaskId);
      setTaskStatus((prev) => (prev ? { ...prev, status: 'CANCELLED' } : prev));
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Could not cancel Runway task.');
    } finally {
      setGenLoading(false);
    }
  };

  const genModels = genMode === 'image_to_video' ? IMAGE_TO_VIDEO_MODELS : TEXT_TO_VIDEO_MODELS;
  const outputVideoUrl = taskStatus?.outputUrls?.[0] || null;

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('analyze')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition ${
            tab === 'analyze'
              ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
              : 'border-white/10 bg-obsidian-900/60 text-slate-400 hover:text-white'
          }`}
        >
          <Film className="h-4 w-4" />
          Analyze Video (Gemini)
        </button>
        <button
          type="button"
          onClick={() => setTab('generate')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition ${
            tab === 'generate'
              ? 'border-violet-400/50 bg-violet-500/15 text-violet-200'
              : 'border-white/10 bg-obsidian-900/60 text-slate-400 hover:text-white'
          }`}
        >
          <Video className="h-4 w-4" />
          Generate Video (Runway)
        </button>
      </div>

      {tab === 'analyze' ? (
        <>
          {!gemini?.configured && (
            <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <div className="font-semibold">Gemini API Key Required for Frame Analysis</div>
                <p className="mt-0.5 text-xs text-amber-200/85">
                  Client-side preview and HTML5 canvas frame extraction work offline right now. Sending extracted frames for AI analysis requires <code className="rounded bg-black/30 px-1 text-white">GEMINI_API_KEY</code> in server <code className="rounded bg-black/30 px-1 text-white">.env</code>.
                </p>
              </div>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <GlassCard className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                  <Film className="h-5 w-5 text-cyan-400" />
                  Video Upload & Frame Extraction
                </h2>
                <Badge tone={gemini?.configured ? 'emerald' : 'amber'}>
                  {gemini?.configured ? 'Gemini Ready' : 'Not configured'}
                </Badge>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-obsidian-900/50 p-5 text-center transition hover:border-omnia-cyan/40">
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/ogg"
                  className="hidden"
                  onChange={(e) => void handleVideoFile(e.target.files?.[0] || null)}
                />
                <UploadCloud className="h-8 w-8 text-cyan-300" />
                <p className="mt-2 text-sm font-medium text-white">{file ? file.name : 'Click to upload a video'}</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  {file
                    ? `${formatBytes(file.size)}${durationSec ? ` • ${durationSec.toFixed(1)}s` : ''}`
                    : 'MP4 (H.264) or WebM recommended — extracts up to 6 representative frames via canvas'}
                </p>
              </label>

              {videoUrl && (
                <video src={videoUrl} controls className="max-h-56 w-full rounded-xl border border-white/10 bg-black" />
              )}

              {extracting && (
                <p className="text-xs text-cyan-300">Extracting representative frames with HTML5 canvas...</p>
              )}

              {frames.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-300">Extracted Frames ({frames.length})</div>
                  <div className="grid grid-cols-3 gap-2">
                    {frames.map((frame, i) => (
                      <div key={i} className="overflow-hidden rounded-lg border border-white/10 bg-obsidian-950">
                        <img src={frame.dataUrl} alt={`Frame ${i + 1}`} className="h-20 w-full object-cover" />
                        <div className="px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                          {frame.timestampSec.toFixed(1)}s
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="omnia-input resize-none"
              />

              <Button
                onClick={() => void handleAnalyze()}
                loading={loading}
                disabled={frames.length === 0 || !prompt.trim()}
                icon={<Sparkles className="h-4 w-4" />}
                className="w-full"
              >
                Analyze {frames.length > 0 ? `${frames.length} Extracted Frames` : 'Frames'} with Gemini
              </Button>
            </GlassCard>

            <GlassCard className="flex flex-col space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-white">Frame-Based Analysis Result</h3>
                {result && <CopyButton text={result.content} />}
              </div>

              {error && (
                <ErrorBanner
                  message={error}
                  hint="If decoding failed, use MP4 (H.264) or WebM. If Gemini is unconfigured, add GEMINI_API_KEY in server .env."
                  onRetry={frames.length > 0 ? () => void handleAnalyze() : undefined}
                />
              )}

              {!result && !error && (
                <EmptyState
                  icon={<Film className="h-6 w-6" />}
                  title="No video analysis yet"
                  description="Upload a video clip to extract evenly spaced frames in your browser and send them to Gemini for visual reasoning."
                />
              )}

              {result && (
                <>
                  <div className="flex-1 rounded-xl border border-white/[0.08] bg-obsidian-950/60 p-4">
                    <MarkdownBlock content={result.content} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <Badge tone="cyan">{result.model}</Badge>
                    {result.framesAnalyzed && <Badge tone="purple">{result.framesAnalyzed} frames</Badge>}
                    <span>{formatLatency(result.latencyMs)}</span>
                    <span>• {formatCostUsd(result.estimatedCostUsd)}</span>
                  </div>
                </>
              )}
            </GlassCard>
          </div>
        </>
      ) : (
        <>
          {!runway?.configured && (
            <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <div className="font-semibold">Runway API Key & Paid Credits Required</div>
                <p className="mt-0.5 text-xs text-amber-200/85">
                  Real video generation uses the official Runway API (<code className="rounded bg-black/30 px-1 text-white">/v1/text_to_video</code> & <code className="rounded bg-black/30 px-1 text-white">/v1/image_to_video</code>). Add <code className="rounded bg-black/30 px-1 text-white">RUNWAY_API_KEY</code> to root <code className="rounded bg-black/30 px-1 text-white">.env</code> and restart the backend. OMNIA AI never simulates generated videos.
                </p>
              </div>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <GlassCard className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                  <Video className="h-5 w-5 text-violet-400" />
                  Runway Generation Controls
                </h2>
                <Badge tone={runway?.configured ? 'emerald' : 'amber'}>
                  {runway?.configured ? 'Runway Ready' : 'RUNWAY_API_KEY needed'}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGenMode('text_to_video')}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    genMode === 'text_to_video'
                      ? 'border-violet-400/50 bg-violet-500/15 text-violet-200'
                      : 'border-white/10 bg-obsidian-900/60 text-slate-400'
                  }`}
                >
                  Text to Video
                </button>
                <button
                  type="button"
                  onClick={() => setGenMode('image_to_video')}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    genMode === 'image_to_video'
                      ? 'border-violet-400/50 bg-violet-500/15 text-violet-200'
                      : 'border-white/10 bg-obsidian-900/60 text-slate-400'
                  }`}
                >
                  Image to Video
                </button>
              </div>

              {genMode === 'image_to_video' && (
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-white/20 bg-obsidian-900/50 p-3.5 text-xs transition hover:border-violet-400/40">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => handleRefImage(e.target.files?.[0] || null)}
                  />
                  <ImageIcon className="h-5 w-5 shrink-0 text-violet-300" />
                  <span className="truncate text-slate-300">
                    {refImageName ? `Reference: ${refImageName}` : 'Upload reference image (JPEG, PNG, WebP ≤ 5 MB)'}
                  </span>
                </label>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Video Prompt</label>
                <textarea
                  rows={3}
                  value={genPrompt}
                  onChange={(e) => setGenPrompt(e.target.value)}
                  placeholder="Describe the scene, camera movement, lighting, and subject motion..."
                  className="omnia-input resize-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs text-slate-400">Model</label>
                  <select value={genModel} onChange={(e) => setGenModel(e.target.value)} className="omnia-input text-xs">
                    {genModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Duration</label>
                  <select
                    value={genDuration}
                    onChange={(e) => setGenDuration(Number(e.target.value))}
                    className="omnia-input text-xs"
                  >
                    <option value={5}>5 seconds</option>
                    <option value={8}>8 seconds</option>
                    <option value={10}>10 seconds</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs text-slate-400">Aspect Ratio</label>
                  <select value={genRatio} onChange={(e) => setGenRatio(e.target.value)} className="omnia-input text-xs">
                    {RATIOS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex gap-2">
                <Button
                  onClick={() => void handleGenerate()}
                  loading={genLoading}
                  disabled={!genPrompt.trim() || (genMode === 'image_to_video' && !refImageDataUrl)}
                  icon={<Sparkles className="h-4 w-4" />}
                  className="flex-1"
                >
                  Generate Video
                </Button>
                {genLoading && activeTaskId && (
                  <Button variant="danger" onClick={() => void handleCancel()} icon={<StopCircle className="h-4 w-4" />}>
                    Cancel
                  </Button>
                )}
              </div>
            </GlassCard>

            <GlassCard className="flex flex-col space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-white">Generated Output</h3>
                {outputVideoUrl && (
                  <a
                    href={outputVideoUrl}
                    download={`omnia-runway-${activeTaskId || 'video'}.mp4`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-cyan-300 hover:border-cyan-400/40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Save Video
                  </a>
                )}
              </div>

              {genError && (
                <ErrorBanner
                  message={genError}
                  hint="Check RUNWAY_API_KEY, billing credits, and supported model/duration combinations."
                />
              )}

              {taskStatus && !outputVideoUrl && (
                <div className="space-y-2 rounded-xl border border-violet-500/25 bg-violet-500/10 p-4 text-xs text-violet-100">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Task Status: {taskStatus.status}</span>
                    <span className="font-mono text-violet-300">{taskStatus.taskId.slice(0, 12)}…</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-400 to-cyan-400 transition-all duration-500"
                      style={{
                        width: `${Math.max(
                          taskStatus.status === 'SUCCEEDED' ? 100 : 12,
                          Math.round((taskStatus.progress ?? 0.15) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-slate-300">
                    {taskStatus.status === 'PENDING' || taskStatus.status === 'RUNNING' || taskStatus.status === 'THROTTLED'
                      ? 'Polling Runway API every 4 seconds for real output...'
                      : taskStatus.failure || `Task ended with status: ${taskStatus.status}`}
                  </p>
                </div>
              )}

              {outputVideoUrl && (
                <div className="space-y-3">
                  <video src={outputVideoUrl} controls className="w-full rounded-xl border border-white/10 bg-black" />
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <Badge tone="purple">{genModel}</Badge>
                    <Badge tone="cyan">{genDuration}s</Badge>
                    <Badge tone="slate">{genRatio}</Badge>
                  </div>
                </div>
              )}

              {!outputVideoUrl && !taskStatus && !genError && (
                <EmptyState
                  icon={<Video className="h-6 w-6" />}
                  title="No generated video yet"
                  description="Enter a prompt, choose a Runway model, duration, and aspect ratio, then click Generate Video to start a real Runway API task."
                />
              )}
            </GlassCard>
          </div>
        </>
      )}
    </div>
  );
}
