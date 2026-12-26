import { RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '#components/ui/button';

interface RefetchButtonProps {
  onDone?: () => void;
  /** Gets everything again from its source. */
  refetch: () => Promise<void>;
}

/** Gets what a tab shows again. What it shows stays when that fails, with the reason beside it. */
export function RefetchButton({ onDone, refetch }: RefetchButtonProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState('');

  const start = async (): Promise<void> => {
    setIsBusy(true);
    setFailure('');
    try {
      await refetch();
      onDone?.();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '重新抓取失敗');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <>
      <Button disabled={isBusy} onClick={() => void start()} size="xs" variant="outline">
        <RefreshCwIcon className={isBusy ? 'animate-spin' : ''} data-icon="inline-start" />
        重新抓取
      </Button>
      {failure ? (
        <span className="text-xs text-destructive" role="alert">
          {failure}
        </span>
      ) : null}
    </>
  );
}
