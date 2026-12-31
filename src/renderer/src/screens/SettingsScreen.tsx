import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { BootstrapData } from '../../../shared/api';
import { formatBytes } from '../../../shared/library';
import type { UpdateReason } from '../../../shared/update-core';
import {
  AlertIcon,
  CheckCircleIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  FolderPlusIcon,
  InboxIcon,
  InfoIcon,
  MusicNoteIcon,
  RefreshIcon,
  SettingsIcon,
  ShieldIcon,
  TrashIcon
} from '../components/Icons';
import { useActivity } from '../state/activity';
import { useLibrary } from '../state/library';
import { CloudArchiveCard, SpotifyImportCard, TelegramCard } from '../components/SourceSettings';
import {
  ArchiveDiscoverySettings,
  EnrichmentPanel,
  PlaybackDownloadsSettings,
  TorrentSettingsCard
} from '../components/SettingsExtras';
import { useNavigation } from '../state/navigation';
import { useToast } from '../state/toast';
import { useUI } from '../state/ui';
import { useUpdates } from '../state/updates';
import { useI18n, translate } from '../i18n';
import type { AppLanguage, TFunction } from '../i18n';
import { albumCountLabel, artistCountLabel, formatLocalDate, formatLocalRelative, formatNumber, songCountLabel } from '../i18n/format';
import { localizeBackendMessage, localizeInstallInfo, localizeUpdateError } from '../i18n/backend';
import {
  ISSUES_URL,
  LICENSE_URL,
  PROJECT_URL,
  RELEASES_URL,
  cx,
  safeExternalLink
} from '../utils';

const DAY_MS = 24 * 60 * 60 * 1000;

function baseName(filePath: string): string {
  const parts = filePath.split('/');
  return parts[parts.length - 1] || filePath;
}

function pathIsInside(child: string, parent: string): boolean {
  const prefix = parent.endsWith('/') ? parent : `${parent}/`;
  return child === parent || child.startsWith(prefix);
}

function ignoredReasonText(t: TFunction, reason: UpdateReason | null, latestVersion: string | null): string {
  switch (reason) {
    case 'draft':
      return t('settings.updates.ignored.draft');
    case 'prerelease':
      return t('settings.updates.ignored.prerelease');
    case 'no-compatible-asset':
      return latestVersion
        ? t('settings.updates.ignored.noAsset', { version: latestVersion })
        : t('settings.updates.ignored.noAssetGeneric');
    case 'invalid-version':
      return t('settings.updates.ignored.invalidVersion');
    case 'invalid-current-version':
      return t('settings.updates.ignored.invalidCurrent');
    default:
      return t('settings.updates.ignored.default');
  }
}

function phaseLabel(t: TFunction, phase: string): string {
  switch (phase) {
    case 'discovering':
      return t('settings.library.scan.discovering');
    case 'reading':
      return t('settings.library.scan.reading');
    case 'saving':
      return t('settings.library.scan.saving');
    case 'done':
      return t('settings.library.scan.done');
    case 'error':
      return t('settings.library.scan.error');
    default:
      return t('settings.library.scan.scanning');
  }
}

