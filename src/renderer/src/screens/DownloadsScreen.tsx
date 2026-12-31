import { useCallback, useEffect, useMemo, useState } from 'react';
import { albumIdFor, formatBytes } from '../../../shared/library';
import type { AppLanguage } from '../../../shared/i18n';
import type { DownloadTask, StorageSummary } from '../../../shared/downloads';
import type { TorrentTask } from '../../../shared/torrent';
import { EmptyState } from '../components/EmptyState';
import {
  DownloadIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  SearchIcon,
  StopIcon,
  TrashIcon
} from '../components/Icons';
import { useActivity } from '../state/activity';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { useToast } from '../state/toast';
import { useUI } from '../state/ui';
import { cleanErrorMessage, cx } from '../utils';
import { useI18n } from '../i18n';
import type { TFunction } from '../i18n';
import { formatNumber } from '../i18n/format';
import { localizeBackendMessage } from '../i18n/backend';

function progressPercent(done: number, total: number): number | null {
  if (!Number.isFinite(total) || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

function taskProgressLabel(t: TFunction, language: AppLanguage, task: DownloadTask): string {
  const percent = progressPercent(task.bytesDownloaded, task.totalBytes);
  if (task.totalBytes > 0) {
    const base = t('downloads.status.ofBytes', {
      done: formatBytes(task.bytesDownloaded),
      total: formatBytes(task.totalBytes)
    });
    return `${base}${percent !== null ? t('downloads.status.percentSuffix', { percent: formatNumber(language, percent) }) : ''}`;
  }
  return task.bytesDownloaded > 0
    ? t('downloads.status.downloadedBytes', { size: formatBytes(task.bytesDownloaded) })
    : t('downloads.status.waitingServer');
}

type BulkAction = 'paused' | 'resumed' | 'stopped' | 'retried' | 'cleared';

function torrentPercent(task: TorrentTask): number | null {
  return progressPercent(task.downloadedBytes, task.totalBytes);
}

export function DownloadsScreen() {
  const { t, language } = useI18n();
  const { settings, tracksById, isTrackPlayable } = useLibrary();
  const { downloads, torrents, smartDownloads } = useActivity();
  const { navigate } = useNavigation();
  const { openModal } = useUI();
  const { toast } = useToast();
  const [summary, setSummary] = useState<StorageSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const refreshSummary = useCallback(async () => {
    try {
      const next = await window.muify.getStorageSummary();
      setSummary(next);
      setSummaryError(null);
    } catch (error) {
      setSummaryError(localizeBackendMessage(t, language, cleanErrorMessage(error, t('downloads.errors.summary'))));
    }
  }, [t]);

  useEffect(() => {
    void refreshSummary();
    const timer = window.setInterval(() => void refreshSummary(), 6000);
    return () => window.clearInterval(timer);
  }, [refreshSummary, downloads.length, torrents.length]);

  const activeTasks = useMemo(
    () => downloads.filter((task) => task.status === 'downloading' || task.status === 'queued'),
    [downloads]
  );
  const pausedTasks = useMemo(() => downloads.filter((task) => task.status === 'paused'), [downloads]);
  const failedTasks = useMemo(
    () => downloads.filter((task) => task.status === 'failed' || task.status === 'cancelled'),
    [downloads]
  );
  const completedTasks = useMemo(
    () =>
      downloads
        .filter((task) => task.status === 'completed')
        .sort((a, b) => (b.finishedAt ?? b.updatedAt) - (a.finishedAt ?? a.updatedAt))
        .slice(0, 50),
    [downloads]
  );
  const smartEntries = useMemo(() => Object.values(smartDownloads), [smartDownloads]);
  const smartActive = smartEntries.filter((entry) => entry.phase === 'queued' || entry.phase === 'searching' || entry.phase === 'downloading');
  const smartFailed = smartEntries.filter((entry) => entry.phase === 'failed');

  const runTaskAction = async (key: string, action: () => Promise<unknown>, successMessage?: string) => {
    if (busyAction) return;
    setBusyAction(key);
    try {
      await action();
      if (successMessage) toast(successMessage, 'success');
      await refreshSummary();
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('downloads.errors.action'))), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const runBulk = async (key: string, action: () => Promise<number>, kind: BulkAction) => {
    if (busyAction) return;
    setBusyAction(key);
    try {
      const count = await action();
      const message =
        count > 0
          ? t(count === 1 ? `downloads.bulk.${kind}.one` : `downloads.bulk.${kind}.other`, {
              count: formatNumber(language, count)
            })
          : t('downloads.bulk.nothing');
      toast(message, count > 0 ? 'success' : 'info');
      await refreshSummary();
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('downloads.errors.queue'))), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const renderTask = (task: DownloadTask, section: 'active' | 'paused' | 'failed' | 'completed') => {
    const track = tracksById[task.trackId];
    const percent = progressPercent(task.bytesDownloaded, task.totalBytes);
    const busy = busyAction === `task-${task.trackId}`;
    const openAlbum = () => {
      if (!track) return;
      const albumId =
        (track.albumArtist || track.artist || '') && track.album
          ? albumIdFor(track.albumArtist || track.artist, track.album)
          : null;
      if (albumId) navigate({ name: 'album', id: albumId });
    };
    return (
      <li key={task.trackId} className={cx('download-row', `download-row--${section}`)}>
        <div className="download-row__main">
          <strong className="download-row__title">{task.title || track?.title || t('downloads.status.downloadingAudio')}</strong>
          <span className="download-row__sub">
            {[task.artist || track?.artist, task.album || track?.album].filter(Boolean).join(' · ') || t('downloads.status.audioDownload')}
          </span>
          <span className="download-row__meta">
            <span className="source-badge">{task.sourceLabel}</span>
            {task.status === 'downloading' ? taskProgressLabel(t, language, task) : null}
            {task.status === 'queued' ? t('downloads.status.queued') : null}
            {task.status === 'paused'
              ? t('downloads.status.pausedSuffix', { progress: taskProgressLabel(t, language, task) })
              : null}
            {task.status === 'failed' ? localizeBackendMessage(t, language, task.error) || t('downloads.status.failed') : null}
            {task.status === 'cancelled' ? localizeBackendMessage(t, language, task.error) || t('downloads.status.stopped') : null}
            {task.status === 'completed'
              ? `${t('downloads.status.saved')}${task.finishedAt ? ` · ${formatBytes(track?.size ?? task.bytesDownloaded)}` : ''}`
              : null}
          </span>
        </div>
        {task.status === 'downloading' || task.status === 'paused' || task.status === 'queued' ? (
          <div
            className="progress-bar download-row__progress"
            role="progressbar"
            aria-label={t('downloads.task.progressAria', { title: task.title || t('downloads.task.trackFallback') })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? undefined}
          >
            <span
              className={cx('progress-bar__fill', percent === null && task.status === 'downloading' && 'progress-bar__fill--indeterminate')}
              style={{ width: percent !== null ? `${Math.max(2, percent)}%` : '35%' }}
            />
          </div>
        ) : null}
        <div className="download-row__actions">
          {task.status === 'downloading' || task.status === 'queued' ? (
            <button
              type="button"
              className="btn btn--outline btn--sm"
              disabled={busy}
              onClick={() => void runTaskAction(`task-${task.trackId}`, () => window.muify.pauseDownload(task.trackId), t('downloads.task.pausedToast'))}
            >
              <PauseIcon size={14} /> {t('common.pause')}
            </button>
          ) : null}
          {task.status === 'paused' ? (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={busy}
              onClick={() => void runTaskAction(`task-${task.trackId}`, () => window.muify.resumeDownload(task.trackId), t('downloads.task.resumedToast'))}
            >
              <PlayIcon size={14} /> {t('common.resume')}
            </button>
          ) : null}
          {task.status === 'downloading' || task.status === 'queued' || task.status === 'paused' ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={busy}
              onClick={() => void runTaskAction(`task-${task.trackId}`, () => window.muify.cancelDownload(task.trackId), t('downloads.task.stoppedToast'))}
            >
              <StopIcon size={14} /> {t('common.stop')}
            </button>
          ) : null}
          {task.status === 'failed' || task.status === 'cancelled' ? (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={busy}
              onClick={() => void runTaskAction(`task-${task.trackId}`, () => window.muify.retryDownload(task.trackId), t('downloads.task.retryingToast'))}
            >
              <RefreshIcon size={14} /> {t('common.retry')}
            </button>
          ) : null}
          {task.status === 'completed' && track ? (
            <button type="button" className="btn btn--outline btn--sm" onClick={openAlbum}>
              {t('downloads.task.openAlbum')}
            </button>
          ) : null}
          {task.status === 'completed' ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={busy}
              onClick={() => {
                void navigate({ name: 'playlist', id: 'pl_local_files' });
              }}
            >
              {t('downloads.task.localFiles')}
            </button>
          ) : null}
          <button
            type="button"
            className="icon-btn icon-btn--small"
            title={task.status === 'completed' ? t('downloads.task.removeTitleCompleted') : t('downloads.task.removeTask')}
            aria-label={t('downloads.task.removeAria', { title: task.title || t('downloads.task.downloadFallback') })}
            disabled={busy}
            onClick={() => void runTaskAction(`task-${task.trackId}`, () => window.muify.removeDownload(task.trackId), t('downloads.task.removedToast'))}
          >
            <TrashIcon size={16} />
          </button>
        </div>
      </li>
    );
  };

  const renderTorrent = (task: TorrentTask) => {
    const percent = torrentPercent(task);
    const busy = busyAction === `torrent-${task.id}`;
    const running = task.status === 'fetching' || task.status === 'downloading' || task.status === 'importing';
    return (
      <li key={task.id} className={cx('download-row', 'download-row--torrent')}>
        <div className="download-row__main">
          <strong className="download-row__title">{task.name}</strong>
          <span className="download-row__sub">
            {task.originLabel} ·{' '}
            {t('downloads.torrent.selected', {
              count: formatNumber(language, task.selectedIndices.length),
              unit: t(task.selectedIndices.length === 1 ? 'downloads.torrent.fileOne' : 'downloads.torrent.fileOther')
            })}
            {task.files.length > 0 ? t('downloads.torrent.ofTotal', { total: formatNumber(language, task.files.length) }) : ''}
          </span>
          <span className="download-row__meta">
            <span className="source-badge source-badge--torrent">{t('downloads.torrent.badge')}</span>
            {task.status === 'fetching' ? t('downloads.torrent.fetching') : null}
            {task.status === 'downloading'
              ? `${formatBytes(task.downloadedBytes)}${
                  task.totalBytes > 0
                    ? t('downloads.status.ofBytes', {
                        done: '',
                        total: formatBytes(task.totalBytes)
                      }).trim()
                    : ''
                }${
                  percent !== null ? t('downloads.status.percentSuffix', { percent: formatNumber(language, percent) }) : ''
                } · ${t('downloads.torrent.peers', { count: formatNumber(language, task.peers) })} · ${formatBytes(task.downloadSpeed)}/s`
              : null}
            {task.status === 'importing' ? t('downloads.torrent.importing') : null}
            {task.status === 'paused' ? `${formatBytes(task.downloadedBytes)}${percent !== null ? t('downloads.status.percentSuffix', { percent: formatNumber(language, percent) }) : ''} · ${t('downloads.torrent.paused')}` : null}
            {task.status === 'completed'
              ? t('downloads.torrent.imported', {
                  count: formatNumber(language, task.importedTrackIds.length),
                  tracks: t(task.importedTrackIds.length === 1 ? 'downloads.torrent.trackOne' : 'downloads.torrent.trackOther')
                })
              : null}
            {task.status === 'failed' ? localizeBackendMessage(t, language, task.error) || t('downloads.torrent.failed') : null}
            {task.status === 'cancelled' ? localizeBackendMessage(t, language, task.error) || t('downloads.status.stopped') : null}
          </span>
        </div>
        {task.status === 'downloading' || task.status === 'fetching' || task.status === 'paused' || task.status === 'importing' ? (
          <div
            className="progress-bar download-row__progress"
            role="progressbar"
            aria-label={t('downloads.torrent.progressAria', { name: task.name })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? undefined}
          >
            <span
              className={cx(
                'progress-bar__fill',
                (percent === null || task.status === 'importing' || task.status === 'fetching') && 'progress-bar__fill--indeterminate'
              )}
              style={{ width: percent !== null ? `${Math.max(2, percent)}%` : '35%' }}
            />
          </div>
        ) : null}
        <div className="download-row__actions">
          {task.status === 'downloading' || task.status === 'fetching' || task.status === 'importing' ? (
            <button
              type="button"
              className="btn btn--outline btn--sm"
              disabled={busy}
              onClick={() => void runTaskAction(`torrent-${task.id}`, () => window.muify.torrentPause(task.id), t('downloads.torrent.pausedToast'))}
            >
              <PauseIcon size={14} /> {t('common.pause')}
            </button>
          ) : null}
          {task.status === 'paused' ? (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={busy}
              onClick={() => void runTaskAction(`torrent-${task.id}`, () => window.muify.torrentResume(task.id), t('downloads.torrent.resumedToast'))}
            >
              <PlayIcon size={14} /> {t('common.resume')}
            </button>
          ) : null}
          {running || task.status === 'paused' ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={busy}
              onClick={() => void runTaskAction(`torrent-${task.id}`, () => window.muify.torrentCancel(task.id), t('downloads.torrent.stoppedToast'))}
            >
              <StopIcon size={14} /> {t('common.stop')}
            </button>
          ) : null}
          <button
            type="button"
            className="icon-btn icon-btn--small"
            title={t('downloads.torrent.removeTitle')}
            aria-label={t('downloads.torrent.removeAria', { name: task.name })}
            disabled={busy}
            onClick={() => void runTaskAction(`torrent-${task.id}`, () => window.muify.torrentRemove(task.id), t('downloads.torrent.removedToast'))}
          >
            <TrashIcon size={16} />
          </button>
        </div>
      </li>
    );
  };

  const hasAnything =
    downloads.length > 0 || torrents.length > 0 || smartActive.length > 0 || smartFailed.length > 0;
  const anyActive = activeTasks.length > 0;
  const anyPaused = pausedTasks.length > 0;
  const anyFailed = failedTasks.length > 0;
  const anyFinished = completedTasks.length > 0;
  const torrentActive = torrents.some((task) => task.status === 'fetching' || task.status === 'downloading' || task.status === 'importing');
  const torrentPaused = torrents.some((task) => task.status === 'paused');
  const torrentFinished = torrents.some((task) => task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled');

  return (
    <div className="screen downloads-screen">
      <header className="page-head">
        <div>
          <p className="eyebrow">{t('downloads.eyebrow')}</p>
          <h1 className="page-title">{t('downloads.title')}</h1>
          <p className="page-sub">{t('downloads.sub')}</p>
        </div>
        <div className="detail-actions">
          <button type="button" className="btn btn--outline" onClick={() => openModal({ type: 'directUrl' })}>
            <DownloadIcon size={18} />
            {t('downloads.directLink')}
          </button>
          <button type="button" className="btn btn--outline" onClick={() => openModal({ type: 'torrents' })}>
            <SearchIcon size={18} />
            {settings.torrentsEnabled ? t('downloads.torrentSearch') : t('downloads.enableTorrents')}
          </button>
        </div>
      </header>

      <section className="settings-card" aria-labelledby="downloads-summary-title">
        <header className="settings-card__head">
          <span className="settings-card__icon" aria-hidden="true">
            <DownloadIcon size={22} />
          </span>
          <div>
            <h2 id="downloads-summary-title">{t('downloads.storageTitle')}</h2>
            <p>{t('downloads.storageDescription')}</p>
          </div>
        </header>
        <div className="settings-card__body">
          <dl className="stat-grid">
            <div className="stat-tile">
              <dt>{t('downloads.stat.downloadedAudio')}</dt>
              <dd>{summary ? formatBytes(summary.audioBytes) : '…'}</dd>
            </div>
            <div className="stat-tile">
              <dt>{t('downloads.stat.libraryAudio')}</dt>
              <dd>{summary ? formatBytes(Math.max(0, summary.totalBytes - summary.audioBytes)) : '…'}</dd>
            </div>
            <div className="stat-tile">
              <dt>{t('downloads.stat.covers')}</dt>
              <dd>{summary ? formatBytes(summary.coverBytes + summary.databaseBytes) : '…'}</dd>
            </div>
            <div className="stat-tile">
              <dt>{t('downloads.stat.total')}</dt>
              <dd>{summary ? formatBytes(summary.totalBytes) : '…'}</dd>
            </div>
            <div className="stat-tile">
              <dt>{t('downloads.stat.free')}</dt>
              <dd>{summary && summary.totalDiskBytes > 0 ? formatBytes(summary.freeBytes) : '—'}</dd>
            </div>
            <div className="stat-tile">
              <dt>{t('downloads.stat.tracks')}</dt>
              <dd>{summary ? t('downloads.stat.tracksValue', { downloaded: formatNumber(language, summary.downloadedTracks), total: formatNumber(language, summary.totalTracks) }) : '…'}</dd>
            </div>
          </dl>
          {summaryError ? <p className="form-error">{summaryError}</p> : null}
          <div className="source-actions">
            <button
              type="button"
              className="btn btn--outline btn--sm"
              disabled={busyAction !== null || !anyActive}
              onClick={() => void runBulk('pause-all', () => window.muify.pauseAllDownloads(), 'paused')}
            >
              <PauseIcon size={15} /> {t('downloads.pauseAll')}
            </button>
            <button
              type="button"
              className="btn btn--outline btn--sm"
              disabled={busyAction !== null || !anyPaused}
              onClick={() => void runBulk('resume-all', () => window.muify.resumeAllDownloads(), 'resumed')}
            >
              <PlayIcon size={15} /> {t('downloads.resumeAll')}
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={busyAction !== null || (!anyActive && !anyPaused)}
              onClick={() => void runBulk('stop-all', () => window.muify.stopAllDownloads(), 'stopped')}
            >
              <StopIcon size={15} /> {t('downloads.stopAll')}
            </button>
            <button
              type="button"
              className="btn btn--outline btn--sm"
              disabled={busyAction !== null || !anyFailed}
              onClick={() => void runBulk('retry-all', () => window.muify.retryAllFailedDownloads(), 'retried')}
            >
              <RefreshIcon size={15} /> {t('downloads.retryFailed')}
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={busyAction !== null || !anyFinished}
              onClick={() => void runBulk('clear-finished', () => window.muify.clearFinishedDownloads(), 'cleared')}
            >
              <TrashIcon size={15} /> {t('downloads.clearFinished')}
            </button>
            {torrents.length > 0 ? (
              <>
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  disabled={busyAction !== null || !torrentActive}
                  onClick={() => void runBulk('tpause-all', () => window.muify.torrentPauseAll(), 'paused')}
                >
                  {t('downloads.pauseTorrents')}
                </button>
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  disabled={busyAction !== null || !torrentPaused}
                  onClick={() => void runBulk('tresume-all', () => window.muify.torrentResumeAll(), 'resumed')}
                >
                  {t('downloads.resumeTorrents')}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={busyAction !== null}
                  onClick={() => void runBulk('tstop-all', () => window.muify.torrentStopAll(), 'stopped')}
                >
                  {t('downloads.stopTorrents')}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={busyAction !== null || !torrentFinished}
                  onClick={() => void runBulk('tclear-finished', () => window.muify.torrentClearFinished(), 'cleared')}
                >
                  {t('downloads.clearFinishedTorrents')}
                </button>
              </>
            ) : null}
          </div>
        </div>
      </section>

      {!hasAnything ? (
        <EmptyState
          icon={<DownloadIcon size={28} />}
          title={t('downloads.emptyTitle')}
          description={t('downloads.emptyDescription')}
          actions={
            <>
              <button type="button" className="btn btn--primary" onClick={() => navigate({ name: 'search' })}>
                <SearchIcon size={18} />
                {t('downloads.findMusic')}
              </button>
              <button type="button" className="btn btn--outline" onClick={() => openModal({ type: 'directUrl' })}>
                <DownloadIcon size={18} />
                {t('downloads.addFromLink')}
              </button>
            </>
          }
        />
      ) : null}

      {activeTasks.length > 0 || smartActive.length > 0 || torrents.some((task) => task.status === 'fetching' || task.status === 'downloading' || task.status === 'importing') ? (
        <section className="download-section" aria-label={t('downloads.section.downloading')}>
          <h2 className="section-header__title">{t('downloads.section.downloading')}</h2>
          <ul className="download-list">
            {activeTasks.map((task) => renderTask(task, 'active'))}
            {torrents
              .filter((task) => task.status === 'fetching' || task.status === 'downloading' || task.status === 'importing')
              .map(renderTorrent)}
            {smartActive.map((entry) => {
              const track = tracksById[entry.trackId];
              return (
                <li key={`smart-${entry.trackId}`} className="download-row download-row--active">
                  <div className="download-row__main">
                    <strong className="download-row__title">{track?.title || t('downloads.smart.findingSource')}</strong>
                    <span className="download-row__sub">{track?.artist || t('downloads.smart.smartDownload')}</span>
                    <span className="download-row__meta">
                      <span className="source-badge">{entry.sourceLabel || t('downloads.smart.smartDownload')}</span>
                      {localizeBackendMessage(t, language, entry.message) || t('downloads.smart.looking')}
                    </span>
                  </div>
                  <div className="progress-bar download-row__progress" role="progressbar" aria-label={t('downloads.smart.sourceProgress')}>
                    <span
                      className={cx(
                        'progress-bar__fill',
                        (entry.progress === null || entry.phase !== 'downloading') && 'progress-bar__fill--indeterminate'
                      )}
                      style={{ width: entry.progress !== null && entry.phase === 'downloading' ? `${Math.max(2, entry.progress * 100)}%` : '35%' }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {torrents.some((task) => task.status === 'paused') ? (
        <section className="download-section" aria-label={t('downloads.section.pausedTorrents')}>
          <h2 className="section-header__title">{t('downloads.section.pausedTorrents')}</h2>
          <ul className="download-list">{torrents.filter((task) => task.status === 'paused').map(renderTorrent)}</ul>
        </section>
      ) : null}

      {pausedTasks.length > 0 ? (
        <section className="download-section" aria-label={t('downloads.section.paused')}>
          <h2 className="section-header__title">{t('downloads.section.paused')}</h2>
          <ul className="download-list">{pausedTasks.map((task) => renderTask(task, 'paused'))}</ul>
        </section>
      ) : null}

      {failedTasks.length > 0 || smartFailed.length > 0 || torrents.some((task) => task.status === 'failed' || task.status === 'cancelled') ? (
        <section className="download-section" aria-label={t('downloads.section.failed')}>
          <h2 className="section-header__title">{t('downloads.section.failed')}</h2>
          <ul className="download-list">
            {failedTasks.map((task) => renderTask(task, 'failed'))}
            {torrents.filter((task) => task.status === 'failed' || task.status === 'cancelled').map(renderTorrent)}
            {smartFailed.map((entry) => {
              const track = tracksById[entry.trackId];
              return (
                <li key={`smart-failed-${entry.trackId}`} className="download-row download-row--failed">
                  <div className="download-row__main">
                    <strong className="download-row__title">{track?.title || t('downloads.smart.failedTitle')}</strong>
                    <span className="download-row__sub">{track?.artist || ''}</span>
                    <span className="download-row__meta">
                      <span className="source-badge">{t('downloads.smart.smartDownload')}</span>
                      {localizeBackendMessage(t, language, entry.message) || t('downloads.smart.noSource')}
                    </span>
                  </div>
                  {track ? (
                    <div className="download-row__actions">
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => {
                          if (isTrackPlayable(track)) {
                            const albumId =
                              (track.albumArtist || track.artist || '') && track.album
                                ? albumIdFor(track.albumArtist || track.artist, track.album)
                                : null;
                            if (albumId) navigate({ name: 'album', id: albumId });
                            else navigate({ name: 'search' });
                          } else {
                            openModal({ type: 'legalSources', trackId: track.id });
                          }
                        }}
                      >
                        {t('downloads.smart.findSource')}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {completedTasks.length > 0 || torrents.some((task) => task.status === 'completed') ? (
        <section className="download-section" aria-label={t('downloads.section.completed')}>
          <h2 className="section-header__title">{t('downloads.section.completed')}</h2>
          <ul className="download-list">
            {completedTasks.map((task) => renderTask(task, 'completed'))}
            {torrents.filter((task) => task.status === 'completed').map(renderTorrent)}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
