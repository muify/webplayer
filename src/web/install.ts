import { sha1Hex } from '../shared/covers';
import { defaultSettings } from '../shared/types';
import { defaultHistoryState } from '../shared/history';
import { defaultEnrichmentState } from '../shared/enrichment';
import { idleCloudProgress } from '../shared/cloud';
import { emptyTelegramState } from '../shared/telegram';
import type { BootstrapData, CloudConfigureInput, DirectUrlInput, MuifyApi, SettingsPatch } from '../shared/api';
import type {
  AccountAuthResult,
  AccountCaptchaResult,
  AccountDeviceStartResult,
  AccountLoginInput,
  AccountRegisterInput,
  AccountStatus
} from '../shared/account';
import type { CatalogAlbum, CatalogArtist, CatalogTrackHit } from '../shared/catalog';
import type { CloudOfflineDownload, CloudOfflineDownloadResult, CloudRequestResult, CloudStatus, CloudSyncResult } from '../shared/cloud';
import type { DownloadTask, SmartDownloadResult, SmartDownloadState, StorageSummary } from '../shared/downloads';
import type { AlbumProfile, AlbumTracklistResult, ArtistProfile, EnrichmentProgress, EnrichmentState } from '../shared/enrichment';
import type { HistoryState } from '../shared/history';
import type { ImportResult, ImportStatus } from '../shared/spotify-import';
import type { TelegramStatus } from '../shared/telegram';
import type {
  LibraryData,
  PersistedPlaybackState,
  PlaylistsData,
  ScanProgress,
  Settings,
  Track
} from '../shared/types';
import type { UpdateUiState } from '../shared/update-core';
import { WebAccountApi } from './account-api';
import { fetchLyricsCached, getInternetArchiveItem, searchInternetArchive } from './archive-api';
import { catalogHitToTrack, cloudLocalTrackId, triggerBrowserDownload, WebCloudApi } from './cloud-api';
import { audioClearAll, audioDelete, audioPut, audioStats, estimateFreeBytes, kvGet, kvSet } from './idb';
import { importAudioFilesToIdb, pickJsonOrZipFile, pickLocalAudioFiles } from './local-import';
import {
  configureMediaResolver,
  registerTrackForMedia,
  registerTracksForMedia,
  setCachedAudioBlobUrl,
  unregisterTrackMediaUrl
} from './media-resolver';
import { createStarterLibrary, createStarterPlaylists } from './starter';

/**
 * Browser implementation of `MuifyApi` (`window.muify`).
 * Runs 100% client-side with IndexedDB persistence and only talks to the
 * Muify server for explicit user actions (search, auth, stream, download, request).
 */

const SHARED_LANG_KEY = 'muify-lang';
const APP_VERSION = '1.0.0-web';

type Listener<T> = (payload: T) => void;

class Emitter<T> {
  private readonly listeners = new Set<Listener<T>>();
  on(cb: Listener<T>): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  emit(value: T): void {
    for (const cb of this.listeners) cb(value);
  }
}

export interface WebMuifyExtras {
  isWebApp: true;
  openAuthModal?: () => void;
  openPremiumModal?: () => void;
  clearOfflineCache(): Promise<void>;
  signOutEverywhere(): Promise<{ ok: boolean; revoked: number }>;
  removeOfflineAudio(trackId: string): Promise<void>;
}

declare global {
  interface Window {
    muifyWeb?: WebMuifyExtras;
  }
}

function readSharedLanguage(): 'fa' | 'en' {
  if (typeof window !== 'undefined') {
    try {
      const langParam = new URLSearchParams(window.location.search).get('lang');
      if (langParam === 'en' || langParam === 'fa') {
        writeSharedLanguage(langParam);
        return langParam;
      }
    } catch {
      // ignore
    }
  }
  if (typeof localStorage === 'undefined') return 'fa';
  try {
    const val = localStorage.getItem(SHARED_LANG_KEY);
    if (val === 'en' || val === 'fa') return val;
  } catch {
    // ignore
  }
  return 'fa';
}

function writeSharedLanguage(lang: 'fa' | 'en'): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SHARED_LANG_KEY, lang);
  } catch {
    // ignore
  }
}

function idleEnrichmentProgress(): EnrichmentProgress {
  return {
    running: false,
    phase: 'idle',
    currentLabel: '',
    processed: 0,
    total: 0,
    summary: null
  };
}

function sanitizeImportedTracks(raw: unknown): Array<{ title: string; artist: string; album: string; durationMs?: number }> {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(obj.tracks)
    ? obj.tracks
    : Array.isArray(raw)
      ? (raw as unknown[])
      : Array.isArray(obj.items)
        ? obj.items
        : [];
  const out: Array<{ title: string; artist: string; album: string; durationMs?: number }> = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const track = (rec.track && typeof rec.track === 'object' ? (rec.track as Record<string, unknown>) : rec) as Record<string, unknown>;
    const title = String(track.title ?? track.trackName ?? track.name ?? '').trim();
    const artist = String(
      track.artist ??
        track.artistName ??
        (Array.isArray(track.artists) ? (track.artists[0] as { name?: string })?.name ?? track.artists[0] : '') ??
        ''
    ).trim();
    const album = String(track.album ?? track.albumName ?? '').trim() || 'Imported';
    if (!title) continue;
    out.push({
      title,
      artist: artist || 'Unknown artist',
      album,
      durationMs: typeof track.durationMs === 'number' ? track.durationMs : undefined
    });
    if (out.length >= 2000) break;
  }
  return out;
}

function linkedCountOf(library: LibraryData): number {
  let count = 0;
  for (const track of Object.values(library.tracks)) {
    if (track.cloud?.trackId) count += 1;
  }
  return count;
}

