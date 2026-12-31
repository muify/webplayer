import type {
  DownloadQuality,
  EqualizerPreset,
  LibraryData,
  PersistedPlaybackState,
  PlaylistsData,
  ScanProgress,
  Settings,
  Track
} from './types';
import type { AppLanguage } from './i18n';
import type { DownloadInfo, UpdateUiState } from './update-core';
import type { CloudOfflineDownloadResult, CloudRequestResult, CloudStatus, CloudSyncResult, StreamCacheStatus } from './cloud';
import type {
  AccountAuthResult,
  AccountCaptchaResult,
  AccountDeviceStartResult,
  AccountLoginInput,
  AccountRegisterInput,
  AccountStatus
} from './account';
import type { TelegramStatus, TelegramSyncResult } from './telegram';
import type { ImportResult, ImportStatus } from './spotify-import';
import type { HistoryState } from './history';
import type { AlbumProfile, ArtistProfile, AlbumTracklistResult, EnrichmentProgress, EnrichmentState, EnrichmentSummary } from './enrichment';
import type { DownloadTask, SmartDownloadResult, SmartDownloadState, StorageSummary } from './downloads';
import type { TorrentPreview, TorrentSearchResult, TorrentTask } from './torrent';
import type { ArchiveItem, ArchiveSearchItem, ArchiveTrack } from './archive';
import type { CatalogAlbum, CatalogArtist, CatalogSearchResult, CatalogTrackHit, LyricsResult } from './catalog';
import type { LegalSourceMatch } from './smart-match';

/** Typed contract between the sandboxed preload bridge and the renderer. */

export type MediaKey = 'playpause' | 'next' | 'prev' | 'stop';

export interface CloudConfigureInput {
  baseUrl: string;
  token?: string;
}

export interface DirectUrlInput {
  url: string;
  title?: string;
  artist?: string;
  album?: string;
  attachTrackId?: string;
}

export interface TorrentAddOptions {
  name?: string;
  selectedIndices?: number[];
  originLabel?: string;
  licenseLabel?: string | null;
  attribution?: string | null;
  sourcePageUrl?: string | null;
}

export interface TorrentPickResult {
  filePath: string;
  name: string;
  preview: TorrentPreview;
  defaultSelection: number[];
}

export interface BootstrapData {
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  platform: string;
  isPackaged: boolean;
  userDataPath: string;
  library: LibraryData;
  playlists: PlaylistsData;
  settings: Settings;
  playbackState: PersistedPlaybackState | null;
  updateState: UpdateUiState;
  scan: ScanProgress | null;
  cloud: CloudStatus;
  account: AccountStatus;
  telegram: TelegramStatus;
  imports: ImportStatus;
  history: HistoryState;
  enrichment: EnrichmentState;
  enrichmentProgress: EnrichmentProgress;
  downloads: DownloadTask[];
  smartDownloads: Record<string, SmartDownloadState>;
  torrents: TorrentTask[];
}

export interface SettingsPatch {
  language?: AppLanguage;
  autoCheckUpdates?: boolean;
  downloadQuality?: DownloadQuality;
  includeRestrictedLicenses?: boolean;
  autoEnrichOnImport?: boolean;
  torrentsEnabled?: boolean;
  losslessAudio?: boolean;
  normalizeVolume?: boolean;
  equalizerPreset?: EqualizerPreset;
  playbackSpeed?: number;
  autoWatchFolders?: boolean;
}

export interface MuifyApi {
  bootstrap(): Promise<BootstrapData>;

  addFolders(paths?: string[]): Promise<LibraryData>;
  removeFolder(folderPath: string): Promise<LibraryData>;
  rescan(): Promise<void>;
  verifyLibraryFiles(): Promise<{ checked: number; missing: number; unreadable: number }>;
  getPathForFile(file: File): string;

  savePlaylists(data: PlaylistsData): Promise<PlaylistsData>;
  saveSettings(patch: SettingsPatch): Promise<Settings>;
  savePlaybackState(state: PersistedPlaybackState): void;

  openExternal(url: string): Promise<boolean>;
  openWebUrl(url: string): Promise<boolean>;
  copyText(text: string): Promise<boolean>;

