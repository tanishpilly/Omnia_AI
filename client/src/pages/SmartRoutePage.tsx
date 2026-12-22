import React, { useCallback, useEffect, useState } from 'react';
import { Award, DollarSign, Route, Scale, Sparkles, Zap } from 'lucide-react';
import type { RoutingPreference, SmartRouteDecision, UserPreferences } from '../types/omnia';
import { omniaApi } from '../lib/api';
import { formatLatency } from '../lib/format';
import { GlassCard } from '../components/ui/GlassCard';
import { Badge } from '../components/ui/Badge';
import { EmptyState, ErrorBanner } from '../components/ui/Feedback';
import { MetricBar } from '../components/ui/MetricBar';

const MODES: { id: RoutingPreference; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'cheapest', label: 'Cheapest', desc: 'Lowest published token price among configured models.', icon: <DollarSign className="h-4 w-4" /> },
  { id: 'fastest', label: 'Fastest', desc: 'Lowest real observed latency from runtime telemetry.', icon: <Zap className="h-4 w-4" /> },
  { id: 'best_quality', label: 'Best Quality', desc: 'Highest catalog tier & context window (no fake scores).', icon: <Award className="h-4 w-4" /> },
  { id: 'balanced', label: 'Balanced', desc: 'Transparent trade-off across available signals.', icon: <Scale className="h-4 w-4" /> },
];

export function SmartRoutePage({
  prefs,
  onUpdatePrefs,
}: {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
}) {
  const [preference, setPreference] = useState<RoutingPreference>(prefs.smartRoutePreference);
  const [decision, setDecision] = useState<SmartRouteDecision | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const evaluate = useCallback(async (pref: RoutingPreference) => {
    setLoading(true);
    setError(null);
    try {
      const res = await omniaApi.recommendRoute(pref);
      setDecision(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to evaluate SmartRoute.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void evaluate(preference);
  }, [evaluate, preference]);

  const maxPrice = decision?.candidates
    ? Math.max(...decision.candidates.map((c) => c.avgPricePer1M ?? 0), 0.1)
    : 1;
  const maxLatency = decision?.candidates
    ? Math.max(...decision.candidates.map((c) => c.observedAvgLatencyMs ?? 0), 1)
    : 1;

  return (
    <div className="space-y-6">
      <GlassCard>
        <div className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Route className="h-5 w-5 text-cyan-400" />
            SmartRoute — Explainable Model Selection
          </h2>
          <p className="text-xs text-slate-400">
            SmartRoute considers <strong className="text-slate-200">only configured providers</strong>. Cost uses published pricing where known, speed uses real observed latency samples, and every decision explains its reasoning without fabricated scores.
          </p>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {MODES.map((m) => {
            const active = preference === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setPreference(m.id);
                  onUpdatePrefs({ smartRoutePreference: m.id });
                }}
                className={`rounded-2xl border p-4 text-left transition ${
                  active
                    ? 'border-cyan-400/50 bg-gradient-to-br from-cyan-500/15 to-violet-500/10 shadow-glow'
                    : 'border-white/[0.08] bg-obsidian-900/60 hover:border-white/20'
                }`}
              >
                <div className={`flex items-center gap-2 text-sm font-semibold ${active ? 'text-cyan-200' : 'text-white'}`}>
                  {m.icon}
                  {m.label}
                </div>
                <p className="mt-1.5 text-xs text-slate-400">{m.desc}</p>
              </button>
            );
          })}
        </div>
      </GlassCard>

      {error && <ErrorBanner message={error} onRetry={() => void evaluate(preference)} />}

      {!loading && decision && !decision.available && (
        <EmptyState
          icon={<Route className="h-6 w-6" />}
          title="No configured text providers yet"
          description={decision.explanation}
        />
      )}

      {decision && decision.available && decision.selected && (
        <>
          <GlassCard className="border-cyan-500/30 bg-gradient-to-br from-obsidian-850 via-obsidian-900 to-cyan-950/30">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Badge tone="cyan" className="mb-2">
                  <Sparkles className="h-3 w-3" /> Selected for {preference.replace('_', ' ')}
                </Badge>
                <h3 className="text-2xl font-bold text-white">
                  {decision.selected.providerName} / <span className="font-mono text-cyan-300">{decision.selected.model}</span>
                </h3>
                <p className="mt-2 max-w-3xl text-sm text-slate-300">{decision.explanation}</p>
              </div>
              <Badge tone="purple">Tier: {decision.selected.tier}</Badge>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {decision.decisionFactors.map((factor, i) => (
                <span
                  key={i}
                  className="rounded-lg border border-white/10 bg-obsidian-950/60 px-3 py-1.5 text-xs text-slate-200"
                >
                  {factor}
                </span>
              ))}
            </div>
          </GlassCard>

          <GlassCard>
            <h3 className="mb-4 text-sm font-semibold text-white">Configured Candidate Comparison</h3>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                  Known Blended Price (USD / 1M tokens)
                </div>
                {decision.candidates.map((c) => (
                  <MetricBar
                    key={`p-${c.providerId}-${c.model}`}
                    label={`${c.providerName} · ${c.model}`}
                    valueLabel={c.avgPricePer1M !== null ? `$${c.avgPricePer1M.toFixed(3)}` : 'Unknown'}
                    ratio={c.avgPricePer1M !== null ? c.avgPricePer1M / maxPrice : 0}
                    color="purple"
                  />
                ))}
              </div>
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  Observed Average Latency
                </div>
                {decision.candidates.map((c) => (
                  <MetricBar
                    key={`l-${c.providerId}-${c.model}`}
                    label={`${c.providerName} · ${c.model}`}
                    valueLabel={c.observedAvgLatencyMs !== null ? `${formatLatency(c.observedAvgLatencyMs)} (${c.observedRequests} req)` : 'Not yet measured'}
                    ratio={c.observedAvgLatencyMs !== null ? c.observedAvgLatencyMs / maxLatency : 0}
                    color="cyan"
                  />
                ))}
              </div>
            </div>
          </GlassCard>
        </>
      )}
    </div>
  );
}
