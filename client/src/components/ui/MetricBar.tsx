import React from 'react';

interface MetricBarProps {
  label: string;
  valueLabel: string;
  ratio: number; // 0..1
  color?: 'cyan' | 'purple' | 'emerald' | 'amber';
}

const colorMap = {
  cyan: 'from-cyan-500 to-sky-400',
  purple: 'from-violet-500 to-fuchsia-400',
  emerald: 'from-emerald-500 to-teal-400',
  amber: 'from-amber-500 to-orange-400',
};

export function MetricBar({ label, valueLabel, ratio, color = 'cyan' }: MetricBarProps) {
  const pct = Math.max(4, Math.min(100, Math.round(ratio * 100)));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="truncate pr-2 font-mono text-slate-300">{label}</span>
        <span className="shrink-0 font-medium text-slate-100">{valueLabel}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
        <div
          className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${colorMap[color]}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