  checkForUpdates(manual: boolean): Promise<UpdateUiState>;
  downloadUpdate(): Promise<UpdateUiState>;
  installUpdate(): Promise<UpdateUiState>;

  cloudConfigure(input: CloudConfigureInput): Promise<CloudStatus>;
  cloudSetIncludeUnavailableTracks(value: boolean): Promise<CloudStatus>;
  cloudDisconnect(): Promise<CloudStatus>;
  cloudSync(): Promise<CloudSyncResult>;
  cloudCancelSync(): Promise<boolean>;
  cloudDownloadTrack(trackId: string): Promise<CloudOfflineDownloadResult>;
  cloudRequestTrack(trackId: string): Promise<CloudRequestResult>;
  cloudRequestAlbum(albumId: string): Promise<CloudRequestResult>;
  cloudRequestArtist(artistId: string): Promise<CloudRequestResult>;
  cloudStreamCacheStatus(): Promise<StreamCacheStatus>;
  cloudClearStreamCache(): Promise<boolean>;

  accountGetCaptcha(): Promise<AccountCaptchaResult>;
  accountRegister(input: AccountRegisterInput): Promise<AccountAuthResult>;
  accountLogin(input: AccountLoginInput): Promise<AccountAuthResult>;
  accountDeviceStart(): Promise<AccountDeviceStartResult>;
  accountDeviceCancel(): Promise<AccountStatus>;
  accountOpenDevicePage(): Promise<boolean>;
  accountSignOut(): Promise<AccountStatus>;
  accountRefresh(): Promise<AccountStatus>;

  telegramConnect(token: string): Promise<TelegramStatus>;
  telegramSetServerUrl(url: string): Promise<TelegramStatus>;
  telegramSetProxyUrl(url: string): Promise<TelegramStatus>;
  telegramDisconnect(): Promise<TelegramStatus>;
  telegramSync(): Promise<TelegramSyncResult>;

  importPick(mode: 'files' | 'folder'): Promise<ImportResult | null>;
  importPaths(paths: string[]): Promise<ImportResult>;

  historyRecordPlay(trackId: string): void;
  addRecentSearch(query: string): Promise<HistoryState>;
  removeRecentSearch(query: string): Promise<HistoryState>;
  clearRecentSearches(): Promise<HistoryState>;

  downloadDirectUrl(input: DirectUrlInput): Promise<{ trackId: string; task: DownloadTask }>;
  smartDownload(trackId: string): Promise<SmartDownloadResult>;
  smartDownloadTracks(trackIds: string[], limit?: number): Promise<void>;
  findLegalSources(trackId: string): Promise<LegalSourceMatch[]>;
  downloadArchiveMatch(trackId: string, match: LegalSourceMatch): Promise<DownloadTask>;
  enqueueTrackDownload(trackId: string): Promise<DownloadTask>;
  pauseDownload(trackId: string): Promise<boolean>;
  resumeDownload(trackId: string): Promise<boolean>;
  cancelDownload(trackId: string): Promise<boolean>;
  retryDownload(trackId: string): Promise<boolean>;
  removeDownload(trackId: string): Promise<void>;
  pauseAllDownloads(): Promise<number>;
  resumeAllDownloads(): Promise<number>;
  stopAllDownloads(): Promise<number>;
  retryAllFailedDownloads(): Promise<number>;
  clearFinishedDownloads(): Promise<number>;
  getStorageSummary(): Promise<StorageSummary>;

  searchArchive(query: string, options?: { page?: number; rows?: number }): Promise<ArchiveSearchItem[]>;
  getArchiveItem(identifier: string): Promise<ArchiveItem>;
  archiveDownloadRelease(identifier: string): Promise<{ queued: number; tracks: number }>;
  archiveDownloadTrack(identifier: string, fileName: string): Promise<DownloadTask>;

