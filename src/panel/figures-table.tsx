import { cn } from 'cn';
import type { ReactNode } from 'react';
import { Table } from '#components/ui/table';

interface FiguresTableProps {
  children: ReactNode;
  className?: string;
}

/** A dense table of figures, which scrolls under its header when it is given a height. */
export function FiguresTable({ children, className }: FiguresTableProps) {
  return (
    <div className={cn('overflow-auto *:data-[slot=table-container]:overflow-visible', className)}>
      <Table className="tabular-nums [&_:is(td,th)]:h-7 [&_:is(td,th)]:py-0 [&_:is(td,th):not(:first-child)]:text-right [&_thead]:sticky [&_thead]:top-0 [&_thead]:bg-background">
        {children}
      </Table>
    </div>
  );
}
