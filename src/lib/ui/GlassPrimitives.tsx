import React from 'react';

interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  tone?: 'default' | 'emerald' | 'sky' | 'amber' | 'rose';
}

const TONE_CLASSES: Record<NonNullable<GlassCardProps['tone']>, string> = {
  default: 'border-white/[0.09]',
  emerald: 'border-emerald-400/25 bg-emerald-950/25',
  sky: 'border-sky-400/25 bg-sky-950/25',
  amber: 'border-amber-400/35 bg-amber-950/30',
  rose: 'border-rose-400/35 bg-rose-950/30',
};

export const GlassCard: React.FC<GlassCardProps> = ({
  elevated = false,
  tone = 'default',
  className = '',
  children,
  ...rest
}) => (
  <div
    className={`rounded-glass ${elevated ? 'nim-glass-elevated' : 'nim-glass-card'} ${TONE_CLASSES[tone]} ${className}`}
    {...rest}
  >
    {children}
  </div>
);

interface GlassPillProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'emerald' | 'sky' | 'amber' | 'rose' | 'indigo';
}

const PILL_TONES: Record<NonNullable<GlassPillProps['tone']>, string> = {
  neutral: 'bg-white/[0.07] text-slate-300 border-white/[0.10]',
  emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  sky: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
  amber: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
  rose: 'bg-rose-500/15 text-rose-200 border-rose-400/35',
  indigo: 'bg-indigo-500/15 text-indigo-200 border-indigo-400/30',
};

export const GlassPill: React.FC<GlassPillProps> = ({
  tone = 'neutral',
  className = '',
  children,
  ...rest
}) => (
  <span
    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium nim-label ${PILL_TONES[tone]} ${className}`}
    {...rest}
  >
    {children}
  </span>
);
