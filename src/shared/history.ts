import type { LibraryData, Playlist, PlaylistsData } from './types';

/** Listening history, recent searches and the system playlists derived from them. */

export const RECENT_PLAYS_PLAYLIST_ID = 'pl_recent_plays';
export const RECENTLY_DOWNLOADED_PLAYLIST_ID = 'pl_recently_downloaded';
export const LOCAL_FILES_PLAYLIST_ID = 'pl_local_files';
export const LOCAL_FILES_PLAYLIST_NAME = 'Local Files';
export const RECENT_PLAYS_PLAYLIST_NAME = 'Recent Plays';
export const RECENTLY_DOWNLOADED_PLAYLIST_NAME = 'Recently Downloaded';
export const LOCAL_FILES_PLAYLIST_DESCRIPTION = 'Audio stored on this computer';
export const RECENT_PLAYS_PLAYLIST_DESCRIPTION = 'Songs you played recently';
export const RECENTLY_DOWNLOADED_PLAYLIST_DESCRIPTION = 'Audio downloaded recently';

export const MAX_RECENT_TRACKS = 200;
export const MAX_RECENT_DOWNLOADS = 200;
export const MAX_RECENT_SEARCHES = 12;

export interface HistoryState {
  version: 1;
  recentTrackIds: string[];
  playCounts: Record<string, number>;
  lastPlayedAt: Record<string, number>;
  downloadedTrackIds: string[];
  lastDownloadedAt: Record<string, number>;
  recentSearches: string[];
}

export function defaultHistoryState(): HistoryState {
  return {
    version: 1,
    recentTrackIds: [],
    playCounts: {},
    lastPlayedAt: {},
    downloadedTrackIds: [],
    lastDownloadedAt: {},
    recentSearches: []
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const TRACK_ID_RE = /^t_[a-f0-9]{16}$/;

function cleanIds(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string' || !TRACK_ID_RE.test(entry)) continue;
    if (seen.has(entry)) continue;
    seen.add(entry);
    out.push(entry);
    if (out.length >= max) break;
  }
  return out;
}

function cleanNumberMap(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const out: Record<string, number> = {};
  let count = 0;
  for (const [key, raw] of Object.entries(value)) {
    if (!TRACK_ID_RE.test(key) || count >= 50000) continue;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) continue;
    out[key] = Math.trunc(raw);
    count += 1;
  }
  return out;
}

export function sanitizeHistoryState(raw: unknown): HistoryState | null {
  if (!isRecord(raw) || raw.version !== 1) return null;
  const recentSearches: string[] = [];
  if (Array.isArray(raw.recentSearches)) {
    for (const entry of raw.recentSearches) {
      if (typeof entry !== 'string' || entry.length > 120) continue;
      const clean = entry.replace(/\s+/g, ' ').trim();
      if (clean.length < 2 || recentSearches.includes(clean)) continue;
      recentSearches.push(clean);
      if (recentSearches.length >= MAX_RECENT_SEARCHES) break;
    }
  }
  return {
    version: 1,
    recentTrackIds: cleanIds(raw.recentTrackIds, MAX_RECENT_TRACKS),
    playCounts: cleanNumberMap(raw.playCounts),
    lastPlayedAt: cleanNumberMap(raw.lastPlayedAt),
    downloadedTrackIds: cleanIds(raw.downloadedTrackIds, MAX_RECENT_DOWNLOADS),
    lastDownloadedAt: cleanNumberMap(raw.lastDownloadedAt),
    recentSearches
  };
}

export function recordTrackPlay(state: HistoryState, trackId: string, now: number): HistoryState {
  if (typeof trackId !== 'string' || trackId.length === 0) return state;
  const recentTrackIds = [trackId, ...state.recentTrackIds.filter((id) => id !== trackId)].slice(0, MAX_RECENT_TRACKS);
  return {
    ...state,
    recentTrackIds,
    playCounts: { ...state.playCounts, [trackId]: (state.playCounts[trackId] ?? 0) + 1 },
    lastPlayedAt: { ...state.lastPlayedAt, [trackId]: now }
  };
}

export function recordTrackDownload(state: HistoryState, trackId: string, now: number): HistoryState {
  if (typeof trackId !== 'string' || trackId.length === 0) return state;
  const downloadedTrackIds = [trackId, ...state.downloadedTrackIds.filter((id) => id !== trackId)].slice(
    0,
    MAX_RECENT_DOWNLOADS
  );
  return {
    ...state,
    downloadedTrackIds,
    lastDownloadedAt: { ...state.lastDownloadedAt, [trackId]: now }
  };
}

