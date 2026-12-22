import React, { useEffect, useState } from 'react';
import { AlignLeft, CheckCircle2, Sparkles, AlertTriangle } from 'lucide-react';
import type { HistoryItem, SummariseResponse } from '../types/omnia';
import { omniaApi } from '../lib/api';
import { countWords, formatCostUsd, formatLatency } from '../lib/format';
import { GlassCard } from '../components/ui/GlassCard';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { CopyButton, EmptyState, ErrorBanner } from '../components/ui/Feedback';

interface SummarisePageProps {
  defaultWordLimit: number;
  onSaveHistory: (item: Omit<HistoryItem, 'id' | 'timestamp'>) => void;
  reopenPayload?: { text?: string; result?: SummariseResponse } | null;
  onClearReopen?: () => void;
}

export function SummarisePage({ defaultWordLimit, onSaveHistory, reopenPayload, onClearReopen }: SummarisePageProps) {
  const [text, setText] = useState('');
  const [wordLimit, setWordLimit] = useState(defaultWordLimit || 100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SummariseResponse | null>(null);

  useEffect(() => {
    if (reopenPayload) {
      if (reopenPayload.text) setText(reopenPayload.text);
      if (reopenPayload.result) setResult(reopenPayload.result);
      onClearReopen?.();
    }
  }, [reopenPayload, onClearReopen]);

  const inputWords = countWords(text);
  const minAllowed = Math.floor(wordLimit * 0.9);
  const maxAllowed = Math.ceil(wordLimit * 1.1);

  const handleSummarise = async () => {
    if (!text.trim() || loading) return;
    setError(null);
    setLoading(true);
    try {
      const data = await omniaApi.summarise({ text: text.trim(), wordLimit });
      setResult(data);
      onSaveHistory({
        type: 'summarise',
        title: `Summary (${data.actualWordCount}/${data.targetWordLimit}w)`,
        prompt: text.trim().slice(0, 200),
        responsePreview: data.summary.slice(0, 140),
        meta: {
          provider: data.providerName,
          model: data.model,
          latencyMs: data.latencyMs,
          estimatedCostUsd: data.estimatedCostUsd,
          wordCount: data.actualWordCount,
          targetWordLimit: data.targetWordLimit,
        },
        payload: { text: text.trim(), result: data },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Summarisation request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <GlassCard className="space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <AlignLeft className="h-5 w-5 text-emerald-400" />
            Source Input
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Paste any article, notes, or generated output. OMNIA AI targets within ±10% of your word limit and runs one refinement pass if needed.
          </p>
        </div>

        <textarea
          rows={11}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste text to summarise..."
          className="omnia-input resize-none leading-relaxed"
        />

        <div className="rounded-xl border border-white/[0.08] bg-obsidian-900/70 p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-200">Target Word Limit</span>
            <span className="font-mono text-sm font-semibold text-cyan-300">
              {wordLimit} words <span className="text-[11px] font-normal text-slate-400">(±10%: {minAllowed}–{maxAllowed})</span>
            </span>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <input
              type="range"
              min={25}
              max={500}
              step={5}
              value={wordLimit}
              onChange={(e) => setWordLimit(Number(e.target.value))}
              className="flex-1 accent-cyan-400"
            />
            <input
              type="number"
              min={25}
              max={500}
              value={wordLimit}
              onChange={(e) => {
                const v = Math.min(500, Math.max(25, Number(e.target.value) || 25));
                setWordLimit(v);
              }}
              className="w-20 rounded-lg border border-white/10 bg-obsidian-950 px-2.5 py-1.5 text-center font-mono text-sm text-white"
            />
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-400">
            Input length: <strong className="text-slate-200">{inputWords} words</strong>
          </span>
          <Button onClick={() => void handleSummarise()} loading={loading} disabled={!text.trim()} icon={<Sparkles className="h-4 w-4" />}>
            Summarise
          </Button>
        </div>
      </GlassCard>

      <GlassCard className="flex flex-col space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Precision Summary Output</h3>
          {result && <CopyButton text={result.summary} />}
        </div>

        {error && (
          <ErrorBanner
            message={error}
            hint="Summarisation uses any configured text provider (recommended: GROQ_API_KEY)."
            onRetry={() => void handleSummarise()}
          />
        )}

        {!result && !error && (
          <EmptyState
            icon={<AlignLeft className="h-6 w-6" />}
            title="No summary generated yet"
            description="Enter text on the left, set a word limit between 25 and 500 (default 100), and click Summarise."
          />
        )}

        {result && (
          <>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-white/[0.07] bg-obsidian-900/70 p-3 text-center">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Target</div>
                <div className="mt-1 font-mono text-xl font-bold text-white">{result.targetWordLimit}</div>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-obsidian-900/70 p-3 text-center">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Actual</div>
                <div className={`mt-1 font-mono text-xl font-bold ${result.inTargetRange ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {result.actualWordCount}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-obsidian-900/70 p-3 text-center">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Tolerance</div>
                <div className="mt-1 flex items-center justify-center gap-1 text-xs font-semibold">
                  {result.inTargetRange ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" /> Within ±10%
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <AlertTriangle className="h-4 w-4" /> Outside ±10%
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex-1 rounded-xl border border-white/[0.08] bg-obsidian-950/60 p-4 text-sm leading-relaxed text-slate-100">
              {result.summary}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <Badge tone="cyan">{result.model}</Badge>
              <span>{formatLatency(result.latencyMs)}</span>
              <span>• {formatCostUsd(result.estimatedCostUsd)}</span>
              {result.refined && <Badge tone="purple">Refined for word limit</Badge>}
            </div>
          </>
        )}
      </GlassCard>
    </div>
  );
}
