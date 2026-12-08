/* From Uiverse.io by hadjer_1061 - https://uiverse.io/hadjer_1061/sour-rabbit-95
   MIT License, Copyright (c) hadjer_1061 (ApexAssets) */

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Flame, Minus, Pencil, Plus } from 'lucide-react';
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
  const [editingCustom, setEditingCustom] = useState(false);
  const [customInput, setCustomInput] = useState(String(budget));

  const draftRef = useRef(budget);
  const pendingCommitRef = useRef<number | null>(null);

  useEffect(() => {
    if (pendingCommitRef.current !== null) {
      if (budget === pendingCommitRef.current || !saving) {
        pendingCommitRef.current = null;
      } else {
        return;
      }
    }
    if (!isDragging) {
      draftRef.current = budget;
      setDraft(budget);
      if (!editingCustom) {
        setCustomInput(String(budget));
      }
    }
  }, [budget, isDragging, saving, editingCustom]);

  const effectiveMax = Math.max(max, Math.ceil(Math.max(draft, budget) / 10000) * 10000);
  const clampedPct =
    effectiveMax > min ? Math.min(100, Math.max(0, ((draft - min) / (effectiveMax - min)) * 100)) : 0;

  // Center fill and tooltip accurately against the 24px (1.5rem) thumb travel
  const thumbCenterCss = `calc(${clampedPct}% + ${12 - clampedPct * 0.24}px)`;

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

  const commitValue = (nextVal: number) => {
    const clean = Math.max(min, Math.round(nextVal));
    draftRef.current = clean;
    setDraft(clean);
    setCustomInput(String(clean));
    if (clean !== budget) {
      pendingCommitRef.current = clean;
      onCommit(clean);
    }
  };

  const handleRelease = () => {
    setIsDragging(false);
    commitValue(draftRef.current);
  };

  const handleStepAdjust = (delta: number) => {
    const next = Math.max(min, draftRef.current + delta);
    commitValue(next);
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(customInput);
    if (!Number.isFinite(parsed) || parsed < min) return;
    setEditingCustom(false);
    commitValue(parsed);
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
            <span>{saving ? 'Saving...' : 'Synced across devices'}</span>
          </div>

          {editingCustom ? (
            <form onSubmit={handleCustomSubmit} className="mt-1.5 flex items-center gap-1.5">
              <input
                type="number"
                min={min}
                step="100"
                autoFocus
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                aria-label="Enter exact monthly budget"
                className="font-mono-num w-36 rounded-lg border border-emerald-500 bg-white px-2.5 py-1 text-base font-bold text-slate-900 focus:outline-none dark:bg-slate-800 dark:text-white"
              />
              <button
                type="submit"
                aria-label="Apply custom budget"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <Check className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="font-mono-num text-2xl font-bold text-slate-900 dark:text-white">
                {formatMoney(draft, currency)}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepAdjust(-step)}
                  aria-label={`Decrease budget by ${step}`}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStepAdjust(step)}
                  aria-label={`Increase budget by ${step}`}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomInput(String(draft));
                    setEditingCustom(true);
                  }}
                  aria-label="Enter exact budget amount"
                  title="Type exact amount"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              </div>
              <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                {usagePct.toFixed(1)}% utilized
              </span>
            </div>
          )}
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

      {/* Full-width overlapping rail + native range input with mobile touch isolation */}
      <div className="pw-budget-slider-track-wrap mt-2">
        <div className="pw-budget-slider-track-box">
          <div className="pw-budget-slider-rail">
            <div
              className="pw-budget-slider-fill"
              data-status={statusKey}
              style={{ width: thumbCenterCss }}
            />
            <div
              className={`pw-budget-slider-tooltip font-mono-num bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-900 ${
                isDragging ? 'opacity-100' : 'opacity-90'
              }`}
              style={{
                left: `clamp(3.25rem, ${thumbCenterCss}, calc(100% - 3.25rem))`,
              }}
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
            aria-label="Monthly budget slider"
            className="pw-budget-slider-input"
            onPointerDown={() => setIsDragging(true)}
            onTouchStart={() => setIsDragging(true)}
            onMouseDown={() => setIsDragging(true)}
            onChange={(e) => {
              const val = Number(e.target.value);
              setIsDragging(true);
              draftRef.current = val;
              setDraft(val);
              setCustomInput(String(val));
            }}
            onPointerUp={handleRelease}
            onPointerCancel={handleRelease}
            onTouchEnd={handleRelease}
            onTouchCancel={handleRelease}
            onMouseUp={handleRelease}
            onKeyUp={(e) => {
              if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
                commitValue(draftRef.current);
              }
            }}
            onBlur={() => {
              if (isDragging) {
                handleRelease();
              }
            }}
          />
        </div>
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
          <div className="flex flex-wrap items-center gap-1.5">
            {[20000, 30000, 50000, 75000, 100000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => commitValue(preset)}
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
