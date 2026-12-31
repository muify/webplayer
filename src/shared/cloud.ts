import { sanitizeCloudStats } from './cloud-merge';
import type { CloudStats } from './cloud-merge';
import type { Track } from './types';

/** Shared cloud archive state, status and validation helpers. */

export type { CloudStats };

/** Built-in Muify Cloud endpoint (accounts and cloud sync are not user-configurable). */
export const DEFAULT_CLOUD_BASE_URL = 'https://muify.45-135-242-168.nip.io';

/** Maximum persisted pending cloud track ids per set. */
export const MAX_PENDING_CLOUD_IDS = 500;
/** Maximum length of a single pending cloud track id. */
export const MAX_PENDING_CLOUD_ID_LENGTH = 128;

export interface CloudState {
  version: 1;
  enabled: boolean;
  baseUrl: string;
  /** Bearer token. Stored only in app-private cloud.json and never returned to the renderer. */
  token: string;
  includeUnavailableTracks: boolean;
  lastSyncAt: number | null;
  lastSummary: string;
  lastError: string;
  stats: CloudStats | null;
  /** Cloud track ids whose audio status is being polled until terminal. */
  pendingStatusTrackIds: string[];
  /** Local track ids explicitly marked for download once cloud audio is ready. */
  pendingOfflineDownloadIds: string[];
}

export interface CloudSyncProgress {
  running: boolean;
  phase: string;
  message: string;
  artistsFetched: number;
  albumsFetched: number;
  tracksFetched: number;
  downloaded: number;
}

export type CloudOfflineDownloadPhase = 'queued' | 'downloading' | 'failed';

export interface CloudOfflineDownload {
  phase: CloudOfflineDownloadPhase;
  progress: number | null;
}

export interface CloudStatus {
  enabled: boolean;
  hasToken: boolean;
  baseUrl: string;
  includeUnavailableTracks: boolean;
  lastSyncAt: number | null;
  lastSummary: string;
  lastError: string;
  stats: CloudStats | null;
  linkedTrackCount: number;
  syncing: boolean;
  progress: CloudSyncProgress;
  /** Explicit offline downloads in progress or failed, keyed by local track id. */
  offlineDownloads: Record<string, CloudOfflineDownload>;
}

export interface CloudSyncResult {
  summary: string;
  downloaded: number;
  failed: number;
  stats: CloudStats;
  tracksAdded?: number;
  tracksUpdated?: number;
  tracksRemoved?: number;
}

export interface CloudDownloadResult {
  track: Track;
  alreadyDownloaded: boolean;
}

export interface CloudOfflineDownloadResult {
  status: 'already' | 'downloaded' | 'queued';
  track?: Track;
}

export type CloudRowState =
  | 'local'
  | 'offline-downloading'
  | 'offline-queued'
  | 'cloud-ready'
  | 'cloud-acquiring'
  | 'cloud-queued'
  | 'cloud-failed'
  | 'unavailable';

/**
 * Derives the single inline row state for a track. Precedence:
 * local file > explicit offline download (downloading then queued) >
 * cloud stream ready > acquiring > queued > failed > unavailable.
 */
export function resolveCloudRowState(track: Track, cloud: CloudStatus, hasLocalFile: boolean): CloudRowState {
  if (hasLocalFile) return 'local';
  const offline = cloud.offlineDownloads[track.id];
  if (offline?.phase === 'downloading') return 'offline-downloading';
  if (offline?.phase === 'queued') return 'offline-queued';
  if (!cloud.enabled || !cloud.hasToken) return 'unavailable';
  const link = track.cloud;
  if (link?.audioAvailable) return 'cloud-ready';
  if (link?.audioStatus === 'downloading') return 'cloud-acquiring';
  if (link?.audioStatus === 'queued') return 'cloud-queued';
  if (link?.audioStatus === 'failed' || link?.audioStatus === 'needs_source') return 'cloud-failed';
  return 'unavailable';
}

export interface MissingDownloadPlan {
  /** Missing-local tracks to download (or queue-then-auto-download) through the cloud archive. */
  cloudTrackIds: string[];
  /** Missing-local tracks when the cloud is not usable: explicit smart download search. */
  smartTrackIds: string[];
}

/**
 * Routes an explicit "Download missing" request: when the cloud archive is connected every
 * missing track goes through it, including unlinked catalog tracks queued by metadata; otherwise
 * missing tracks use the smart source search.
 */
export function planMissingDownloads(
  tracks: Array<Track | null | undefined>,
  cloud: Pick<CloudStatus, 'enabled' | 'hasToken'>
): MissingDownloadPlan {
  const cloudTrackIds: string[] = [];
  const smartTrackIds: string[] = [];
  const cloudReady = cloud.enabled && cloud.hasToken;
  for (const track of tracks) {
    if (!track || track.path) continue;
    if (cloudReady) cloudTrackIds.push(track.id);
    else smartTrackIds.push(track.id);
  }
  return { cloudTrackIds, smartTrackIds };
}

