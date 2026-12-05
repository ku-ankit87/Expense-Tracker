/* From Uiverse.io by hadjer_1061 - https://uiverse.io/hadjer_1061/sour-rabbit-95
   MIT License, Copyright (c) hadjer_1061 (ApexAssets) */

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Flame } from 'lucide-react';
import { formatMoney } from '../lib/api';

interface BudgetSliderProps {
  budget: number;
  spent: number;
  currency: string;
  min?: number;
  max?: number;
  step?: number;
  compact?: boolean;
  saving?: boolean;
  onCommit: (newBudget: number) => void;
}

export function BudgetSlider({
  budget,
  spent,
  currency,
  min = 0,
  max = 100000,
  step = 500,
  compact = false,
  saving = false,
  onCommit,
}: BudgetSliderProps) {
  const [draft, setDraft] = useState(budget);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!isDragging) {
      setDraft(budget);
    }
  }, [budget, isDragging]);

  const effectiveMax = Math.max(max, Math.ceil(draft / 10000) * 10000);
  const sliderRatio = effectiveMax > min ? ((draft - min) / (effectiveMax - min)) * 100 : 0;

  const usagePct = draft > 0 ? (spent / draft) * 100 : spent > 0 ? 100 : 0;
  const remaining = draft - spent;

  let statusKey: 'on-track' | 'approaching' | 'exceeded' = 'on-track';
  let statusLabel = 'On Track';
  let accentHex = '#059669';
  let glowRgba = 'rgba(5, 150, 105, 0.2)';
  let textTone = 'text-emerald-700 dark:text-emerald-400';

  if (usagePct >= 100) {
    statusKey = 'exceeded';
    statusLabel = 'Budget Exceeded';
    accentHex = '#dc2626';
    glowRgba = 'rgba(220, 38, 38, 0.22)';
    textTone = 'text-red-700 dark:text-red-400';
  } else if (usagePct >= 75) {
    statusKey = 'approaching';
    statusLabel = 'Approaching Limit';
    accentHex = '#d97706';
    glowRgba = 'rgba(217, 119, 6, 0.22)';
    textTone = 'text-amber-700 dark:text-amber-400';
  }

  const handleRelease = () => {
    setIsDragging(false);
    if (draft !== budget) {
      onCommit(draft);
    }
  };

  return (
    <div
      className={`pw-budget-slider-card border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${
        compact ? 'p-4 sm:p-5' : 'p-6'
      }`}
      style={
        {
          '--pw-slider-accent': accentHex,
          '--pw-slider-glow': glowRgba,
        } as React.CSSProperties
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Monthly Budget Target</span>
            <span aria-hidden="true">·</span>
            <span>{saving ? 'Saving...' : 'Synced to account'}</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="font-mono-num text-2xl font-bold text-slate-900 dark:text-white">
              {formatMoney(draft, currency)}
            </span>
            <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
              {usagePct.toFixed(1)}% utilized
            </span>
          </div>
        </div>

        <div
          className={`flex items-center gap-1.5 text-xs font-semibold ${textTone} ${
            statusKey !== 'on-track' ? 'pw-budget-slider-alert-subtle' : ''
          }`}
        >
          {statusKey === 'exceeded' ? (
            <Flame className="h-4 w-4 shrink-0" />
          ) : statusKey === 'approaching' ? (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{statusLabel}</span>
        </div>
      </div>

      {/* Interactive Uiverse-inspired stepped slider */}
      <div className="pw-budget-slider-track-wrap mt-3">
        <div className="pw-budget-slider-rail">
          <div
            className="pw-budget-slider-fill"
            data-status={statusKey}
            style={{ width: `${Math.min(100, Math.max(0, sliderRatio))}%` }}
          />
          <div
            className={`pw-budget-slider-tooltip font-mono-num bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-900 ${
              isDragging ? 'opacity-100' : 'opacity-90'
            }`}
            style={{ left: `${Math.min(96, Math.max(4, sliderRatio))}%` }}
          >
            {formatMoney(draft, currency)}
          </div>
        </div>
        <input
          type="range"
          min={min}
          max={effectiveMax}
          step={step}
          value={draft}
          aria-label="Monthly budget slider in rupees"
          className="pw-budget-slider-input"
          onMouseDown={() => setIsDragging(true)}
          onTouchStart={() => setIsDragging(true)}
          onChange={(e) => {
            setIsDragging(true);
            setDraft(Number(e.target.value));
          }}
          onMouseUp={handleRelease}
          onTouchEnd={handleRelease}
          onKeyUp={(e) => {
            if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
              onCommit(draft);
            }
          }}
          onBlur={handleRelease}
        />
      </div>

      <div className="mt-1 flex items-center justify-between text-[11px] font-mono-num text-slate-400 dark:text-slate-500">
        <span>{formatMoney(min, currency)}</span>
        <span>{formatMoney(Math.round(effectiveMax / 2), currency)}</span>
        <span>{formatMoney(effectiveMax, currency)}</span>
      </div>

      {/* Warning & Quick preset steps */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="text-xs text-slate-600 dark:text-slate-400">
          {remaining >= 0 ? (
            <>
              Remaining:{' '}
              <span className="font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
                {formatMoney(remaining, currency)}
              </span>
            </>
          ) : (
            <span className="font-medium text-red-700 dark:text-red-400">
              Exceeded by{' '}
              <span className="font-mono-num font-semibold">
                {formatMoney(Math.abs(remaining), currency)}
              </span>{' '}
              — consider raising target or curbing discretionary spend.
            </span>
          )}
        </div>

        {!compact && (
          <div className="flex items-center gap-1.5">
            {[20000, 30000, 50000, 75000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setDraft(preset);
                  onCommit(preset);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium font-mono-num transition-colors whitespace-nowrap shrink-0 ${
                  draft === preset
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {formatMoney(preset, currency)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
