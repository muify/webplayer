import { useEffect, useRef, useState } from 'react';
import { albumIdFor, artistIdFor, formatDuration } from '../../../shared/library';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { usePlayer } from '../state/player';
import { cx } from '../utils';
import { useI18n } from '../i18n';
import { localizePlaybackError } from '../i18n/helpers';
import { CoverArt } from './CoverArt';
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  HeartIcon,
  MusicNoteIcon,
  NextIcon,
  PanelRightIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
  SpeakerIcon,
  VolumeHighIcon,
  VolumeLowIcon,
  VolumeMuteIcon
} from './Icons';
import type { NowPlayingTab } from './NowPlayingPanel';
import { RangeSlider } from './RangeSlider';

interface PlaybackBarProps {
  panelOpen: boolean;
  panelTab: NowPlayingTab;
  onTogglePanel: () => void;
  onOpenQueue: () => void;
}

export function PlaybackBar({ panelOpen, panelTab, onTogglePanel, onOpenQueue }: PlaybackBarProps) {
  const { t } = useI18n();
  const {
    state,
    currentTrack,
    currentEntry,
    canNext,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    clearError
  } = usePlayer();
  const { isLiked, toggleLiked } = useLibrary();
  const { navigate } = useNavigation();
  const [deviceOpen, setDeviceOpen] = useState(false);
  const deviceWrapRef = useRef<HTMLDivElement>(null);
  const deviceButtonRef = useRef<HTMLButtonElement>(null);
  const devicePopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!deviceOpen) return;
    const handlePointer = (event: PointerEvent) => {
      if (!deviceWrapRef.current?.contains(event.target as Node)) setDeviceOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDeviceOpen(false);
        deviceButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointer);
    document.addEventListener('keydown', handleKey);
    devicePopoverRef.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [deviceOpen]);

  const hasTrack = Boolean(currentTrack && currentEntry);
  const liked = currentTrack ? isLiked(currentTrack.id) : false;
  const duration = state.durationMs;
  const position = duration > 0 ? Math.min(state.positionMs, duration) : state.positionMs;
  const sliderMax = Math.max(duration, 1);
  const effectiveVolume = state.muted ? 0 : state.volume;
  const volumePercent = Math.round(effectiveVolume * 100);
  const VolumeIcon = effectiveVolume === 0 ? VolumeMuteIcon : effectiveVolume < 0.5 ? VolumeLowIcon : VolumeHighIcon;

  const repeatTitle =
    state.repeat === 'off' ? t('playbar.repeat.off') : state.repeat === 'all' ? t('playbar.repeat.all') : t('playbar.repeat.one');
  const repeatAction =
    state.repeat === 'off'
      ? t('playbar.repeat.turnOn')
      : state.repeat === 'all'
        ? t('playbar.repeat.thisSong')
        : t('playbar.repeat.turnOff');

  return (
    <footer className="playbar" aria-label={t('playbar.controls')}>
      {state.error ? (
        <div className="playbar__error" role="alert">
          <AlertIcon size={16} />
          <span>{localizePlaybackError(t, state.error)}</span>
          <button type="button" className="icon-btn icon-btn--small" onClick={clearError} aria-label={t('playbar.dismissError')}>
            <CloseIcon size={14} />
          </button>
        </div>
      ) : null}

      <div className="playbar__left">
        {currentTrack ? (
          <>
            <button
              type="button"
              className="playbar__art-btn"
              onClick={() => navigate({ name: 'album', id: albumIdFor(currentTrack.albumArtist, currentTrack.album) })}
              aria-label={t('playbar.openAlbumAria', { album: currentTrack.album })}
              title={t('playbar.openAlbumTitle', { album: currentTrack.album })}
            >
              <CoverArt kind="track" coverId={currentTrack.coverId} seed={currentTrack.album} className="playbar__art" />
            </button>
            <div className="playbar__meta" onClick={onTogglePanel} style={{ cursor: 'pointer' }}>
              <button
                type="button"
                className="playbar__title"
                onClick={() => navigate({ name: 'album', id: albumIdFor(currentTrack.albumArtist, currentTrack.album) })}
                title={currentTrack.title}
              >
                {currentTrack.title}
              </button>
              <button
                type="button"
                className="text-link playbar__artist"
                onClick={() => navigate({ name: 'artist', id: artistIdFor(currentTrack.artist) })}
                title={t('playbar.goToArtist', { artist: currentTrack.artist })}
              >
                {currentTrack.artist}
              </button>
            </div>
            <button
              type="button"
              className={cx('icon-btn playbar__like', liked && 'is-active')}
              onClick={() => void toggleLiked(currentTrack.id)}
              aria-pressed={liked}
              aria-label={liked ? t('playbar.likeRemove') : t('playbar.likeSave')}
              title={liked ? t('playbar.likeRemove') : t('playbar.likeSave')}
            >
              <HeartIcon size={20} filled={liked} />
            </button>
          </>
        ) : (
          <>
            <span className="playbar__art playbar__art--empty" aria-hidden="true">
              <MusicNoteIcon size={22} />
            </span>
            <div className="playbar__meta" onClick={onTogglePanel} style={{ cursor: 'pointer' }}>
              <span className="playbar__title playbar__title--muted">{t('playbar.nothingPlaying')}</span>
              <span className="playbar__artist playbar__artist--muted">{t('playbar.pickSong')}</span>
            </div>
          </>
        )}
      </div>

      <div className="playbar__center">
        <div className="playbar__controls" role="group" aria-label={t('playbar.playbackAria')}>
          <button
            type="button"
            className={cx('player-btn', state.shuffle && 'player-btn--active')}
            onClick={toggleShuffle}
            disabled={!hasTrack}
            aria-pressed={state.shuffle}
            aria-label={state.shuffle ? t('playbar.shuffleOn') : t('playbar.shuffleOff')}
            title={state.shuffle ? t('playbar.shuffleOnTitle') : t('playbar.shuffleOffTitle')}
          >
            <ShuffleIcon size={20} />
          </button>
          <button
            type="button"
            className="player-btn"
            onClick={prev}
            disabled={!hasTrack}
            aria-label={t('playbar.previousSong')}
            title={t('playbar.previous')}
          >
            <PrevIcon size={22} />
          </button>
          <button
            type="button"
            className="play-btn"
            onClick={togglePlay}
            disabled={!hasTrack}
            aria-label={state.isPlaying ? t('playbar.pause') : t('playbar.play')}
            title={state.isPlaying ? t('playbar.pauseTitle') : t('playbar.playTitle')}
          >
            {state.isPlaying ? <PauseIcon size={19} /> : <PlayIcon size={19} className="play-btn__icon" />}
          </button>
          <button
            type="button"
            className="player-btn"
            onClick={next}
            disabled={!hasTrack || !canNext}
            aria-label={t('playbar.nextSong')}
            title={t('playbar.next')}
          >
            <NextIcon size={22} />
          </button>
          <button
            type="button"
            className={cx('player-btn', state.repeat !== 'off' && 'player-btn--active')}
            onClick={cycleRepeat}
            disabled={!hasTrack}
            aria-label={`${repeatTitle}. ${repeatAction}`}
            title={`${repeatTitle}${t('playbar.repeat.clickFor')}${repeatAction}`}
          >
            {state.repeat === 'one' ? <RepeatOneIcon size={20} /> : <RepeatIcon size={20} />}
          </button>
        </div>
        <div className="playbar__seek">
          <span className="playbar__time" aria-hidden="true">
            {formatDuration(hasTrack ? position : 0)}
          </span>
          <RangeSlider
            className="seek-slider"
            value={hasTrack ? position : 0}
            max={hasTrack ? sliderMax : 1}
            step={1000}
            onChange={(value) => seek(value)}
            label={t('playbar.seek')}
            valueText={t('playbar.seekValue', { position: formatDuration(position), duration: formatDuration(duration) })}
            disabled={!hasTrack || duration <= 0}
          />
          <span className="playbar__time" aria-hidden="true">
            {formatDuration(hasTrack ? duration : 0)}
          </span>
        </div>
      </div>

      <div className="playbar__right">
        <button
          type="button"
          className={cx('icon-btn playbar__toggle', panelOpen && panelTab === 'queue' && 'is-active')}
          onClick={onOpenQueue}
          aria-pressed={panelOpen && panelTab === 'queue'}
          aria-label={t('playbar.queue')}
          title={t('playbar.queue')}
        >
          <QueueIcon size={20} />
        </button>
        <button
          type="button"
          className={cx('icon-btn playbar__toggle', panelOpen && 'is-active')}
          onClick={onTogglePanel}
          aria-pressed={panelOpen}
          aria-label={panelOpen ? t('playbar.closeNowPlaying') : t('playbar.openNowPlaying')}
          title={panelOpen ? t('playbar.hideNowPlaying') : t('playbar.showNowPlaying')}
        >
          <PanelRightIcon size={20} className="rtl-flip" />
        </button>

        <div className="playbar__device" ref={deviceWrapRef}>
          <button
            ref={deviceButtonRef}
            type="button"
            className={cx('icon-btn playbar__toggle', deviceOpen && 'is-active')}
            onClick={() => setDeviceOpen((open) => !open)}
            aria-haspopup="dialog"
            aria-expanded={deviceOpen}
            aria-label={t('playbar.audioOutputDevice')}
            title={t('playbar.audioOutput')}
          >
            <SpeakerIcon size={20} />
          </button>
          {deviceOpen ? (
            <div
              ref={devicePopoverRef}
              className="device-popover"
              role="dialog"
              aria-label={t('playbar.audioOutput')}
              tabIndex={-1}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setDeviceOpen(false);
                  deviceButtonRef.current?.focus();
                }
              }}
            >
              <p className="device-popover__eyebrow">{t('playbar.audioOutput')}</p>
              <div className="device-popover__device">
                <span className="device-popover__check" aria-hidden="true">
                  <CheckIcon size={16} />
                </span>
                <span className="device-popover__device-text">
                  <strong>{t('playbar.systemOutput')}</strong>
                  <span>{t('playbar.thisComputer')}</span>
                </span>
                <span className="device-popover__badge">{t('playbar.active')}</span>
              </div>
              <p className="device-popover__note">{t('playbar.outputNote')}</p>
            </div>
          ) : null}
        </div>

        <div className="playbar__volume">
          <button
            type="button"
            className="icon-btn playbar__toggle"
            onClick={toggleMute}
            aria-pressed={state.muted}
            aria-label={state.muted ? t('playbar.unmute') : t('playbar.mute')}
            title={state.muted ? t('playbar.unmute') : t('playbar.mute')}
          >
            <VolumeIcon size={20} />
          </button>
          <RangeSlider
            className="volume-slider"
            value={volumePercent}
            max={100}
            step={1}
            onChange={(value) => setVolume(value / 100)}
            label={t('playbar.volume')}
            valueText={`${volumePercent}%`}
          />
        </div>
      </div>
    </footer>
  );
}
