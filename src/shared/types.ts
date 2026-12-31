/**
 * Core data model shared by the Electron main process, the preload bridge,
 * the renderer and the unit tests. Keep this file free of Node or DOM APIs.
 */

export const APP_VERSION = '1.3.4';
export const GITHUB_OWNER = 'muify';
export const GITHUB_REPO = 'linux';
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const PROJECT_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;

export const AUDIO_EXTENSIONS = ['mp3', 'flac', 'm4a', 'm4b', 'aac', 'ogg', 'oga', 'opus', 'wav', 'webm'] as const;

import type { AppLanguage } from './i18n';

export type TrackSource = 'local' | 'cloud' | 'spotify' | 'telegram' | 'archive' | 'direct' | 'torrent' | 'catalog' | 'import';

export interface CloudTrackLink {
  /** Provider track id (`tr-…`). */
  trackId: string;
  artistId: string | null;
  albumId: string | null;
  /** Relative provider streaming path, e.g. `/v1/tracks/tr-…/audio`. */
  streamPath: string | null;
  audioAvailable: boolean;
  audioStatus: string;
  /** Audio-scoped SHA-256 content hash from the cloud audio doc, when present. */
  sha256: string | null;
  /** Audio byte size reported by the cloud audio doc (0 when unknown). */
  sizeBytes: number;
  /** Epoch ms when the cloud acquired the audio file, when known. */
  downloadedAt: number | null;
  /** MIME type of the cloud audio file, e.g. `audio/mpeg`. */
  contentType: string | null;
  provider: string | null;
  license: string | null;
  sourceUrl: string | null;
  updatedAt: number;
}

export interface Track {
  /** Deterministic id: `t_<16 hex>` (path-based for local files). */
  id: string;
  /** Absolute path of the audio file, or `''` for metadata-only tracks. */
  path: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  genre: string | null;
  durationMs: number;
  /** Cached cover file name inside userData/covers, e.g. `<sha1>.jpg`. */
  coverId: string | null;
  format: string;
  bitrate: number | null;
  sampleRate: number | null;
  lyrics: string | null;
  size: number;
  mtimeMs: number;
  addedAt: number;
  updatedAt: number;
  /** Omitted for local folder files; set for cloud, Spotify-import and Telegram tracks. */
  source?: TrackSource;
  cloud?: CloudTrackLink | null;
  coverUrl?: string | null;
  isrc?: string | null;
  explicit?: boolean;
  spotifyUri?: string | null;
  spotifyId?: string | null;
  sourceUrl?: string | null;
  attribution?: string | null;
  mbid?: string | null;
  genres?: string[];
  tags?: string[];
  label?: string | null;
  releaseDate?: string | null;
  albumType?: string | null;
  enrichedAt?: number;
  enrichmentSources?: string[];
  enrichmentConfidence?: number;
  downloadUrl?: string | null;
  license?: string | null;
  previewUrl?: string | null;
}

export interface LibraryFolder {
  path: string;
  addedAt: number;
  lastScanAt: number | null;
}

export interface LibraryData {
  version: 1;
  folders: LibraryFolder[];
  tracks: Record<string, Track>;
  lastScanAt: number | null;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  system?: boolean;
}

export interface PlaylistsData {
  version: 1;
  likedTrackIds: string[];
  likedUpdatedAt: number;
  playlists: Playlist[];
}

export type DownloadQuality = 'normal' | 'high' | 'very_high';
export type EqualizerPreset = 'flat' | 'bass' | 'rock' | 'pop' | 'vocal' | 'electronic';

export interface Settings {
  version: 1;
  /** UI language; missing values in older settings.json files migrate to Persian. */
  language: AppLanguage;
  autoCheckUpdates: boolean;
  lastUpdateCheckAt: number | null;
  downloadQuality: DownloadQuality;
  includeRestrictedLicenses: boolean;
  autoEnrichOnImport: boolean;
  torrentsEnabled: boolean;
  /** Keep FLAC/PCM at native sample rate, channels and bit depth; false = normalized seamless. */
  losslessAudio: boolean;
  normalizeVolume: boolean;
  equalizerPreset: EqualizerPreset;
  playbackSpeed: number;
  autoWatchFolders: boolean;
}

