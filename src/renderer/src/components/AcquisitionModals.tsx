import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { formatBytes, formatDuration } from '../../../shared/library';
import { validateHttpsUrl } from '../../../shared/network';
import type { LegalSourceMatch } from '../../../shared/smart-match';
import type { TorrentPickResult } from '../../../shared/api';
import type { TorrentSearchHit } from '../../../shared/torrent';
import { useLibrary } from '../state/library';
import { useToast } from '../state/toast';
import { useUI } from '../state/ui';
import { cleanErrorMessage, safeWebLink } from '../utils';
import { useI18n } from '../i18n';
import type { TFunction } from '../i18n';
import { formatLocalLongDuration, formatNumber } from '../i18n/format';
import { localizeSourceName, localizeUrlValidationError } from '../i18n/helpers';
import { localizeBackendMessage } from '../i18n/backend';
import { CoverArt } from './CoverArt';
import {
  AlertIcon,
  CheckCircleIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  InfoIcon,
  LinkIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon
} from './Icons';
import { Modal } from './Modal';

function qualityLabel(t: TFunction, quality: string): string {
  switch (quality) {
    case 'hi_res':
      return t('acquire.quality.hi_res');
    case 'lossless':
      return t('acquire.quality.lossless');
    case 'high':
      return t('acquire.quality.high');
    case 'mp3':
      return t('acquire.quality.mp3');
    default:
      return t('acquire.quality.audio');
  }
}

// ---------------------------------------------------------------------------
// Direct URL import
// ---------------------------------------------------------------------------

export function DirectUrlModal({
  attachTrackId,
  initialTitle,
  initialArtist,
  initialAlbum,
  onClose
}: {
  attachTrackId?: string;
  initialTitle?: string;
  initialArtist?: string;
  initialAlbum?: string;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const { tracksById, downloadDirectUrl } = useLibrary();
  const existing = attachTrackId ? tracksById[attachTrackId] : undefined;
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState(existing?.title ?? initialTitle ?? '');
  const [artist, setArtist] = useState(existing?.artist ?? initialArtist ?? '');
  const [album, setAlbum] = useState(existing?.album ?? initialAlbum ?? '');
  const [rights, setRights] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const validation = validateHttpsUrl(url);
    if (!validation.ok) {
      setError(localizeUrlValidationError(t, validation.error));
      return;
    }
    if (!rights) {
      setError(t('acquire.direct.rightsError'));
      return;
    }
    setError(null);
    setBusy(true);
    const ok = await downloadDirectUrl({
      url: validation.url ?? url.trim(),
      title: title.trim() || undefined,
      artist: artist.trim() || undefined,
      album: album.trim() || undefined,
      attachTrackId
    });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal
      title={existing ? t('acquire.direct.attachTitle', { title: existing.title }) : t('acquire.direct.title')}
      description={t('acquire.direct.description')}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            form="direct-url-form"
            className="btn btn--primary"
            disabled={busy || url.trim().length === 0 || !rights}
          >
            <DownloadIcon size={16} />
            {busy ? t('common.starting') : t('acquire.direct.downloadAudio')}
          </button>
        </>
      }
    >
      <form id="direct-url-form" className="form-stack" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <label className="field">
          <span className="field__label">{t('acquire.direct.audioUrl')}</span>
          <input
            className="input"
            type="url"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              if (error) setError(null);
            }}
            placeholder="https://example.org/track.mp3"
            autoComplete="off"
            spellCheck={false}
            data-autofocus
            aria-invalid={Boolean(error)}
          />
          <span className="field__hint field__hint--left">{t('acquire.direct.urlHint')}</span>
        </label>
        <div className="source-form__grid">
          <label className="field">
            <span className="field__label">
              {t('acquire.direct.titleLabel')} <span className="field__optional">{t('modal.optional')}</span>
            </span>
            <input className="input" type="text" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={300} />
          </label>
          <label className="field">
            <span className="field__label">
              {t('acquire.direct.artist')} <span className="field__optional">{t('modal.optional')}</span>
            </span>
            <input className="input" type="text" value={artist} onChange={(event) => setArtist(event.target.value)} maxLength={300} />
          </label>
          <label className="field">
            <span className="field__label">
              {t('acquire.direct.album')} <span className="field__optional">{t('modal.optional')}</span>
            </span>
            <input className="input" type="text" value={album} onChange={(event) => setAlbum(event.target.value)} maxLength={300} />
          </label>
        </div>
        <label className="rights-confirm">
          <input
            type="checkbox"
            checked={rights}
            onChange={(event) => {
              setRights(event.target.checked);
              if (error) setError(null);
            }}
          />
          <span>
            <strong>{t('acquire.direct.rights')}</strong>
            <span>{t('acquire.direct.rightsNote')}</span>
          </span>
        </label>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Legal source finder
