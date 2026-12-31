import type { ReactNode } from 'react';
import { cx } from '../utils';
import { useI18n } from '../i18n';
import { MoreIcon, PauseIcon, PlayIcon, ShuffleIcon } from './Icons';

interface DetailActionsProps {
  active: boolean;
  playing: boolean;
  canPlay: boolean;
  onPlay: () => void;
  onShuffle: () => void;
  onMore?: (button: HTMLElement) => void;
  moreLabel?: string;
  children?: ReactNode;
}

export function DetailActions({
  active,
  playing,
  canPlay,
  onPlay,
  onShuffle,
  onMore,
  moreLabel,
  children
}: DetailActionsProps) {
  const { t } = useI18n();
  const showPause = active && playing;
  return (
    <div className="detail-actions">
      <button
        type="button"
        className={cx('hero-play', showPause && 'is-playing')}
        onClick={onPlay}
        disabled={!canPlay}
        aria-label={showPause ? t('common.pause') : t('common.play')}
        title={showPause ? t('common.pause') : t('common.play')}
      >
        {showPause ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
      </button>
      <button
        type="button"
        className="hero-shuffle"
        onClick={onShuffle}
        disabled={!canPlay}
        aria-label={t('common.shuffle')}
        title={t('common.shuffle')}
      >
        <ShuffleIcon size={26} />
      </button>
      {children}
      {onMore ? (
        <button
          type="button"
          className="icon-btn detail-actions__more"
          onClick={(event) => onMore(event.currentTarget)}
          aria-label={moreLabel ?? t('common.moreOptions')}
          title={t('common.moreOptions')}
        >
          <MoreIcon size={24} />
        </button>
      ) : null}
    </div>
  );
}
