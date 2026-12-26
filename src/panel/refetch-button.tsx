import { RefreshCwIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '#components/ui/button';

interface RefetchButtonProps {
  /** Not called once the button is gone: another stock or report may be in its place. */
  onDone?: () => void;
  /** Gets everything again from its source. */
  refetch: () => Promise<void>;
}

/** Gets what a tab shows again. What it shows stays when that fails, with the reason beside it. */
export function RefetchButton({ onDone, refetch }: RefetchButtonProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const isShown = useRef(false);

  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);

  const start = async (): Promise<void> => {
    setIsBusy(true);
    setFailure('');
    try {
      await refetch();
      if (isShown.current) {
        onDone?.();
      }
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