  torrentSearch(query: string): Promise<TorrentSearchResult>;
  torrentPickFile(): Promise<TorrentPickResult | null>;
  torrentInspectPath(filePath: string): Promise<TorrentPickResult>;
  torrentAddFile(filePath: string, options?: TorrentAddOptions): Promise<TorrentTask>;
  torrentAddMagnet(magnet: string, options?: TorrentAddOptions): Promise<TorrentTask>;
  torrentAddUrl(url: string, options?: TorrentAddOptions): Promise<TorrentTask>;
  torrentSetSelection(taskId: string, indices: number[]): Promise<boolean>;
  torrentPause(taskId: string): Promise<boolean>;
  torrentResume(taskId: string): Promise<boolean>;
  torrentCancel(taskId: string): Promise<boolean>;
  torrentRemove(taskId: string): Promise<void>;
  torrentPauseAll(): Promise<number>;
  torrentResumeAll(): Promise<number>;
  torrentStopAll(): Promise<number>;
  torrentClearFinished(): Promise<number>;

  searchCatalog(query: string): Promise<CatalogSearchResult>;
  ensureAlbumTracklist(albumId: string, force?: boolean): Promise<AlbumTracklistResult>;
  enrichArtist(artistId: string, nameHint?: string | null, force?: boolean): Promise<ArtistProfile | null>;
  enrichTrack(trackId: string, force?: boolean): Promise<void>;
  enrichLibraryMissing(force?: boolean): Promise<EnrichmentSummary>;
  cancelEnrichment(): Promise<void>;
  materializeCatalogTrack(hit: CatalogTrackHit): Promise<string>;
  ensureCatalogAlbum(album: CatalogAlbum): Promise<string>;
  ensureCatalogArtist(artist: CatalogArtist): Promise<string>;
  fetchLyrics(trackId: string): Promise<LyricsResult | null>;
  enrichAlbum(albumId: string, force?: boolean): Promise<AlbumTracklistResult>;

  onLibraryUpdated(callback: (library: LibraryData) => void): () => void;
  onPlaylistsUpdated(callback: (data: PlaylistsData) => void): () => void;
  onScanProgress(callback: (progress: ScanProgress) => void): () => void;
  onUpdateState(callback: (state: UpdateUiState) => void): () => void;
  onUpdateProgress(callback: (download: DownloadInfo) => void): () => void;
  onMediaKey(callback: (key: MediaKey) => void): () => void;
  onCloudState(callback: (status: CloudStatus) => void): () => void;
  onAccountState(callback: (status: AccountStatus) => void): () => void;
  onTelegramState(callback: (status: TelegramStatus) => void): () => void;
  onImportsState(callback: (status: ImportStatus) => void): () => void;
  onHistoryState(callback: (state: HistoryState) => void): () => void;
  onEnrichmentState(callback: (state: EnrichmentState) => void): () => void;
  onEnrichmentProgress(callback: (progress: EnrichmentProgress) => void): () => void;
  onDownloadsState(callback: (tasks: DownloadTask[]) => void): () => void;
  onSmartDownloadsState(callback: (states: Record<string, SmartDownloadState>) => void): () => void;
  onTorrentState(callback: (tasks: TorrentTask[]) => void): () => void;
}

