import { useEffect, useState } from 'react';
import { formatBytes } from '../../../shared/library';
import type { StreamCacheStatus } from '../../../shared/cloud';
import type { DownloadQuality, EqualizerPreset } from '../../../shared/types';
import { useActivity } from '../state/activity';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { useToast } from '../state/toast';
import { useUI } from '../state/ui';
import { useI18n } from '../i18n';
import type { TFunction } from '../i18n';
import { formatNumber } from '../i18n/format';
import { localizeBackendMessage, localizeEnrichmentPhase } from '../i18n/backend';
import {
  CheckCircleIcon,
  DownloadIcon,
  LinkIcon,
  SearchIcon,
  ShieldIcon,
  SparklesIcon
} from './Icons';

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
function eqOptions(t: TFunction): Array<{ value: EqualizerPreset; label: string }> {
  return [
    { value: 'flat', label: t('extras.eq.flat') },
    { value: 'bass', label: t('extras.eq.bass') },
    { value: 'rock', label: t('extras.eq.rock') },
    { value: 'pop', label: t('extras.eq.pop') },
    { value: 'vocal', label: t('extras.eq.vocal') },
    { value: 'electronic', label: t('extras.eq.electronic') }
  ];
}

function qualityOptions(t: TFunction): Array<{ value: DownloadQuality; label: string }> {
  return [
    { value: 'normal', label: t('extras.quality.normal') },
    { value: 'high', label: t('extras.quality.high') },
    { value: 'very_high', label: t('extras.quality.veryHigh') }
  ];
}

