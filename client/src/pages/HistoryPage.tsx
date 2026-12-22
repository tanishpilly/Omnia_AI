import React, { useState } from 'react';
import { Clock, ExternalLink, Trash2 } from 'lucide-react';
import type { HistoryItem, HistoryItemType } from '../types/omnia';
import { formatCostUsd, formatLatency, formatRelativeTime } from '../lib/format';
import { GlassCard } from '../components/ui/GlassCard';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/Feedback';

interface HistoryPageProps {
  items: HistoryItem[];
  onReopen: (item: HistoryItem) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

const FILTERS: { id: 'all' | HistoryItemType; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'chat', label: 'Chat' },
  { id: 'arena', label: 'Arena' },
  { id: 'summarise', label: 'Summaries' },
  { id: 'image', label: 'Image' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
];

export function HistoryPage({ items, onReopen, onDelete, onClearAll }: HistoryPageProps) {
  const [filter, setFilter] = useState<'all' | HistoryItemType>('all');
  const filtered = filter === 'all' ? items : items.filter((item) => item.type === filter);

  return (
    <div className="space-y-5">
      <GlassCard className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Clock className="h-5 w-5 text-cyan-400" />
            Session History
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Persisted locally in your browser's <code className="text-cyan-300">localStorage</code>. Reopen or delete any session.
          </p>
        </div>
        <Button variant="danger" size="sm" disabled={items.length === 0} onClick={onClearAll} icon={<Trash2 className="h-3.5 w-3.5" />}>
          Clear All
        </Button>
      </GlassCard>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              filter === f.id
                ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Clock className="h-6 w-6" />}
          title="No saved history matching this filter"
          description="Prompts, Model Arena comparisons, summaries, and multimodal sessions are stored automatically in localStorage."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <GlassCard key={item.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={item.type === 'arena' ? 'purple' : item.type === 'summarise' ? 'emerald' : 'cyan'}>
                    {item.type}
                  </Badge>
                  <span className="truncate text-sm font-semibold text-white">{item.title}</span>
                  <span className="text-[11px] text-slate-500">{formatRelativeTime(item.timestamp)}</span>
                </div>
                <p className="line-clamp-2 text-xs text-slate-400">{item.responsePreview}</p>
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
                  {item.meta?.model && <span className="font-mono text-slate-300">{item.meta.model}</span>}
                  {item.meta?.latencyMs !== undefined && <span>{formatLatency(item.meta.latencyMs)}</span>}
                  {item.meta?.estimatedCostUsd !== undefined && <span>{formatCostUsd(item.meta.estimatedCostUsd)}</span>}
                  {item.meta?.wordCount !== undefined && (
                    <span>
                      {item.meta.wordCount} / {item.meta.targetWordLimit} words
                    </span>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {['chat', 'arena', 'summarise'].includes(item.type) && (
                  <Button variant="secondary" size="sm" onClick={() => onReopen(item)} icon={<ExternalLink className="h-3.5 w-3.5" />}>
                    Reopen
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => onDelete(item.id)} icon={<Trash2 className="h-3.5 w-3.5" />} />
              </div>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