export const IPC = {
  bootstrap: 'app:bootstrap',
  addFolders: 'library:add-folders',
  removeFolder: 'library:remove-folder',
  rescan: 'library:rescan',
  verifyLibraryFiles: 'library:verify-files',
  libraryUpdated: 'library:updated',
  scanProgress: 'library:scan-progress',
  savePlaylists: 'playlists:save',
  playlistsUpdated: 'playlists:updated',
  saveSettings: 'settings:save',
  savePlaybackState: 'state:save',
  openExternal: 'external:open',
  openWebUrl: 'external:open-web',
  copyText: 'clipboard:write',
  checkForUpdates: 'updates:check',
  downloadUpdate: 'updates:download',
  installUpdate: 'updates:install',
  updateState: 'updates:state',
  updateProgress: 'updates:progress',
  mediaKey: 'media:key',
  cloudConfigure: 'cloud:configure',
  cloudSetIncludeUnavailableTracks: 'cloud:set-include-unavailable-tracks',
  cloudDisconnect: 'cloud:disconnect',
  cloudSync: 'cloud:sync',
  cloudCancelSync: 'cloud:cancel-sync',
  cloudDownloadTrack: 'cloud:download-track',
  cloudRequestTrack: 'cloud:request-track',
  cloudRequestAlbum: 'cloud:request-album',
  cloudRequestArtist: 'cloud:request-artist',
  cloudStreamCacheStatus: 'cloud:stream-cache-status',
  cloudClearStreamCache: 'cloud:stream-cache-clear',
  cloudState: 'cloud:state',
  accountGetCaptcha: 'account:get-captcha',
  accountRegister: 'account:register',
  accountLogin: 'account:login',
  accountDeviceStart: 'account:device-start',
  accountDeviceCancel: 'account:device-cancel',
  accountOpenDevicePage: 'account:open-device-page',
  accountSignOut: 'account:sign-out',
  accountRefresh: 'account:refresh',
  accountState: 'account:state',
  telegramConnect: 'telegram:connect',
  telegramSetServerUrl: 'telegram:set-server-url',
  telegramSetProxyUrl: 'telegram:set-proxy-url',
  telegramDisconnect: 'telegram:disconnect',
  telegramSync: 'telegram:sync',
  telegramState: 'telegram:state',
  importPick: 'imports:pick',
  importPaths: 'imports:paths',
  importsState: 'imports:state',
  historyRecordPlay: 'history:record-play',
  addRecentSearch: 'history:add-search',
  removeRecentSearch: 'history:remove-search',
  clearRecentSearches: 'history:clear-searches',
  historyState: 'history:state',
  downloadDirectUrl: 'downloads:direct-url',
  smartDownload: 'downloads:smart',
  smartDownloadTracks: 'downloads:smart-many',
  findLegalSources: 'downloads:find-sources',
  downloadArchiveMatch: 'downloads:archive-match',
  enqueueTrackDownload: 'downloads:enqueue-track',
  pauseDownload: 'downloads:pause',
  resumeDownload: 'downloads:resume',
  cancelDownload: 'downloads:cancel',
  retryDownload: 'downloads:retry',
  removeDownload: 'downloads:remove',
  pauseAllDownloads: 'downloads:pause-all',
  resumeAllDownloads: 'downloads:resume-all',
  stopAllDownloads: 'downloads:stop-all',
  retryAllFailedDownloads: 'downloads:retry-all',
  clearFinishedDownloads: 'downloads:clear-finished',
  storageSummary: 'downloads:storage-summary',
  downloadsState: 'downloads:state',
  smartDownloadsState: 'downloads:smart-state',
  searchArchive: 'archive:search',
  getArchiveItem: 'archive:item',
  archiveDownloadRelease: 'archive:download-release',
  archiveDownloadTrack: 'archive:download-track',
  torrentSearch: 'torrent:search',
  torrentPickFile: 'torrent:pick-file',
  torrentInspectPath: 'torrent:inspect-path',
  torrentAddFile: 'torrent:add-file',
  torrentAddMagnet: 'torrent:add-magnet',
  torrentAddUrl: 'torrent:add-url',
  torrentSetSelection: 'torrent:set-selection',
  torrentPause: 'torrent:pause',
  torrentResume: 'torrent:resume',
  torrentCancel: 'torrent:cancel',
  torrentRemove: 'torrent:remove',
  torrentPauseAll: 'torrent:pause-all',
  torrentResumeAll: 'torrent:resume-all',
  torrentStopAll: 'torrent:stop-all',
  torrentClearFinished: 'torrent:clear-finished',
  torrentState: 'torrent:state',
  searchCatalog: 'catalog:search',
  ensureAlbumTracklist: 'enrichment:ensure-album-tracklist',
  enrichArtist: 'enrichment:artist',
  enrichTrack: 'enrichment:track',
  enrichLibraryMissing: 'enrichment:missing',
  cancelEnrichment: 'enrichment:cancel',
  materializeCatalogTrack: 'catalog:materialize-track',
  ensureCatalogAlbum: 'catalog:ensure-album',
  ensureCatalogArtist: 'catalog:ensure-artist',
  fetchLyrics: 'lyrics:fetch',
  enrichAlbum: 'enrichment:album',
  enrichmentState: 'enrichment:state',
  enrichmentProgress: 'enrichment:progress'
} as const;
