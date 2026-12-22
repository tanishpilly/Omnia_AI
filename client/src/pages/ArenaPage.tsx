import React, { useEffect, useState } from 'react';
import { CheckCircle2, Layers, Scale, Sparkles, Zap, AlertCircle } from 'lucide-react';
import type { CompareResponse, HistoryItem, ProviderInfo } from '../types/omnia';
import { omniaApi } from '../lib/api';
import { formatCostUsd, formatLatency, formatTokens } from '../lib/format';
import { GlassCard } from '../components/ui/GlassCard';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { CopyButton, EmptyState, ErrorBanner, Skeleton } from '../components/ui/Feedback';
import { MarkdownBlock } from '../components/ui/MarkdownBlock';
import { MetricBar } from '../components/ui/MetricBar';

interface ArenaPageProps {
  providers: ProviderInfo[];
  onSaveHistory: (item: Omit<HistoryItem, 'id' | 'timestamp'>) => void;
  reopenPayload?: CompareResponse | null;
  onClearReopen?: () => void;
}

const SAMPLE_PROMPTS = [
  'Should a startup choose a modular monolith or microservices for its first production release?',
  'Explain quantum key distribution and its biggest practical deployment challenge.',
  'Compare SQLite, PostgreSQL, and Redis for a real-time analytics prototype.',
];

