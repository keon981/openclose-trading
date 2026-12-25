import { useEffect, useState } from 'react';
import { fetch } from 'void/client';
import { unwrap } from '../rpc/envelope.ts';
import { formatNumber } from './figures.ts';

const CHECK_EVERY = 60_000;
/** Both exchanges' three reports of today, which come out over the afternoon and evening. */
const REPORTS_A_DAY = 6;

/** Has the server collect the market data, and says so while history is still coming in. */
export function CollectionNote() {
  const [missing, setMissing] = useState(0);

  useEffect(() => {
    const check = async (): Promise<void> => {
      const { missingReports } = unwrap(await fetch('/api/start-collection', { method: 'POST' }));
      setMissing(missingReports);
    };
    const start = (): void => {
      check().catch((error: unknown) => console.error('Collecting did not start:', error));
    };
    start();
    const timer = setInterval(start, CHECK_EVERY);
    return () => clearInterval(timer);
  }, []);

  return missing > REPORTS_A_DAY ? (
    <span className="text-xs text-muted-foreground">
      歷史資料補抓中，還有 {formatNumber(missing)} 份日報
    </span>
  ) : null;
}
