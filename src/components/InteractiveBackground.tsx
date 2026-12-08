import { useEffect, useRef } from 'react';

export function InteractiveBackground() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
    if (prefersReduced || isCoarsePointer) return;

    let rafId = 0;
    let targetX = 50;
    let targetY = 30;
    let currentX = 50;
    let currentY = 30;

    const tick = () => {
      const dx = targetX - currentX;
      const dy = targetY - currentY;
      currentX += dx * 0.14;
      currentY += dy * 0.14;

      el.style.setProperty('--pw-mx', `${currentX.toFixed(1)}%`);
      el.style.setProperty('--pw-my', `${currentY.toFixed(1)}%`);
      el.style.setProperty('--pw-px', `${((currentX - 50) * 0.4).toFixed(1)}px`);
      el.style.setProperty('--pw-py', `${((currentY - 50) * 0.4).toFixed(1)}px`);

      if (Math.abs(dx) < 0.08 && Math.abs(dy) < 0.08) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      targetX = (e.clientX / Math.max(1, window.innerWidth)) * 100;
      targetY = (e.clientY / Math.max(1, window.innerHeight)) * 100;
      if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onMove);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-slate-50 transition-colors duration-200 dark:bg-slate-950"
      style={
        {
          '--pw-mx': '50%',
          '--pw-my': '30%',
          '--pw-px': '0px',
          '--pw-py': '0px',
        } as React.CSSProperties
      }
    >
      {/* Subtle architectural dot grid */}
      <div
        className="absolute inset-0 opacity-45 dark:opacity-30"
        style={{
          backgroundImage:
            'radial-gradient(circle, rgba(100, 116, 139, 0.24) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
        }}
      />

      {/* Interactive pointer-reactive emerald/teal spotlight */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(640px circle at var(--pw-mx) var(--pw-my), rgba(16, 185, 129, 0.12), rgba(13, 148, 136, 0.05) 42%, transparent 72%)',
        }}
      />

      {/* Ambient top-right emerald aura with compositor-only transform */}
      <div
        className="absolute -right-28 -top-28 h-[480px] w-[480px] rounded-full opacity-55 dark:opacity-30"
        style={{
          background:
            'radial-gradient(circle, rgba(16, 185, 129, 0.18) 0%, rgba(13, 148, 136, 0.07) 45%, transparent 72%)',
          transform: 'translate3d(var(--pw-px), var(--pw-py), 0)',
        }}
      />

      {/* Ambient bottom-left teal aura with counter-parallax */}
      <div
        className="absolute -bottom-32 -left-24 h-[460px] w-[460px] rounded-full opacity-50 dark:opacity-25"
        style={{
          background:
            'radial-gradient(circle, rgba(13, 148, 136, 0.16) 0%, rgba(2, 132, 199, 0.06) 45%, transparent 72%)',
          transform: 'translate3d(calc(var(--pw-px) * -0.8), calc(var(--pw-py) * -0.8), 0)',
        }}
      />
    </div>
  );
}

