import { useEffect, useRef } from 'react';

export function InteractiveBackground() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    let targetX = 50;
    let targetY = 30;
    let currentX = 50;
    let currentY = 30;

    const onMove = (e: PointerEvent) => {
      targetX = (e.clientX / window.innerWidth) * 100;
      targetY = (e.clientY / window.innerHeight) * 100;
    };

    const tick = () => {
      currentX += (targetX - currentX) * 0.08;
      currentY += (targetY - currentY) * 0.08;
      el.style.setProperty('--pw-mx', `${currentX.toFixed(2)}%`);
      el.style.setProperty('--pw-my', `${currentY.toFixed(2)}%`);
      el.style.setProperty('--pw-px', `${((currentX - 50) * 0.45).toFixed(2)}px`);
      el.style.setProperty('--pw-py', `${((currentY - 50) * 0.45).toFixed(2)}px`);
      rafId = requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-slate-50 transition-colors duration-300 dark:bg-slate-950"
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
        className="absolute inset-0 transition-opacity duration-300"
        style={{
          background:
            'radial-gradient(640px circle at var(--pw-mx) var(--pw-my), rgba(16, 185, 129, 0.14), rgba(13, 148, 136, 0.06) 40%, transparent 72%)',
        }}
      />

      {/* Ambient top-right emerald aura with parallax */}
      <div
        className="absolute -right-28 -top-28 h-[460px] w-[460px] rounded-full blur-3xl opacity-50 dark:opacity-30"
        style={{
          background:
            'radial-gradient(circle, rgba(16, 185, 129, 0.24) 0%, rgba(13, 148, 136, 0.08) 60%, transparent 80%)',
          transform: 'translate3d(var(--pw-px), var(--pw-py), 0)',
        }}
      />

      {/* Ambient bottom-left teal/indigo aura with counter-parallax */}
      <div
        className="absolute -bottom-32 -left-24 h-[440px] w-[440px] rounded-full blur-3xl opacity-45 dark:opacity-25"
        style={{
          background:
            'radial-gradient(circle, rgba(13, 148, 136, 0.22) 0%, rgba(2, 132, 199, 0.08) 60%, transparent 80%)',
          transform: 'translate3d(calc(var(--pw-px) * -0.8), calc(var(--pw-py) * -0.8), 0)',
        }}
      />
    </div>
  );
}
