import type { ReactNode } from 'react';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '#components/ui/empty';

interface PanelMessageProps {
  /** What to do about it. */
  action?: ReactNode;
  children?: ReactNode;
  title: string;
}

/** What a tab says in place of its content. */
export function PanelMessage({ action, children, title }: PanelMessageProps) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {children ? <EmptyDescription>{children}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
