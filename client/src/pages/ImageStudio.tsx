import React, { useState } from 'react';
import { Image as ImageIcon, Sparkles, UploadCloud, ShieldAlert } from 'lucide-react';
import type { HistoryItem, ProviderInfo, VisionResponse } from '../types/omnia';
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

export function ImageStudio({ providers, onSaveHistory }: ImageStudioProps) {
  const gemini = providers.find((p) => p.id === 'gemini');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('Describe this image in detail, noting key objects, text, and context.');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisionResponse | null>(null);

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
      setError('Image exceeds the 10 MB upload limit.');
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
        title: `Image: ${file.name}`,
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

  return (
    <div className="space-y-5">
      {!gemini?.configured && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
          <div>
            <div className="font-semibold">Gemini Vision Configuration Required</div>
            <p className="mt-0.5 text-xs text-amber-200/85">
              Image understanding requires <code className="rounded bg-black/30 px-1 text-white">GEMINI_API_KEY</code> in your server <code className="rounded bg-black/30 px-1 text-white">.env</code> file. Upload and preview work now; live vision Q&A activates once the key is added and the backend restarts.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <GlassCard className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
              <ImageIcon className="h-5 w-5 text-violet-400" />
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
                <p className="mt-0.5 text-xs text-slate-400">JPEG, PNG, WebP, or GIF up to 10 MB</p>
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
              hint="Set GEMINI_API_KEY in server .env and restart the backend for live vision Q&A."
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
    </div>
  );
}
