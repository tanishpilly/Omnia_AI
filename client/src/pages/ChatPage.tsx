import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  MessageSquare,
  RotateCcw,
  Route,
  Send,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import type { ChatMessage, ChatResponse, HistoryItem, ProviderInfo, RoutingPreference, UserPreferences } from '../types/omnia';
import { omniaApi } from '../lib/api';
import { formatCostUsd, formatLatency, formatTokens } from '../lib/format';
import { GlassCard } from '../components/ui/GlassCard';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { CopyButton, EmptyState, ErrorBanner } from '../components/ui/Feedback';
import { MarkdownBlock } from '../components/ui/MarkdownBlock';

interface ChatTurn extends ChatMessage {
  meta?: {
    providerName?: string;
    model?: string;
    latencyMs?: number;
    usage?: { promptTokens: number; completionTokens: number; totalTokens: number } | null;
    estimatedCostUsd?: number | null;
    fallbackUsed?: boolean;
    fallbackReason?: string | null;
    routingExplanation?: string | null;
  };
}

interface ChatPageProps {
  providers: ProviderInfo[];
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onSaveHistory: (item: Omit<HistoryItem, 'id' | 'timestamp'>) => void;
  reopenPayload?: { prompt?: string; turns?: ChatTurn[] } | null;
  onClearReopen?: () => void;
}

const QUICK_PROMPTS = [
  'Explain how microservices trade off simplicity for resilience in 4 bullet points.',
  'Draft a 30-second hackathon pitch for a unified multi-model AI portal.',
  'Compare REST and Server-Sent Events for LLM streaming responses.',
];

