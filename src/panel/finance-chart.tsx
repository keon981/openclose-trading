import { useEffect, useRef } from 'react';

interface FinanceChartProps {
  /** Draws the chart in the element it is given, which it fills. */
  create: (container: HTMLElement) => { destroy: () => void };
}

/** A place for one of the chart library's small charts. It is drawn anew when `create` changes. */
export function FinanceChart({ create }: FinanceChartProps) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) {
      return;
    }
    const chart = create(container.current);
    return () => chart.destroy();
  }, [create]);

  return <div className="size-full" ref={container} />;
}
