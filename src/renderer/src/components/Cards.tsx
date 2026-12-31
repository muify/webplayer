import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { cx } from '../utils';
import { useT } from '../i18n';
import { MoreIcon, PauseIcon, PlayIcon } from './Icons';

export function SectionHeader({
  title,
  actionLabel,
  onAction
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="section-header">
      <h2 className="section-header__title">{title}</h2>
      {actionLabel && onAction ? (
        <button type="button" className="section-header__action" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export interface MediaCardProps {
  title: string;
  subtitle: string;
  cover: ReactNode;
  onOpen: () => void;
  onPlay: () => void;
  onMore?: (button: HTMLElement) => void;
  onContextMenu?: (event: ReactMouseEvent) => void;
  playing?: boolean;
  round?: boolean;
  openLabel?: string;
  menuLabel?: string;
  className?: string;
}

export function MediaCard({
  title,
  subtitle,
  cover,
  onOpen,
  onPlay,
  onMore,
  onContextMenu,
  playing = false,
  round = false,
  openLabel,
  menuLabel,
  className
}: MediaCardProps) {
  const t = useT();
  return (
    <article className={cx('card', round && 'card--round', className)} onContextMenu={onContextMenu}>
      <div className="card__art-wrap">
        <button
          type="button"
          className="card__art-btn"
          onClick={onOpen}
          tabIndex={-1}
          aria-label={openLabel ?? t('common.openNamed', { name: title })}
        >
          {cover}
        </button>
        <button
          type="button"
          className="card__play"
          onClick={onPlay}
          aria-label={playing ? t('common.pauseNamed', { name: title }) : t('common.playNamed', { name: title })}
          title={playing ? t('common.pause') : t('common.play')}
        >
          {playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
        </button>
        {onMore ? (
          <button
            type="button"
            className="icon-btn card__more"
            onClick={(event) => {
              event.stopPropagation();
              onMore(event.currentTarget);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                event.preventDefault();
                event.stopPropagation();
                onMore(event.currentTarget);
              }
            }}
            aria-label={menuLabel ?? t('common.moreOptionsFor', { name: title })}
            title={t('common.moreOptions')}
          >
            <MoreIcon size={18} />
          </button>
        ) : null}
      </div>
      <button type="button" className="card__text" onClick={onOpen} aria-label={openLabel ?? t('common.openNamed', { name: title })}>
        <span className="card__title" title={title}>
          {title}
        </span>
        <span className="card__subtitle" title={subtitle}>
          {subtitle}
        </span>
      </button>
    </article>
  );
}

export interface QuickTileProps {
  title: string;
  cover: ReactNode;
  onOpen: () => void;
  onPlay: () => void;
  onContextMenu?: (event: ReactMouseEvent) => void;
  playing?: boolean;
  openLabel?: string;
}

export function QuickTile({ title, cover, onOpen, onPlay, onContextMenu, playing = false, openLabel }: QuickTileProps) {
  const t = useT();
  return (
    <div className={cx('quick-tile', playing && 'quick-tile--active')} onContextMenu={onContextMenu}>
      <button
        type="button"
        className="quick-tile__open"
        onClick={onOpen}
        aria-label={openLabel ?? t('common.openNamed', { name: title })}
      >
        <span className="quick-tile__art">{cover}</span>
        <span className="quick-tile__title" title={title}>
          {title}
        </span>
      </button>
      <button
        type="button"
        className="quick-tile__play"
        onClick={onPlay}
        aria-label={playing ? t('common.pauseNamed', { name: title }) : t('common.playNamed', { name: title })}
        title={playing ? t('common.pause') : t('common.play')}
      >
        {playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
      </button>
    </div>
  );
}