export function SettingsScreen() {
  const { t, language } = useI18n();
  const {
    library,
    tracks,
    stats,
    isAddingFolder,
    addFolders,
    rescan,
    settings,
    setAutoCheckUpdates,
    updateSettings,
    verifyLibraryFiles
  } = useLibrary();
  const { scan, isScanning } = useActivity();
  const { updateState, installError, checkNow, downloadNow, installNow, clearInstallError } = useUpdates();
  const { route } = useNavigation();
  const { openModal } = useUI();
  const { toast } = useToast();
  const [info, setInfo] = useState<BootstrapData | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    window.muify
      .bootstrap()
      .then((data) => {
        if (alive) setInfo(data);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const libraryRef = useRef<HTMLElement>(null);
  const downloadsRef = useRef<HTMLDivElement>(null);
  const sourcesRef = useRef<HTMLDivElement>(null);
  const updatesRef = useRef<HTMLElement>(null);
  const aboutRef = useRef<HTMLElement>(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (route.name !== 'settings' || !route.section) return;
    const map: Record<string, { current: Element | null } | undefined> = {
      library: libraryRef,
      downloads: downloadsRef,
      sources: sourcesRef,
      updates: updatesRef,
      about: aboutRef
    };
    const target = map[route.section];
    const timer = window.setTimeout(() => target?.current?.scrollIntoView({ block: 'start' }), 0);
    return () => window.clearTimeout(timer);
  }, [route]);

  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const folder of library.folders) {
      let count = 0;
      for (const track of tracks) {
        if (pathIsInside(track.path, folder.path)) count += 1;
      }
      counts.set(folder.path, count);
    }
    return counts;
  }, [library.folders, tracks]);

  const scrollTo = (target: { current: Element | null }) => {
    target.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scrollToId = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scanPercent =
    scan && scan.phase === 'reading' && scan.total > 0
      ? Math.round((scan.processed / scan.total) * 100)
      : scan && (scan.phase === 'saving' || scan.phase === 'done')
        ? 100
        : 0;

  const {
    checking,
    checkedAt,
    result,
    error,
    download,
    install,
    appImagePath,
    currentVersion
  } = updateState;
  const lastChecked = checkedAt ?? settings.lastUpdateCheckAt;
  const autoCheckDue =
    settings.autoCheckUpdates && (lastChecked === null || Date.now() - lastChecked >= DAY_MS);

  const handleAutoCheck = async (enabled: boolean) => {
    const ok = await setAutoCheckUpdates(enabled);
    if (ok) toast(enabled ? t('settings.updates.autoOnToast') : t('settings.updates.autoOffToast'), 'info');
  };

  const handleLanguage = async (next: AppLanguage) => {
    if (next === settings.language) return;
    const ok = await updateSettings({ language: next });
    if (ok) toast(translate(next, 'settings.language.saved'), 'success');
  };

  const handleDownload = () => {
    clearInstallError();
    void downloadNow();
  };

  const handleInstall = () => {
    clearInstallError();
    void installNow();
  };

  const handleCopy = async (text: string) => {
    const ok = await window.muify.copyText(text);
    if (ok) {
      setCopied(true);
      toast(t('settings.updates.copied'), 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      toast(t('settings.updates.copyFailed'), 'error');
    }
  };

  const localizedInstall = install ? localizeInstallInfo(t, install) : null;

  let updateStatusPanel: ReactNode;
  if (error) {
    updateStatusPanel = (
      <div className="update-panel update-panel--error" role="status">
        <span className="update-panel__icon" aria-hidden="true">
          <AlertIcon size={22} />
        </span>
        <div className="update-panel__text">
          <strong>{t('settings.updates.errorTitle')}</strong>
          <p>{localizeUpdateError(t, error)}</p>
        </div>
        <button type="button" className="btn btn--outline btn--sm" onClick={() => void checkNow()} disabled={checking}>
          {t('common.tryAgain')}
        </button>
      </div>
    );
  } else if (result?.status === 'available' && result.release && result.asset && result.kind) {
    const { release, asset, kind } = result;
    const sizeBytes = asset.size > 0 ? asset.size : download?.total ?? 0;
    const isReady = download?.status === 'ready';
    updateStatusPanel = (
      <div className="release-card">
        <div className="release-card__head">
          <div>
            <span className="release-card__badge">{t('settings.updates.available')}</span>
            <h3 className="release-card__title">{release.title}</h3>
            <p className="release-card__meta">
              {t('settings.updates.version', { version: release.versionString })}
              {release.publishedAt
                ? t('settings.updates.released', { date: formatLocalDate(language, release.publishedAt) })
                : ''}
            </p>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => safeExternalLink(release.htmlUrl)}
            title={t('settings.updates.openGithubTitle')}
          >
            <ExternalLinkIcon size={16} />
            {t('settings.updates.viewGithub')}
          </button>
        </div>

        {release.notes.trim().length > 0 ? (
          <div className="release-notes">
            <h4>{t('settings.updates.whatsNew')}</h4>
            <div className="release-notes__body selectable">{release.notes.trim().slice(0, 6000)}</div>
          </div>
        ) : null}

        <div className="release-asset">
          <span className="release-asset__icon" aria-hidden="true">
            <DownloadIcon size={20} />
          </span>
          <div className="release-asset__text">
            <strong>{asset.name}</strong>
            <span>
              {kind === 'appimage' ? t('settings.updates.appImagePackage') : t('settings.updates.debPackage')}
              {sizeBytes > 0 ? ` • ${formatBytes(sizeBytes)}` : ''}
            </span>
          </div>
        </div>

        {!download ? (
          <div className="release-download">
            <button type="button" className="btn btn--primary" onClick={handleDownload}>
              <DownloadIcon size={18} />
              {t('settings.updates.download')}
            </button>
            <p className="release-hint">{t('settings.updates.downloadHint')}</p>
          </div>
        ) : download.status === 'downloading' || download.status === 'verifying' ? (
          <div className="download-panel" role="status" aria-live="polite">
            <div className="download-panel__row">
              <strong>
                {download.status === 'verifying'
                  ? t('settings.updates.verifying')
                  : t('settings.updates.downloading', { name: download.fileName })}
              </strong>
              <span>
                {download.status === 'verifying' ? '100%' : `${formatNumber(language, Math.round(download.percent))}%`}
              </span>
            </div>
            <div
              className="progress-bar progress-bar--green"
              role="progressbar"
              aria-label={t('settings.updates.progressAria')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={download.total > 0 ? Math.round(download.percent) : undefined}
            >
              <span
                className={cx('progress-bar__fill', download.total <= 0 && download.status === 'downloading' && 'progress-bar__fill--indeterminate')}
                style={{ width: download.total > 0 ? `${Math.max(2, download.percent)}%` : '35%' }}
              />
            </div>
            <p className="download-panel__detail">
              {download.total > 0
                ? t('settings.updates.downloadedOf', {
                    received: formatBytes(download.received),
                    total: formatBytes(download.total)
                  })
                : t('settings.updates.downloadedBytes', { received: formatBytes(download.received) })}
            </p>
          </div>
        ) : download.status === 'error' ? (
          <div className="update-panel update-panel--error" role="alert">
            <span className="update-panel__icon" aria-hidden="true">
              <AlertIcon size={22} />
            </span>
            <div className="update-panel__text">
              <strong>{t('settings.updates.downloadErrorTitle')}</strong>
              <p>{localizeUpdateError(t, download.error) || t('settings.updates.downloadErrorFallback')}</p>
            </div>
            <button type="button" className="btn btn--outline btn--sm" onClick={handleDownload}>
              {t('common.tryAgain')}
            </button>
          </div>
        ) : isReady ? (
          <div className="download-ready">
            <div className={cx('verify-banner', download.verified ? 'verify-banner--ok' : 'verify-banner--warn')}>
              <span className="verify-banner__icon" aria-hidden="true">
                {download.verified ? <CheckCircleIcon size={20} /> : <InfoIcon size={20} />}
              </span>
              <div>
                <strong>
                  {download.verified ? t('settings.updates.verifiedTitle') : t('settings.updates.completeTitle')}
                </strong>
                <p>
                  {download.verified ? t('settings.updates.verifiedText') : t('settings.updates.unverifiedText')}
                </p>
              </div>
            </div>

            {localizedInstall?.action === 'revealed' ? (
              <div className="install-result" role="status">
                <strong>{localizedInstall.message}</strong>
                {localizedInstall.instructions ? (
                  <>
                    <p className="install-result__title">{localizedInstall.instructions.title}</p>
                    <ol className="install-steps">
                      {localizedInstall.instructions.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                    <div className="command-box">
                      <code className="command-box__code selectable">{localizedInstall.instructions.command}</code>
                      <button
                        type="button"
                        className="btn btn--outline btn--sm command-box__copy"
                        onClick={() => void handleCopy(localizedInstall.instructions!.command)}
                      >
                        <CopyIcon size={16} />
                        {copied ? t('settings.updates.copiedLabel') : t('settings.updates.copy')}
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
            ) : localizedInstall?.action === 'replaced' ? (
              <div className="install-result" role="status">
                <strong>{localizedInstall.message}</strong>
                <p className="install-result__hint">{t('settings.updates.restarting')}</p>
              </div>
            ) : (
              <>
                <div className="release-download">
                  {appImagePath ? (
                    <>
                      <button type="button" className="btn btn--primary" onClick={handleInstall}>
                        <RefreshIcon size={18} />
                        {t('settings.updates.installRestart')}
                      </button>
                      <p className="release-hint">
                        {t('settings.updates.installAppImageHint', { name: baseName(appImagePath) })}
                      </p>
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn btn--primary" onClick={handleInstall}>
                        <FolderIcon size={18} />
                        {kind === 'deb' ? t('settings.updates.showDebSteps') : t('settings.updates.showInstallSteps')}
                      </button>
                      <p className="release-hint">{t('settings.updates.installHint')}</p>
                    </>
                  )}
                </div>
                {installError ? (
                  <div className="update-panel update-panel--error" role="alert">
                    <span className="update-panel__icon" aria-hidden="true">
                      <AlertIcon size={22} />
                    </span>
                    <div className="update-panel__text">
                      <strong>{t('settings.updates.installErrorTitle')}</strong>
                      <p>{localizeUpdateError(t, installError)}</p>
                    </div>
                  </div>
                ) : null}
              </>
            )}
            <p className="release-hint release-hint--small">
              {t('settings.updates.downloadedTo', { name: download.fileName })}
            </p>
          </div>
        ) : null}
      </div>
    );
  } else if (result?.status === 'up-to-date') {
    updateStatusPanel = (
      <div className="update-panel update-panel--success" role="status">
        <span className="update-panel__icon" aria-hidden="true">
          <CheckCircleIcon size={22} />
        </span>
        <div className="update-panel__text">
          <strong>{t('settings.updates.latestTitle')}</strong>
          <p>
            {result.latestVersion
              ? t('settings.updates.latestTextWith', { version: currentVersion, latest: result.latestVersion })
              : t('settings.updates.latestText', { version: currentVersion })}
          </p>
        </div>
      </div>
    );
  } else if (result?.status === 'ignored') {
    updateStatusPanel = (
      <div className="update-panel update-panel--info" role="status">
        <span className="update-panel__icon" aria-hidden="true">
          <InfoIcon size={22} />
        </span>
        <div className="update-panel__text">
          <strong>{t('settings.updates.noUpdateTitle')}</strong>
          <p>{ignoredReasonText(t, result.reason, result.latestVersion)}</p>
        </div>
      </div>
    );
  } else if (checking) {
    updateStatusPanel = (
      <div className="update-panel update-panel--info" role="status">
        <span className="update-panel__icon spin" aria-hidden="true">
          <RefreshIcon size={22} />
        </span>
        <div className="update-panel__text">
          <strong>{t('settings.updates.checkingTitle')}</strong>
          <p>{t('settings.updates.checkingText')}</p>
        </div>
      </div>
    );
  } else {
    updateStatusPanel = (
      <div className="update-panel update-panel--info" role="status">
        <span className="update-panel__icon" aria-hidden="true">
          <InfoIcon size={22} />
        </span>
        <div className="update-panel__text">
          <strong>{autoCheckDue ? t('settings.updates.readyTitle') : t('settings.updates.autoOnTitle')}</strong>
          <p>
            {lastChecked
              ? t('settings.updates.lastCheckedInfo', { relative: formatLocalRelative(t, language, lastChecked) })
              : t('settings.updates.neverCheckedInfo')}
          </p>
        </div>
      </div>
    );
  }

  const electronVersion = info?.electronVersion ?? '—';
  const chromeVersion = info?.chromeVersion ?? '—';
  const nodeVersion = info?.nodeVersion ?? '—';
  const dataPath = info?.userDataPath ?? '';

  return (
    <div className="screen settings-screen">
      <header className="settings-head">
        <p className="eyebrow">{t('settings.eyebrow')}</p>
        <h1 className="page-title">{t('settings.title')}</h1>
        <p className="page-sub">{t('settings.sub')}</p>
      </header>

      <section className="settings-card" id="settings-language" aria-labelledby="settings-language-title">
        <header className="settings-card__head">
          <span className="settings-card__icon" aria-hidden="true">
            <SettingsIcon size={22} />
          </span>
          <div>
            <h2 id="settings-language-title">{t('settings.language.title')}</h2>
            <p>{t('settings.language.hint')}</p>
          </div>
        </header>
        <div className="settings-card__body">
          <label className="field settings-language-select">
            <span className="field__label">{t('settings.language.label')}</span>
            <select
              className="input"
              value={settings.language}
              onChange={(event) => void handleLanguage(event.target.value as AppLanguage)}
              aria-label={t('settings.language.label')}
            >
              <option value="fa">{t('settings.language.fa')}</option>
              <option value="en">{t('settings.language.en')}</option>
            </select>
          </label>
        </div>
      </section>

      <nav className="settings-nav" aria-label={t('settings.navAria')}>
        <button type="button" className="pill-tab" onClick={() => scrollTo(sourcesRef)}>
          <ShieldIcon size={16} /> {t('settings.nav.sources')}
        </button>
        <button type="button" className="pill-tab" onClick={() => scrollTo(downloadsRef)}>
          <DownloadIcon size={16} /> {t('settings.nav.downloads')}
        </button>
        <button type="button" className="pill-tab" onClick={() => scrollTo(libraryRef)}>
          <FolderIcon size={16} /> {t('settings.nav.library')}
        </button>
        <button type="button" className="pill-tab" onClick={() => scrollTo(updatesRef)}>
          <DownloadIcon size={16} /> {t('settings.nav.updates')}
        </button>
        <button type="button" className="pill-tab" onClick={() => scrollTo(aboutRef)}>
          <InfoIcon size={16} /> {t('settings.nav.about')}
        </button>
      </nav>

      <div className="settings-group" id="settings-sources" ref={sourcesRef}>
        <CloudArchiveCard />
        <TelegramCard />
        <SpotifyImportCard />
        <ArchiveDiscoverySettings />
        <TorrentSettingsCard />
      </div>

      <div ref={downloadsRef}>
        <PlaybackDownloadsSettings />
      </div>

      <section className="settings-card" id="settings-library" ref={libraryRef} aria-labelledby="settings-library-title">
        <header className="settings-card__head">
          <span className="settings-card__icon" aria-hidden="true">
            <FolderIcon size={22} />
          </span>
          <div>
            <h2 id="settings-library-title">{t('settings.library.title')}</h2>
            <p>{t('settings.library.description')}</p>
          </div>
        </header>
        <div className="settings-card__body">
          {library.folders.length === 0 ? (
            <div className="settings-callout">
              <span className="settings-callout__icon" aria-hidden="true">
                <FolderPlusIcon size={22} />
              </span>
              <div>
                <strong>{t('settings.library.emptyTitle')}</strong>
                <p>{t('settings.library.emptyDescription')}</p>
              </div>
            </div>
          ) : (
            <ul className="folder-list" aria-label={t('settings.library.foldersAria')}>
              {library.folders.map((folder) => {
                const count = folderCounts.get(folder.path) ?? 0;
                return (
                  <li key={folder.path} className="folder-row">
                    <span className="folder-row__icon" aria-hidden="true">
                      <FolderIcon size={20} />
                    </span>
                    <div className="folder-row__text">
                      <span className="folder-row__path selectable" title={folder.path}>
                        {folder.path}
                      </span>
                      <span className="folder-row__meta">
                        {songCountLabel(t, language, count)} •{' '}
                        {folder.lastScanAt
                          ? t('settings.library.lastScanned', {
                              time: formatLocalRelative(t, language, folder.lastScanAt)
                            })
                          : t('settings.library.waitingFirstScan')}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm folder-row__remove"
                      onClick={() => openModal({ type: 'removeFolder', folderPath: folder.path })}
                      aria-label={t('settings.library.removeAria', { path: folder.path })}
                      title={t('settings.library.removeTitle')}
                    >
                      <TrashIcon size={16} />
                      {t('settings.library.removeButton')}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="settings-actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                if (!isAddingFolder) void addFolders();
              }}
              disabled={isAddingFolder}
            >
              <FolderPlusIcon size={18} />
              {isAddingFolder ? t('common.opening') : t('settings.library.addFolder')}
            </button>
            <button
              type="button"
              className="btn btn--outline"
              onClick={() => void rescan()}
              disabled={isScanning || library.folders.length === 0}
              title={library.folders.length === 0 ? t('settings.library.rescanTitleAdd') : t('settings.library.rescanTitle')}
            >
              <RefreshIcon size={18} className={isScanning ? 'spin' : undefined} />
              {isScanning ? t('settings.library.scanning') : t('settings.library.rescan')}
            </button>
            <button
              type="button"
              className="btn btn--outline"
              disabled={verifying || tracks.filter((track) => track.path).length === 0}
              onClick={() => {
                setVerifying(true);
                void verifyLibraryFiles().finally(() => setVerifying(false));
              }}
              title={t('settings.library.verifyTitle')}
            >
              <CheckCircleIcon size={18} />
              {verifying ? t('settings.library.verifying') : t('settings.library.verify')}
            </button>
            <span className="settings-summary">
              {stats.trackCount > 0
                ? `${songCountLabel(t, language, stats.trackCount)} • ${albumCountLabel(t, language, stats.albumCount)} • ${artistCountLabel(t, language, stats.artistCount)}`
                : t('settings.library.noSongs')}
            </span>
          </div>

          {scan && scan.phase !== 'done' ? (
            <div className="scan-panel" role="status" aria-live="polite">
              <div className="scan-panel__row">
                <strong>
                  {phaseLabel(t, scan.phase)}
                  {scan.phase === 'discovering' && scan.found > 0
                    ? t('settings.library.scan.found', { count: formatNumber(language, scan.found) })
                    : ''}
                </strong>
                <span>
                  {scan.phase === 'discovering' ? '' : `${formatNumber(language, scanPercent)}%`}
                </span>
              </div>
              <div
                className="progress-bar progress-bar--green"
                role="progressbar"
                aria-label={t('settings.library.scan.progressAria')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={scan.phase === 'discovering' ? undefined : scanPercent}
              >
                <span
                  className={cx('progress-bar__fill', scan.phase === 'discovering' && 'progress-bar__fill--indeterminate')}
                  style={{ width: scan.phase === 'discovering' ? '35%' : `${Math.max(3, scanPercent)}%` }}
                />
              </div>
              <p className="scan-panel__detail">
                {scan.phase === 'reading'
                  ? t('settings.library.scan.readingDetail', {
                      processed: formatNumber(language, scan.processed),
                      total: formatNumber(language, scan.total),
                      current: scan.currentFile
                        ? t('settings.library.scan.currentFile', { name: baseName(scan.currentFile) })
                        : ''
                    })
                  : scan.phase === 'saving'
                    ? t('settings.library.scan.savingDetail')
                    : scan.phase === 'error'
                      ? scan.warnings[scan.warnings.length - 1] ?? t('settings.library.scan.errorDetail')
                      : t('settings.library.scan.discoveringDetail')}
              </p>
              {scan.added + scan.updated + scan.removed > 0 ? (
                <p className="scan-panel__counts">
                  {t('settings.library.scan.counts', {
                    added: formatNumber(language, scan.added),
                    updated: formatNumber(language, scan.updated),
                    removed: formatNumber(language, scan.removed)
                  })}
                </p>
              ) : null}
              {scan.warnings.length > 0 && scan.phase !== 'error' ? (
                <ul className="scan-panel__warnings">
                  {scan.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : scan && scan.phase === 'done' && scan.finishedAt ? (
            <p className="settings-footnote">
              {t('settings.library.scan.doneNote', {
                time: formatLocalRelative(t, language, scan.finishedAt),
                added: formatNumber(language, scan.added),
                updated: formatNumber(language, scan.updated),
                removed: formatNumber(language, scan.removed)
              })}
              {scan.warnings.length > 0 ? ` ${scan.warnings[0]}` : ''}
            </p>
          ) : null}

          <label className="switch-row">
            <span className="switch-row__text">
              <strong>{t('settings.library.watchTitle')}</strong>
              <span>{t('settings.library.watchDescription')}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={settings.autoWatchFolders}
              onChange={(event) => void updateSettings({ autoWatchFolders: event.target.checked })}
              aria-label={t('settings.library.watchTitle')}
            />
          </label>

          <label className="switch-row">
            <span className="switch-row__text">
              <strong>{t('settings.library.autoEnrichTitle')}</strong>
              <span>{t('settings.library.autoEnrichDescription')}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={settings.autoEnrichOnImport}
              onChange={(event) => void updateSettings({ autoEnrichOnImport: event.target.checked })}
              aria-label={t('settings.library.autoEnrichTitle')}
            />
          </label>

          <EnrichmentPanel />
        </div>
      </section>

      <section className="settings-card" id="settings-updates" ref={updatesRef} aria-labelledby="settings-updates-title">
        <header className="settings-card__head">
          <span className="settings-card__icon" aria-hidden="true">
            <DownloadIcon size={22} />
          </span>
          <div>
            <h2 id="settings-updates-title">{t('settings.updates.title')}</h2>
            <p>
              {t('settings.updates.description')}
            </p>
          </div>
        </header>
        <div className="settings-card__body">
          <div className="update-current">
            <div className="update-current__brand">
              <img src="./icons/muify-icon.svg" alt="" width={44} height={44} draggable={false} />
              <div className="update-current__text">
                <strong>Muify {currentVersion}</strong>
                <span>
                  {appImagePath ? t('settings.updates.appImageNote') : t('settings.updates.manualNote')}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="btn btn--outline update-current__check"
              onClick={() => void checkNow()}
              disabled={checking}
            >
              <RefreshIcon size={18} className={checking ? 'spin' : undefined} />
              {checking ? t('settings.updates.checking') : t('settings.updates.check')}
            </button>
          </div>

          <label className="switch-row">
            <span className="switch-row__text">
              <strong>{t('settings.updates.autoTitle')}</strong>
              <span>{t('settings.updates.autoDescription')}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={settings.autoCheckUpdates}
              onChange={(event) => void handleAutoCheck(event.target.checked)}
              aria-label={t('settings.updates.autoTitle')}
            />
          </label>

          {updateStatusPanel}

          <p className="settings-footnote settings-footnote--row">
            <span>
              {t('settings.updates.lastChecked', {
                value: lastChecked
                  ? t('settings.updates.lastCheckedValue', {
                      relative: formatLocalRelative(t, language, lastChecked),
                      date: formatLocalDate(language, lastChecked)
                    })
                  : t('common.never')
              })}
            </span>
            <span>
              {appImagePath ? t('settings.updates.updateModeAppImage') : t('settings.updates.updateModeManual')}
            </span>
          </p>
        </div>
      </section>

      <section className="settings-card" id="settings-about" ref={aboutRef} aria-labelledby="settings-about-title">
        <header className="settings-card__head">
          <span className="settings-card__icon" aria-hidden="true">
            <InfoIcon size={22} />
          </span>
          <div>
            <h2 id="settings-about-title">{t('settings.about.title')}</h2>
            <p>{t('settings.about.description')}</p>
          </div>
        </header>
        <div className="settings-card__body">
          <div className="about-hero">
            <img className="about-hero__logo" src="./icons/muify-icon.svg" alt={t('settings.about.iconAlt')} width={72} height={72} draggable={false} />
            <div>
              <h3>Muify</h3>
              <p className="about-hero__version">{t('settings.about.versionLicense', { version: currentVersion })}</p>
              <p className="about-hero__desc">{t('settings.about.longDescription')}</p>
            </div>
          </div>

          <dl className="about-grid">
            <div>
              <dt>{t('settings.about.version')}</dt>
              <dd>{currentVersion}</dd>
            </div>
            <div>
              <dt>{t('settings.about.license')}</dt>
              <dd>MIT</dd>
            </div>
            <div>
              <dt>Electron</dt>
              <dd>{electronVersion}</dd>
            </div>
            <div>
              <dt>Chromium</dt>
              <dd>{chromeVersion}</dd>
            </div>
            <div>
              <dt>Node.js</dt>
              <dd>{nodeVersion}</dd>
            </div>
            <div>
              <dt>{t('settings.about.dataFolder')}</dt>
              <dd className="selectable" title={dataPath || undefined}>
                {dataPath || '—'}
              </dd>
            </div>
          </dl>

          <div className="privacy-panel">
            <span className="privacy-panel__icon" aria-hidden="true">
              <ShieldIcon size={22} />
            </span>
            <div>
              <strong>{t('settings.about.privateTitle')}</strong>
              <p>{t('settings.about.privateText')}</p>
            </div>
          </div>

          <div className="about-links">
            <button type="button" className="btn btn--outline btn--sm" onClick={() => safeExternalLink(PROJECT_URL)}>
              <ExternalLinkIcon size={16} />
              {t('settings.about.github')}
            </button>
            <button type="button" className="btn btn--outline btn--sm" onClick={() => safeExternalLink(RELEASES_URL)}>
              <ExternalLinkIcon size={16} />
              {t('settings.about.releases')}
            </button>
            <button type="button" className="btn btn--outline btn--sm" onClick={() => safeExternalLink(ISSUES_URL)}>
              <ExternalLinkIcon size={16} />
              {t('settings.about.report')}
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => safeExternalLink(LICENSE_URL)}>
              <ExternalLinkIcon size={16} />
              {t('settings.about.mitLicense')}
            </button>
          </div>

          <p className="about-credits">{t('settings.about.credits')}</p>
        </div>
      </section>
    </div>
  );
}
