import type { ReactNode } from 'react';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '#components/ui/empty';

interface PanelMessageProps {
  children?: ReactNode;
  title: string;
}

/** What a tab says in place of its content. */
export function PanelMessage({ children, title }: PanelMessageProps) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {children ? <EmptyDescription>{children}</EmptyDescription> : null}
      </EmptyHeader>
    </Empty>
  );
}
