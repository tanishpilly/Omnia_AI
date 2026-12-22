import React from 'react';
import {
  AlignLeft,
  ArrowRight,
  Cpu,
  Film,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Mic,
  Route,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { HealthResponse, HistoryItem, PageId, ProviderInfo } from '../types/omnia';
import { GlassCard } from '../components/ui/GlassCard';
import { Badge, StatusDot } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/Feedback';
import { formatRelativeTime } from '../lib/format';

interface DashboardProps {
  providers: ProviderInfo[];
  summary: { total: number; configured: number; textReady: number; visionReady: number; videoReady: number };
  health: HealthResponse | null;
  history: HistoryItem[];
  onNavigate: (page: PageId) => void;
}

const STUDIO_CARDS: { id: PageId; title: string; desc: string; icon: React.ReactNode; tag: string; tone: 'cyan' | 'purple' | 'emerald' }[] = [
  {
    id: 'chat',
    title: 'AI Chat',
    desc: 'Multi-provider chat with live streaming, fallback visibility, copy and regenerate.',
    icon: <MessageSquare className="h-5 w-5" />,
    tag: 'Text + Stream',
    tone: 'cyan',
  },
  {
    id: 'arena',
    title: 'Model Arena & Jury',
    desc: 'Fire one prompt to 3 Groq models concurrently with consensus & disagreement analysis.',
    icon: <Layers className="h-5 w-5" />,
    tag: 'Flagship',
    tone: 'purple',
  },
  {
    id: 'smartroute',
    title: 'SmartRoute',
    desc: 'Explainable routing across cheapest, fastest, best quality, and balanced strategies.',
    icon: <Route className="h-5 w-5" />,
    tag: 'Explainable AI',
    tone: 'cyan',
  },
  {
    id: 'summarise',
    title: 'Summarisation',
    desc: 'Precision word-limit summaries (25–500 words) targeting within ±10% accuracy.',
    icon: <AlignLeft className="h-5 w-5" />,
    tag: 'Controlled',
    tone: 'emerald',
  },
  {
    id: 'audio',
    title: 'Audio Studio',
    desc: 'Browser speech dictation, live captions, and natural text-to-speech playback.',
    icon: <Mic className="h-5 w-5" />,
    tag: 'Browser Native',
    tone: 'emerald',
  },
  {
    id: 'image',
    title: 'Image Studio',
    desc: 'Upload images for real multimodal Q&A powered by Gemini Vision when configured.',
    icon: <ImageIcon className="h-5 w-5" />,
    tag: 'Gemini Vision',
    tone: 'purple',
  },
  {
    id: 'video',
    title: 'Video Studio',
    desc: 'Extract representative frames via HTML5 canvas and analyze them with Gemini.',
    icon: <Film className="h-5 w-5" />,
    tag: 'Frame Analysis',
    tone: 'purple',
  },
  {
    id: 'providers',
    title: 'Provider Hub',
    desc: 'Inspect all 12 provider integrations, configuration status, and model catalogs.',
    icon: <Cpu className="h-5 w-5" />,
    tag: 'Modular Adapters',
    tone: 'cyan',
  },
];

export function Dashboard({ providers, summary, health, history, onNavigate }: DashboardProps) {
  const configuredModels = providers
    .filter((p) => p.configured)
    .reduce((acc, p) => acc + p.models.length, 0);

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-white/[0.09] bg-gradient-to-br from-obsidian-850 via-obsidian-900 to-indigo-950/60 p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-cyan-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-violet-500/15 blur-3xl" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <Badge tone="cyan" className="mb-3">
              <Sparkles className="h-3 w-3" /> PolyGen Multimodal Intelligence Platform
            </Badge>
            <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              OMNIA AI — <span className="omnia-gradient-text">One Intelligence</span>
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:text-base">
              Compare models concurrently with the <strong className="text-white">Model Jury</strong>, route requests
              transparently with <strong className="text-white">SmartRoute</strong>, and orchestrate text, audio,
              image, and video understanding from one unified dark command deck.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button onClick={() => onNavigate('arena')} icon={<Layers className="h-4 w-4" />}>
                Launch Model Arena
              </Button>
              <Button variant="secondary" onClick={() => onNavigate('chat')} icon={<MessageSquare className="h-4 w-4" />}>
                Open AI Chat
              </Button>
              <Button variant="ghost" onClick={() => onNavigate('providers')}>
                Configure Providers <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:min-w-[290px]">
            <GlassCard padding="sm" className="bg-obsidian-950/60">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Providers Ready</div>
              <div className="mt-1 text-2xl font-bold text-white">
                {summary.configured}
                <span className="text-sm font-normal text-slate-500"> / {summary.total || 12}</span>
              </div>
              <div className="mt-1 text-[11px] text-cyan-300">Server-side keys only</div>
            </GlassCard>
            <GlassCard padding="sm" className="bg-obsidian-950/60">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Active Models</div>
              <div className="mt-1 text-2xl font-bold text-white">{configuredModels}</div>
              <div className="mt-1 text-[11px] text-violet-300">Across ready providers</div>
            </GlassCard>
            <GlassCard padding="sm" className="bg-obsidian-950/60">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Multimodal</div>
              <div className="mt-1 text-sm font-semibold text-white">
                {health?.capabilities.visionImage ? 'Vision Active' : 'Audio Ready'}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                {health?.capabilities.visionImage ? 'Gemini Vision online' : 'Add GEMINI_API_KEY'}
              </div>
            </GlassCard>
            <GlassCard padding="sm" className="bg-obsidian-950/60">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Saved Sessions</div>
              <div className="mt-1 text-2xl font-bold text-white">{history.length}</div>
              <div className="mt-1 text-[11px] text-emerald-300">LocalStorage persisted</div>
            </GlassCard>
          </div>
        </div>
      </div>

      {/* Zero-key setup notice */}
      {summary.configured === 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <div className="text-sm font-semibold text-amber-100">
                No AI provider keys detected in server environment yet
              </div>
              <p className="mt-0.5 text-xs text-amber-200/80">
                Copy <code className="rounded bg-black/30 px-1">.env.example</code> to{' '}
                <code className="rounded bg-black/30 px-1">.env</code>, add{' '}
                <code className="rounded bg-black/30 px-1">GROQ_API_KEY</code> (for Chat, Arena, Summarisation) and{' '}
                <code className="rounded bg-black/30 px-1">GEMINI_API_KEY</code> (for Image & Video Studios), then restart the backend. Audio Studio works immediately without any key.
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('providers')}>
            View Setup
          </Button>
        </div>
      )}

      {/* Studios grid */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Studios & Capabilities</h3>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STUDIO_CARDS.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onNavigate(card.id)}
              className="glass-panel-hover group flex flex-col justify-between p-5 text-left"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gradient-to-br from-cyan-500/15 to-violet-500/15 text-cyan-300 transition group-hover:scale-105">
                    {card.icon}
                  </div>
                  <Badge tone={card.tone}>{card.tag}</Badge>
                </div>
                <h4 className="mt-4 text-base font-semibold text-white">{card.title}</h4>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{card.desc}</p>
              </div>
              <div className="mt-4 flex items-center gap-1 text-xs font-medium text-cyan-300 opacity-80 group-hover:opacity-100">
                Open studio <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Bottom 2-col: Provider Status & Recent Activity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <GlassCard>
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">Provider Status</h3>
            <button
              type="button"
              onClick={() => onNavigate('providers')}
              className="text-xs font-medium text-cyan-300 hover:underline"
            >
              Manage all 12 →
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {providers.slice(0, 8).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-obsidian-900/60 px-3 py-2.5"
              >
                <span className="flex items-center gap-2 text-sm text-slate-200">
                  <StatusDot active={p.configured} />
                  {p.name}
                </span>
                <span className={`text-[11px] ${p.configured ? 'text-emerald-300' : 'text-slate-500'}`}>
                  {p.configured ? 'Configured' : 'Not set'}
                </span>
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard>
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">Recent Activity</h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-cyan-300 hover:underline"
            >
              Open history →
            </button>
          </div>
          {history.length === 0 ? (
            <EmptyState
              icon={<Sparkles className="h-5 w-5" />}
              title="No sessions yet"
              description="Your real prompts, model arena comparisons, and summaries will appear here automatically."
              action={
                <Button size="sm" variant="secondary" onClick={() => onNavigate('audio')}>
                  Try Audio Studio (No Key Needed)
                </Button>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {history.slice(0, 5).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate('history')}
                  className="flex w-full items-start justify-between gap-3 rounded-xl border border-white/[0.06] bg-obsidian-900/60 px-3.5 py-2.5 text-left transition hover:border-omnia-cyan/30"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Badge tone={item.type === 'arena' ? 'purple' : item.type === 'summarise' ? 'emerald' : 'cyan'}>
                        {item.type}
                      </Badge>
                      <span className="truncate text-sm font-medium text-slate-100">{item.title}</span>
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-400">{item.responsePreview}</p>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-500">{formatRelativeTime(item.timestamp)}</span>
                </button>
              ))}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