export function createWebMuifyApi(options: { baseUrl?: string } = {}): { api: MuifyApi; extras: WebMuifyExtras } {
  const defaultOrigin = options.baseUrl ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const accountApi = new WebAccountApi(defaultOrigin);
  const cloudApi = new WebCloudApi(defaultOrigin);

  let library: LibraryData = createStarterLibrary();
  let playlists: PlaylistsData = createStarterPlaylists();
  let settings: Settings = { ...defaultSettings(), language: readSharedLanguage() };
  let playbackState: PersistedPlaybackState | null = null;
  let history: HistoryState = defaultHistoryState();
  let enrichment: EnrichmentState = defaultEnrichmentState();
  const cloudArtistIdByLocalId = new Map<string, string>();
  let downloads: DownloadTask[] = [];
  let smartDownloads: Record<string, SmartDownloadState> = {};
  let offlineDownloads: Record<string, CloudOfflineDownload> = {};
  let cloudBaseUrl = defaultOrigin;
  let cloudBearerToken: string | null = null;

  let cloudStatus: CloudStatus = {
    enabled: true,
    hasToken: false,
    baseUrl: defaultOrigin,
    includeUnavailableTracks: true,
    lastSyncAt: null,
    lastSummary: '',
    lastError: '',
    stats: null,
    linkedTrackCount: 0,
    syncing: false,
    progress: idleCloudProgress(),
    offlineDownloads: {}
  };

  let importsStatus: ImportStatus = {
    version: 1,
    lastImportAt: null,
    backups: []
  };

  const baseTg = emptyTelegramState();
  const telegramStatus: TelegramStatus = {
    connected: false,
    botId: baseTg.botId,
    botUsername: baseTg.botUsername,
    apiBaseUrl: baseTg.apiBaseUrl,
    proxyUrl: baseTg.proxyUrl,
    lastSyncAt: null,
    lastSummary: '',
    lastError: '',
    chatsActive: 0,
    processedCount: 0,
    pendingLarge: 0,
    syncing: false,
    progress: {
      running: false,
      phase: 'idle',
      message: '',
      chats: 0,
      found: 0,
      imported: 0,
      pendingLarge: 0,
      failed: 0,
      currentFile: '',
      error: null
    }
  };

  const idleUpdateState: UpdateUiState = {
    currentVersion: APP_VERSION,
    checking: false,
    checkedAt: Date.now(),
    result: null,
    error: null,
    download: null,
    install: null,
    appImagePath: null
  };

  const libraryEvents = new Emitter<LibraryData>();
  const playlistsEvents = new Emitter<PlaylistsData>();
  const scanEvents = new Emitter<ScanProgress>();
  const cloudEvents = new Emitter<CloudStatus>();
  const accountEvents = new Emitter<AccountStatus>();
  const telegramEvents = new Emitter<TelegramStatus>();
  const importsEvents = new Emitter<ImportStatus>();
  const historyEvents = new Emitter<HistoryState>();
  const enrichmentEvents = new Emitter<EnrichmentState>();
  const enrichmentProgressEvents = new Emitter<EnrichmentProgress>();
  const downloadsEvents = new Emitter<DownloadTask[]>();
  const smartDownloadsEvents = new Emitter<Record<string, SmartDownloadState>>();
  const torrentEvents = new Emitter<never[]>();

  const emitCloud = () => {
    cloudStatus = {
      ...cloudStatus,
      linkedTrackCount: linkedCountOf(library),
      offlineDownloads: { ...offlineDownloads }
    };
    cloudEvents.emit(cloudStatus);
  };

  accountApi.onChange((nextAccount) => {
    cloudStatus = {
      ...cloudStatus,
      hasToken: nextAccount.signedIn || Boolean(cloudBearerToken)
    };
    accountEvents.emit(nextAccount);
    emitCloud();
  });

  const findTrack = (trackId: string): Track | null => {
    const direct = library.tracks[trackId];
    if (direct) return direct;
    for (const track of Object.values(library.tracks)) {
      if (track.cloud?.trackId === trackId) return track;
    }
    return null;
  };

  const setLibrary = (next: LibraryData) => {
    library = next;
    registerTracksForMedia(next.tracks);
    libraryEvents.emit(library);
    void kvSet('library', library);
  };

  const upsertTrack = (track: Track): Track => {
    const existing = findTrack(track.id) ?? (track.cloud?.trackId ? findTrack(track.cloud.trackId) : null);
    const saved: Track = existing
      ? {
          ...existing,
          ...track,
          id: existing.id,
          path: existing.path || track.path,
          coverId: track.coverId || existing.coverId,
          coverUrl: track.coverUrl || existing.coverUrl,
          cloud: track.cloud ? { ...existing.cloud, ...track.cloud } : existing.cloud
        }
      : track;
    const nextTracks = { ...library.tracks, [saved.id]: saved };
    registerTrackForMedia(saved);
    setLibrary({ ...library, tracks: nextTracks });
    return saved;
  };

  const setSmartState = (trackId: string, state: SmartDownloadState | null) => {
    const next = { ...smartDownloads };
    if (state) next[trackId] = state;
    else delete next[trackId];
    smartDownloads = next;
    smartDownloadsEvents.emit(smartDownloads);
  };

  const setOfflinePhase = (trackId: string, phase: CloudOfflineDownload | null) => {
    const next = { ...offlineDownloads };
    if (phase) next[trackId] = phase;
    else delete next[trackId];
    offlineDownloads = next;
    emitCloud();
  };

  const upsertDownloadTask = (task: DownloadTask) => {
    const idx = downloads.findIndex((d) => d.trackId === task.trackId);
    if (idx >= 0) {
      const next = [...downloads];
      next[idx] = task;
      downloads = next;
    } else {
      downloads = [task, ...downloads];
    }
    downloadsEvents.emit(downloads);
    void kvSet('downloads', downloads.slice(0, 100));
  };

  let bootstrapped = false;
  let bootstrapPromise: Promise<BootstrapData> | null = null;

  const loadStateFromIdb = async () => {
    const [savedLib, savedPl, savedSettings, savedPlayback, savedHistory, savedEnrichment, savedCloud, savedDownloads] =
      await Promise.all([
        kvGet<LibraryData>('library'),
        kvGet<PlaylistsData>('playlists'),
        kvGet<Settings>('settings'),
        kvGet<PersistedPlaybackState>('playbackState'),
        kvGet<HistoryState>('history'),
        kvGet<EnrichmentState>('enrichment'),
        kvGet<{ baseUrl?: string; bearerToken?: string | null; lastSyncAt?: number | null }>('cloud'),
        kvGet<DownloadTask[]>('downloads')
      ]);

    if (savedLib && savedLib.tracks && typeof savedLib.tracks === 'object' && Object.keys(savedLib.tracks).length > 0) {
      library = savedLib;
    } else {
      library = createStarterLibrary();
      void kvSet('library', library);
    }

    if (savedPl && Array.isArray(savedPl.playlists) && Array.isArray(savedPl.likedTrackIds)) {
      playlists = savedPl;
    } else {
      playlists = createStarterPlaylists();
      void kvSet('playlists', playlists);
    }

    const sharedLang = readSharedLanguage();
    settings = {
      ...defaultSettings(),
      ...(savedSettings ?? {}),
      language: savedSettings?.language || sharedLang
    };
    writeSharedLanguage(settings.language);

    playbackState = savedPlayback ?? null;
    history = savedHistory ?? defaultHistoryState();
    enrichment = savedEnrichment ?? defaultEnrichmentState();
    downloads = Array.isArray(savedDownloads) ? savedDownloads : [];

    if (savedCloud?.baseUrl) {
      cloudBaseUrl = savedCloud.baseUrl;
    }
    if (savedCloud?.bearerToken) {
      cloudBearerToken = savedCloud.bearerToken;
      cloudApi.setBearerToken(cloudBearerToken);
    }
    cloudApi.setBaseUrl(cloudBaseUrl);
    accountApi.setBaseUrl(cloudBaseUrl);

    cloudStatus = {
      ...cloudStatus,
      baseUrl: cloudBaseUrl,
      hasToken: Boolean(cloudBearerToken),
      lastSyncAt: savedCloud?.lastSyncAt ?? null,
      linkedTrackCount: linkedCountOf(library)
    };

    configureMediaResolver({
      baseUrl: cloudBaseUrl,
      token: cloudBearerToken,
      getTrack: findTrack
    });
    registerTracksForMedia(library.tracks);
  };

  const performCloudDownload = async (trackId: string): Promise<CloudOfflineDownloadResult> => {
    const track = findTrack(trackId);
    if (!track) {
      throw new Error('Track not found.');
    }
    const cloudId = track.cloud?.trackId || null;
    if (!cloudId) {
      throw new Error('This track is not linked to the Cloud Archive.');
    }
    if (!accountApi.getStatus().signedIn && !cloudBearerToken) {
      window.muifyWeb?.openAuthModal?.();
      throw new Error('Please sign in to stream or download from the Cloud Archive.');
    }

    const suggested = `${track.artist} - ${track.title}`.trim();
    const now = Date.now();
    const downloadUrl = `/v1/tracks/${encodeURIComponent(cloudId)}/download`;
    const totalBytes = track.cloud?.sizeBytes || track.size || -1;

    setOfflinePhase(track.id, { phase: 'downloading', progress: null });
    upsertDownloadTask({
      id: track.id,
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      sourceLabel: 'Cloud archive',
      url: downloadUrl,
      status: 'downloading',
      bytesDownloaded: 0,
      totalBytes,
      error: null,
      createdAt: now,
      updatedAt: now,
      startedAt: now,
      finishedAt: null,
      filePath: null
    });
    setSmartState(track.id, {
      trackId: track.id,
      phase: 'downloading',
      message: 'Downloading from Cloud Archive…',
      sourceLabel: 'Cloud archive',
      progress: null
    });

    try {
      const result = await cloudApi.downloadTrack(cloudId, suggested);
      if (result.mode === 'blob') {
        await audioPut({
          trackId: track.id,
          blob: result.blob,
          sizeBytes: result.sizeBytes,
          contentType: result.contentType,
          fileName: result.fileName,
          savedAt: Date.now()
        });
        const objectUrl = setCachedAudioBlobUrl(track.id, result.blob);
        const updated = upsertTrack({ ...track, path: objectUrl, size: result.sizeBytes, updatedAt: Date.now() });
        triggerBrowserDownload(objectUrl, result.fileName);
        upsertDownloadTask({
          id: track.id,
          trackId: track.id,
          title: track.title,
          artist: track.artist,
          album: track.album,
          sourceLabel: 'Cloud archive',
          url: downloadUrl,
          status: 'completed',
          bytesDownloaded: result.sizeBytes,
          totalBytes: result.sizeBytes,
          error: null,
          createdAt: now,
          updatedAt: Date.now(),
          startedAt: now,
          finishedAt: Date.now(),
          filePath: result.fileName
        });
        setOfflinePhase(track.id, null);
        setSmartState(track.id, null);
        void accountApi.refresh(cloudBearerToken);
        return { status: 'downloaded', track: updated };
      }

      // S3 presigned 307 redirect bypassed JS CORS — hand straight to browser download manager.
      triggerBrowserDownload(result.url, result.fileName);
      upsertDownloadTask({
        id: track.id,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        sourceLabel: 'Cloud archive',
        url: result.url,
        status: 'completed',
        bytesDownloaded: totalBytes > 0 ? totalBytes : 0,
        totalBytes,
        error: null,
        createdAt: now,
        updatedAt: Date.now(),
        startedAt: now,
        finishedAt: Date.now(),
        filePath: result.fileName
      });
      setOfflinePhase(track.id, null);
      setSmartState(track.id, null);
      void accountApi.refresh(cloudBearerToken);
      return { status: 'downloaded', track };
    } catch (err) {
      const e = err as { code?: string; message?: string };
      const code = e.code || 'download_failed';
      const msg = e.message || 'Download failed.';
      upsertDownloadTask({
        id: track.id,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        sourceLabel: 'Cloud archive',
        url: downloadUrl,
        status: 'failed',
        bytesDownloaded: 0,
        totalBytes,
        error: msg,
        createdAt: now,
        updatedAt: Date.now(),
        startedAt: now,
        finishedAt: null,
        filePath: null
      });
      setOfflinePhase(track.id, { phase: 'failed', progress: null });
      setSmartState(track.id, { trackId: track.id, phase: 'failed', message: msg, sourceLabel: 'Cloud archive', progress: null });
      if (code === 'unauthorized') window.muifyWeb?.openAuthModal?.();
      if (code === 'daily_download_limit' || code === 'download_quota_exceeded' || code === 'plan_required') {
        window.muifyWeb?.openPremiumModal?.();
      }
      throw new Error(msg);
    }
  };

  const api: MuifyApi = {
    async bootstrap(): Promise<BootstrapData> {
      if (bootstrapped) {
        return {
          appVersion: APP_VERSION,
          electronVersion: 'web',
          chromeVersion: 'browser',
          nodeVersion: 'web',
          platform: 'web',
          isPackaged: true,
          userDataPath: 'IndexedDB://muify-webapp-v1',
          library,
          playlists,
          settings,
          playbackState,
          updateState: idleUpdateState,
          scan: null,
          cloud: cloudStatus,
          account: accountApi.getStatus(),
          telegram: telegramStatus,
          imports: importsStatus,
          history,
          enrichment,
          enrichmentProgress: idleEnrichmentProgress(),
          downloads,
          smartDownloads,
          torrents: []
        };
      }
      if (!bootstrapPromise) {
        bootstrapPromise = (async () => {
          await loadStateFromIdb();
          bootstrapped = true;
          void accountApi.loadConfig();
          void accountApi.refresh(cloudBearerToken);
          return api.bootstrap();
        })();
      }
      return bootstrapPromise;
    },

    async addFolders(): Promise<LibraryData> {
      const files = await pickLocalAudioFiles('files');
      if (files.length === 0) return library;
      const startedAt = Date.now();
      scanEvents.emit({
        phase: 'reading',
        found: files.length,
        total: files.length,
        processed: 0,
        currentFile: files[0]?.name ?? null,
        added: 0,
        updated: 0,
        removed: 0,
        warnings: [],
        startedAt,
        finishedAt: null
      });
      const addedTracks = await importAudioFilesToIdb(files);
      const nextTracks = { ...library.tracks };
      let added = 0;
      for (const track of addedTracks) {
        if (!nextTracks[track.id]) added += 1;
        nextTracks[track.id] = track;
      }
      setLibrary({ ...library, tracks: nextTracks, lastScanAt: Date.now() });
      scanEvents.emit({
        phase: 'done',
        found: files.length,
        total: files.length,
        processed: files.length,
        currentFile: null,
        added,
        updated: addedTracks.length - added,
        removed: 0,
        warnings: [],
        startedAt,
        finishedAt: Date.now()
      });
      return library;
    },

    async removeFolder(): Promise<LibraryData> {
      return library;
    },

    async rescan(): Promise<void> {
      setLibrary({ ...library, lastScanAt: Date.now() });
    },

    async verifyLibraryFiles(): Promise<{ checked: number; missing: number; unreadable: number }> {
      return { checked: Object.keys(library.tracks).length, missing: 0, unreadable: 0 };
    },

    getPathForFile(): string {
      return '';
    },

    async savePlaylists(data: PlaylistsData): Promise<PlaylistsData> {
      playlists = data;
      playlistsEvents.emit(playlists);
      await kvSet('playlists', playlists);
      return playlists;
    },

    async saveSettings(patch: SettingsPatch): Promise<Settings> {
      settings = { ...settings, ...patch };
      if (patch.language) writeSharedLanguage(patch.language);
      await kvSet('settings', settings);
      return settings;
    },

    savePlaybackState(state: PersistedPlaybackState): void {
      playbackState = state;
      void kvSet('playbackState', state);
    },

    async openExternal(url: string): Promise<boolean> {
      if (typeof window === 'undefined' || !/^https?:\/\//i.test(url)) return false;
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    },

    async openWebUrl(url: string): Promise<boolean> {
      return api.openExternal(url);
    },

    async copyText(text: string): Promise<boolean> {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },

    checkForUpdates: async () => idleUpdateState,
    downloadUpdate: async () => idleUpdateState,
    installUpdate: async () => idleUpdateState,

    async cloudConfigure(input: CloudConfigureInput): Promise<CloudStatus> {
      const nextUrl = (input.baseUrl || defaultOrigin).replace(/\/+$/, '');
      cloudBaseUrl = nextUrl;
      cloudBearerToken = input.token?.trim() || null;
      cloudApi.setBaseUrl(cloudBaseUrl);
      cloudApi.setBearerToken(cloudBearerToken);
      accountApi.setBaseUrl(cloudBaseUrl);
      configureMediaResolver({ baseUrl: cloudBaseUrl, token: cloudBearerToken });
      await kvSet('cloud', { baseUrl: cloudBaseUrl, bearerToken: cloudBearerToken, lastSyncAt: cloudStatus.lastSyncAt });
      cloudStatus = {
        ...cloudStatus,
        enabled: true,
        baseUrl: cloudBaseUrl,
        hasToken: Boolean(cloudBearerToken) || accountApi.getStatus().signedIn,
        lastError: ''
      };
      emitCloud();
      await accountApi.refresh(cloudBearerToken);
      return cloudStatus;
    },

    async cloudSetIncludeUnavailableTracks(value: boolean): Promise<CloudStatus> {
      cloudStatus = { ...cloudStatus, includeUnavailableTracks: value };
      emitCloud();
      return cloudStatus;
    },

    async cloudDisconnect(): Promise<CloudStatus> {
      cloudBearerToken = null;
      cloudApi.setBearerToken(null);
      configureMediaResolver({ token: null });
      await kvSet('cloud', { baseUrl: cloudBaseUrl, bearerToken: null, lastSyncAt: cloudStatus.lastSyncAt });
      cloudStatus = { ...cloudStatus, hasToken: accountApi.getStatus().signedIn, lastError: '' };
      emitCloud();
      return cloudStatus;
    },

    async cloudSync(): Promise<CloudSyncResult> {
      cloudStatus = { ...cloudStatus, syncing: true, lastError: '' };
      emitCloud();
      const [stats] = await Promise.all([
        cloudApi.fetchStats().catch(() => null),
        accountApi.refresh(cloudBearerToken)
      ]);
      const now = Date.now();
      const resolvedStats = stats ?? cloudStatus.stats ?? {
        artists: {
          total: 0,
          followed: 0,
          saved: 0,
          metadataDone: 0,
          metadataPending: 0,
          metadataError: 0,
          verified: 0,
          autoVerified: 0,
          needsReview: 0,
          unverified: 0
        },
        albums: { total: 0 },
        tracks: { total: 0, withAudio: 0, queued: 0, downloading: 0, failed: 0, needsSource: 0, noAudio: 0 },
        audio: { bytes: 0 },
        jobs: { queued: 0, running: 0, done: 0, failed: 0, needsSource: 0 },
        archive: { completionPercent: 0, metadataPercent: 0 },
        updatedAt: now
      };
      cloudStatus = {
        ...cloudStatus,
        syncing: false,
        stats: resolvedStats,
        lastSyncAt: now,
        lastSummary: 'Cloud Archive is connected.'
      };
      await kvSet('cloud', { baseUrl: cloudBaseUrl, bearerToken: cloudBearerToken, lastSyncAt: now });
      emitCloud();
      return {
        summary: 'Cloud Archive is connected.',
        downloaded: 0,
        failed: 0,
        stats: resolvedStats,
        tracksAdded: 0,
        tracksUpdated: 0,
        tracksRemoved: 0
      };
    },

    async cloudCancelSync(): Promise<boolean> {
      cloudStatus = { ...cloudStatus, syncing: false };
      emitCloud();
      return true;
    },

    cloudDownloadTrack: performCloudDownload,

    async cloudRequestTrack(trackId: string): Promise<CloudRequestResult> {
      const track = findTrack(trackId);
      const res = await cloudApi.createRequest({
        kind: 'track',
        trackId: track?.cloud?.trackId ?? undefined,
        artist: track?.artist,
        album: track?.album,
        title: track?.title
      });
      if (!res.ok) {
        if (res.code === 'unauthorized') window.muifyWeb?.openAuthModal?.();
        if (res.code === 'daily_request_limit' || res.code === 'plan_required') window.muifyWeb?.openPremiumModal?.();
        throw new Error(res.message);
      }
      return {
        requestId: res.requestId,
        kind: 'track',
        queued: res.queued,
        alreadyQueued: res.alreadyQueued,
        alreadyAvailable: res.alreadyAvailable
      };
    },

    async cloudRequestAlbum(albumId: string): Promise<CloudRequestResult> {
      const res = await cloudApi.createRequest({ kind: 'album', albumId });
      if (!res.ok) {
        if (res.code === 'unauthorized') window.muifyWeb?.openAuthModal?.();
        if (res.code === 'daily_request_limit' || res.code === 'plan_required') window.muifyWeb?.openPremiumModal?.();
        throw new Error(res.message);
      }
      return {
        requestId: res.requestId,
        kind: 'album',
        queued: res.queued,
        alreadyQueued: res.alreadyQueued,
        alreadyAvailable: res.alreadyAvailable
      };
    },

    async cloudRequestArtist(artistId: string): Promise<CloudRequestResult> {
      const res = await cloudApi.createRequest({ kind: 'artist', artistId });
      if (!res.ok) {
        if (res.code === 'unauthorized') window.muifyWeb?.openAuthModal?.();
        if (res.code === 'daily_request_limit' || res.code === 'plan_required') window.muifyWeb?.openPremiumModal?.();
        throw new Error(res.message);
      }
      return {
        requestId: res.requestId,
        kind: 'artist',
        queued: res.queued,
        alreadyQueued: res.alreadyQueued,
        alreadyAvailable: res.alreadyAvailable
      };
    },

    async cloudStreamCacheStatus() {
      const stats = await audioStats();
      return { entries: stats.count, bytes: stats.totalBytes, maxBytes: 512 * 1024 * 1024 };
    },

    async cloudClearStreamCache(): Promise<boolean> {
      await audioClearAll();
      return true;
    },

    accountGetCaptcha: (): Promise<AccountCaptchaResult> => accountApi.getCaptcha(),
    accountRegister: (input: AccountRegisterInput): Promise<AccountAuthResult> => accountApi.register(input),
    accountLogin: (input: AccountLoginInput): Promise<AccountAuthResult> => accountApi.login(input),
    accountDeviceStart: async (): Promise<AccountDeviceStartResult> => ({
      ok: false,
      status: accountApi.getStatus(),
      error: { code: 'not_supported', message: 'Sign in directly with your username and password on the web.' }
    }),
    accountDeviceCancel: async () => accountApi.getStatus(),
    accountOpenDevicePage: async () => false,
    accountSignOut: async () => {
      if (cloudBearerToken) {
        cloudBearerToken = null;
        cloudApi.setBearerToken(null);
        configureMediaResolver({ token: null });
        await kvSet('cloud', { baseUrl: cloudBaseUrl, bearerToken: null, lastSyncAt: cloudStatus.lastSyncAt });
      }
      return accountApi.signOut();
    },
    accountRefresh: () => accountApi.refresh(cloudBearerToken),

    telegramConnect: async () => telegramStatus,
    telegramSetServerUrl: async () => telegramStatus,
    telegramSetProxyUrl: async () => telegramStatus,
    telegramDisconnect: async () => telegramStatus,
    telegramSync: async () => ({
      summary: 'Telegram inbox sync requires the desktop or Android app.',
      imported: 0,
      duplicates: 0,
      pendingLarge: 0,
      failed: 0,
      morePending: false
    }),

    async importPick(): Promise<ImportResult | null> {
      const file = await pickJsonOrZipFile();
      if (!file) return null;
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rows = sanitizeImportedTracks(parsed);
      const now = Date.now();
      let tracksAdded = 0;
      const nextTracks = { ...library.tracks };
      for (const row of rows) {
        const id = `t_${sha1Hex(`import:${row.artist.toLowerCase()}::${row.title.toLowerCase()}`).slice(0, 16)}`;
        if (nextTracks[id]) continue;
        nextTracks[id] = {
          id,
          path: '',
          title: row.title,
          artist: row.artist,
          album: row.album,
          albumArtist: row.artist,
          trackNumber: null,
          discNumber: 1,
          year: null,
          genre: null,
          durationMs: row.durationMs ?? 0,
          coverId: null,
          format: '',
          bitrate: null,
          sampleRate: null,
          lyrics: null,
          size: 0,
          mtimeMs: now,
          addedAt: now,
          updatedAt: now,
          source: 'import'
        };
        tracksAdded += 1;
      }
      setLibrary({ ...library, tracks: nextTracks });
      const report = {
        backupName: file.name,
        kind: 'muify-import' as const,
        sourceLabel: file.name,
        tracksAdded,
        tracksUpdated: 0,
        playlistsCreated: 0,
        playlistsUpdated: 0,
        likedAdded: 0,
        totalTracks: rows.length,
        totalPlaylists: 0,
        importedAt: now
      };
      importsStatus = {
        version: 1,
        lastImportAt: now,
        backups: [report, ...importsStatus.backups].slice(0, 20)
      };
      importsEvents.emit(importsStatus);
      return {
        backups: [report],
        tracksAdded,
        tracksUpdated: 0,
        playlistsCreated: 0
      };
    },

    async importPaths(): Promise<ImportResult> {
      return { backups: [], tracksAdded: 0, tracksUpdated: 0, playlistsCreated: 0 };
    },

    historyRecordPlay(trackId: string): void {
      const now = Date.now();
      const recentTrackIds = [trackId, ...history.recentTrackIds.filter((id) => id !== trackId)].slice(0, 200);
      history = {
        ...history,
        recentTrackIds,
        playCounts: { ...history.playCounts, [trackId]: (history.playCounts[trackId] ?? 0) + 1 },
        lastPlayedAt: { ...history.lastPlayedAt, [trackId]: now }
      };
      historyEvents.emit(history);
      void kvSet('history', history);
    },

    async addRecentSearch(query: string): Promise<HistoryState> {
      const clean = query.trim();
      if (clean.length < 2) return history;
      const lower = clean.toLowerCase();
      const next = [clean, ...history.recentSearches.filter((q) => q.toLowerCase() !== lower)].slice(0, 12);
      history = { ...history, recentSearches: next };
      historyEvents.emit(history);
      await kvSet('history', history);
      return history;
    },

    async removeRecentSearch(query: string): Promise<HistoryState> {
      history = { ...history, recentSearches: history.recentSearches.filter((q) => q !== query) };
      historyEvents.emit(history);
      await kvSet('history', history);
      return history;
    },

    async clearRecentSearches(): Promise<HistoryState> {
      history = { ...history, recentSearches: [] };
      historyEvents.emit(history);
      await kvSet('history', history);
      return history;
    },

    async downloadDirectUrl(input: DirectUrlInput): Promise<{ trackId: string; task: DownloadTask }> {
      const cleanUrl = input.url.trim();
      if (!/^https:\/\//i.test(cleanUrl)) {
        throw new Error('Only HTTPS direct audio URLs are supported.');
      }
      const now = Date.now();
      const trackId = input.attachTrackId || `t_${sha1Hex(`direct:${cleanUrl}`).slice(0, 16)}`;
      const track = upsertTrack({
        id: trackId,
        path: cleanUrl,
        title: input.title?.trim() || cleanUrl.split('/').pop()?.replace(/\.[^.]+$/, '') || 'Direct Audio',
        artist: input.artist?.trim() || 'Direct URL',
        album: input.album?.trim() || 'Direct Imports',
        albumArtist: input.artist?.trim() || 'Direct URL',
        trackNumber: null,
        discNumber: 1,
        year: null,
        genre: null,
        durationMs: 0,
        coverId: null,
        format: cleanUrl.split('.').pop()?.split('?')[0]?.toUpperCase() || 'AUDIO',
        bitrate: null,
        sampleRate: null,
        lyrics: null,
        size: 0,
        mtimeMs: now,
        addedAt: now,
        updatedAt: now,
        source: 'direct',
        downloadUrl: cleanUrl
      });
      const task: DownloadTask = {
        id: track.id,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        sourceLabel: 'Direct link',
        url: cleanUrl,
        status: 'completed',
        bytesDownloaded: 0,
        totalBytes: -1,
        error: null,
        createdAt: now,
        updatedAt: now,
        startedAt: now,
        finishedAt: now,
        filePath: cleanUrl
      };
      upsertDownloadTask(task);
      return { trackId: track.id, task };
    },

    async smartDownload(trackId: string): Promise<SmartDownloadResult> {
      try {
        await performCloudDownload(trackId);
        return { status: 'downloaded', message: 'Download started.' };
      } catch (err) {
        return { status: 'failed', message: err instanceof Error ? err.message : 'Download failed.' };
      }
    },

    async smartDownloadTracks(trackIds: string[]): Promise<void> {
      for (const id of trackIds.slice(0, 10)) {
        try {
          await performCloudDownload(id);
        } catch {
          // Individual errors surface in Downloads state
        }
      }
    },

    findLegalSources: async () => [],

    async downloadArchiveMatch(trackId: string, match): Promise<DownloadTask> {
      const now = Date.now();
      const targetUrl = match.track.downloadUrl;
      const targetTitle = match.track.title || match.track.fileName || 'track.mp3';
      triggerBrowserDownload(targetUrl, match.track.fileName || targetTitle);
      const task: DownloadTask = {
        id: trackId,
        trackId,
        title: targetTitle,
        artist: match.track.artists[0] || 'Internet Archive',
        album: match.itemTitle || 'Internet Archive',
        sourceLabel: 'Internet Archive',
        url: targetUrl,
        status: 'completed',
        bytesDownloaded: 0,
        totalBytes: match.track.sizeBytes || -1,
        error: null,
        createdAt: now,
        updatedAt: now,
        startedAt: now,
        finishedAt: now,
        filePath: match.track.fileName || targetTitle
      };
      upsertDownloadTask(task);
      return task;
    },

    async enqueueTrackDownload(trackId: string): Promise<DownloadTask> {
      try {
        await performCloudDownload(trackId);
      } catch {
        // Error recorded in task list
      }
      return (
        downloads.find((d) => d.trackId === trackId) ?? {
          id: trackId,
          trackId,
          title: findTrack(trackId)?.title || trackId,
          artist: findTrack(trackId)?.artist || '',
          album: findTrack(trackId)?.album || '',
          sourceLabel: 'Cloud archive',
          url: '',
          status: 'failed',
          bytesDownloaded: 0,
          totalBytes: -1,
          error: 'Download failed.',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          startedAt: null,
          finishedAt: null,
          filePath: null
        }
      );
    },

    pauseDownload: async () => false,
    resumeDownload: async () => false,
    cancelDownload: async () => false,
    async retryDownload(trackId: string) {
      try {
        await performCloudDownload(trackId);
        return true;
      } catch {
        return false;
      }
    },
    async removeDownload(trackId: string) {
      downloads = downloads.filter((d) => d.trackId !== trackId);
      downloadsEvents.emit(downloads);
      await kvSet('downloads', downloads);
    },
    pauseAllDownloads: async () => 0,
    resumeAllDownloads: async () => 0,
    stopAllDownloads: async () => 0,
    async retryAllFailedDownloads() {
      const failed = downloads.filter((d) => d.status === 'failed');
      let count = 0;
      for (const task of failed) {
        try {
          await performCloudDownload(task.trackId);
          count += 1;
        } catch {
          // continue
        }
      }
      return count;
    },
    async clearFinishedDownloads() {
      const before = downloads.length;
      downloads = downloads.filter((d) => d.status !== 'completed' && d.status !== 'cancelled');
      downloadsEvents.emit(downloads);
      await kvSet('downloads', downloads);
      return before - downloads.length;
    },

    async getStorageSummary(): Promise<StorageSummary> {
      const [stats, freeBytes] = await Promise.all([audioStats(), estimateFreeBytes()]);
      const allTracks = Object.values(library.tracks);
      const downloadedTracks = allTracks.filter((t) => Boolean(t.path)).length;
      return {
        totalTracks: allTracks.length,
        downloadedTracks,
        localAudioFiles: stats.count,
        audioBytes: stats.totalBytes,
        coverBytes: 0,
        databaseBytes: 0,
        totalBytes: stats.totalBytes,
        freeBytes: freeBytes ?? 0,
        totalDiskBytes: freeBytes ? freeBytes + stats.totalBytes : 0
      };
    },

    searchArchive: searchInternetArchive,
    getArchiveItem: getInternetArchiveItem,
    async archiveDownloadRelease(identifier: string) {
      const item = await getInternetArchiveItem(identifier);
      let queued = 0;
      for (const tr of item.tracks.slice(0, 1)) {
        triggerBrowserDownload(tr.downloadUrl, tr.fileName);
        queued += 1;
      }
      return { queued, tracks: item.tracks.length };
    },
    async archiveDownloadTrack(identifier: string, fileName: string) {
      const url = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(fileName)}`;
      const id = `t_${sha1Hex(`ia:${identifier}:${fileName}`).slice(0, 16)}`;
      triggerBrowserDownload(url, fileName);
      const now = Date.now();
      const task: DownloadTask = {
        id,
        trackId: id,
        title: fileName,
        artist: identifier,
        album: identifier,
        sourceLabel: 'Internet Archive',
        url,
        status: 'completed',
        bytesDownloaded: 0,
        totalBytes: -1,
        error: null,
        createdAt: now,
        updatedAt: now,
        startedAt: now,
        finishedAt: now,
        filePath: fileName
      };
      upsertDownloadTask(task);
      return task;
    },

    torrentSearch: async () => ({ hits: [], errors: [] }),
    torrentPickFile: async () => null,
    torrentInspectPath: async () => {
      throw new Error('BitTorrent is available only in the desktop and Android apps.');
    },
    torrentAddFile: async () => {
      throw new Error('BitTorrent is available only in the desktop and Android apps.');
    },
    torrentAddMagnet: async () => {
      throw new Error('BitTorrent is available only in the desktop and Android apps.');
    },
    torrentAddUrl: async () => {
      throw new Error('BitTorrent is available only in the desktop and Android apps.');
    },
    torrentSetSelection: async () => false,
    torrentPause: async () => false,
    torrentResume: async () => false,
    torrentCancel: async () => false,
    torrentRemove: async () => undefined,
    torrentPauseAll: async () => 0,
    torrentResumeAll: async () => 0,
    torrentStopAll: async () => 0,
    torrentClearFinished: async () => 0,

    searchCatalog: (query: string) => cloudApi.searchCatalog(query),

    async ensureAlbumTracklist(albumId: string): Promise<AlbumTracklistResult> {
      const existingTracks = Object.values(library.tracks).filter((t) => t.cloud?.albumId === albumId);
      const artistId = existingTracks[0]?.cloud?.artistId;
      if (!artistId) {
        return { albumId, added: 0, updated: 0, profile: enrichment.albums[albumId] ?? null };
      }
      const detail = await cloudApi.fetchArtistDetail(artistId);
      if (!detail) {
        return { albumId, added: 0, updated: 0, profile: enrichment.albums[albumId] ?? null };
      }
      let added = 0;
      let updated = 0;
      const nextTracks = { ...library.tracks };
      for (const hit of detail.tracks) {
        if (hit.albumProviderId !== albumId) continue;
        const cloudId = hit.track.providerId || '';
        const localId = cloudId ? cloudLocalTrackId(cloudId) : '';
        const existing = localId ? nextTracks[localId] ?? null : null;
        const mapped = catalogHitToTrack(hit, existing);
        if (existing) updated += 1;
        else added += 1;
        nextTracks[mapped.id] = mapped;
      }
      if (added > 0 || updated > 0) setLibrary({ ...library, tracks: nextTracks });
      return { albumId, added, updated, profile: enrichment.albums[albumId] ?? null };
    },

    async enrichArtist(artistId: string, nameHint?: string | null, force?: boolean): Promise<ArtistProfile | null> {
      const decodedName =
        nameHint?.trim() ||
        enrichment.artists[artistId]?.name ||
        (artistId.startsWith('artist:') ? (() => {
          try {
            return decodeURIComponent(artistId.slice('artist:'.length));
          } catch {
            return '';
          }
        })() : '');
      const cloudArtistId =
        (artistId.startsWith('ar-') ? artistId : '') ||
        cloudArtistIdByLocalId.get(artistId) ||
        Object.values(library.tracks).find(
          (t) => `artist:${encodeURIComponent(t.artist.toLowerCase())}` === artistId
        )?.cloud?.artistId ||
        (decodedName ? `ar-${sha1Hex(decodedName.toLowerCase()).slice(0, 16)}` : '');
      if (!cloudArtistId) return enrichment.artists[artistId] ?? null;
      let detail = null;
      try {
        detail = await cloudApi.fetchArtistDetail(cloudArtistId, {
          name: decodedName || undefined,
          bypassCache: Boolean(force)
        });
      } catch {
        return enrichment.artists[artistId] ?? null;
      }
      if (!detail) return enrichment.artists[artistId] ?? null;
      cloudArtistIdByLocalId.set(artistId, detail.id);
      if (detail.tracks.length > 0) {
        const nextTracks = { ...library.tracks };
        let changed = false;
        for (const hit of detail.tracks) {
          const cloudId = hit.track.providerId || '';
          const existing = cloudId ? nextTracks[cloudLocalTrackId(cloudId)] ?? null : null;
          const mapped = catalogHitToTrack(hit, existing);
          if (!existing || existing.coverUrl !== mapped.coverUrl || existing.durationMs !== mapped.durationMs) {
            nextTracks[mapped.id] = mapped;
            changed = true;
          }
        }
        if (changed) setLibrary({ ...library, tracks: nextTracks });
      }
      const profile: ArtistProfile = {
        artistId,
        mbid: null,
        name: detail.name,
        sortName: detail.name,
        disambiguation: null,
        bio: detail.bio,
        shortBio: detail.bio ? detail.bio.slice(0, 200) : null,
        imageUrl: detail.imageUrl,
        coverId: detail.imageUrl,
        genres: detail.genres,
        tags: [],
        country: detail.country,
        area: detail.country,
        formedYear: detail.formedYear,
        disbandedYear: null,
        members: detail.members,
        aliases: [],
        discography: detail.albums.map((al) => ({
          title: al.title,
          mbid: null,
          year: al.year ?? null,
          releaseDate: al.releaseDate ?? null,
          albumType: al.albumType ?? 'album',
          coverUrl: al.coverUrl ?? null,
          coverId: al.coverUrl ?? null,
          trackCount: al.trackCount ?? null,
          albumId: al.providerItemId ?? null
        })),
        sourceUrls: {},
        sources: [],
        enrichedAt: Date.now()
      };
      enrichment = {
        ...enrichment,
        artists: { ...enrichment.artists, [artistId]: profile, [detail.id]: profile },
        updatedAt: Date.now()
      };
      enrichmentEvents.emit(enrichment);
      void kvSet('enrichment', enrichment);
      return profile;
    },

    enrichTrack: async () => undefined,
    enrichLibraryMissing: async () => ({
      requested: 0,
      tracksUpdated: 0,
      failures: 0,
      elapsedMs: 0,
      note: 'Enrichment is fetched on demand from the Cloud Archive in web mode.'
    }),
    cancelEnrichment: async () => undefined,

    async materializeCatalogTrack(hit: CatalogTrackHit): Promise<string> {
      const cloudId = hit.track.providerId || '';
      if (hit.inArchive === false || cloudId.startsWith('ext:')) {
        void cloudApi.discoverArtists(
          [
            {
              name: hit.track.artists[0] || hit.albumArtist,
              albumTitle: hit.albumTitle,
              trackTitle: hit.track.title,
              externalIds: hit.externalIds
            }
          ],
          accountApi.getCsrfToken()
        );
      }
      const existing = cloudId ? findTrack(cloudId) : null;
      const saved = upsertTrack(catalogHitToTrack(hit, existing));
      return saved.id;
    },

    async ensureCatalogAlbum(album: CatalogAlbum): Promise<string> {
      const artistId = album.externalIds.muifyCloudArtistId;
      const albumCloudId = album.providerItemId;
      const localAlbumId = `album:${encodeURIComponent(album.artistName.toLowerCase())}|${encodeURIComponent(album.title.toLowerCase())}`;
      const isExternal =
        album.inArchive === false || !artistId || artistId.startsWith('ext:') || !albumCloudId || albumCloudId.startsWith('ext:');
      if (isExternal) {
        void cloudApi.discoverArtists(
          [
            {
              name: album.artistName,
              albumTitle: album.title,
              externalIds: album.externalIds
            }
          ],
          accountApi.getCsrfToken()
        );
        if (!enrichment.albums[localAlbumId]) {
          const profile: AlbumProfile = {
            albumId: localAlbumId,
            mbid: album.mbid ?? null,
            title: album.title,
            artistName: album.artistName,
            albumType: album.albumType ?? 'album',
            releaseDate: album.releaseDate ?? null,
            year: album.year ?? null,
            genres: album.genres ?? [],
            tags: album.tags ?? [],
            label: album.label ?? null,
            description: album.description ?? null,
            coverUrl: album.coverUrl ?? null,
            coverId: album.coverUrl ?? null,
            trackCount: album.trackCount ?? null,
            externalIds: album.externalIds ?? {},
            tracklist: [],
            tracklistUpdatedAt: 0,
            sources: album.sources ?? [],
            enrichedAt: Date.now()
          };
          enrichment = {
            ...enrichment,
            albums: { ...enrichment.albums, [localAlbumId]: profile },
            updatedAt: Date.now()
          };
          enrichmentEvents.emit(enrichment);
          void kvSet('enrichment', enrichment);
        }
        return localAlbumId;
      }
      if (artistId && albumCloudId) {
        const detail = await cloudApi.fetchArtistDetail(artistId);
        if (detail) {
          const nextTracks = { ...library.tracks };
          for (const hit of detail.tracks) {
            if (hit.albumProviderId !== albumCloudId) continue;
            const cloudId = hit.track.providerId || '';
            const existing = cloudId ? nextTracks[cloudLocalTrackId(cloudId)] ?? null : null;
            const mapped = catalogHitToTrack(
              { ...hit, albumCoverUrl: hit.albumCoverUrl || album.coverUrl || null },
              existing
            );
            nextTracks[mapped.id] = mapped;
          }
          setLibrary({ ...library, tracks: nextTracks });
        }
      }
      return localAlbumId;
    },

    async ensureCatalogArtist(artist: CatalogArtist): Promise<string> {
      const artistCloudId = artist.providerItemId || `ar-${sha1Hex(artist.name.toLowerCase()).slice(0, 16)}`;
      const localArtistId = `artist:${encodeURIComponent(artist.name.toLowerCase())}`;
      cloudArtistIdByLocalId.set(localArtistId, artistCloudId);
      let detail = null;
      try {
        detail = await cloudApi.fetchArtistDetail(artistCloudId, { name: artist.name });
      } catch {
        detail = null;
      }
      if (detail) {
        cloudArtistIdByLocalId.set(localArtistId, detail.id);
        if (detail.tracks.length > 0) {
          const nextTracks = { ...library.tracks };
          for (const hit of detail.tracks) {
            const cloudId = hit.track.providerId || '';
            const existing = cloudId ? nextTracks[cloudLocalTrackId(cloudId)] ?? null : null;
            const mapped = catalogHitToTrack(hit, existing);
            nextTracks[mapped.id] = mapped;
          }
          setLibrary({ ...library, tracks: nextTracks });
        }
        const profile: ArtistProfile = {
          artistId: localArtistId,
          mbid: artist.mbid ?? null,
          name: detail.name || artist.name,
          sortName: detail.name || artist.name,
          disambiguation: artist.disambiguation ?? null,
          bio: detail.bio || artist.disambiguation || null,
          shortBio: (detail.bio || artist.disambiguation || '').slice(0, 200) || null,
          imageUrl: detail.imageUrl ?? artist.imageUrl ?? null,
          coverId: detail.imageUrl ?? artist.imageUrl ?? null,
          genres: detail.genres.length > 0 ? detail.genres : artist.genres ?? [],
          tags: [],
          country: detail.country,
          area: detail.country,
          formedYear: detail.formedYear,
          disbandedYear: null,
          members: detail.members,
          aliases: [],
          discography: detail.albums.map((al) => ({
            title: al.title,
            mbid: null,
            year: al.year ?? null,
            releaseDate: al.releaseDate ?? null,
            albumType: al.albumType ?? 'album',
            coverUrl: al.coverUrl ?? null,
            coverId: al.coverUrl ?? null,
            trackCount: al.trackCount ?? null,
            albumId: al.providerItemId ?? null
          })),
          sourceUrls: {},
          sources: [],
          enrichedAt: Date.now()
        };
        enrichment = {
          ...enrichment,
          artists: { ...enrichment.artists, [localArtistId]: profile, [detail.id]: profile },
          updatedAt: Date.now()
        };
        enrichmentEvents.emit(enrichment);
        void kvSet('enrichment', enrichment);
      } else {
        if (artist.inArchive === false || !artist.providerItemId || artist.providerItemId.startsWith('ext:')) {
          void cloudApi.discoverArtists(
            [
              {
                name: artist.name,
                externalIds: artist.externalIds
              }
            ],
            accountApi.getCsrfToken()
          );
        }
        if (!enrichment.artists[localArtistId]) {
          const profile: ArtistProfile = {
            artistId: localArtistId,
            mbid: artist.mbid ?? null,
            name: artist.name,
            sortName: artist.name,
            disambiguation: artist.disambiguation ?? null,
            bio: artist.disambiguation ?? null,
            shortBio: artist.disambiguation ? artist.disambiguation.slice(0, 200) : null,
            imageUrl: artist.imageUrl ?? null,
            coverId: artist.imageUrl ?? null,
            genres: artist.genres ?? [],
            tags: [],
            country: null,
            area: null,
            formedYear: null,
            disbandedYear: null,
            members: [],
            aliases: [],
            discography: [],
            sourceUrls: {},
            sources: [],
            enrichedAt: Date.now()
          };
          enrichment = {
            ...enrichment,
            artists: { ...enrichment.artists, [localArtistId]: profile },
            updatedAt: Date.now()
          };
          enrichmentEvents.emit(enrichment);
          void kvSet('enrichment', enrichment);
        }
      }
      return localArtistId;
    },

    async fetchLyrics(trackId: string) {
      const track = findTrack(trackId);
      if (!track) return null;
      return fetchLyricsCached(track.artist, track.title, track.album, track.durationMs);
    },

    async enrichAlbum(albumId: string) {
      return api.ensureAlbumTracklist(albumId);
    },

    onLibraryUpdated: (cb) => libraryEvents.on(cb),
    onPlaylistsUpdated: (cb) => playlistsEvents.on(cb),
    onScanProgress: (cb) => scanEvents.on(cb),
    onUpdateState: () => () => undefined,
    onUpdateProgress: () => () => undefined,
    onMediaKey: () => () => undefined,
    onCloudState: (cb) => cloudEvents.on(cb),
    onAccountState: (cb) => accountEvents.on(cb),
    onTelegramState: (cb) => telegramEvents.on(cb),
    onImportsState: (cb) => importsEvents.on(cb),
    onHistoryState: (cb) => historyEvents.on(cb),
    onEnrichmentState: (cb) => enrichmentEvents.on(cb),
    onEnrichmentProgress: (cb) => enrichmentProgressEvents.on(cb),
    onDownloadsState: (cb) => downloadsEvents.on(cb),
    onSmartDownloadsState: (cb) => smartDownloadsEvents.on(cb),
    onTorrentState: (cb) => torrentEvents.on(cb)
  };

  const extras: WebMuifyExtras = {
    isWebApp: true,
    async clearOfflineCache() {
      await audioClearAll();
      const nextTracks: Record<string, Track> = {};
      for (const [id, track] of Object.entries(library.tracks)) {
        if (track.cloud?.trackId && track.path.startsWith('blob:')) {
          unregisterTrackMediaUrl(id);
          nextTracks[id] = { ...track, path: '' };
        } else {
          nextTracks[id] = track;
        }
      }
      setLibrary({ ...library, tracks: nextTracks });
    },
    async removeOfflineAudio(trackId: string) {
      await audioDelete(trackId);
      unregisterTrackMediaUrl(trackId);
      const track = library.tracks[trackId];
      if (track && track.cloud?.trackId) {
        setLibrary({ ...library, tracks: { ...library.tracks, [trackId]: { ...track, path: '' } } });
      }
    },
    async signOutEverywhere() {
      const res = await accountApi.signOutEverywhere();
      return { ok: res.ok, revoked: res.revoked };
    }
  };

  return { api, extras };
}

export function installWebMuifyApi(): void {
  if (typeof window === 'undefined' || (window as { muify?: unknown }).muify) return;
  const { api, extras } = createWebMuifyApi();
  window.muify = api;
  window.muifyWeb = extras;
}