export function ChatPage({
  providers,
  prefs,
  onUpdatePrefs,
  onSaveHistory,
  reopenPayload,
  onClearReopen,
}: ChatPageProps) {
  const textProviders = useMemo(() => providers.filter((p) => p.modalities.text), [providers]);
  const [useSmartRoute, setUseSmartRoute] = useState(false);
  const [routePref, setRoutePref] = useState<RoutingPreference>(prefs.smartRoutePreference);
  const [providerId, setProviderId] = useState(prefs.defaultProviderId);
  const [modelId, setModelId] = useState(prefs.defaultModel);
  const [systemPrompt, setSystemPrompt] = useState('You are OMNIA AI, a crisp, helpful technical assistant.');
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const selectedProvider = textProviders.find((p) => p.id === providerId) || textProviders[0];
  const models = selectedProvider?.models ?? [];

  useEffect(() => {
    if (reopenPayload) {
      if (reopenPayload.turns) setTurns(reopenPayload.turns);
      else if (reopenPayload.prompt) setInput(reopenPayload.prompt);
      onClearReopen?.();
    }
  }, [reopenPayload, onClearReopen]);

  useEffect(() => {
    if (selectedProvider && !models.some((m) => m.id === modelId)) {
      setModelId(selectedProvider.defaultModel);
    }
  }, [selectedProvider, models, modelId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, loading]);

  const sendMessage = async (promptText: string, existingTurns = turns) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    setError(null);
    setLastPrompt(trimmed);
    setLoading(true);
    setInput('');

    const userTurn: ChatTurn = { role: 'user', content: trimmed };
    const nextTurns = [...existingTurns, userTurn];
    const apiMessages: ChatMessage[] = [
      ...(systemPrompt.trim() ? [{ role: 'system' as const, content: systemPrompt.trim() }] : []),
      ...nextTurns.map((t) => ({ role: t.role, content: t.content })),
    ];

    setTurns([...nextTurns, { role: 'assistant', content: '' }]);

    const applyFinalResult = (res: ChatResponse) => {
      setTurns((prev) => {
        const updated = [...prev];
        updated[updated.length - 1] = {
          role: 'assistant',
          content: res.content,
          meta: {
            providerName: res.providerName,
            model: res.model,
            latencyMs: res.latencyMs,
            usage: res.usage,
            estimatedCostUsd: res.estimatedCostUsd,
            fallbackUsed: res.fallbackUsed,
            fallbackReason: res.fallbackReason,
            routingExplanation: res.routingDecision?.explanation || null,
          },
        };
        onSaveHistory({
          type: 'chat',
          title: trimmed.slice(0, 56),
          prompt: trimmed,
          responsePreview: res.content.slice(0, 140),
          meta: {
            provider: res.providerName,
            model: res.model,
            latencyMs: res.latencyMs,
            estimatedCostUsd: res.estimatedCostUsd,
          },
          payload: { prompt: trimmed, turns: updated },
        });
        return updated;
      });
    };

    try {
      if (prefs.enableStreaming) {
        let streamed = '';
        await omniaApi.chatStream(
          {
            providerId: useSmartRoute ? null : providerId,
            model: useSmartRoute ? null : modelId,
            smartRoutePreference: useSmartRoute ? routePref : null,
            messages: apiMessages,
          },
          {
            onToken: (token) => {
              streamed += token;
              setTurns((prev) => {
                const updated = [...prev];
                const last = updated[updated.length - 1];
                if (last && last.role === 'assistant') {
                  updated[updated.length - 1] = { ...last, content: streamed };
                }
                return updated;
              });
            },
            onDone: (res) => {
              applyFinalResult(res);
            },
          }
        );
      } else {
        const res = await omniaApi.chat({
          providerId: useSmartRoute ? null : providerId,
          model: useSmartRoute ? null : modelId,
          smartRoutePreference: useSmartRoute ? routePref : null,
          messages: apiMessages,
        });
        applyFinalResult(res);
      }
    } catch (err) {
      setTurns(nextTurns);
      setError(err instanceof Error ? err.message : 'Failed to generate response.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegenerate = () => {
    const lastUserIdx = [...turns].reverse().findIndex((t) => t.role === 'user');
    if (lastUserIdx === -1) return;
    const realIdx = turns.length - 1 - lastUserIdx;
    const prompt = turns[realIdx].content;
    void sendMessage(prompt, turns.slice(0, realIdx));
  };

  const anyTextConfigured = textProviders.some((p) => p.configured);

  return (
    <div className="grid gap-5 lg:grid-cols-[300px,1fr]">
      {/* Left config panel */}
      <GlassCard className="h-fit space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-white">Model Configuration</h3>
          <p className="mt-0.5 text-xs text-slate-400">Pick a provider manually or let SmartRoute choose.</p>
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/10 bg-obsidian-900/70 px-3 py-2.5">
          <span className="flex items-center gap-2 text-xs font-medium text-slate-200">
            <Route className="h-4 w-4 text-cyan-300" />
            SmartRoute Auto-Select
          </span>
          <input
            type="checkbox"
            checked={useSmartRoute}
            onChange={(e) => setUseSmartRoute(e.target.checked)}
            className="h-4 w-4 accent-cyan-400"
          />
        </label>

        {useSmartRoute ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Routing Preference</label>
            <select
              value={routePref}
              onChange={(e) => {
                const pref = e.target.value as RoutingPreference;
                setRoutePref(pref);
                onUpdatePrefs({ smartRoutePreference: pref });
              }}
              className="omnia-input"
            >
              <option value="balanced">Balanced</option>
              <option value="fastest">Fastest (observed latency)</option>
              <option value="cheapest">Cheapest (known pricing)</option>
              <option value="best_quality">Best Quality (catalog tier)</option>
            </select>
          </div>
        ) : (
          <>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Provider</label>
              <select
                value={providerId}
                onChange={(e) => {
                  setProviderId(e.target.value);
                  onUpdatePrefs({ defaultProviderId: e.target.value });
                }}
                className="omnia-input"
              >
                {textProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.configured ? 'Configured' : 'Not configured'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Model</label>
              <select
                value={modelId}
                onChange={(e) => {
                  setModelId(e.target.value);
                  onUpdatePrefs({ defaultModel: e.target.value });
                }}
                className="omnia-input font-mono text-xs"
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/[0.07] bg-obsidian-900/50 px-3 py-2 text-xs text-slate-300">
          <span>Enable SSE Streaming</span>
          <input
            type="checkbox"
            checked={prefs.enableStreaming}
            onChange={(e) => onUpdatePrefs({ enableStreaming: e.target.checked })}
            className="h-4 w-4 accent-cyan-400"
          />
        </label>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-300">System Prompt</label>
          <textarea
            rows={3}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className="omnia-input resize-none text-xs"
          />
        </div>

        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          disabled={turns.length === 0}
          onClick={() => {
            setTurns([]);
            setError(null);
          }}
          icon={<Trash2 className="h-3.5 w-3.5" />}
        >
          Clear Conversation
        </Button>
      </GlassCard>

      {/* Main chat area */}
      <GlassCard padding="none" className="flex min-h-[620px] flex-col overflow-hidden">
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {!anyTextConfigured && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              No text provider API keys are configured on the server yet. Add <code className="text-white">GROQ_API_KEY</code> (or another text provider key) in <code className="text-white">.env</code> to send live chat requests.
            </div>
          )}

          {turns.length === 0 ? (
            <EmptyState
              icon={<MessageSquare className="h-6 w-6" />}
              title="Start a multi-model conversation"
              description="Choose any configured provider, toggle SmartRoute, and receive real-time streamed responses with automatic fallback transparency."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  {QUICK_PROMPTS.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      onClick={() => setInput(qp)}
                      className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-left text-xs text-slate-300 transition hover:border-omnia-cyan/40 hover:text-white"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              }
            />
          ) : (
            turns.map((turn, idx) => (
              <div
                key={idx}
                className={`flex gap-3 ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {turn.role === 'assistant' && (
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500/25 to-violet-500/25 text-cyan-300 border border-white/10">
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                    turn.role === 'user'
                      ? 'bg-gradient-to-r from-cyan-600/35 to-violet-600/35 border border-cyan-400/25 text-white'
                      : 'bg-obsidian-900/85 border border-white/[0.08] text-slate-100'
                  }`}
                >
                  {turn.role === 'assistant' && turn.meta?.fallbackUsed && (
                    <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Fallback activated → <strong>{turn.meta.model}</strong>. Reason: {turn.meta.fallbackReason}
                      </span>
                    </div>
                  )}

                  {turn.role === 'assistant' && turn.meta?.routingExplanation && (
                    <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-200">
                      <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{turn.meta.routingExplanation}</span>
                    </div>
                  )}

                  {turn.content ? (
                    turn.role === 'assistant' ? (
                      <MarkdownBlock content={turn.content} />
                    ) : (
                      <p className="whitespace-pre-wrap text-sm">{turn.content}</p>
                    )
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-400" />
                      Generating response...
                    </span>
                  )}

                  {turn.role === 'assistant' && turn.content && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                        {turn.meta?.model && <Badge tone="cyan">{turn.meta.model}</Badge>}
                        {turn.meta?.latencyMs !== undefined && <span>{formatLatency(turn.meta.latencyMs)}</span>}
                        {turn.meta?.usage && <span>• {formatTokens(turn.meta.usage.totalTokens)} tok</span>}
                        {turn.meta?.estimatedCostUsd !== undefined && (
                          <span>• {formatCostUsd(turn.meta.estimatedCostUsd)}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <CopyButton text={turn.content} />
                        {idx === turns.length - 1 && (
                          <button
                            type="button"
                            onClick={handleRegenerate}
                            disabled={loading}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-slate-300 transition hover:border-omnia-cyan/40 hover:text-white disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Regenerate
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {turn.role === 'user' && (
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-slate-300 border border-white/10">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            ))
          )}

          {error && (
            <ErrorBanner
              message={error}
              hint="Check Provider Hub to confirm your API key is configured and valid."
              onRetry={lastPrompt ? () => void sendMessage(lastPrompt, turns.slice(0, -1)) : undefined}
            />
          )}
          <div ref={endRef} />
        </div>

        {/* Input bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="border-t border-white/[0.07] bg-obsidian-900/70 p-4"
        >
          <div className="flex items-end gap-2.5">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(input);
                }
              }}
              placeholder="Ask OMNIA AI anything... (Enter to send, Shift+Enter for new line)"
              className="omnia-input resize-none"
            />
            <Button type="submit" loading={loading} disabled={!input.trim()} icon={<Send className="h-4 w-4" />}>
              Send
            </Button>
          </div>
        </form>
      </GlassCard>
    </div>
  );
}
