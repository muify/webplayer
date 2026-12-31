import type { ReactNode } from 'react';
import { cx } from '../utils';

interface EmptyStateProps {
  icon?: ReactNode;
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  compact?: boolean;
}

export function EmptyState({ icon, eyebrow, title, description, actions, className, compact = false }: EmptyStateProps) {
  return (
    <div className={cx('empty-state', compact && 'empty-state--compact', className)}>
      {icon ? (
        <div className="empty-state__icon" aria-hidden="true">
          {icon}
        </div>
      ) : null}
      {eyebrow ? <p className="empty-state__eyebrow">{eyebrow}</p> : null}
      <h2 className="empty-state__title">{title}</h2>
      {description ? <div className="empty-state__description">{description}</div> : null}
      {actions ? <div className="empty-state__actions">{actions}</div> : null}
    </div>
  );
}
