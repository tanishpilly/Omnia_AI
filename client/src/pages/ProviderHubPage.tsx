import React from 'react';
import { Cpu, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import type { ProviderInfo } from '../types/omnia';
import { GlassCard } from '../components/ui/GlassCard';
import { Badge, StatusDot } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

interface ProviderHubPageProps {
  providers: ProviderInfo[];
  onRefreshLive: () => void;
  loading: boolean;
}

export function ProviderHubPage({ providers, onRefreshLive, loading }: ProviderHubPageProps) {
  return (
    <div className="space-y-6">
      <GlassCard className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Cpu className="h-5 w-5 text-cyan-400" />
            Provider Hub — 12 Modular Adapters
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            API keys live strictly on the server in <code className="text-cyan-300">.env</code>. Adding a new provider only requires registering a catalog entry and an adapter implementing <code className="text-cyan-300">BaseProviderAdapter</code>.
          </p>
        </div>
        <Button variant="secondary" size="sm" loading={loading} onClick={onRefreshLive} icon={<RefreshCw className="h-3.5 w-3.5" />}>
          Sync Live Models
        </Button>
      </GlassCard>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {providers.map((p) => (
          <GlassCard key={p.id} hover className="flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <StatusDot active={p.configured} />
                  <div>
                    <h3 className="text-base font-semibold text-white">{p.name}</h3>
                    <code className="font-mono text-[10px] text-slate-400">{p.envKey}</code>
                  </div>
                </div>
                <Badge tone={p.configured ? 'emerald' : 'slate'}>
                  {p.configured ? 'Configured' : 'Not configured'}
                </Badge>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-slate-300">{p.description}</p>
              {p.notes && <p className="mt-1.5 text-[11px] text-amber-200/80">{p.notes}</p>}

              <div className="mt-3 flex flex-wrap gap-1.5">
                {p.modalities.text && <Badge tone="cyan">Text</Badge>}
                {p.modalities.streaming && <Badge tone="cyan">Stream</Badge>}
                {p.modalities.vision && <Badge tone="purple">Vision</Badge>}
                {p.modalities.video && <Badge tone="purple">Video Frames</Badge>}
                {p.modalities.videoGen && <Badge tone="purple">Video Gen</Badge>}
                {p.modalities.audioIn && <Badge tone="emerald">Audio STT</Badge>}
                {p.modalities.audioOut && <Badge tone="emerald">Audio TTS</Badge>}
                {p.adapterType === 'stub' && <Badge tone="amber">Catalog Stub</Badge>}
              </div>
            </div>

            <div className="space-y-2 border-t border-white/[0.07] pt-3">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Models ({p.models.length})</span>
                <span className="font-mono uppercase">{p.modelsSource}</span>
              </div>
              <div className="max-h-24 space-y-1 overflow-y-auto pr-1">
                {p.models.map((m) => (
                  <div key={m.id} className="flex items-center justify-between text-[11px]">
                    <span className="truncate pr-2 font-mono text-slate-200">{m.id}</span>
                    <span className="shrink-0 text-slate-500">
                      {m.pricingPer1M ? `$${m.pricingPer1M.input}/${m.pricingPer1M.output}` : 'n/a'}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between pt-1 text-[11px]">
                <span className="flex items-center gap-1 text-slate-500">
                  <ShieldCheck className="h-3 w-3" /> Server-side only
                </span>
                <a
                  href={p.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                >
                  Docs <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </GlassCard>
        ))}
      </div>
    </div>
  );
}