export type RepeatMode = 'off' | 'all' | 'one';

export interface QueueEntry {
  uid: string;
  trackId: string;
}

export interface QueueSnapshot {
  queue: QueueEntry[];
  currentIndex: number;
  shuffle: boolean;
  repeat: RepeatMode;
}

export type RecentItemType = 'album' | 'artist' | 'playlist' | 'liked' | 'mix';

export interface RecentItem {
  type: RecentItemType;
  id: string;
  playedAt: number;
}

export interface PersistedPlaybackState extends QueueSnapshot {
  version: 1;
  volume: number;
  muted: boolean;
  positionMs: number;
  recentlyPlayed: RecentItem[];
}

export type LibraryTab = 'playlists' | 'artists' | 'albums' | 'downloaded';
export type SettingsSection = 'library' | 'updates' | 'about' | 'downloads' | 'sources';

export type Route =
  | { name: 'home' }
  | { name: 'search' }
  | { name: 'library'; tab?: LibraryTab }
  | { name: 'playlist'; id: string }
  | { name: 'liked' }
  | { name: 'album'; id: string }
  | { name: 'artist'; id: string }
  | { name: 'collection'; artistId: string; kind: 'liked' | 'downloaded' }
  | { name: 'archive'; identifier: string }
  | { name: 'archiveSearch'; query?: string }
  | { name: 'downloads' }
  | { name: 'mix'; id: string }
  | { name: 'settings'; section?: SettingsSection };

export type ScanPhase = 'discovering' | 'reading' | 'saving' | 'done' | 'error';

export interface ScanProgress {
  phase: ScanPhase;
  /** Files found during discovery (grows while phase === 'discovering'). */
  found: number;
  /** Number of audio files to inspect (known once discovery finishes). */
  total: number;
  /** Number of audio files inspected so far. */
  processed: number;
  currentFile: string | null;
  added: number;
  updated: number;
  removed: number;
  warnings: string[];
  startedAt: number;
  finishedAt: number | null;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  albumArtist: string;
  year: number | null;
  genre: string | null;
  trackIds: string[];
  coverId: string | null;
  durationMs: number;
  addedAt: number;
}

export interface Artist {
  id: string;
  name: string;
  trackIds: string[];
  albumIds: string[];
  coverId: string | null;
  genre: string | null;
  durationMs: number;
  addedAt: number;
}

export interface Mix {
  id: string;
  title: string;
  description: string;
  subtitle: string;
  trackIds: string[];
  coverIds: string[];
  seed: string;
}

export type MixKind = 'genre' | 'liked' | 'library';

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  language: 'fa',
  autoCheckUpdates: true,
  lastUpdateCheckAt: null,
  downloadQuality: 'high',
  includeRestrictedLicenses: false,
  autoEnrichOnImport: true,
  torrentsEnabled: false,
  losslessAudio: true,
  normalizeVolume: false,
  equalizerPreset: 'flat',
  playbackSpeed: 1,
  autoWatchFolders: true
};

export const DEFAULT_PLAYLISTS: PlaylistsData = {
  version: 1,
  likedTrackIds: [],
  likedUpdatedAt: 0,
  playlists: []
};

export const DEFAULT_LIBRARY: LibraryData = {
  version: 1,
  folders: [],
  tracks: {},
  lastScanAt: null
};

export function emptyLibrary(): LibraryData {
  return { version: 1, folders: [], tracks: {}, lastScanAt: null };
}

export function emptyPlaylists(): PlaylistsData {
  return { version: 1, likedTrackIds: [], likedUpdatedAt: 0, playlists: [] };
}

export function defaultSettings(): Settings {
  return { ...DEFAULT_SETTINGS };
}
