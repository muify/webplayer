import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatBytes, formatDuration } from '../../../shared/library';
import type { ArchiveItem, ArchiveTrack } from '../../../shared/archive';
import { CoverArt } from '../components/CoverArt';
import { ExternalLinkIcon, DownloadIcon, PlayIcon, AlertIcon, CheckCircleIcon, RefreshIcon, ShieldIcon } from '../components/Icons';
import { useActivity } from '../state/activity';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { usePlayer } from '../state/player';
import { useToast } from '../state/toast';
import { cleanErrorMessage, cx, safeWebLink } from '../utils';
import { useI18n } from '../i18n';
import { formatNumber } from '../i18n/format';
import { localizeBackendMessage } from '../i18n/backend';

type RowState = 'playable' | 'downloading' | 'paused' | 'failed' | 'remote';

export function ArchiveScreen({ identifier }: { identifier: string }) {
  const { t, language } = useI18n();
  const { tracksById, isTrackPlayable } = useLibrary();
  const { downloads } = useActivity();
  const { playContext } = usePlayer();
  const { navigate } = useNavigation();
  const { toast } = useToast();
  const [item, setItem] = useState<ArchiveItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyTrack, setBusyTrack] = useState<string | null>(null);
  const [downloadingRelease, setDownloadingRelease] = useState(false);

  const load = useCallback(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    window.muify
      .getArchiveItem(identifier)
      .then((result) => {
        if (!alive) return;
        setItem(result);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (!alive) return;
        setError(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('archive.loadErrorFallback'))));
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [identifier, t]);

  useEffect(() => load(), [load]);

  useEffect(() => {
    if (item) document.title = `${item.title} • ${t('title.archive')}`;
    else document.title = t('title.archive');
  }, [item, t]);

  const taskFor = useCallback(
    (trackId: string) => downloads.find((task) => task.trackId === trackId) ?? null,
    [downloads]
  );

  const rowState = (track: ArchiveTrack): RowState => {
    const local = tracksById[track.id];
    if (local && isTrackPlayable(local)) return 'playable';
    const task = taskFor(track.id);
    if (task) {
      if (task.status === 'failed' || task.status === 'cancelled') return 'failed';
      if (task.status === 'paused') return 'paused';
      if (task.status === 'queued' || task.status === 'downloading') return 'downloading';
      if (task.status === 'completed') return local && isTrackPlayable(local) ? 'playable' : 'remote';
    }
    return 'remote';
  };

  const playableIds = useMemo(() => {
    if (!item) return [];
    return item.tracks
      .filter((track) => {
        const local = tracksById[track.id];
        return Boolean(local && isTrackPlayable(local));
      })
      .map((track) => track.id);
  }, [item, isTrackPlayable, tracksById]);

  const downloadTrack = async (track: ArchiveTrack) => {
    if (busyTrack) return;
    setBusyTrack(track.id);
    try {
      await window.muify.archiveDownloadTrack(identifier, track.fileName);
      toast(t('archive.downloadingToast', { title: track.title }), 'success');
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('archive.trackDownloadError'))), 'error');
    } finally {
      setBusyTrack(null);
    }
  };

  const downloadRelease = async () => {
    if (downloadingRelease || !item) return;
    setDownloadingRelease(true);
    try {
      const result = await window.muify.archiveDownloadRelease(identifier);
      toast(
        result.queued > 0
          ? t('archive.queuedToast', {
              queued: formatNumber(language, result.queued),
              total: formatNumber(language, result.tracks),
              title: item.title
            })
          : t('archive.allQueued'),
        result.queued > 0 ? 'success' : 'info'
      );
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('archive.releaseDownloadError'))), 'error');
    } finally {
      setDownloadingRelease(false);
    }
  };

  if (loading) {
    return (
      <div className="screen archive-screen">
        <div className="source-loading" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          {t('archive.loading')}
        </div>
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="screen archive-screen">
        <div className="settings-callout settings-callout--error" role="alert">
          <span className="settings-callout__icon" aria-hidden="true">
            <AlertIcon size={22} />
          </span>
          <div>
            <strong>{t('archive.loadErrorTitle')}</strong>
            <p>{error ?? t('archive.notFound')}</p>
          </div>
        </div>
        <div className="source-actions">
          <button type="button" className="btn btn--outline" onClick={() => navigate({ name: 'search' })}>
            {t('archive.backToSearch')}
          </button>
        </div>
      </div>
    );
  }

  const remoteCount = item.tracks.filter((track) => rowState(track) === 'remote').length;

  return (
    <div className="screen detail-screen archive-screen">
      <header className="detail-hero">
        <CoverArt kind="album" coverUrl={item.coverUrl || null} seed={item.identifier} className="detail-hero__art" alt={t('common.coverAlt', { name: item.title })} />
        <div className="detail-hero__info">
          <p className="detail-hero__type">{t('archive.releaseType')}</p>
          <h1 className="detail-hero__title">{item.title}</h1>
          <p className="detail-hero__meta">
            <span>{item.creator || t('common.unknownCreator')}</span>
            {item.year ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span>{item.year}</span>
              </>
            ) : null}
            <span className="dot" aria-hidden="true">•</span>
            <span>{t(item.tracks.length === 1 ? 'common.trackCount.one' : 'common.trackCount.other', { count: formatNumber(language, item.tracks.length) })}</span>
            <span className="dot" aria-hidden="true">•</span>
            <span>{item.licenseLabel}</span>
          </p>
          {item.description ? <p className="detail-hero__desc archive-description">{item.description}</p> : null}
          <div className="archive-links">
            <button type="button" className="btn btn--outline btn--sm" onClick={() => safeWebLink(item.pageUrl)}>
              <ExternalLinkIcon size={15} />
              {t('archive.viewOnArchive')}
            </button>
            {item.licenseUrl ? (
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => safeWebLink(item.licenseUrl)}>
                <ShieldIcon size={15} />
                {t('archive.licenceDetails')}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <div className="detail-actions">
        <button
          type="button"
          className="btn btn--primary"
          disabled={playableIds.length === 0}
          onClick={() => {
            if (playableIds.length > 0) playContext(playableIds, { recent: { type: 'album', id: `archive:${item.identifier}` } });
          }}
        >
          <PlayIcon size={18} />
          {t('archive.playDownloaded')}
        </button>
        <button
          type="button"
          className="btn btn--outline"
          disabled={downloadingRelease || item.tracks.length === 0}
          onClick={() => void downloadRelease()}
        >
          <DownloadIcon size={18} />
          {downloadingRelease ? t('archive.queueing') : remoteCount > 0 ? t('archive.downloadReleaseCount', { count: formatNumber(language, remoteCount) }) : t('archive.downloadRelease')}
        </button>
      </div>

      <div className="detail-body">
        {item.tracks.length === 0 ? (
          <div className="panel-empty">
            <span className="panel-empty__icon" aria-hidden="true">
              <AlertIcon size={24} />
            </span>
            <p className="panel-empty__title">{t('archive.noTracksTitle')}</p>
            <p className="panel-empty__text">{t('archive.noTracksDescription')}</p>
          </div>
        ) : (
          <ol className="archive-tracks" aria-label={t('archive.tracksOn', { title: item.title })}>
            {item.tracks.map((track, index) => {
              const state = rowState(track);
              const local = tracksById[track.id];
              const task = taskFor(track.id);
              return (
                <li key={track.fileName} className={cx('archive-track', `archive-track--${state}`)}>
                  <span className="archive-track__index">{index + 1}</span>
                  <div className="archive-track__text">
                    <strong>{track.title}</strong>
                    <span>
                      {track.artists.join(', ') || item.creator || t('archive.unknownArtist')}
                      {track.durationMs > 0 ? ` · ${formatDuration(track.durationMs)}` : ''}
                      {track.sizeBytes > 0 ? ` · ${formatBytes(track.sizeBytes)}` : ''}
                    </span>
                    <span className="archive-track__license">{track.license}{track.attribution ? ` · ${track.attribution}` : ''}</span>
                  </div>
                  <div className="archive-track__actions">
                    {state === 'playable' ? (
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        onClick={() => playContext(playableIds, { startTrackId: local?.id ?? track.id, recent: { type: 'album', id: `archive:${item.identifier}` } })}
                      >
                        <PlayIcon size={14} /> {t('common.play')}
                      </button>
                    ) : state === 'downloading' ? (
                      <span className="archive-track__state archive-track__state--downloading" role="status">
                        <DownloadIcon size={15} />
                        {task && task.totalBytes > 0
                          ? `${formatNumber(language, Math.round((task.bytesDownloaded / task.totalBytes) * 100))}%`
                          : task?.status === 'queued'
                            ? t('archive.queued')
                            : t('archive.downloading')}
                      </span>
                    ) : state === 'paused' ? (
                      <span className="archive-track__state">
                        <button type="button" className="btn btn--outline btn--sm" onClick={() => navigate({ name: 'downloads' })}>
                          {t('archive.pausedOpenDownloads')}
                        </button>
                      </span>
                    ) : state === 'failed' ? (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        disabled={busyTrack === track.id}
                        onClick={() => void downloadTrack(track)}
                      >
                        <RefreshIcon size={14} /> {t('common.retry')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        disabled={busyTrack === track.id}
                        onClick={() => void downloadTrack(track)}
                      >
                        <DownloadIcon size={14} />
                        {busyTrack === track.id ? t('common.starting') : t('common.download')}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {item.truncated ? (
          <p className="settings-note">{t('archive.truncated')}</p>
        ) : null}

        <footer className="archive-credit">
          <CheckCircleIcon size={16} />
          <div>
            <strong>{t('archive.licenceTitle')}</strong>
            <p>
              {item.licenseLabel}. {item.creator ? `${t('archive.credit', { creator: item.creator })} ` : ''}
              {t('archive.licenceNote')}
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
