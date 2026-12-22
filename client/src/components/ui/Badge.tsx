import React from 'react';

interface BadgeProps {
  tone?: 'cyan' | 'purple' | 'emerald' | 'amber' | 'rose' | 'slate';
  children: React.ReactNode;
  className?: string;
}

const tones = {
  cyan: 'bg-cyan-500/10 text-cyan-300 border-cyan-400/25',
  purple: 'bg-violet-500/10 text-violet-300 border-violet-400/25',
  emerald: 'bg-emerald-500/10 text-emerald-300 border-emerald-400/25',
  amber: 'bg-amber-500/10 text-amber-300 border-amber-400/25',
  rose: 'bg-rose-500/10 text-rose-300 border-rose-400/25',
  slate: 'bg-white/[0.06] text-slate-300 border-white/10',
};

export function Badge({ tone = 'slate', children, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function StatusDot({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-block h-2 w-2 rounded-full ${
        active
          ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
          : 'bg-slate-500/70'
      }`}
    />
  );
}
