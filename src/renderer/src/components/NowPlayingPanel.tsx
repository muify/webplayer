import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  albumIdFor,
  artistIdFor,
  formatBitrate,
  formatDuration,
  formatSampleRate
} from '../../../shared/library';
import { parseLrc } from '../../../shared/lyrics';
import type { LyricsResult } from '../../../shared/catalog';
import type { Track } from '../../../shared/types';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { usePlayer } from '../state/player';
import { useUI } from '../state/ui';
import { cx, safeWebLink } from '../utils';
import { useI18n } from '../i18n';
import type { AppLanguage, TFunction } from '../i18n';
import { formatNumber } from '../i18n/format';
import { localizeSourceName } from '../i18n/helpers';
import { CoverArt } from './CoverArt';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CloseIcon,
  ExternalLinkIcon,
  GripIcon,
  HeadphonesIcon,
  HeartIcon,
  MicIcon,
  MusicNoteIcon,
  PlayIcon,
  RefreshIcon,
  TrashIcon
} from './Icons';

export type NowPlayingTab = 'queue' | 'lyrics' | 'info';

const MAX_VISIBLE_UPCOMING = 200;
const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

interface NowPlayingPanelProps {
  tab: NowPlayingTab;
  onTabChange: (tab: NowPlayingTab) => void;
  onClose: () => void;
}

function tabLabel(t: TFunction, id: NowPlayingTab): string {
  if (id === 'queue') return t('now.tabs.queue');
  if (id === 'lyrics') return t('now.tabs.lyrics');
  return t('now.tabs.info');
}

function fileNameOf(t: TFunction, filePath: string): string {
  if (!filePath) return t('common.notDownloadedMetadata');
  const parts = filePath.split('/');
  return parts[parts.length - 1] || filePath;
}

