import { useEffect, useMemo, useState } from 'react';
import { resolveCloudRowState } from '../../../shared/cloud';
import type { CloudRowState } from '../../../shared/cloud';
import { albumIdFor, artistIdFor, formatDuration } from '../../../shared/library';
import type { Track } from '../../../shared/types';
import { useActivity } from '../state/activity';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { usePlayer } from '../state/player';
import type { RecentInput } from '../state/player-logic';
import { performTrackActivation } from '../state/player-logic';
import { useToast } from '../state/toast';
import { cx } from '../utils';
import { useI18n } from '../i18n';
import { formatLocalDate, formatNumber } from '../i18n/format';
import type { AppLanguage, TFunction } from '../i18n';
import type { ActivationMessages } from '../state/player-logic';
import { localizeBackendMessage } from '../i18n/backend';
import { CoverArt } from './CoverArt';
import { AlertIcon, ClockIcon, CloudIcon, DownloadIcon, GripIcon, MoreIcon, PauseIcon, PlayIcon } from './Icons';
import { useTrackMenu } from './menus';

const TRACK_PAGE_SIZE = 200;

export interface TrackListProps {
  tracks: Track[];
  /** Ordered ids that form the playback context (defaults to `tracks`). */
  contextIds?: string[];
  recent?: RecentInput;
  playlistId?: string;
  showAlbum?: boolean;
  showDateAdded?: boolean;
  showCover?: boolean;
  showHeader?: boolean;
  numberMode?: 'index' | 'track';
  label: string;
  className?: string;
  reorderable?: boolean;
  onReorder?: (fromIndex: number, toIndex: number) => void;
}

function localizedActivationMessages(t: TFunction): ActivationMessages {
  return {
    paused: (title) => t('player.activationPaused', { title }),
    waiting: (title) => t('player.activationWaiting', { title }),
    downloading: (title) => t('player.activationDownloading', { title }),
    looking: () => t('player.activationLooking'),
    offlineDownloading: (title) => t('player.activationOfflineDownloading', { title }),
    offlineQueued: (title) => t('player.activationOfflineQueued', { title }),
    cloudAcquiring: (title) => t('player.activationCloudAcquiring', { title }),
    cloudQueued: (title) => t('player.activationCloudQueued', { title }),
    useDownload: () => t('player.activationUseDownload')
  };
}

