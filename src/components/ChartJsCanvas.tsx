import { useEffect, useRef } from 'react';
import Chart, { type ChartConfiguration, type ChartType } from 'chart.js/auto';

interface ChartJsCanvasProps<T extends ChartType = ChartType> {
  config: ChartConfiguration<T>;
  className?: string;
  height?: number;
}

export function ChartJsCanvas<T extends ChartType>({
  config,
  className = '',
  height = 240,
}: ChartJsCanvasProps<T>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const chartTypeRef = useRef<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (chartRef.current && chartTypeRef.current === config.type) {
      chartRef.current.data = config.data as ChartConfiguration['data'];
      if (config.options) {
        chartRef.current.options = {
          ...(config.options as Record<string, unknown>),
          animation: false,
        } as NonNullable<ChartConfiguration['options']>;
      }
      chartRef.current.update('none');
      return;
    }

    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    const mountConfig: ChartConfiguration = {
      ...(config as ChartConfiguration),
      options: {
        ...((config.options as Record<string, unknown>) ?? {}),
        animation: prefersReduced ? false : { duration: 150 },
      } as NonNullable<ChartConfiguration['options']>,
    };

    chartRef.current = new Chart(canvas, mountConfig);
    chartTypeRef.current = config.type;
  }, [config]);

  useEffect(() => {
    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
        chartTypeRef.current = null;
      }
    };
  }, []);

  return (
    <div className={`relative w-full ${className}`} style={{ height }}>
      <canvas ref={canvasRef} />
    </div>
  );
}