export function addRecentSearch(state: HistoryState, rawQuery: string): HistoryState {
  if (typeof rawQuery !== 'string') return state;
  const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (query.length < 2) return state;
  const lower = query.toLowerCase();
  const existing = state.recentSearches.find((entry) => entry.toLowerCase() === lower);
  if (existing === query && state.recentSearches[0] === query) return state;
  const recentSearches = [query, ...state.recentSearches.filter((entry) => entry.toLowerCase() !== lower)].slice(
    0,
    MAX_RECENT_SEARCHES
  );
  return { ...state, recentSearches };
}

export function removeRecentSearch(state: HistoryState, rawQuery: string): HistoryState {
  if (typeof rawQuery !== 'string') return state;
  const lower = rawQuery.trim().toLowerCase();
  const recentSearches = state.recentSearches.filter((entry) => entry.toLowerCase() !== lower);
  if (recentSearches.length === state.recentSearches.length) return state;
  return { ...state, recentSearches };
}

export function clearRecentSearches(state: HistoryState): HistoryState {
  if (state.recentSearches.length === 0) return state;
  return { ...state, recentSearches: [] };
}

interface SystemPlaylistSpec {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
}

function syncSystemPlaylist(
  playlists: Playlist[],
  spec: SystemPlaylistSpec,
  now: number,
  createWhenEmpty: boolean
): { playlists: Playlist[]; changed: boolean } {
  const existingIndex = playlists.findIndex((playlist) => playlist.id === spec.id);
  const existing = existingIndex >= 0 ? playlists[existingIndex] : undefined;
  if (!existing && spec.trackIds.length === 0 && !createWhenEmpty) {
    return { playlists, changed: false };
  }
  if (
    existing &&
    existing.name === spec.name &&
    existing.description === spec.description &&
    existing.system === true &&
    existing.trackIds.length === spec.trackIds.length &&
    existing.trackIds.every((id, index) => id === spec.trackIds[index])
  ) {
    return { playlists, changed: false };
  }
  const next: Playlist = existing
    ? {
        ...existing,
        name: spec.name,
        description: spec.description,
        system: true,
        trackIds: spec.trackIds,
        updatedAt: now
      }
    : {
        id: spec.id,
        name: spec.name,
        description: spec.description,
        system: true,
        trackIds: spec.trackIds,
        createdAt: now,
        updatedAt: now
      };
  const updated = existing
    ? playlists.map((playlist) => (playlist.id === spec.id ? next : playlist))
    : [...playlists, next];
  return { playlists: updated, changed: true };
}

/**
 * Keep the system playlists (Local Files, Recent Plays, Recently Downloaded) in step with
 * the library and history without touching user playlists or Liked Songs. Existing system
 * playlists stay present even when their list becomes empty; missing empty ones are not
 * created on a fresh library.
 */
export function ensureHistoryPlaylists(
  data: PlaylistsData,
  history: HistoryState,
  library: LibraryData,
  now: number
): PlaylistsData {
  const tracks = library.tracks;
  const localFileIds = Object.values(tracks)
    .filter((track) => Boolean(track.path))
    .sort((a, b) => b.addedAt - a.addedAt || a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }))
    .map((track) => track.id);
  const recentPlayIds = history.recentTrackIds.filter((id) => Boolean(tracks[id]));
  const downloadedIds = history.downloadedTrackIds.filter((id) => Boolean(tracks[id]));

  let playlists = data.playlists;
  let changed = false;
  for (const spec of [
    {
      id: LOCAL_FILES_PLAYLIST_ID,
      name: LOCAL_FILES_PLAYLIST_NAME,
      description: LOCAL_FILES_PLAYLIST_DESCRIPTION,
      trackIds: localFileIds
    },
    {
      id: RECENT_PLAYS_PLAYLIST_ID,
      name: RECENT_PLAYS_PLAYLIST_NAME,
      description: RECENT_PLAYS_PLAYLIST_DESCRIPTION,
      trackIds: recentPlayIds
    },
    {
      id: RECENTLY_DOWNLOADED_PLAYLIST_ID,
      name: RECENTLY_DOWNLOADED_PLAYLIST_NAME,
      description: RECENTLY_DOWNLOADED_PLAYLIST_DESCRIPTION,
      trackIds: downloadedIds
    }
  ]) {
    const result = syncSystemPlaylist(playlists, spec, now, false);
    playlists = result.playlists;
    changed = changed || result.changed;
  }
  return changed ? { ...data, playlists } : data;
}