export function ArenaPage({ providers, onSaveHistory, reopenPayload, onClearReopen }: ArenaPageProps) {
  const groq = providers.find((p) => p.id === 'groq');
  const [prompt, setPrompt] = useState('');
  const [runJury, setRunJury] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CompareResponse | null>(null);

  useEffect(() => {
    if (reopenPayload) {
      setPrompt(reopenPayload.prompt);
      setResult(reopenPayload);
      onClearReopen?.();
    }
  }, [reopenPayload, onClearReopen]);

  const handleCompare = async (overridePrompt?: string) => {
    const target = (overridePrompt ?? prompt).trim();
    if (!target || loading) return;
    setError(null);
    setLoading(true);
    try {
      const data = await omniaApi.compare({ prompt: target, providerId: 'groq', runJury });
      setResult(data);
      const okCount = data.results.filter((r) => r.status === 'ok').length;
      onSaveHistory({
        type: 'arena',
        title: target.slice(0, 56),
        prompt: target,
        responsePreview: `${okCount}/${data.results.length} models responded${data.jury ? ' • Jury synthesized' : ''}`,
        meta: {
          latencyMs: Math.max(...data.results.map((r) => r.latencyMs ?? 0)),
        },
        payload: data,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Model Arena comparison failed.');
    } finally {
      setLoading(false);
    }
  };

  const maxLatency = result ? Math.max(...result.results.map((r) => r.latencyMs ?? 0), 1) : 1;
  const maxWords = result ? Math.max(...result.results.map((r) => r.wordCount || 0), 1) : 1;
  const knownCosts = result ? result.results.map((r) => r.estimatedCostUsd).filter((c): c is number => c !== null) : [];
  const maxCost = knownCosts.length ? Math.max(...knownCosts, 0.000001) : 1;

  return (
    <div className="space-y-6">
      <GlassCard>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
              <Layers className="h-5 w-5 text-violet-400" />
              Model Arena & Model Jury
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Broadcast one prompt concurrently to three Groq models. Compare actual latency, token usage, known pricing, and generate an explainable Model Jury synthesis.
            </p>
          </div>
          <Badge tone={groq?.configured ? 'emerald' : 'amber'}>
            {groq?.configured ? 'Groq Ready' : 'GROQ_API_KEY needed'}
          </Badge>
        </div>

        <div className="mt-4 space-y-3">
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Enter one prompt to send concurrently to 3 models..."
            className="omnia-input resize-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={runJury}
                onChange={(e) => setRunJury(e.target.checked)}
                className="h-4 w-4 accent-violet-400"
              />
              Enable Model Jury (consensus, disagreements & synthesis)
            </label>
            <Button onClick={() => void handleCompare()} loading={loading} disabled={!prompt.trim()} icon={<Zap className="h-4 w-4" />}>
              Run 3-Model Comparison
            </Button>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {SAMPLE_PROMPTS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setPrompt(sp)}
                className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-400 transition hover:border-violet-400/40 hover:text-slate-100"
              >
                {sp}
              </button>
            ))}
          </div>
        </div>
      </GlassCard>

      {error && (
        <ErrorBanner
          message={error}
          hint="Configure GROQ_API_KEY in server .env to execute live 3-model concurrent comparisons."
          onRetry={() => void handleCompare()}
        />
      )}

      {loading && (
        <div className="grid gap-4 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <GlassCard key={i} className="space-y-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-32 w-full" />
            </GlassCard>
          ))}
        </div>
      )}

      {!loading && !result && !error && (
        <EmptyState
          icon={<Scale className="h-6 w-6" />}
          title="Ready for side-by-side evaluation"
          description="Submit a prompt above to launch three parallel inference calls and inspect real latency, token counts, cost estimates (when pricing is published), and Model Jury consensus."
        />
      )}

      {!loading && result && (
        <>
          {/* Model Answer Cards */}
          <div className="grid gap-4 lg:grid-cols-3">
            {result.results.map((item, idx) => (
              <GlassCard key={`${item.providerId}-${item.model}-${idx}`} className="flex flex-col">
                <div className="flex items-start justify-between gap-2 border-b border-white/[0.07] pb-3">
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      {item.providerName}
                    </div>
                    <div className="truncate font-mono text-sm font-semibold text-white">{item.model}</div>
                  </div>
                  <Badge tone={item.status === 'ok' ? 'emerald' : 'rose'}>
                    {item.status === 'ok' ? 'OK' : 'Error'}
                  </Badge>
                </div>

                <div className="mt-3 flex-1">
                  {item.status === 'ok' && item.content ? (
                    <MarkdownBlock content={item.content} className="text-[13px]" />
                  ) : (
                    <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-200">
                      <div className="font-semibold">{item.error?.code || 'ERROR'}</div>
                      <p className="mt-1">{item.error?.message || 'Model did not return a response.'}</p>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3 text-[11px] text-slate-400">
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                    <span>Latency: <strong className="text-slate-100">{formatLatency(item.latencyMs)}</strong></span>
                    <span>Tokens: <strong className="text-slate-100">{formatTokens(item.usage?.totalTokens)}</strong></span>
                    <span>Cost: <strong className="text-slate-100">{formatCostUsd(item.estimatedCostUsd)}</strong></span>
                    <span>Words: <strong className="text-slate-100">{item.wordCount}</strong></span>
                  </div>
                  {item.content && <CopyButton text={item.content} />}
                </div>
              </GlassCard>
            ))}
          </div>

          {/* Visual Comparison Bars */}
          <GlassCard>
            <h3 className="mb-4 text-sm font-semibold text-white">Real-Time Comparison Metrics</h3>
            <div className="grid gap-6 md:grid-cols-3">
              <div className="space-y-3">
                <div className="text-xs font-medium uppercase tracking-wider text-cyan-300">Observed Latency</div>
                {result.results.map((r) => (
                  <MetricBar
                    key={`lat-${r.model}`}
                    label={r.model}
                    valueLabel={formatLatency(r.latencyMs)}
                    ratio={r.latencyMs ? r.latencyMs / maxLatency : 0}
                    color="cyan"
                  />
                ))}
              </div>
              <div className="space-y-3">
                <div className="text-xs font-medium uppercase tracking-wider text-emerald-300">Response Length</div>
                {result.results.map((r) => (
                  <MetricBar
                    key={`len-${r.model}`}
                    label={r.model}
                    valueLabel={`${r.wordCount} words`}
                    ratio={r.wordCount / maxWords}
                    color="emerald"
                  />
                ))}
              </div>
              <div className="space-y-3">
                <div className="text-xs font-medium uppercase tracking-wider text-violet-300">Known Cost Estimate</div>
                {result.results.map((r) => (
                  <MetricBar
                    key={`cost-${r.model}`}
                    label={r.model}
                    valueLabel={formatCostUsd(r.estimatedCostUsd)}
                    ratio={r.estimatedCostUsd !== null ? r.estimatedCostUsd / maxCost : 0}
                    color="purple"
                  />
                ))}
              </div>
            </div>
          </GlassCard>

          {/* Model Jury Panel */}
          {result.jury && (
            <GlassCard className="border-violet-500/30 bg-gradient-to-br from-obsidian-850/90 via-obsidian-900/90 to-violet-950/35 shadow-glow-purple">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div>
                  <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
                    <Scale className="h-5 w-5 text-violet-400" />
                    Model Jury Verdict
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">{result.jury.synthesisNote}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="purple">{result.jury.method.replace(/_/g, ' ')}</Badge>
                  {typeof result.jury.avgTermOverlapPct === 'number' && (
                    <Badge tone="cyan">Avg Term Overlap: {result.jury.avgTermOverlapPct}%</Badge>
                  )}
                </div>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-4">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Common Conclusions
                  </div>
                  <ul className="space-y-1.5 text-sm text-slate-200">
                    {result.jury.commonConclusions.map((c, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                        <span>{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-4">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
                    <AlertCircle className="h-4 w-4" />
                    Disagreements & Differences
                  </div>
                  <ul className="space-y-1.5 text-sm text-slate-200">
                    {result.jury.disagreements.map((d, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                        <span>{d}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-violet-400/25 bg-obsidian-950/70 p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    Consolidated Answer (Labelled Jury Synthesis)
                  </span>
                  <CopyButton text={result.jury.consolidatedAnswer} />
                </div>
                <MarkdownBlock content={result.jury.consolidatedAnswer} />
              </div>

              {result.jury.pairwiseAgreement && result.jury.pairwiseAgreement.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {result.jury.pairwiseAgreement.map((pair, i) => (
                    <span
                      key={i}
                      className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-slate-300"
                    >
                      {pair.modelA} ↔ {pair.modelB}: <strong className="text-cyan-300">{pair.termOverlapPct}%</strong> term overlap
                    </span>
                  ))}
                </div>
              )}
            </GlassCard>
          )}
        </>
      )}
    </div>
  );
}