function Equalizer({ playing }: { playing: boolean }) {
  return (
    <span className={cx('eq eq--panel', playing && 'eq--playing')} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function QueueTab() {
  const { t, language } = useI18n();
  const {
    state,
    currentTrack,
    upcoming,
    playQueueIndex,
    moveUpcoming,
    removeFromQueue,
    clearUpcoming
  } = usePlayer();
  const { tracksById } = useLibrary();
  const { openContextMenu } = useUI();
  const [draggedUid, setDraggedUid] = useState<string | null>(null);
  const [overUid, setOverUid] = useState<string | null>(null);

  const upcomingRows = useMemo(() => {
    if (state.currentIndex < 0) return [];
    return upcoming
      .map((entry, offset) => ({ entry, index: state.currentIndex + 1 + offset, track: tracksById[entry.trackId] }))
      .filter((row): row is { entry: (typeof upcoming)[number]; index: number; track: Track } => Boolean(row.track));
  }, [upcoming, state.currentIndex, tracksById]);
  const visibleUpcomingRows = upcomingRows.length > MAX_VISIBLE_UPCOMING ? upcomingRows.slice(0, MAX_VISIBLE_UPCOMING) : upcomingRows;

  return (
    <div className="queue-tab">
      {currentTrack ? (
        <section aria-label={t('now.queue.nowPlayingAria')}>
          <h3 className="queue-heading">{t('now.queue.playingNow')}</h3>
          <div className="queue-row queue-row--current">
            <CoverArt kind="track" coverId={currentTrack.coverId} coverUrl={currentTrack.coverUrl} seed={currentTrack.album} className="queue-row__art" />
            <div className="queue-row__text">
              <span className="queue-row__title">{currentTrack.title}</span>
              <span className="queue-row__artist">{currentTrack.artist}</span>
            </div>
            <Equalizer playing={state.isPlaying} />
          </div>
        </section>
      ) : null}

      <section aria-label={t('now.queue.nextUpAria')}>
        <div className="queue-heading-row">
          <h3 className="queue-heading">
            {t('now.queue.nextUp')}
            {upcomingRows.length > 0 ? (
              <span className="queue-count">{formatNumber(language, upcomingRows.length)}</span>
            ) : null}
          </h3>
          {upcomingRows.length > 0 ? (
            <button type="button" className="queue-clear" onClick={clearUpcoming} title={t('now.queue.clearTitle')}>
              {t('now.queue.clear')}
            </button>
          ) : null}
        </div>

        {upcomingRows.length === 0 ? (
          <div className="panel-empty panel-empty--small">
            <span className="panel-empty__icon" aria-hidden="true">
              <MusicNoteIcon size={22} />
            </span>
            <p className="panel-empty__title">{t('now.queue.emptyTitle')}</p>
            <p className="panel-empty__text">{t('now.queue.emptyText')}</p>
          </div>
        ) : (
          <>
            <ol className="queue-list">
              {visibleUpcomingRows.map((row, position) => {
                const { entry, index, track } = row;
                const title = track.title;
                return (
                  <li
                    key={entry.uid}
                    className={cx(
                      'queue-row',
                      'queue-row--upcoming',
                      draggedUid === entry.uid && 'is-dragging',
                      overUid === entry.uid && draggedUid && draggedUid !== entry.uid && 'is-drop-target'
                    )}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', entry.uid);
                      setDraggedUid(entry.uid);
                    }}
                    onDragEnd={() => {
                      setDraggedUid(null);
                      setOverUid(null);
                    }}
                    onDragOver={(event) => {
                      if (!draggedUid) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      if (overUid !== entry.uid) setOverUid(entry.uid);
                    }}
                    onDragLeave={() => {
                      if (overUid === entry.uid) setOverUid(null);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const sourceUid = draggedUid ?? event.dataTransfer.getData('text/plain');
                      const sourceIndex = state.queue.findIndex((item) => item.uid === sourceUid);
                      if (sourceIndex > state.currentIndex && sourceIndex !== index) {
                        moveUpcoming(sourceIndex, index);
                      }
                      setDraggedUid(null);
                      setOverUid(null);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      openContextMenu(
                        { x: event.clientX, y: event.clientY },
                        [
                          {
                            label: t('now.queue.playNow'),
                            icon: <PlayIcon size={18} />,
                            onSelect: () => playQueueIndex(index)
                          },
                          {
                            label: t('now.queue.remove'),
                            icon: <TrashIcon size={18} />,
                            danger: true,
                            onSelect: () => removeFromQueue(entry.uid)
                          }
                        ]
                      );
                    }}
                  >
                    <span className="queue-row__grip" aria-hidden="true" title={t('now.queue.dragToReorder')}>
                      <GripIcon size={14} />
                    </span>
                    <button
                      type="button"
                      className="queue-row__main"
                      onClick={() => playQueueIndex(index)}
                      aria-label={t('now.queue.playAria', { title, artist: track.artist })}
                      title={t('now.queue.playTitle', { title })}
                    >
                      <CoverArt kind="track" coverId={track.coverId} coverUrl={track.coverUrl} seed={track.album} className="queue-row__art" />
                      <span className="queue-row__text">
                        <span className="queue-row__title">{track.title}</span>
                        <span className="queue-row__artist">{track.artist}</span>
                      </span>
                    </button>
                    <span className="queue-row__duration">{formatDuration(track.durationMs)}</span>
                    <div className="queue-row__actions">
                      <button
                        type="button"
                        className="icon-btn icon-btn--small"
                        onClick={() => moveUpcoming(index, index - 1)}
                        disabled={position === 0}
                        aria-label={t('now.queue.moveUpAria', { title })}
                        title={t('now.queue.moveUp')}
                      >
                        <ArrowUpIcon size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--small"
                        onClick={() => moveUpcoming(index, index + 1)}
                        disabled={position === upcomingRows.length - 1}
                        aria-label={t('now.queue.moveDownAria', { title })}
                        title={t('now.queue.moveDown')}
                      >
                        <ArrowDownIcon size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--small"
                        onClick={() => removeFromQueue(entry.uid)}
                        aria-label={t('now.queue.removeAria', { title })}
                        title={t('now.queue.remove')}
                      >
                        <CloseIcon size={16} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
            {upcomingRows.length > visibleUpcomingRows.length ? (
              <p className="queue-more">
                {t('now.queue.more', {
                  shown: formatNumber(language, visibleUpcomingRows.length),
                  total: formatNumber(language, upcomingRows.length)
                })}
              </p>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

function LyricsTab({ track }: { track: Track }) {
  const { t } = useI18n();
  const { state, seek } = usePlayer();
  const [remote, setRemote] = useState<LyricsResult | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  const embedded = track.lyrics?.trim() ?? '';
  const embeddedLines = useMemo(() => (embedded ? parseLrc(embedded) : []), [embedded]);

  useEffect(() => {
    if (embedded) return;
    let alive = true;
    setLoading(true);
    setError(null);
    setRemote(undefined);
    window.muify
      .fetchLyrics(track.id)
      .then((result) => {
        if (!alive) return;
        setRemote(result);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setError(t('now.lyrics.error'));
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [attempt, embedded, track.id]);

  const synced = embedded ? embeddedLines : remote?.synced ?? [];
  const plain = embedded ? (embeddedLines.length > 0 ? '' : embedded) : remote?.plain ?? '';
  const instrumental = Boolean(remote?.instrumental && !embedded);
  const activeIndex = useMemo(() => {
    if (synced.length === 0) return -1;
    let index = -1;
    for (let i = 0; i < synced.length; i += 1) {
      if (synced[i].timeMs <= state.positionMs + 150) index = i;
      else break;
    }
    return index;
  }, [state.positionMs, synced]);

  useEffect(() => {
    if (activeIndex < 0) return;
    activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeIndex]);

  if (embedded && synced.length === 0 && plain) {
    return (
      <div className="lyrics-tab">
        <div className="lyrics-block selectable">{plain}</div>
        <p className="lyrics-source">{t('now.lyrics.embeddedUnsynced')}</p>
      </div>
    );
  }

  if (!embedded && loading) {
    return (
      <div className="panel-empty">
        <span className="spinner" aria-hidden="true" />
        <p className="panel-empty__title">{t('now.lyrics.loadingTitle')}</p>
        <p className="panel-empty__text">{t('now.lyrics.loadingText')}</p>
      </div>
    );
  }

  if (!embedded && error) {
    return (
      <div className="panel-empty">
        <span className="panel-empty__icon" aria-hidden="true">
          <MicIcon size={26} />
        </span>
        <p className="panel-empty__title">{t('now.lyrics.errorTitle')}</p>
        <p className="panel-empty__text">{error}</p>
        <button type="button" className="btn btn--outline btn--sm" onClick={() => setAttempt((value) => value + 1)}>
          <RefreshIcon size={15} />
          {t('common.tryAgain')}
        </button>
      </div>
    );
  }

  if (instrumental) {
    return (
      <div className="panel-empty">
        <span className="panel-empty__icon" aria-hidden="true">
          <MusicNoteIcon size={26} />
        </span>
        <p className="panel-empty__title">{t('now.lyrics.instrumentalTitle')}</p>
        <p className="panel-empty__text">{t('now.lyrics.instrumentalText')}</p>
      </div>
    );
  }

  if (!embedded && remote === null) {
    return (
      <div className="panel-empty">
        <span className="panel-empty__icon" aria-hidden="true">
          <MicIcon size={26} />
        </span>
        <p className="panel-empty__title">{t('now.lyrics.notFoundTitle')}</p>
        <p className="panel-empty__text">{t('now.lyrics.notFoundText')}</p>
        <button type="button" className="btn btn--outline btn--sm" onClick={() => setAttempt((value) => value + 1)}>
          <RefreshIcon size={15} />
          {t('now.lyrics.searchAgain')}
        </button>
      </div>
    );
  }

  if (synced.length > 0) {
    return (
      <div className="lyrics-tab">
        <div className="lyrics-synced" aria-label={t('now.lyrics.syncedAria')}>
          {synced.map((line, index) => (
            <button
              key={`${line.timeMs}-${index}`}
              ref={index === activeIndex ? activeRef : undefined}
              type="button"
              className={cx('lyrics-line', index === activeIndex && 'is-active')}
              onClick={() => seek(line.timeMs)}
              aria-current={index === activeIndex ? 'true' : undefined}
              title={t('now.lyrics.tapLine')}
            >
              {line.text}
            </button>
          ))}
        </div>
        <p className="lyrics-source">{embedded ? t('now.lyrics.syncedEmbedded') : t('now.lyrics.syncedLrclib')}</p>
      </div>
    );
  }

  return (
    <div className="lyrics-tab">
      <div className="lyrics-block selectable">{plain || t('now.lyrics.noLyrics')}</div>
      <p className="lyrics-source">{embedded ? t('now.lyrics.embeddedPlain') : t('now.lyrics.lrclibPlain')}</p>
    </div>
  );
}

function InfoTab({ track }: { track: Track }) {
  const { t } = useI18n();
  const sourceLink = track.sourceUrl ?? track.cloud?.sourceUrl ?? null;
  const rows: Array<{ label: string; value: string; selectable?: boolean; isFile?: boolean }> = [
    { label: t('now.info.artist'), value: track.artist },
    { label: t('now.info.album'), value: track.album },
    { label: t('now.info.albumArtist'), value: track.albumArtist || '—' },
    { label: t('now.info.year'), value: track.year ? String(track.year) : '—' },
    { label: t('now.info.releaseDate'), value: track.releaseDate ?? '—' },
    { label: t('now.info.albumType'), value: track.albumType ?? '—' },
    { label: t('now.info.genre'), value: track.genre ?? (track.genres && track.genres.length > 0 ? track.genres.join(', ') : '—') },
    { label: t('now.info.label'), value: track.label ?? '—' },
    { label: t('now.info.format'), value: track.format || '—' },
    { label: t('now.info.bitrate'), value: track.bitrate ? formatBitrate(track.bitrate) : '—' },
    { label: t('now.info.sampleRate'), value: track.sampleRate ? formatSampleRate(track.sampleRate) : '—' },
    { label: t('now.info.source'), value: localizeSourceName(t, track.source) },
    { label: t('now.info.isrc'), value: track.isrc ?? '—' },
    { label: t('now.info.musicbrainz'), value: track.mbid ?? '—' },
    { label: t('now.info.license'), value: track.license ?? track.cloud?.license ?? '—' },
    { label: t('now.info.attribution'), value: track.attribution ?? '—', selectable: true },
    {
      label: t('now.info.enrichedBy'),
      value: track.enrichmentSources && track.enrichmentSources.length > 0 ? track.enrichmentSources.join(', ') : '—'
    },
    { label: t('now.info.file'), value: fileNameOf(t, track.path), selectable: true, isFile: true }
  ];
  return (
    <div className="info-tab">
      <dl className="info-list">
        {rows.map((row) => (
          <div key={row.label} className="info-list__row">
            <dt>{row.label}</dt>
            <dd className={row.selectable ? 'selectable' : undefined} title={row.isFile ? track.path : row.value}>
              {row.value || '—'}
            </dd>
          </div>
        ))}
      </dl>
      {sourceLink ? (
        <button type="button" className="btn btn--outline btn--sm" onClick={() => safeWebLink(sourceLink)}>
          <ExternalLinkIcon size={15} />
          {t('now.info.openSource')}
        </button>
      ) : null}
      <p className="info-note">{track.path ? t('now.info.localNote') : t('now.info.metadataNote')}</p>
    </div>
  );
}

export function NowPlayingPanel({ tab, onTabChange, onClose }: NowPlayingPanelProps) {
  const { t, language } = useI18n();
  const { currentTrack, state, setSleepTimer, sleepTimerEndsAt, sleepTimerAtTrackEnd } = usePlayer();
  const { settings, updateSettings, isLiked, toggleLiked } = useLibrary();
  const { navigate } = useNavigation();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const liked = currentTrack ? isLiked(currentTrack.id) : false;
  const sleepRemainingMin = sleepTimerEndsAt ? Math.max(1, Math.ceil((sleepTimerEndsAt - Date.now()) / 60000)) : null;
  const sleepValue = sleepTimerAtTrackEnd
    ? 'track'
    : sleepRemainingMin !== null
      ? [15, 30, 45, 60].includes(sleepRemainingMin)
        ? String(sleepRemainingMin)
        : 'custom'
      : 'off';

  const tabIds: NowPlayingTab[] = ['queue', 'lyrics', 'info'];

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const currentIndex = tabIds.indexOf(tab);
    let nextIndex = currentIndex;
    const rtl = language === 'fa';
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + (rtl ? -1 : 1) + tabIds.length) % tabIds.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex + (rtl ? 1 : -1) + tabIds.length) % tabIds.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabIds.length - 1;
    else return;
    event.preventDefault();
    onTabChange(tabIds[nextIndex]);
    tabRefs.current[nextIndex]?.focus();
  };

  const handleSleepChange = (value: string) => {
    if (value === 'off') {
      setSleepTimer(null);
      return;
    }
    if (value === 'track') {
      setSleepTimer(null, true);
      return;
    }
    const minutes = Number(value);
    if (Number.isFinite(minutes) && minutes > 0) setSleepTimer(minutes);
  };

  return (
    <aside className="now-panel panel" aria-label={t('now.aria')}>
      <header className="now-panel__head">
        <span className="now-panel__eyebrow">{t('now.eyebrow')}</span>
        <button
          type="button"
          className="icon-btn now-panel__close"
          onClick={onClose}
          aria-label={t('now.closePanel')}
          title={t('now.closePanel')}
        >
          <CloseIcon size={20} />
        </button>
      </header>

      {currentTrack ? (
        <>
          <div className="now-panel__hero">
            <CoverArt
              kind="album"
              coverId={currentTrack.coverId}
              coverUrl={currentTrack.coverUrl}
              seed={currentTrack.album}
              className="now-panel__cover"
              alt={t('now.albumCover', { album: currentTrack.album })}
            />
            <div className="now-panel__meta">
              <button
                type="button"
                className="now-panel__title"
                onClick={() => navigate({ name: 'album', id: albumIdFor(currentTrack.albumArtist, currentTrack.album) })}
                title={t('now.titleGoToAlbum', { title: currentTrack.title })}
              >
                {currentTrack.title}
              </button>
              <button
                type="button"
                className="text-link now-panel__artist"
                onClick={() => navigate({ name: 'artist', id: artistIdFor(currentTrack.artist) })}
                title={t('now.goToArtist', { artist: currentTrack.artist })}
              >
                {currentTrack.artist}
              </button>
              <button
                type="button"
                className="text-link now-panel__album"
                onClick={() => navigate({ name: 'album', id: albumIdFor(currentTrack.albumArtist, currentTrack.album) })}
                title={t('now.goToAlbum', { album: currentTrack.album })}
              >
                {currentTrack.album}
                {currentTrack.year ? ` • ${currentTrack.year}` : ''}
              </button>
              <div className="now-panel__tools">
                <button
                  type="button"
                  className={cx('icon-btn now-panel__like', liked && 'is-active')}
                  onClick={() => void toggleLiked(currentTrack.id)}
                  aria-pressed={liked}
                  aria-label={liked ? t('now.likeRemove') : t('now.likeSave')}
                  title={liked ? t('now.likeRemove') : t('now.likeSave')}
                >
                  <HeartIcon size={18} filled={liked} />
                </button>
                <label className="now-panel__select">
                  <span>{t('now.speed')}</span>
                  <select
                    value={String(settings.playbackSpeed)}
                    onChange={(event) => void updateSettings({ playbackSpeed: Number(event.target.value) })}
                    aria-label={t('now.speedAria')}
                  >
                    {SPEED_OPTIONS.map((speed) => (
                      <option key={speed} value={String(speed)}>
                        {speed}×
                      </option>
                    ))}
                  </select>
                </label>
                <label className="now-panel__select">
                  <span>{t('now.sleep')}</span>
                  <select value={sleepValue} onChange={(event) => handleSleepChange(event.target.value)} aria-label={t('now.sleepAria')}>
                    <option value="off">{t('now.sleep.off')}</option>
                    <option value="15">{t('now.sleep.minutes', { count: formatNumber(language, 15) })}</option>
                    <option value="30">{t('now.sleep.minutes', { count: formatNumber(language, 30) })}</option>
                    <option value="45">{t('now.sleep.minutes', { count: formatNumber(language, 45) })}</option>
                    <option value="60">{t('now.sleep.minutes', { count: formatNumber(language, 60) })}</option>
                    <option value="track">{t('now.sleep.endOfTrack')}</option>
                    {sleepValue === 'custom' && sleepRemainingMin !== null ? (
                      <option value="custom">{t('now.sleep.active', { count: formatNumber(language, sleepRemainingMin) })}</option>
                    ) : null}
                  </select>
                </label>
              </div>
              {currentTrack.source && currentTrack.source !== 'local' ? (
                <span className="now-panel__source">{t('now.sourceLine', { source: localizeSourceName(t, currentTrack.source) })}</span>
              ) : null}
            </div>
          </div>

          <div className="now-panel__tabs" role="tablist" aria-label={t('now.tabsAria')} onKeyDown={handleTabKeyDown}>
            {tabIds.map((id, index) => (
              <button
                key={id}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                type="button"
                role="tab"
                id={`now-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="now-tabpanel"
                tabIndex={tab === id ? 0 : -1}
                className={cx('now-panel__tab', tab === id && 'is-active')}
                onClick={() => onTabChange(id)}
              >
                {tabLabel(t, id)}
                {id === 'queue' && state.queue.length - state.currentIndex - 1 > 0 ? (
                  <span className="now-panel__tab-count">
                    {formatNumber(language, state.queue.length - state.currentIndex - 1)}
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          <div
            className="now-panel__content"
            id="now-tabpanel"
            role="tabpanel"
            aria-labelledby={`now-tab-${tab}`}
            tabIndex={0}
          >
            {tab === 'queue' ? <QueueTab /> : null}
            {tab === 'lyrics' ? <LyricsTab key={currentTrack.id} track={currentTrack} /> : null}
            {tab === 'info' ? <InfoTab track={currentTrack} /> : null}
          </div>
        </>
      ) : (
        <div className="now-panel__empty">
          <span className="now-panel__empty-icon" aria-hidden="true">
            <HeadphonesIcon size={34} />
          </span>
          <p className="now-panel__empty-title">{t('now.emptyTitle')}</p>
          <p className="now-panel__empty-text">{t('now.emptyText')}</p>
          <button type="button" className="btn btn--outline" onClick={() => navigate({ name: 'home' })}>
            {t('now.goHome')}
          </button>
        </div>
      )}
    </aside>
  );
}
