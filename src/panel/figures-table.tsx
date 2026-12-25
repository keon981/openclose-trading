import { cn } from 'cn';
import type { ReactNode } from 'react';
import { Table } from '#components/ui/table';

interface FiguresTableProps {
  children: ReactNode;
  className?: string;
  /** Called when its end is about to scroll into view. */
  onEndReach?: () => void;
}

const END_DISTANCE = 400;

/** A dense table of figures, which scrolls under its header when it is given a height. */
export function FiguresTable({ children, className, onEndReach }: FiguresTableProps) {
  return (
    <div
      className={cn('overflow-auto *:data-[slot=table-container]:overflow-visible', className)}
      onScroll={({ currentTarget: { clientHeight, scrollHeight, scrollTop } }) => {
        if (scrollHeight - scrollTop - clientHeight < END_DISTANCE) {
          onEndReach?.();
        }
      }}
    >
      <Table className="tabular-nums [&_:is(td,th)]:h-7 [&_:is(td,th)]:py-0 [&_:is(td,th):not(:first-child)]:text-right [&_thead]:sticky [&_thead]:top-0 [&_thead]:bg-background">
        {children}
      </Table>
    </div>
  );
}
