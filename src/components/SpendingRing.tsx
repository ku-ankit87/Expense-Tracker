import { useEffect, useMemo, useRef, useState } from 'react';
import { formatMoney } from '../lib/api';

interface SpendingRingProps {
  spent: number;
  budget: number;
  percentage: number;
  remaining: number;
  periodLabel: string;
  currency: string;
}

export function SpendingRing({
  spent,
  budget,
  percentage,
  remaining,
  periodLabel,
  currency,
}: SpendingRingProps) {
  const [animProgress, setAnimProgress] = useState(0);
  const prevValues = useRef({ spent: 0, pct: 0 });

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setAnimProgress(1);
      prevValues.current = { spent, pct: percentage };
      return;
    }

    let rafId = 0;
    const duration = 850;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setAnimProgress(eased);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevValues.current = { spent, pct: percentage };
      }
    };

    setAnimProgress(0);
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [spent, percentage]);

  const displaySpent = Math.round(spent * animProgress);
  const displayPct = Number((percentage * animProgress).toFixed(2));

  const size = 276;
  const center = size / 2;
  const radius = 102;
  const circumference = 2 * Math.PI * radius;

  const visualPct = Math.min(100, Math.max(0, displayPct));
  const spentOffset = circumference - (visualPct / 100) * circumference;

  const statusTone = useMemo(() => {
    if (percentage >= 100) {
      return {
        label: 'Over Budget',
        strokeId: 'pwSpentDanger',
        badgeText: 'text-red-700 dark:text-red-400',
        glow: 'rgba(220, 38, 38, 0.24)',
      };
    }
    if (percentage >= 75) {
      return {
        label: 'Approaching Limit',
        strokeId: 'pwSpentAmber',
        badgeText: 'text-amber-700 dark:text-amber-400',
        glow: 'rgba(217, 119, 6, 0.24)',
      };
    }
    return {
      label: 'On Track',
      strokeId: 'pwSpentContrast',
      badgeText: 'text-emerald-700 dark:text-emerald-400',
      glow: 'rgba(13, 148, 136, 0.22)',
    };
  }, [percentage]);

  // Orbital tick marks around the outer circumference
  const ticks = useMemo(() => {
    const items: Array<{ x1: number; y1: number; x2: number; y2: number; major: boolean }> = [];
    for (let i = 0; i < 36; i++) {
      const angle = (i * 10 * Math.PI) / 180;
      const major = i % 3 === 0;
      const rIn = major ? 123 : 125;
      const rOut = 130;
      items.push({
        x1: center + Math.cos(angle) * rIn,
        y1: center + Math.sin(angle) * rIn,
        x2: center + Math.cos(angle) * rOut,
        y2: center + Math.sin(angle) * rOut,
        major,
      });
    }
    return items;
  }, [center]);

  return (
    <div className="relative flex items-center justify-center select-none">
      {/* Subtle plasma halo */}
      <div
        className="pw-ring-plasma-halo pointer-events-none absolute h-60 w-60 rounded-full blur-2xl"
        style={{
          background: `radial-gradient(circle, ${statusTone.glow} 0%, rgba(16, 185, 129, 0.12) 55%, transparent 78%)`,
        }}
        aria-hidden="true"
      />

      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="relative z-10 overflow-visible"
        role="img"
        aria-label={`Spending progress: ${formatMoney(spent, currency)} spent, ${percentage.toFixed(2)}% of ${periodLabel} budget`}
      >
        <defs>
          {/* Remaining portion: Emerald -> Teal */}
          <linearGradient id="pwRemainingEmerald" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#10b981" />
            <stop offset="100%" stopColor="#0d9488" />
          </linearGradient>

          {/* Spent portion (On Track): Warm Coral/Amber contrast against emerald */}
          <linearGradient id="pwSpentContrast" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f97316" />
            <stop offset="55%" stopColor="#fb7185" />
            <stop offset="100%" stopColor="#e11d48" />
          </linearGradient>

          {/* Spent portion (Approaching Limit) */}
          <linearGradient id="pwSpentAmber" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#ea580c" />
          </linearGradient>

          {/* Spent portion (Over Budget) */}
          <linearGradient id="pwSpentDanger" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ef4444" />
            <stop offset="100%" stopColor="#b91c1c" />
          </linearGradient>

          {/* Orbital plasma gradient */}
          <linearGradient id="pwOrbitArc" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.7" />
            <stop offset="50%" stopColor="#059669" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#f97316" stopOpacity="0.65" />
          </linearGradient>
        </defs>

        {/* Outer rotating orbital ring 1 (clockwise) */}
        <g className="pw-ring-orbit-slow">
          <circle
            cx={center}
            cy={center}
            r={132}
            fill="none"
            stroke="url(#pwOrbitArc)"
            strokeWidth="1.5"
            strokeDasharray="48 28 14 28"
            strokeLinecap="round"
            opacity="0.7"
          />
          <circle cx={center + 132} cy={center} r="3" fill="#0d9488" opacity="0.85" />
          <circle cx={center - 132} cy={center} r="2.5" fill="#f97316" opacity="0.75" />
        </g>

        {/* Outer tick ring (counter-clockwise) */}
        <g className="pw-ring-orbit-reverse" opacity="0.45">
          {ticks.map((t, i) => (
            <line
              key={i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke="currentColor"
              className={t.major ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400 dark:text-slate-600'}
              strokeWidth={t.major ? 1.5 : 1}
              strokeLinecap="round"
            />
          ))}
        </g>

        {/* Inner subtle orbital ring */}
        <circle
          cx={center}
          cy={center}
          r={83}
          fill="none"
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
          strokeWidth="1"
          strokeDasharray="4 6"
        />

        {/* Remaining Budget full base ring (Emerald / Teal) */}
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="url(#pwRemainingEmerald)"
          strokeWidth="16"
          opacity="0.24"
        />

        {/* Remaining active ring arc */}
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="url(#pwRemainingEmerald)"
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={0}
          transform={`rotate(-90 ${center} ${center})`}
          opacity="0.32"
        />

        {/* Spent portion arc (animated from 0 to actual percentage) */}
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={`url(#${statusTone.strokeId})`}
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={spentOffset}
          transform={`rotate(-90 ${center} ${center})`}
          style={{
            filter: `drop-shadow(0 0 8px ${statusTone.glow})`,
          }}
        />
      </svg>

      {/* Center crisp readout */}
      <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center px-6 text-center">
        <span className="text-[11px] font-medium tracking-wide text-slate-500 dark:text-slate-400">
          {periodLabel} Spent
        </span>
        <div className="font-mono-num mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-[28px]">
          {formatMoney(displaySpent, currency)}
        </div>
        <div className="font-mono-num mt-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
          {displayPct.toFixed(2)}% of budget
        </div>
        <div className={`mt-1.5 text-[11px] font-semibold ${statusTone.badgeText}`}>
          {statusTone.label}
          {remaining < 0 ? ` · Over by ${formatMoney(Math.abs(remaining), currency)}` : ''}
        </div>
      </div>
    </div>
  );
}