export function TrackList({
  tracks,
  contextIds,
  recent,
  playlistId,
  showAlbum = false,
  showDateAdded = false,
  showCover = true,
  numberMode = 'index',
  label,
  className,
  showHeader = true,
  reorderable = false,
  onReorder
}: TrackListProps) {
  const { t, language } = useI18n();
  const { currentEntry, state, playContext, togglePlay } = usePlayer();
  const { cloud, hasLocalFile, downloadMissingTracks, requestCloudTrack } = useLibrary();
  const { downloadTaskFor, smartStateFor } = useActivity();
  const { navigate } = useNavigation();
  const { toast } = useToast();
  const { openTrackMenuAt, openTrackMenuFromButton } = useTrackMenu();
  const [visibleCount, setVisibleCount] = useState(TRACK_PAGE_SIZE);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  useEffect(() => {
    setVisibleCount(TRACK_PAGE_SIZE);
  }, [tracks, label]);

  const visibleTracks = tracks.length > visibleCount ? tracks.slice(0, visibleCount) : tracks;
  const remaining = tracks.length - visibleTracks.length;

  const listIds = useMemo(() => contextIds ?? tracks.map((track) => track.id), [contextIds, tracks]);
  const menuOptions = useMemo(() => ({ listIds, recent, playlistId }), [listIds, recent, playlistId]);
  const currentTrackId = currentEntry?.trackId ?? null;
  const reordering = reorderable && Boolean(onReorder);
  const dragging = draggedIndex !== null && reordering;

  const tableClass = cx(
    'track-list',
    showAlbum && 'track-list--album',
    showDateAdded && 'track-list--date',
    showCover && 'track-list--covers',
    reordering && 'track-list--reordering',
    className
  );

  const activateTrack = (track: Track) => {
    if (!hasLocalFile(track) && track.cloud?.audioAvailable && !cloud.hasToken) {
      window.dispatchEvent(new Event('muify:open-auth'));
      toast(t('player.signInToStreamHint', { title: track.title }), 'info');
      return;
    }
    const task = downloadTaskFor(track.id);
    const smart = smartStateFor(track.id);
    performTrackActivation(
      {
        track,
        cloud,
        hasLocalFile: hasLocalFile(track),
        downloadStatus: task?.status ?? null,
        smartPhase: smart?.phase ?? null,
        smartMessage: smart?.message,
        isCurrentTrack: currentTrackId === track.id
      },
      {
        play: () => playContext(listIds, { startTrackId: track.id, recent }),
        togglePlay,
        requestCloudTrack: () => {
          // Queue in the Cloud archive; the inline row state shows progress. No device download.
          void requestCloudTrack(track.id);
        },
        info: (message) => toast(message, 'info')
      },
      localizedActivationMessages(t)
    );
  };

  type RowStatus = {
    label: string;
    kind: 'downloading' | 'queued' | 'paused' | 'failed' | 'remote' | 'cloud';
  };

  const statusFor = (track: Track, rowState: CloudRowState): RowStatus | null => {
    const task = downloadTaskFor(track.id);
    if (task) {
      if (task.status === 'downloading') {
        return {
          label:
            task.totalBytes > 0
              ? t('trackList.downloadingPercent', {
                  percent: formatNumber(language, Math.round((task.bytesDownloaded / task.totalBytes) * 100))
                })
              : t('trackList.downloading'),
          kind: 'downloading'
        };
      }
      if (task.status === 'queued') return { label: t('trackList.waitingDownload'), kind: 'queued' };
      if (task.status === 'paused') return { label: t('trackList.downloadPaused'), kind: 'paused' };
      if (task.status === 'failed') return { label: localizeBackendMessage(t, language, task.error) || t('trackList.downloadFailed'), kind: 'failed' };
    }
    const smart = smartStateFor(track.id);
    if (smart) {
      if (smart.phase === 'searching' || smart.phase === 'queued') return { label: localizeBackendMessage(t, language, smart.message) || t('trackList.findingSource'), kind: 'queued' };
      if (smart.phase === 'downloading') return { label: localizeBackendMessage(t, language, smart.message) || t('trackList.downloadingFrom', { source: smart.sourceLabel || '' }).trim(), kind: 'downloading' };
      if (smart.phase === 'paused') return { label: localizeBackendMessage(t, language, smart.message) || t('trackList.downloadPaused'), kind: 'paused' };
      if (smart.phase === 'failed') return { label: localizeBackendMessage(t, language, smart.message) || t('trackList.downloadFailed'), kind: 'failed' };
    }
    switch (rowState) {
      case 'local':
        return null;
      case 'offline-downloading':
        return { label: t('trackList.offlineDownloading'), kind: 'downloading' };
      case 'offline-queued':
        return { label: t('trackList.queuedForDownload'), kind: 'queued' };
      case 'cloud-ready':
        return { label: t('trackList.streamsFromCloud'), kind: 'cloud' };
      case 'cloud-acquiring':
        return { label: t('trackList.cloudAcquiring'), kind: 'downloading' };
      case 'cloud-queued':
        return { label: t('trackList.cloudQueued'), kind: 'queued' };
      case 'cloud-failed':
        return { label: t('trackList.cloudFailed'), kind: 'failed' };
      default:
        if (track.cloud?.audioAvailable && !cloud.hasToken) {
          return { label: t('trackList.signInToStream'), kind: 'cloud' };
        }
        if (cloud.enabled && cloud.hasToken) {
          return { label: t('trackList.notInCloud'), kind: 'remote' };
        }
        return { label: t('trackList.notOnComputer'), kind: 'remote' };
    }
  };

  return (
    <div className={tableClass} role="table" aria-label={label}>
      {showHeader ? (
        <div className="track-list__head" role="row">
          <div className="track-list__cell track-list__cell--index" role="columnheader" aria-label={t('trackList.trackNumber')}>
            #
          </div>
          <div className="track-list__cell track-list__cell--title" role="columnheader">
            {t('trackList.title')}
          </div>
          {showAlbum ? (
            <div className="track-list__cell track-list__cell--album" role="columnheader">
              {t('trackList.album')}
            </div>
          ) : null}
          {showDateAdded ? (
            <div className="track-list__cell track-list__cell--date" role="columnheader">
              {t('trackList.dateAdded')}
            </div>
          ) : null}
          <div
            className="track-list__cell track-list__cell--duration"
            role="columnheader"
            aria-label={t('trackList.duration')}
            title={t('trackList.duration')}
          >
            <ClockIcon size={16} />
          </div>
          <div className="track-list__cell track-list__cell--more" role="columnheader" aria-label={t('trackList.options')} />
        </div>
      ) : null}

      <div className="track-list__body" role="rowgroup">
        {visibleTracks.map((track, index) => {
          const isCurrent = currentTrackId === track.id;
          const isPlayingThis = isCurrent && state.isPlaying;
          const rowState = resolveCloudRowState(track, cloud, hasLocalFile(track));
          const status = statusFor(track, rowState);
          const cloudConfigured = Boolean(cloud.enabled && cloud.hasToken);
          const showDownloadButton =
            !hasLocalFile(track) &&
            rowState !== 'offline-queued' &&
            rowState !== 'offline-downloading' &&
            !(track.cloud?.audioAvailable && !cloud.hasToken);
          const displayNumber = numberMode === 'track' && track.trackNumber ? track.trackNumber : index + 1;
          const statusTitle = status?.label;
          const handlePlay = () => activateTrack(track);
          const buttonLabel = isPlayingThis
            ? t('trackList.pauseNamed', { title: track.title })
            : status?.kind === 'remote'
              ? cloudConfigured
                ? t('trackList.queueCloudNamed', { title: track.title })
                : t('trackList.playNamed', { title: track.title })
              : status?.kind === 'failed' && cloudConfigured
                ? t('trackList.retryCloudNamed', { title: track.title })
                : t('trackList.playNamed', { title: track.title });
          const buttonTitle = isPlayingThis
            ? t('common.pause')
            : status?.kind === 'remote'
              ? cloudConfigured
                ? t('trackList.queueCloud')
                : t('trackList.downloadToSave')
              : status?.kind === 'failed' && cloudConfigured
                ? t('trackList.retryCloud')
                : t('common.play');
          return (
            <div
              key={`${track.id}-${index}`}
              className={cx(
                'track-row',
                isCurrent && 'is-current',
                status && `track-row--${status.kind}`,
                dragging && draggedIndex === index && 'is-dragging',
                dragging && overIndex === index && draggedIndex !== index && 'is-drop-target'
              )}
              role="row"
              draggable={Boolean(reorderable && onReorder)}
              onDragStart={(event) => {
                if (!reorderable || !onReorder) return;
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', String(index));
                setDraggedIndex(index);
              }}
              onDragEnd={() => {
                setDraggedIndex(null);
                setOverIndex(null);
              }}
              onDragOver={(event) => {
                if (!dragging) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                if (overIndex !== index) setOverIndex(index);
              }}
              onDragLeave={() => {
                if (overIndex === index) setOverIndex(null);
              }}
              onDrop={(event) => {
                if (!dragging || !onReorder) return;
                event.preventDefault();
                const from = draggedIndex;
                setDraggedIndex(null);
                setOverIndex(null);
                if (from !== null && from !== index) onReorder(from, index);
              }}
              onDoubleClick={(event) => {
                if ((event.target as HTMLElement).closest('button, a, input')) return;
                activateTrack(track);
              }}
              onContextMenu={(event) => openTrackMenuAt(event, track, menuOptions)}
            >
              <div className="track-list__cell track-list__cell--index track-row__index" role="cell">
                {reorderable && onReorder ? (
                  <span className="track-row__grip" aria-hidden="true" title={t('trackList.dragToReorder')}>
                    <GripIcon size={14} />
                  </span>
                ) : null}
                <span className="track-row__num" aria-hidden="true">
                  {displayNumber}
                </span>
                {isCurrent ? (
                  <span className={cx('eq', isPlayingThis && 'eq--playing')} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : null}
                <button
                  type="button"
                  className="track-row__index-btn"
                  onClick={handlePlay}
                  aria-label={buttonLabel}
                  title={buttonTitle}
                >
                  {isPlayingThis ? (
                    <PauseIcon size={16} />
                  ) : status && (status.kind === 'downloading' || status.kind === 'queued' || status.kind === 'paused') ? (
                    <DownloadIcon size={16} />
                  ) : status?.kind === 'remote' ? (
                    cloudConfigured ? (
                      <CloudIcon size={16} />
                    ) : (
                      <DownloadIcon size={16} />
                    )
                  ) : status?.kind === 'failed' ? (
                    <AlertIcon size={16} />
                  ) : (
                    <PlayIcon size={16} />
                  )}
                </button>
              </div>

              <div className="track-list__cell track-list__cell--title track-row__title-cell" role="cell">
                {showCover ? (
                  <CoverArt
                    kind="track"
                    coverId={track.coverId}
                    coverUrl={track.coverUrl}
                    seed={track.album}
                    className="track-row__cover"
                  />
                ) : null}
                <div className="track-row__text">
                  <button
                    type="button"
                    className="track-row__title"
                    onClick={handlePlay}
                    title={statusTitle ?? (isPlayingThis ? t('trackList.pauseNamed', { title: track.title }) : t('trackList.playNamed', { title: track.title }))}
                  >
                    {track.title}
                    {track.explicit ? <span className="track-row__explicit" aria-label={t('trackList.explicit')}>E</span> : null}
                  </button>
                  <div className="track-row__sub">
                    <button
                      type="button"
                      className="text-link track-row__artist"
                      onClick={(event) => {
                        event.stopPropagation();
                        navigate({ name: 'artist', id: artistIdFor(track.artist) });
                      }}
                      title={t('trackList.goToArtist', { artist: track.artist })}
                    >
                      {track.artist}
                    </button>
                    {status ? (
                      <span className={cx('track-row__status', `track-row__status--${status.kind}`)} title={status.label}>
                        {status.kind === 'failed' ? (
                          <AlertIcon size={12} />
                        ) : status.kind === 'remote' ? (
                          cloudConfigured ? (
                            <CloudIcon size={12} />
                          ) : (
                            <DownloadIcon size={12} />
                          )
                        ) : status.kind === 'cloud' ? (
                          <CloudIcon size={12} />
                        ) : null}
                        <span className="track-row__status-text">
                          {status.kind === 'remote' ? t('trackList.notDownloaded') : status.label}
                        </span>
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {showAlbum ? (
                <div className="track-list__cell track-list__cell--album" role="cell">
                  <button
                    type="button"
                    className="text-link track-row__album"
                    onClick={(event) => {
                      event.stopPropagation();
                      navigate({ name: 'album', id: albumIdFor(track.albumArtist, track.album) });
                    }}
                    title={t('trackList.goToAlbum', { album: track.album })}
                  >
                    {track.album}
                  </button>
                </div>
              ) : null}

              {showDateAdded ? (
                <div className="track-list__cell track-list__cell--date track-row__date" role="cell">
                  {formatLocalDate(language, track.addedAt)}
                </div>
              ) : null}

              <div className="track-list__cell track-list__cell--duration track-row__duration" role="cell">
                {formatDuration(track.durationMs)}
              </div>

              <div className="track-list__cell track-list__cell--more track-row__actions" role="cell">
                {showDownloadButton ? (
                  <button
                    type="button"
                    className="icon-btn icon-btn--small track-row__download"
                    aria-label={t('trackList.downloadNamed', { title: track.title })}
                    title={t('trackList.downloadToComputer')}
                    onClick={(event) => {
                      event.stopPropagation();
                      void downloadMissingTracks([track.id]);
                    }}
                  >
                    <DownloadIcon size={15} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="icon-btn track-row__more"
                  aria-label={t('trackList.moreFor', { title: track.title })}
                  title={t('common.moreOptions')}
                  onClick={(event) => {
                    event.stopPropagation();
                    openTrackMenuFromButton(event.currentTarget, track, menuOptions);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                      event.preventDefault();
                      event.stopPropagation();
                      openTrackMenuFromButton(event.currentTarget, track, menuOptions);
                    }
                  }}
                >
                  <MoreIcon size={18} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {remaining > 0 ? (
        <div className="track-list__more">
          <button
            type="button"
            className="btn btn--outline btn--sm"
            onClick={() => setVisibleCount((count) => count + TRACK_PAGE_SIZE)}
          >
            {t('trackList.showMore', {
              count: formatNumber(language, Math.min(TRACK_PAGE_SIZE, remaining)),
              remaining: formatNumber(language, remaining)
            })}
          </button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setVisibleCount(tracks.length)}>
            {t('trackList.showAll', { count: formatNumber(language, tracks.length) })}
          </button>
        </div>
      ) : null}
    </div>
  );
}
