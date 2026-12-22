import React, { useState } from 'react';
import { Download, Image as ImageIcon, ShieldAlert, Sparkles, UploadCloud, Wand2 } from 'lucide-react';
import type { HistoryItem, ImageGenResponse, ProviderInfo, VisionResponse } from '../types/omnia';
import { omniaApi } from '../lib/api';
import { formatBytes, formatCostUsd, formatLatency } from '../lib/format';
import { GlassCard } from '../components/ui/GlassCard';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { CopyButton, EmptyState, ErrorBanner } from '../components/ui/Feedback';
import { MarkdownBlock } from '../components/ui/MarkdownBlock';

interface ImageStudioProps {
  providers: ProviderInfo[];
  onSaveHistory: (item: Omit<HistoryItem, 'id' | 'timestamp'>) => void;
}

const IMAGE_GEN_MODELS = [
  { id: 'gemini-3.1-flash-lite-image', label: 'Gemini 3.1 Flash-Lite Image' },
  { id: 'gemini-3.1-flash-image', label: 'Gemini 3.1 Flash Image' },
  { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image' },
  { id: 'gemini-nano-banana-3', label: 'Gemini Nano Banana 3' },
];

const ASPECT_RATIOS = [
  { id: '1:1', label: '1:1 Square' },
  { id: '16:9', label: '16:9 Landscape' },
  { id: '9:16', label: '9:16 Portrait' },
  { id: '4:3', label: '4:3 Classic' },
  { id: '3:4', label: '3:4 Vertical' },
];

export function ImageStudio({ providers, onSaveHistory }: ImageStudioProps) {
  const gemini = providers.find((p) => p.id === 'gemini');
  const [tab, setTab] = useState<'analyze' | 'generate'>('analyze');

  // --- Image Analysis state ---
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('Describe this image in detail, noting key objects, text, and context.');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisionResponse | null>(null);

  // --- Image Generation state ---
  const [genPrompt, setGenPrompt] = useState('');
  const [genModel, setGenModel] = useState('gemini-3.1-flash-lite-image');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [genLoading, setGenLoading] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genResult, setGenResult] = useState<ImageGenResponse | null>(null);

  const handleFile = (selected: File | null) => {
    setError(null);
    setResult(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!selected) {
      setFile(null);
      setPreviewUrl(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(selected.type)) {
      setError('Unsupported image format. Upload JPEG, PNG, WebP, or GIF.');
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      setError('Image exceeds the 10 MB limit. On Vercel serverless, keep uploads under 4.5 MB.');
      return;
    }
    setFile(selected);
    setPreviewUrl(URL.createObjectURL(selected));
  };

  const handleAnalyze = async () => {
    if (!file || !prompt.trim() || loading) return;
    setError(null);
    setLoading(true);
    try {
      const data = await omniaApi.analyzeImage(file, prompt.trim());
      setResult(data);
      onSaveHistory({
        type: 'image',
        title: `Image Analysis: ${file.name}`,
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
      setError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async () => {
    if (!genPrompt.trim() || genLoading) return;
    setGenError(null);
    setGenResult(null);
    setGenLoading(true);
    try {
      const data = await omniaApi.generateImage({
        prompt: genPrompt.trim(),
        model: genModel,
        aspectRatio,
      });
      setGenResult(data);
      onSaveHistory({
        type: 'image',
        title: `Generated Image (${data.model})`,
        prompt: genPrompt.trim(),
        responsePreview: `${data.aspectRatio} • ${formatLatency(data.latencyMs)}`,
        meta: {
          provider: data.providerName,
          model: data.model,
          latencyMs: data.latencyMs,
        },
        payload: { model: data.model, aspectRatio: data.aspectRatio, latencyMs: data.latencyMs },
      });
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setGenLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Workflow Switcher */}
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
          <ImageIcon className="h-4 w-4" />
          Analyze Image (Gemini Vision)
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
          <Wand2 className="h-4 w-4" />
          Generate Image (Gemini)
        </button>
      </div>

      {!gemini?.configured && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
          <div>
            <div className="font-semibold">Gemini API Key Required</div>
            <p className="mt-0.5 text-xs text-amber-200/85">
              Both image understanding and image generation require <code className="rounded bg-black/30 px-1 text-white">GEMINI_API_KEY</code> in server environment variables.
            </p>
          </div>
        </div>
      )}

      {tab === 'analyze' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <GlassCard className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                <ImageIcon className="h-5 w-5 text-cyan-400" />
                Image Upload & Prompt
              </h2>
              <Badge tone={gemini?.configured ? 'emerald' : 'amber'}>
                {gemini?.configured ? 'Gemini Ready' : 'Not configured'}
              </Badge>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-obsidian-900/50 p-6 text-center transition hover:border-omnia-cyan/40">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0] || null)}
              />
              {previewUrl ? (
                <div className="space-y-2">
                  <img src={previewUrl} alt="Upload preview" className="mx-auto max-h-60 rounded-xl object-contain" />
                  {file && (
                    <p className="text-xs text-slate-400">
                      {file.name} • {formatBytes(file.size)}
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <UploadCloud className="h-9 w-9 text-cyan-300" />
                  <p className="mt-2 text-sm font-medium text-white">Click to upload an image</p>
                  <p className="mt-0.5 text-xs text-slate-400">JPEG, PNG, WebP, or GIF (≤ 4.5 MB on Vercel serverless)</p>
                </>
              )}
            </label>

            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask a question about the uploaded image..."
              className="omnia-input resize-none"
            />

            <Button
              onClick={() => void handleAnalyze()}
              loading={loading}
              disabled={!file || !prompt.trim()}
              icon={<Sparkles className="h-4 w-4" />}
              className="w-full"
            >
              Analyze with Gemini Vision
            </Button>
          </GlassCard>

          <GlassCard className="flex flex-col space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Visual Analysis</h3>
              {result && <CopyButton text={result.content} />}
            </div>

            {error && (
              <ErrorBanner
                message={error}
                hint="Confirm GEMINI_API_KEY is valid and the image is under the upload limit."
                onRetry={file ? () => void handleAnalyze() : undefined}
              />
            )}

            {!result && !error && (
              <EmptyState
                icon={<ImageIcon className="h-6 w-6" />}
                title="No analysis yet"
                description="Upload an image and ask a question to inspect it with Google Gemini multimodal vision."
              />
            )}

            {result && (
              <>
                <div className="flex-1 rounded-xl border border-white/[0.08] bg-obsidian-950/60 p-4">
                  <MarkdownBlock content={result.content} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <Badge tone="purple">{result.model}</Badge>
                  <span>{formatLatency(result.latencyMs)}</span>
                  <span>• {formatCostUsd(result.estimatedCostUsd)}</span>
                </div>
              </>
            )}
          </GlassCard>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <GlassCard className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                <Wand2 className="h-5 w-5 text-violet-400" />
                Generate Image (Gemini Native)
              </h2>
              <Badge tone={gemini?.configured ? 'purple' : 'amber'}>
                {gemini?.configured ? 'Billing Quota Req.' : 'Key Needed'}
              </Badge>
            </div>

            <div className="rounded-xl border border-violet-500/20 bg-violet-500/[0.07] p-3 text-xs text-violet-200/90">
              Uses Google Gemini&apos;s native <code className="text-white">generateContent</code> image API (<code className="text-white">responseModalities: [&quot;IMAGE&quot;]</code>). Note: Google AI Studio requires an active paid billing plan / image quota; free-tier keys return <code className="text-white">429</code>. OMNIA AI never returns placeholder images.
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Image Prompt</label>
              <textarea
                rows={4}
                value={genPrompt}
                onChange={(e) => setGenPrompt(e.target.value)}
                placeholder="Describe the image to generate — style, subject, lighting, colors, composition..."
                className="omnia-input resize-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Model</label>
                <select value={genModel} onChange={(e) => setGenModel(e.target.value)} className="omnia-input text-xs">
                  {IMAGE_GEN_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Aspect Ratio</label>
                <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)} className="omnia-input text-xs">
                  {ASPECT_RATIOS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Button
              onClick={() => void handleGenerate()}
              loading={genLoading}
              disabled={!genPrompt.trim()}
              icon={<Wand2 className="h-4 w-4" />}
              className="w-full"
            >
              Generate Image
            </Button>
          </GlassCard>

          <GlassCard className="flex flex-col space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Generated Output</h3>
              {genResult && (
                <a
                  href={genResult.dataUrl}
                  download={`omnia-image-${Date.now()}.${genResult.mimeType.includes('jpeg') ? 'jpg' : 'png'}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-cyan-300 hover:border-cyan-400/40"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
              )}
            </div>

            {genError && (
              <ErrorBanner
                title="Image generation failed"
                message={genError}
                hint="Free-tier Gemini API keys return 429 quota exceeded for image generation. Enable billing on Google AI Studio to unlock live generation."
                onRetry={genPrompt.trim() ? () => void handleGenerate() : undefined}
              />
            )}

            {genLoading && (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-violet-500/25 bg-violet-500/10 px-6 py-16 text-center">
                <Sparkles className="h-7 w-7 animate-pulse text-violet-300" />
                <p className="mt-3 text-sm font-medium text-violet-100">Generating image via {genModel}…</p>
              </div>
            )}

            {!genLoading && !genResult && !genError && (
              <EmptyState
                icon={<Wand2 className="h-6 w-6" />}
                title="No generated image yet"
                description="Enter a prompt, pick a Gemini image model and aspect ratio, and click Generate Image."
              />
            )}

            {genResult && (
              <>
                <div className="overflow-hidden rounded-xl border border-white/10 bg-obsidian-950 p-2">
                  <img src={genResult.dataUrl} alt={genPrompt} className="mx-auto max-h-96 rounded-lg object-contain" />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <Badge tone="purple">{genResult.model}</Badge>
                  <Badge tone="cyan">{genResult.aspectRatio}</Badge>
                  <span>{formatLatency(genResult.latencyMs)}</span>
                </div>
              </>
            )}
          </GlassCard>
        </div>
      )}
    </div>
  );
}