export function PlaybackDownloadsSettings() {
  const { t, language } = useI18n();
  const { settings, updateSettings, streamCacheStatus, clearStreamCache } = useLibrary();
  const [cache, setCache] = useState<StreamCacheStatus | null>(null);
  const [loadingCache, setLoadingCache] = useState(true);
  const [clearingCache, setClearingCache] = useState(false);

  useEffect(() => {
    let alive = true;
    void streamCacheStatus().then((status) => {
      if (!alive) return;
      if (status) setCache(status);
      setLoadingCache(false);
    });
    return () => {
      alive = false;
    };
  }, [streamCacheStatus]);

  const refreshCache = async () => {
    const status = await streamCacheStatus();
    if (status) setCache(status);
  };

  const handleClearCache = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    const cleared = await clearStreamCache();
    if (cleared) await refreshCache();
    setClearingCache(false);
  };

  const cacheSummary = cache
    ? t('extras.cache.summary', {
        bytes: formatBytes(cache.bytes),
        max: formatBytes(cache.maxBytes),
        count: formatNumber(language, cache.entries),
        unit: t(cache.entries === 1 ? 'extras.cache.entryOne' : 'extras.cache.entryOther')
      })
    : loadingCache
      ? t('extras.cache.checking')
      : t('extras.cache.unavailable');

  return (
    <section className="settings-card" id="settings-downloads" aria-labelledby="settings-downloads-title">
      <header className="settings-card__head">
        <span className="settings-card__icon" aria-hidden="true">
          <DownloadIcon size={22} />
        </span>
        <div>
          <h2 id="settings-downloads-title">{t('extras.playback.title')}</h2>
          <p>{t('extras.playback.description')}</p>
        </div>
      </header>
      <div className="settings-card__body">
        <label className="switch-row">
          <span className="switch-row__text">
            <strong>{t('extras.lossless.title')}</strong>
            <span>{t('extras.lossless.description')}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={settings.losslessAudio}
            onChange={(event) => void updateSettings({ losslessAudio: event.target.checked })}
            aria-label={t('extras.lossless.title')}
          />
        </label>

        <label className="switch-row">
          <span className="switch-row__text">
            <strong>{t('extras.normalize.title')}</strong>
            <span>{t('extras.normalize.description')}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={settings.normalizeVolume}
            onChange={(event) => void updateSettings({ normalizeVolume: event.target.checked })}
            aria-label={t('extras.normalize.title')}
          />
        </label>

        <div className="source-form__grid settings-select-grid">
          <label className="field">
            <span className="field__label">{t('extras.equalizer')}</span>
            <select
              className="input"
              value={settings.equalizerPreset}
              onChange={(event) => void updateSettings({ equalizerPreset: event.target.value as EqualizerPreset })}
            >
              {eqOptions(t).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">{t('extras.speed')}</span>
            <select
              className="input"
              value={String(settings.playbackSpeed)}
              onChange={(event) => void updateSettings({ playbackSpeed: Number(event.target.value) })}
            >
              {SPEED_OPTIONS.map((speed) => (
                <option key={speed} value={String(speed)}>
                  {speed}×
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">{t('extras.quality')}</span>
            <select
              className="input"
              value={settings.downloadQuality}
              onChange={(event) => void updateSettings({ downloadQuality: event.target.value as DownloadQuality })}
            >
              {qualityOptions(t).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <span className="field__hint field__hint--left">{t('extras.quality.hint')}</span>
          </label>
        </div>

        <div className="switch-row">
          <span className="switch-row__text">
            <strong>{t('extras.cache.title')}</strong>
            <span>{t('extras.cache.description')}</span>
          </span>
          <div className="source-actions">
            <span className="settings-summary">{cacheSummary}</span>
            <button
              type="button"
              className="btn btn--outline btn--sm"
              onClick={() => void handleClearCache()}
              disabled={clearingCache || loadingCache || !cache || cache.bytes <= 0}
            >
              {clearingCache ? t('extras.cache.clearing') : t('extras.cache.clear')}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function EnrichmentPanel() {
  const { t, language } = useI18n();
  const { enrichment, enrichLibraryMissing, cancelEnrichment } = useLibrary();
  const { enrichmentProgress } = useActivity();
  const running = enrichmentProgress.running;
  const percent =
    enrichmentProgress.total > 0
      ? Math.min(100, Math.round((enrichmentProgress.processed / enrichmentProgress.total) * 100))
      : null;
  const profileCount = Object.keys(enrichment.albums).length + Object.keys(enrichment.artists).length;

  return (
    <div className="enrichment-panel">
      <div className="enrichment-panel__head">
        <span className="enrichment-panel__icon" aria-hidden="true">
          <SparklesIcon size={20} />
        </span>
        <div>
          <strong>{t('extras.enrichment.title')}</strong>
          <p>
            {t('extras.enrichment.description')}
            {profileCount > 0 ? ` ${t('extras.enrichment.cached', { count: formatNumber(language, profileCount) })}` : ''}
          </p>
        </div>
      </div>
      {running ? (
        <div className="scan-panel" role="status" aria-live="polite">
          <div className="scan-panel__row">
            <strong>
              {enrichmentProgress.phase ? localizeEnrichmentPhase(t, enrichmentProgress.phase) : t('extras.enrichment.enriching')}
              {enrichmentProgress.currentLabel ? ` — ${enrichmentProgress.currentLabel}` : ''}
            </strong>
            <span>{percent !== null ? `${percent}%` : ''}</span>
          </div>
          <div
            className="progress-bar progress-bar--green"
            role="progressbar"
            aria-label={t('extras.enrichment.progressAria')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? undefined}
          >
            <span
              className={cxClass('progress-bar__fill', percent === null && 'progress-bar__fill--indeterminate')}
              style={{ width: percent !== null ? `${Math.max(3, percent)}%` : '35%' }}
            />
          </div>
          <p className="scan-panel__detail">
            {t('extras.enrichment.checked', {
              processed: formatNumber(language, enrichmentProgress.processed),
              total: formatNumber(language, enrichmentProgress.total)
            })}
          </p>
        </div>
      ) : null}
      {enrichmentProgress.summary && !running ? (
        <p className="settings-note">{localizeBackendMessage(t, language, enrichmentProgress.summary.note) || t('extras.enrichment.updated', { count: formatNumber(language, enrichmentProgress.summary.tracksUpdated) })}</p>
      ) : null}
      <div className="source-actions">
        <button
          type="button"
          className="btn btn--outline"
          disabled={running}
          onClick={() => void enrichLibraryMissing(false)}
        >
          <SparklesIcon size={16} />
          {running ? t('extras.enrichment.running') : t('extras.enrichment.run')}
        </button>
        {running ? (
          <button type="button" className="btn btn--ghost" onClick={() => void cancelEnrichment()}>
            {t('common.cancel')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function cxClass(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function ArchiveDiscoverySettings() {
  const { t } = useI18n();
  const { settings, updateSettings } = useLibrary();
  const { navigate } = useNavigation();
  const { openModal } = useUI();
  const { toast } = useToast();

  return (
    <section className="settings-card" id="settings-archive" aria-labelledby="settings-archive-title">
      <header className="settings-card__head">
        <span className="settings-card__icon" aria-hidden="true">
          <SearchIcon size={22} />
        </span>
        <div>
          <h2 id="settings-archive-title">{t('extras.archive.title')}</h2>
          <p>{t('extras.archive.description')}</p>
        </div>
      </header>
      <div className="settings-card__body">
        <label className="switch-row">
          <span className="switch-row__text">
            <strong>{t('extras.archive.includeTitle')}</strong>
            <span>{t('extras.archive.includeDescription')}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={settings.includeRestrictedLicenses}
            onChange={(event) => {
              void updateSettings({ includeRestrictedLicenses: event.target.checked });
              toast(event.target.checked ? t('extras.archive.includeOnToast') : t('extras.archive.includeOffToast'), 'info');
            }}
            aria-label={t('extras.archive.includeAria')}
          />
        </label>
        <div className="source-actions">
          <button type="button" className="btn btn--primary" onClick={() => navigate({ name: 'archiveSearch' })}>
            <SearchIcon size={16} />
            {t('extras.archive.browse')}
          </button>
          <button type="button" className="btn btn--outline" onClick={() => openModal({ type: 'directUrl' })}>
            <LinkIcon size={16} />
            {t('extras.archive.addLink')}
          </button>
        </div>
      </div>
    </section>
  );
}

export function TorrentSettingsCard() {
  const { t } = useI18n();
  const { settings, updateSettings } = useLibrary();
  const { openModal } = useUI();
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const enabled = settings.torrentsEnabled;

  const enable = async () => {
    if (!confirmed || busy) return;
    setBusy(true);
    const ok = await updateSettings({ torrentsEnabled: true });
    setBusy(false);
    if (ok) {
      setConfirming(false);
      setConfirmed(false);
      toast(t('extras.torrents.enabledToast'), 'info');
    }
  };

  const disable = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await updateSettings({ torrentsEnabled: false });
    setBusy(false);
    if (ok) toast(t('extras.torrents.disabledToast'), 'info');
  };

  return (
    <section className="settings-card" id="settings-torrents" aria-labelledby="settings-torrents-title">
      <header className="settings-card__head">
        <span className="settings-card__icon" aria-hidden="true">
          <ShieldIcon size={22} />
        </span>
        <div>
          <h2 id="settings-torrents-title">{t('extras.torrents.title')}</h2>
          <p>{t('extras.torrents.description')}</p>
        </div>
      </header>
      <div className="settings-card__body">
        {enabled ? (
          <>
            <div className="source-headline">
              <span className="source-status source-status--connected">
                <span className="source-status__dot" aria-hidden="true" />
                {t('extras.torrents.enabledStatus')}
              </span>
            </div>
            <div className="source-actions">
              <button type="button" className="btn btn--outline" onClick={() => openModal({ type: 'torrents' })}>
                <SearchIcon size={16} />
                {t('extras.torrents.openSearch')}
              </button>
              <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void disable()}>
                {t('extras.torrents.disable')}
              </button>
            </div>
          </>
        ) : confirming ? (
          <div className="torrent-confirm">
            <div className="rights-warning">
              <span className="rights-warning__icon" aria-hidden="true">
                <ShieldIcon size={22} />
              </span>
              <div>
                <strong>{t('extras.torrents.beforeTitle')}</strong>
                <p>{t('extras.torrents.beforeText')}</p>
              </div>
            </div>
            <label className="rights-confirm">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                data-autofocus
              />
              <span>
                <strong>{t('extras.torrents.confirmStrong')}</strong>
                <span>{t('extras.torrents.confirmText')}</span>
              </span>
            </label>
            <div className="source-actions">
              <button type="button" className="btn btn--primary" disabled={!confirmed || busy} onClick={() => void enable()}>
                <CheckCircleIcon size={16} />
                {busy ? t('extras.torrents.enabling') : t('extras.torrents.enable')}
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => {
                  setConfirming(false);
                  setConfirmed(false);
                }}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="source-headline">
              <span className="source-status source-status--idle">
                <span className="source-status__dot" aria-hidden="true" />
                {t('extras.torrents.offStatus')}
              </span>
            </div>
            <div className="source-actions">
              <button type="button" className="btn btn--outline" onClick={() => setConfirming(true)}>
                <ShieldIcon size={16} />
                {t('extras.torrents.enablePrompt')}
              </button>
            </div>
          </>
        )}
        <p className="settings-note">{t('extras.torrents.note')}</p>
      </div>
    </section>
  );
}