// ---------------------------------------------------------------------------

function verdictLabel(t: TFunction, verdict: LegalSourceMatch['verdict']): string {
  switch (verdict) {
    case 'exact':
      return t('acquire.legal.exact');
    case 'strong':
      return t('acquire.legal.strong');
    case 'possible':
      return t('acquire.legal.possible');
    default:
      return t('acquire.legal.low');
  }
}

export function LegalSourcesModal({ trackId, onClose }: { trackId: string; onClose: () => void }) {
  const { t, language } = useI18n();
  const { tracksById, settings } = useLibrary();
  const { openModal } = useUI();
  const { toast } = useToast();
  const [sources, setSources] = useState<LegalSourceMatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyIndex, setBusyIndex] = useState<number | null>(null);
  const [downloaded, setDownloaded] = useState<Set<number>>(new Set());
  const track = tracksById[trackId];

  useEffect(() => {
    let alive = true;
    setSources(null);
    setError(null);
    window.muify
      .findLegalSources(trackId)
      .then((results) => {
        if (alive) setSources(results);
      })
      .catch((reason: unknown) => {
        if (alive) setError(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('acquire.legal.errorFallback'))));
      });
    return () => {
      alive = false;
    };
  }, [trackId]);

  if (!track) return null;

  const downloadMatch = async (match: LegalSourceMatch, index: number) => {
    if (busyIndex !== null) return;
    setBusyIndex(index);
    try {
      const task = await window.muify.downloadArchiveMatch(trackId, match);
      setDownloaded((current) => new Set(current).add(index));
      toast(t('acquire.legal.downloadingToast', { title: task.title || match.track.title }), 'success');
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('acquire.legal.downloadError'))), 'error');
    } finally {
      setBusyIndex(null);
    }
  };

  return (
    <Modal
      title={t('acquire.legal.title')}
      description={t('acquire.legal.description', { title: track.title, artist: track.artist })}
      onClose={onClose}
      size="lg"
      footer={
        <>
          {settings.torrentsEnabled ? (
            <button
              type="button"
              className="btn btn--outline"
              onClick={() => openModal({ type: 'torrents', query: `${track.artist} ${track.title}`.trim() })}
            >
              <SearchIcon size={16} />
              {t('menu.searchTorrents')}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn--outline"
            onClick={() => openModal({ type: 'directUrl', attachTrackId: track.id, title: track.title, artist: track.artist, album: track.album })}
          >
            <LinkIcon size={16} />
            {t('menu.attachAudio')}
          </button>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {t('common.close')}
          </button>
        </>
      }
    >
      <div className="legal-target">
        <CoverArt kind="track" coverId={track.coverId} coverUrl={track.coverUrl} seed={track.album} className="legal-target__art" />
        <div>
          <strong>{track.title}</strong>
          <span>
            {track.artist}
            {track.album ? ` · ${track.album}` : ''}
            {track.durationMs > 0 ? ` · ${formatDuration(track.durationMs)}` : ''}
          </span>
        </div>
      </div>

      {sources === null && !error ? (
        <div className="source-loading" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          {t('acquire.legal.searching')}
        </div>
      ) : error ? (
        <div className="settings-callout settings-callout--error" role="alert">
          <span className="settings-callout__icon" aria-hidden="true">
            <AlertIcon size={20} />
          </span>
          <div>
            <strong>{t('acquire.legal.errorTitle')}</strong>
            <p>{error}</p>
          </div>
        </div>
      ) : sources && sources.length === 0 ? (
        <div className="panel-empty">
          <span className="panel-empty__icon" aria-hidden="true">
            <ShieldIcon size={24} />
          </span>
          <p className="panel-empty__title">{t('acquire.legal.emptyTitle')}</p>
          <p className="panel-empty__text">{t('acquire.legal.emptyText')}</p>
        </div>
      ) : (
        <ul className="source-results" aria-label={t('acquire.legal.matchesAria')}>
          {sources!.map((match, index) => (
            <li key={`${match.identifier}-${match.track.fileName}`} className="source-result">
              <div className="source-result__head">
                <span className={`match-badge match-badge--${match.verdict}`}>{verdictLabel(t, match.verdict)}</span>
                <span className="source-result__confidence">{t('acquire.legal.confidence', { percent: formatNumber(language, Math.round(match.confidence * 100)) })}</span>
                {match.pinnable ? <span className="source-result__pin">{t('acquire.legal.autoEligible')}</span> : null}
              </div>
              <div className="source-result__body">
                <strong>{match.track.title}</strong>
                <span>
                  {match.track.artists.join(', ') || track.artist} · {match.itemTitle}
                  {match.track.durationMs > 0 ? ` · ${formatDuration(match.track.durationMs)}` : ''}
                </span>
                <span className="source-result__meta">
                  {match.track.license} · {formatBytes(match.track.sizeBytes)}
                  {match.reasons.length > 0 ? ` · ${match.reasons.join(', ')}` : ''}
                </span>
                {match.track.attribution ? <span className="source-result__attribution">{match.track.attribution}</span> : null}
              </div>
              <div className="source-result__actions">
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  disabled={busyIndex !== null || downloaded.has(index)}
                  onClick={() => void downloadMatch(match, index)}
                >
                  {downloaded.has(index) ? <CheckCircleIcon size={15} /> : <DownloadIcon size={15} />}
                  {downloaded.has(index) ? t('acquire.legal.queued') : busyIndex === index ? t('common.starting') : t('common.download')}
                </button>
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  onClick={() => safeWebLink(match.itemPageUrl || match.track.sourceUrl)}
                >
                  <ExternalLinkIcon size={15} />
                  {t('acquire.legal.source')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Torrents (opt-in)
// ---------------------------------------------------------------------------

export function TorrentsModal({ initialQuery, onClose }: { initialQuery?: string; onClose: () => void }) {
  const { t, language } = useI18n();
  const { settings, updateSettings } = useLibrary();
  const { toast } = useToast();
  const [confirmed, setConfirmed] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [query, setQuery] = useState(initialQuery ?? '');
  const [hits, setHits] = useState<TorrentSearchHit[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [pick, setPick] = useState<TorrentPickResult | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const enabled = settings.torrentsEnabled;

  const runSearch = async (rawQuery?: string) => {
    const q = (rawQuery ?? query).trim();
    if (q.length < 2) {
      toast(t('acquire.torrents.minChars'), 'info');
      return;
    }
    setQuery(q);
    setSearching(true);
    setErrors([]);
    try {
      const result = await window.muify.torrentSearch(q);
      setHits(result.hits);
      setErrors(result.errors);
    } catch (reason) {
      setHits([]);
      setErrors([localizeBackendMessage(t, language, cleanErrorMessage(reason, t('acquire.torrents.searchFailed')))]);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (enabled && initialQuery && initialQuery.trim().length >= 2) {
      void runSearch(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  const enable = async () => {
    if (!confirmed || enabling) return;
    setEnabling(true);
    const ok = await updateSettings({ torrentsEnabled: true });
    setEnabling(false);
    if (ok) toast(t('acquire.torrents.enabledToast'), 'info');
  };

  const addMagnetHit = async (hit: TorrentSearchHit) => {
    if (busy) return;
    setBusy(true);
    try {
      const task = await window.muify.torrentAddMagnet(hit.magnetUri, {
        name: hit.title,
        originLabel: hit.providerName,
        sourcePageUrl: hit.sourceUrl
      });
      toast(t('acquire.torrents.addedImportToast', { name: task.name }), 'success');
      onClose();
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('acquire.torrents.addError'))), 'error');
    } finally {
      setBusy(false);
    }
  };

  const addLink = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const value = link.trim();
    if (!value) return;
    setLinkError(null);
    if (value.toLowerCase().startsWith('magnet:')) {
      setBusy(true);
      try {
        const task = await window.muify.torrentAddMagnet(value);
        toast(t('acquire.torrents.addedSelectingToast', { name: task.name }), 'success');
        setLink('');
        onClose();
      } catch (reason) {
        setLinkError(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('acquire.torrents.magnetError'))));
      } finally {
        setBusy(false);
      }
      return;
    }
    const validation = validateHttpsUrl(value);
    if (!validation.ok || !validation.url) {
      setLinkError(t('acquire.torrents.invalidLink'));
      return;
    }
    setBusy(true);
    try {
      const task = await window.muify.torrentAddUrl(validation.url);
      toast(t('acquire.torrents.addedImportToast', { name: task.name }), 'success');
      setLink('');
      onClose();
    } catch (reason) {
      setLinkError(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('acquire.torrents.linkError'))));
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await window.muify.torrentPickFile();
      if (result) {
        setPick(result);
        setSelected(new Set(result.defaultSelection));
      }
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('acquire.torrents.pickError'))), 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmPick = async () => {
    if (!pick || busy) return;
    if (selected.size === 0) {
      toast(t('acquire.torrents.selectOne'), 'error');
      return;
    }
    setBusy(true);
    try {
      const task = await window.muify.torrentAddFile(pick.filePath, {
        name: pick.name,
        selectedIndices: [...selected].sort((a, b) => a - b),
        originLabel: t('acquire.torrents.torrentFile')
      });
      toast(t('acquire.torrents.addedDownloadsToast', { name: task.name }), 'success');
      onClose();
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('acquire.torrents.addError'))), 'error');
    } finally {
      setBusy(false);
    }
  };

  const audioFiles = useMemo(() => pick?.preview.files.filter((file) => file.audio) ?? [], [pick]);

  if (!enabled) {
    return (
      <Modal title={t('acquire.torrents.enableTitle')} onClose={onClose} size="md">
        <div className="rights-warning">
          <span className="rights-warning__icon" aria-hidden="true">
            <ShieldIcon size={24} />
          </span>
          <div>
            <strong>{t('acquire.torrents.offTitle')}</strong>
            <p>{t('acquire.torrents.offText')}</p>
          </div>
        </div>
        <label className="rights-confirm">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} data-autofocus />
          <span>
            <strong>{t('acquire.torrents.rightsStrong')}</strong>
            <span>{t('acquire.torrents.rightsText')}</span>
          </span>
        </label>
        <div className="source-actions">
          <button type="button" className="btn btn--primary" disabled={!confirmed || enabling} onClick={() => void enable()}>
            {enabling ? t('acquire.torrents.enabling') : t('acquire.torrents.enableButton')}
          </button>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={t('acquire.torrents.title')}
      description={t('acquire.torrents.description')}
      onClose={onClose}
      size="lg"
      footer={
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          {t('common.close')}
        </button>
      }
    >
      {pick ? (
        <div className="torrent-pick">
          <div className="torrent-pick__head">
            <div>
              <strong>{pick.preview.name}</strong>
              <span>
                {t('acquire.torrents.pickMeta', { size: formatBytes(pick.preview.totalBytes), count: formatNumber(language, pick.preview.files.length) })}
              </span>
            </div>
            <button type="button" className="icon-btn" onClick={() => setPick(null)} aria-label={t('acquire.torrents.cancelSelection')}>
              <CloseIcon size={18} />
            </button>
          </div>
          {audioFiles.length === 0 ? (
            <p className="form-error" role="alert">
              {t('acquire.torrents.noAudio')}
            </p>
          ) : (
            <ul className="torrent-files" aria-label={t('acquire.torrents.audioFilesAria')}>
              {audioFiles.map((file) => (
                <li key={file.index}>
                  <label className="torrent-file">
                    <input
                      type="checkbox"
                      checked={selected.has(file.index)}
                      onChange={(event) => {
                        setSelected((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(file.index);
                          else next.delete(file.index);
                          return next;
                        });
                      }}
                    />
                    <span className="torrent-file__path" title={file.path}>
                      {file.path}
                    </span>
                    <span className="torrent-file__size">{formatBytes(file.sizeBytes)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="source-actions">
            <button type="button" className="btn btn--primary" disabled={busy || selected.size === 0} onClick={() => void confirmPick()}>
              <DownloadIcon size={16} />
              {busy ? t('common.adding') : t(selected.size === 1 ? 'acquire.torrents.downloadFiles.one' : 'acquire.torrents.downloadFiles.other', { count: formatNumber(language, selected.size) })}
            </button>
            <button type="button" className="btn btn--outline" onClick={() => setPick(null)} disabled={busy}>
              {t('acquire.torrents.back')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <form
            className="picker-search picker-search--sticky"
            onSubmit={(event) => {
              event.preventDefault();
              void runSearch();
            }}
            role="search"
          >
            <SearchIcon size={18} className="picker-search__icon" />
            <input
              className="picker-search__input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('acquire.torrents.searchPlaceholder')}
              aria-label={t('acquire.torrents.searchAria')}
              spellCheck={false}
              data-autofocus
            />
            <button type="submit" className="btn btn--primary btn--sm" disabled={searching || query.trim().length < 2}>
              {searching ? t('common.searching') : t('archiveSearch.search')}
            </button>
          </form>

          <div className="torrent-add-row">
            <button type="button" className="btn btn--outline btn--sm" onClick={() => void pickFile()} disabled={busy}>
              <DownloadIcon size={15} />
              {t('acquire.torrents.addFile')}
            </button>
            <form className="torrent-link-form" onSubmit={(event) => void addLink(event)}>
              <input
                className="input"
                type="text"
                value={link}
                onChange={(event) => {
                  setLink(event.target.value);
                  if (linkError) setLinkError(null);
                }}
                placeholder={t('acquire.torrents.magnetPlaceholder')}
                aria-label={t('acquire.torrents.magnetAria')}
                spellCheck={false}
              />
              <button type="submit" className="btn btn--outline btn--sm" disabled={busy || link.trim().length === 0}>
                {t('acquire.torrents.add')}
              </button>
            </form>
          </div>
          {linkError ? (
            <p className="form-error" role="alert">
              {linkError}
            </p>
          ) : null}

          {searching ? (
            <div className="source-loading" role="status" aria-live="polite">
              <span className="spinner" aria-hidden="true" />
              {t('acquire.torrents.searching')}
            </div>
          ) : hits === null ? (
            <p className="modal-note">{t('acquire.torrents.initialNote')}</p>
          ) : hits.length === 0 ? (
            <p className="picker-empty">{t('acquire.torrents.noMatches', { query: query.trim() })}</p>
          ) : (
            <ul className="torrent-results" aria-label={t('acquire.torrents.resultsAria')}>
              {hits.slice(0, 30).map((hit) => (
                <li key={hit.id} className="torrent-result">
                  <div className="torrent-result__body">
                    <strong title={hit.title}>{hit.title}</strong>
                    <span className="torrent-result__meta">
                      <span className={`quality-badge quality-badge--${hit.quality}`}>{qualityLabel(t, hit.quality)}</span>
                      {hit.providerName} · {formatBytes(hit.sizeBytes)}
                      {hit.seeders !== null ? ` · ${t('acquire.torrents.seeders', { count: formatNumber(language, hit.seeders) })}` : ''}
                    </span>
                  </div>
                  <div className="torrent-result__actions">
                    {hit.sourceUrl ? (
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => safeWebLink(hit.sourceUrl)} title={t('acquire.torrents.openSourceTitle')}>
                        <ExternalLinkIcon size={14} />
                      </button>
                    ) : null}
                    <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => void addMagnetHit(hit)}>
                      <DownloadIcon size={14} />
                      {t('acquire.torrents.add')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {errors.length > 0 ? (
            <p className="settings-note settings-note--warn">
              {t('acquire.torrents.providersFailed', { errors: errors.join(' ') })}
            </p>
          ) : null}
          <p className="settings-note">{t('acquire.torrents.footnote')}</p>
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Track info / provenance
// ---------------------------------------------------------------------------

export function TrackInfoModal({ trackId, onClose }: { trackId: string; onClose: () => void }) {
  const { t, language } = useI18n();
  const { tracksById, isLiked, enrichTrack } = useLibrary();
  const { toast } = useToast();
  const track = tracksById[trackId];
  if (!track) return null;
  const rows: Array<{ label: string; value: string; selectable?: boolean }> = [
    { label: t('acquire.info.titleLabel'), value: track.title },
    { label: t('acquire.info.artist'), value: track.artist },
    { label: t('acquire.info.album'), value: track.album },
    { label: t('acquire.info.albumArtist'), value: track.albumArtist || '—' },
    { label: t('acquire.info.trackDisc'), value: `${track.trackNumber ?? '—'} / ${track.discNumber ?? '—'}` },
    { label: t('acquire.info.year'), value: track.year ? String(track.year) : '—' },
    { label: t('acquire.info.releaseDate'), value: track.releaseDate ?? '—' },
    { label: t('acquire.info.albumType'), value: track.albumType ?? '—' },
    { label: t('acquire.info.genre'), value: track.genre ?? '—' },
    { label: t('acquire.info.genres'), value: track.genres && track.genres.length > 0 ? track.genres.join(', ') : '—' },
    { label: t('acquire.info.label'), value: track.label ?? '—' },
    { label: t('acquire.info.duration'), value: track.durationMs > 0 ? formatLocalLongDuration(t, language, track.durationMs) : '—' },
    { label: t('acquire.info.format'), value: track.format || '—' },
    { label: t('acquire.info.source'), value: localizeSourceName(t, track.source) },
    { label: t('acquire.info.file'), value: track.path || t('acquire.info.notDownloaded'), selectable: true },
    { label: t('acquire.info.size'), value: track.size > 0 ? formatBytes(track.size) : '—' },
    { label: t('acquire.info.isrc'), value: track.isrc ?? '—' },
    { label: t('acquire.info.musicbrainz'), value: track.mbid ?? '—' },
    { label: t('acquire.info.license'), value: track.license ?? track.cloud?.license ?? '—' },
    { label: t('acquire.info.attribution'), value: track.attribution ?? '—', selectable: true },
    {
      label: t('acquire.info.enrichedBy'),
      value:
        track.enrichmentSources && track.enrichmentSources.length > 0
          ? `${track.enrichmentSources.join(', ')} (${formatNumber(language, Math.round((track.enrichmentConfidence ?? 0) * 100))}%)`
          : '—'
    }
  ];
  const sourceLink = track.sourceUrl ?? track.cloud?.sourceUrl ?? null;
  const copy = async () => {
    const text = [
      `${track.title} — ${track.artist}`,
      track.album ? t('menu.albumLine', { album: track.album }) : '',
      track.isrc ? `ISRC: ${track.isrc}` : '',
      sourceLink ? `Source: ${sourceLink}` : ''
    ]
      .filter(Boolean)
      .join('\n');
    const ok = await window.muify.copyText(text);
    toast(ok ? t('acquire.info.copied') : t('acquire.info.copyFailed'), ok ? 'success' : 'error');
  };

  return (
    <Modal
      title={t('acquire.info.title')}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" className="btn btn--outline" onClick={() => void enrichTrack(track.id, true)}>
            <RefreshIcon size={16} />
            {t('album.refreshMetadata')}
          </button>
          <button type="button" className="btn btn--outline" onClick={() => void copy()}>
            <CopyIcon size={16} />
            {t('acquire.info.copyInfo')}
          </button>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {t('common.close')}
          </button>
        </>
      }
    >
      <div className="legal-target">
        <CoverArt kind="track" coverId={track.coverId} coverUrl={track.coverUrl} seed={track.album} className="legal-target__art" />
        <div>
          <strong>{track.title}</strong>
          <span>
            {track.artist} · {track.album || t('acquire.info.unknownAlbum')} {isLiked(track.id) ? `· ${t('acquire.info.liked')}` : ''}
          </span>
        </div>
      </div>
      <dl className="info-list">
        {rows.map((row) => (
          <div key={row.label} className="info-list__row">
            <dt>{row.label}</dt>
            <dd className={row.selectable ? 'selectable' : undefined} title={row.value}>
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      {sourceLink ? (
        <button type="button" className="btn btn--outline btn--sm" onClick={() => safeWebLink(sourceLink)}>
          <ExternalLinkIcon size={15} />
          {t('acquire.info.openSource')}
        </button>
      ) : null}
      {track.previewUrl ? (
        <p className="modal-note">
          <InfoIcon size={14} /> {t('acquire.info.preview')}
        </p>
      ) : null}
    </Modal>
  );
}