export interface CloudRequestResult {
  requestId: string;
  kind: string;
  queued: number;
  alreadyQueued: number;
  alreadyAvailable: number;
  trackIds?: string[];
}

export interface StreamCacheStatus {
  bytes: number;
  maxBytes: number;
  entries: number;
}

/** True when the cloud archive already holds playable audio for a track. */
export function trackHasCloudAudio(track: Pick<Track, 'cloud'> | null | undefined): boolean {
  const link = track?.cloud;
  if (!link) return false;
  if (link.audioAvailable) return true;
  return link.audioStatus === 'available';
}

/**
 * True when the "Cloud Request" empty-cloud indicator should be shown for a track:
 * the cloud archive is connected but does not hold this song yet. Once the archive
 * has the song this becomes false and the indicator disappears.
 */
export function trackNeedsCloudRequest(
  track: Pick<Track, 'cloud'> | null | undefined,
  cloud: Pick<CloudStatus, 'enabled' | 'hasToken'>
): boolean {
  if (!cloud.enabled || !cloud.hasToken) return false;
  return !trackHasCloudAudio(track);
}

/**
 * True when the album still needs a Cloud Request: cloud connected and at least one
 * of its tracks is not yet archived. Disappears once the cloud has the whole album.
 */
export function albumNeedsCloudRequest(
  tracks: Array<Pick<Track, 'cloud'> | null | undefined>,
  cloud: Pick<CloudStatus, 'enabled' | 'hasToken'>
): boolean {
  if (!cloud.enabled || !cloud.hasToken) return false;
  const present = tracks.filter((track): track is Pick<Track, 'cloud'> => Boolean(track));
  if (present.length === 0) return false;
  return present.some((track) => !trackHasCloudAudio(track));
}

export function idleCloudProgress(): CloudSyncProgress {
  return { running: false, phase: '', message: '', artistsFetched: 0, albumsFetched: 0, tracksFetched: 0, downloaded: 0 };
}

export function defaultCloudState(): CloudState {
  return {
    version: 1,
    enabled: false,
    baseUrl: DEFAULT_CLOUD_BASE_URL,
    token: '',
    includeUnavailableTracks: false,
    lastSyncAt: null,
    lastSummary: '',
    lastError: '',
    stats: null,
    pendingStatusTrackIds: [],
    pendingOfflineDownloadIds: []
  };
}

export function normalizeCloudBaseUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return null;
  if (/\s/.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  if (url.search || url.hash) return null;
  if (!url.hostname) return null;
  const pathname = url.pathname.replace(/\/+$/, '');
  return `${url.protocol}//${url.host}${pathname}`;
}

export function cleanCloudToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

function optionString(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function pendingIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_PENDING_CLOUD_ID_LENGTH) continue;
    if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_PENDING_CLOUD_IDS) break;
  }
  return out;
}

export function sanitizeCloudState(raw: unknown): CloudState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (value.version !== 1) return null;
  // Legacy cloud.json files may still carry `useForDownloads`; it is ignored.
  if (typeof value.enabled !== 'boolean') return null;
  const baseUrl = value.baseUrl === '' ? '' : normalizeCloudBaseUrl(value.baseUrl);
  if (baseUrl === null) return null;
  const token = typeof value.token === 'string' ? value.token : '';
  if (token.length > 0 && cleanCloudToken(token) === null) return null;
  const lastSyncAt =
    value.lastSyncAt === null || value.lastSyncAt === undefined
      ? null
      : typeof value.lastSyncAt === 'number' && Number.isFinite(value.lastSyncAt)
        ? value.lastSyncAt
        : null;
  return {
    version: 1,
    enabled: value.enabled,
    baseUrl,
    token,
    includeUnavailableTracks: value.includeUnavailableTracks === true,
    lastSyncAt,
    lastSummary: optionString(value.lastSummary, 500),
    lastError: optionString(value.lastError, 600),
    stats: sanitizeCloudStats(value.stats),
    pendingStatusTrackIds: pendingIdList(value.pendingStatusTrackIds),
    pendingOfflineDownloadIds: pendingIdList(value.pendingOfflineDownloadIds)
  };
}

export function cloudStatusFromState(
  state: CloudState,
  linkedTrackCount: number,
  syncing = false,
  progress = idleCloudProgress(),
  offlineDownloads: Record<string, CloudOfflineDownload> = {}
): CloudStatus {
  return {
    enabled: state.enabled,
    hasToken: state.token.length > 0,
    baseUrl: state.baseUrl,
    includeUnavailableTracks: state.includeUnavailableTracks,
    lastSyncAt: state.lastSyncAt,
    lastSummary: state.lastSummary,
    lastError: state.lastError,
    stats: state.stats,
    linkedTrackCount,
    syncing,
    progress,
    offlineDownloads: { ...offlineDownloads }
  };
}
