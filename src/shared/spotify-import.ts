import { coverIdForUrl, sha1Hex } from './covers';
import { normalizeText } from './library';
import type { LibraryData, Playlist, PlaylistsData, Track } from './types';

/** Pure parsing/merging for Spotify account exports and Muify import bundles. */

export interface ImportFileInput {
  name: string;
  text: string;
}

export type SpotifyBackupKind = 'account-data' | 'extended-history' | 'rich-backup' | 'muify-import';

export interface ImportedBackupTrack {
  id: string;
  title: string;
  artists: string[];
  album: string;
  durationMs: number;
  trackNumber: number | null;
  discNumber: number | null;
  explicit: boolean;
  coverUrl: string | null;
  year: number | null;
  isrc: string | null;
  spotifyUri: string | null;
  spotifyId: string | null;
  msPlayed: number;
  playCount: number;
}

export interface ImportedBackupPlaylist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
}

export interface ParsedBackup {
  kind: SpotifyBackupKind;
  backupName: string;
  files: string[];
  tracks: ImportedBackupTrack[];
  playlists: ImportedBackupPlaylist[];
  likedTrackIds: string[];
  stats: { streams: number; msPlayed: number };
}

export interface BackupApplySummary {
  backupName: string;
  kind: SpotifyBackupKind;
  tracksAdded: number;
  tracksUpdated: number;
  playlistsCreated: number;
  playlistsUpdated: number;
  likedAdded: number;
  totalTracks: number;
  totalPlaylists: number;
}

export interface ImportApplyResult {
  library: LibraryData;
  playlists: PlaylistsData;
  summaries: BackupApplySummary[];
}

export interface ImportBackupReport extends BackupApplySummary {
  sourceLabel: string;
  importedAt: number;
}

export interface ImportStatus {
  version: 1;
  lastImportAt: number | null;
  backups: ImportBackupReport[];
}

export interface ImportResult {
  backups: ImportBackupReport[];
  tracksAdded: number;
  tracksUpdated: number;
  playlistsCreated: number;
}

const BACKUP_KINDS: readonly SpotifyBackupKind[] = ['account-data', 'extended-history', 'rich-backup', 'muify-import'];

function nonNegInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

export function sanitizeImportStatus(raw: unknown): ImportStatus | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (value.version !== 1) return null;
  const lastImportAt =
    value.lastImportAt === null || value.lastImportAt === undefined
      ? null
      : typeof value.lastImportAt === 'number' && Number.isFinite(value.lastImportAt)
        ? value.lastImportAt
        : null;
  const backups: ImportBackupReport[] = [];
  if (Array.isArray(value.backups)) {
    for (const entry of value.backups.slice(0, 20)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const item = entry as Record<string, unknown>;
      if (typeof item.backupName !== 'string' || typeof item.kind !== 'string') continue;
      if (!(BACKUP_KINDS as readonly string[]).includes(item.kind)) continue;
      backups.push({
        backupName: item.backupName.slice(0, 120),
        kind: item.kind as SpotifyBackupKind,
        sourceLabel: typeof item.sourceLabel === 'string' ? item.sourceLabel.slice(0, 240) : '',
        tracksAdded: nonNegInt(item.tracksAdded),
        tracksUpdated: nonNegInt(item.tracksUpdated),
        playlistsCreated: nonNegInt(item.playlistsCreated),
        playlistsUpdated: nonNegInt(item.playlistsUpdated),
        likedAdded: nonNegInt(item.likedAdded),
        totalTracks: nonNegInt(item.totalTracks),
        totalPlaylists: nonNegInt(item.totalPlaylists),
        importedAt: nonNegInt(item.importedAt)
      });
    }
  }
  return { version: 1, lastImportAt, backups };
}

export const BACKUP_NAMES: Record<SpotifyBackupKind, string> = {
  'account-data': 'Spotify Account Data',
  'extended-history': 'Spotify Extended Streaming History',
  'rich-backup': 'Spotify Web API Backup',
  'muify-import': 'Muify import bundle'
};

export const EXTENDED_HISTORY_PLAYLIST_ID = 'pl_sp_ext_history';
export const ACCOUNT_HISTORY_PLAYLIST_ID = 'pl_sp_account_history';
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const MAX_NAME = 100;
const MAX_DESCRIPTION = 300;

function cleanText(value: unknown, max = 500): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function positiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.trunc(value);
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return parsed > 0 ? parsed : null;
  }
  return null;
}

function nonNegativeInt(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.trunc(value);
  return 0;
}

function cleanUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password) return null;
    return trimmed;
  } catch {
    return null;
  }
}

function spotifyTrackUri(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('spotify:track:')) return null;
  const id = trimmed.slice('spotify:track:'.length);
  return /^[A-Za-z0-9]{4,64}$/.test(id) ? trimmed : null;
}

function spotifyIdFromUri(uri: string | null): string | null {
  if (!uri) return null;
  return uri.slice('spotify:track:'.length) || null;
}

export function spotifyTrackLocalId(args: {
  spotifyUri?: string | null;
  spotifyId?: string | null;
  title: string;
  artist: string;
  album: string;
}): string {
  const uri = spotifyTrackUri(args.spotifyUri);
  const key = uri
    ? `uri:${uri}`
    : args.spotifyId && /^[A-Za-z0-9]{4,64}$/.test(args.spotifyId)
      ? `id:${args.spotifyId}`
      : `key:${normalizeText(args.title)}|${normalizeText(args.artist)}|${normalizeText(args.album)}`;
  return `t_${sha1Hex(`spotify:${key}`).slice(0, 16)}`;
}

function bestImageUrl(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  let best: { width: number; url: string } | null = null;
  for (const entry of images) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const url = cleanUrl(record.url);
    if (!url) continue;
    const width = positiveInt(record.width) ?? 0;
    if (!best || width > best.width) best = { width, url };
  }
  return best?.url ?? null;
}

interface InternalTrack extends ImportedBackupTrack {
  rank: number;
  internalKey: string;
}

interface ParsedPlaylistDraft {
  id?: string;
  name: string;
  description: string;
  trackKeys: string[];
}

class TrackAccumulator {
  private tracks = new Map<string, InternalTrack>();
  private byUri = new Map<string, string>();
  private bySpotifyId = new Map<string, string>();
  private byTitleArtistAlbum = new Map<string, string>();
  private byTitleArtist = new Map<string, Set<string>>();

  upsert(
    input: {
      title?: unknown;
      artists?: unknown;
      album?: unknown;
      durationMs?: unknown;
      trackNumber?: unknown;
      discNumber?: unknown;
      explicit?: unknown;
      coverUrl?: unknown;
      year?: unknown;
      isrc?: unknown;
      spotifyUri?: unknown;
      spotifyId?: unknown;
    },
    rank: number
  ): string {
    const title = cleanText(input.title, 300) || 'Unknown Track';
    const artists = Array.isArray(input.artists)
      ? input.artists.map((name) => cleanText(name, 200)).filter(Boolean)
      : [];
    const album = cleanText(input.album, 300);
    const uri = spotifyTrackUri(input.spotifyUri);
    const sidRaw = cleanText(input.spotifyId, 64);
    const spotifyId = sidRaw && /^[A-Za-z0-9]{4,64}$/.test(sidRaw) ? sidRaw : spotifyIdFromUri(uri);
    const normTitle = normalizeText(title);
    const normArtist = normalizeText(artists[0] ?? '');
    const normAlbum = normalizeText(album);
    const titleArtistKey = `${normTitle}|${normArtist}`;
    const titleArtistAlbumKey = `${titleArtistKey}|${normAlbum}`;

    let key: string | undefined;
    if (uri && this.byUri.has(uri)) key = this.byUri.get(uri);
    if (!key && spotifyId && this.bySpotifyId.has(spotifyId)) key = this.bySpotifyId.get(spotifyId);
    if (!key && album) key = this.byTitleArtistAlbum.get(titleArtistAlbumKey);
    if (!key) {
      const candidates = this.byTitleArtist.get(titleArtistKey);
      if (candidates && candidates.size === 1) {
        const candidateKey = [...candidates][0];
        const candidate = this.tracks.get(candidateKey);
        if (candidate && (!album || !candidate.album || normalizeText(candidate.album) === normAlbum)) {
          key = candidateKey;
        }
      }
    }
    if (!key) {
      key = uri ? `uri:${uri}` : spotifyId ? `id:${spotifyId}` : `key:${titleArtistAlbumKey}`;
      let uniqueKey = key;
      let suffix = 1;
      while (this.tracks.has(uniqueKey)) {
        uniqueKey = `${key}#${suffix++}`;
      }
      key = uniqueKey;
      this.tracks.set(key, {
        id: '',
        internalKey: key,
        title,
        artists,
        album,
        durationMs: 0,
        trackNumber: null,
        discNumber: null,
        explicit: false,
        coverUrl: null,
        year: null,
        isrc: null,
        spotifyUri: uri,
        spotifyId,
        msPlayed: 0,
        playCount: 0,
        rank
      });
    }

    const existing = this.tracks.get(key)!;
    const preferIncoming = rank >= existing.rank;
    if (preferIncoming) {
      if (title !== 'Unknown Track') existing.title = title;
      if (artists.length > 0) existing.artists = artists;
      if (album) existing.album = album;
      if (uri) existing.spotifyUri = uri;
      if (spotifyId) existing.spotifyId = spotifyId;
      if (positiveInt(input.durationMs)) existing.durationMs = Math.max(existing.durationMs, positiveInt(input.durationMs)!);
      if (positiveInt(input.trackNumber)) existing.trackNumber = positiveInt(input.trackNumber);
      if (positiveInt(input.discNumber)) existing.discNumber = positiveInt(input.discNumber);
      if (typeof input.explicit === 'boolean') existing.explicit = input.explicit;
      const cover = cleanUrl(input.coverUrl);
      if (cover) existing.coverUrl = cover;
      if (positiveInt(input.year)) existing.year = positiveInt(input.year);
      const isrc = cleanText(input.isrc, 40);
      if (isrc) existing.isrc = isrc;
      existing.rank = rank;
    } else {
      if (existing.title === 'Unknown Track' && title !== 'Unknown Track') existing.title = title;
      if (existing.artists.length === 0 && artists.length > 0) existing.artists = artists;
      if (!existing.album && album) existing.album = album;
      if (!existing.spotifyUri && uri) existing.spotifyUri = uri;
      if (!existing.spotifyId && spotifyId) existing.spotifyId = spotifyId;
      if (!existing.durationMs && positiveInt(input.durationMs)) existing.durationMs = positiveInt(input.durationMs)!;
      if (!existing.trackNumber && positiveInt(input.trackNumber)) existing.trackNumber = positiveInt(input.trackNumber);
      if (!existing.discNumber && positiveInt(input.discNumber)) existing.discNumber = positiveInt(input.discNumber);
      if (!existing.explicit && input.explicit === true) existing.explicit = true;
      if (!existing.coverUrl) existing.coverUrl = cleanUrl(input.coverUrl);
      if (!existing.year && positiveInt(input.year)) existing.year = positiveInt(input.year);
      if (!existing.isrc) existing.isrc = cleanText(input.isrc, 40) || null;
    }

    const current = this.tracks.get(key)!;
    if (current.spotifyUri) this.byUri.set(current.spotifyUri, key);
    if (current.spotifyId) this.bySpotifyId.set(current.spotifyId, key);
    const finalTitle = normalizeText(current.title);
    const finalArtist = normalizeText(current.artists[0] ?? '');
    const finalAlbum = normalizeText(current.album);
    this.byTitleArtistAlbum.set(`${finalTitle}|${finalArtist}|${finalAlbum}`, key);
    let set = this.byTitleArtist.get(`${finalTitle}|${finalArtist}`);
    if (!set) {
      set = new Set();
      this.byTitleArtist.set(`${finalTitle}|${finalArtist}`, set);
    }
    set.add(key);
    return key;
  }

  addStream(key: string, msPlayed: number): void {
    const track = this.tracks.get(key);
    if (!track) return;
    track.playCount += 1;
    track.msPlayed += msPlayed;
    if (msPlayed > track.durationMs) track.durationMs = Math.trunc(msPlayed);
  }

  finish(): { tracks: InternalTrack[]; byKey: Map<string, InternalTrack>; idFor: (key: string) => string | null } {
    const byKey = new Map<string, InternalTrack>();
    for (const [key, track] of this.tracks) {
      const primaryArtist = track.artists[0] ?? '';
      track.id = spotifyTrackLocalId({
        spotifyUri: track.spotifyUri,
        spotifyId: track.spotifyId,
        title: track.title,
        artist: primaryArtist,
        album: track.album
      });
      byKey.set(key, track);
    }
    const idFor = (key: string): string | null => byKey.get(key)?.id ?? null;
    return { tracks: [...this.tracks.values()], byKey, idFor };
  }
}

function uniquePlaylistId(base: string, used: Set<string>): string {
  let candidate = base.slice(0, 64);
  let suffix = 1;
  while (used.has(candidate) || !PLAYLIST_ID_RE.test(candidate)) {
    const tail = `-${suffix++}`;
    candidate = `${base.slice(0, 64 - tail.length)}${tail}`;
  }
  used.add(candidate);
  return candidate;
}

function makePlaylistId(prefix: string, key: string, used: Set<string>): string {
  const hash = sha1Hex(key).slice(0, 16);
  return uniquePlaylistId(`${prefix}${hash}`, used);
}

function mapTrackIds(keys: string[], idFor: (key: string) => string | null): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    const id = idFor(key);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function finishDrafts(
  accumulator: TrackAccumulator,
  drafts: ParsedPlaylistDraft[],
  usedIds: Set<string>,
  likedKeys: string[]
): { tracks: ImportedBackupTrack[]; playlists: ImportedBackupPlaylist[]; likedTrackIds: string[] } {
  const finished = accumulator.finish();
  const playlists = drafts.map((draft) => ({
    id: draft.id ?? '',
    name: draft.name.slice(0, MAX_NAME) || 'Untitled Playlist',
    description: draft.description.slice(0, MAX_DESCRIPTION),
    trackIds: mapTrackIds(draft.trackKeys, finished.idFor)
  }));
  for (const playlist of playlists) {
    if (!PLAYLIST_ID_RE.test(playlist.id)) {
      playlist.id = makePlaylistId('pl_sp_', `${playlist.name}:${playlist.trackIds.length}`, usedIds);
    }
  }
  return {
    tracks: finished.tracks.map((track) => ({
      id: track.id,
      title: track.title,
      artists: track.artists,
      album: track.album,
      durationMs: track.durationMs,
      trackNumber: track.trackNumber,
      discNumber: track.discNumber,
      explicit: track.explicit,
      coverUrl: track.coverUrl,
      year: track.year,
      isrc: track.isrc,
      spotifyUri: track.spotifyUri,
      spotifyId: track.spotifyId,
      msPlayed: track.msPlayed,
      playCount: track.playCount
    })),
    playlists,
    likedTrackIds: mapTrackIds(likedKeys, finished.idFor)
  };
}

// ---------------------------------------------------------------------------
// File classification
// ---------------------------------------------------------------------------

type EntryKind = 'account-playlist' | 'account-library' | 'account-stream' | 'extended-history' | 'rich-backup' | 'muify-import';

interface ClassifiedEntry {
  kind: EntryKind;
  value: unknown;
  fileName: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function classify(value: unknown): EntryKind | null {
  if (Array.isArray(value)) {
    const first = value.find((item) => isRecord(item));
    if (!isRecord(first)) return null;
    if ('master_metadata_track_name' in first || 'master_metadata_album_artist_name' in first || 'spotify_track_uri' in first) {
      if ('master_metadata_track_name' in first || 'ts' in first) return 'extended-history';
    }
    if ('endTime' in first || ('trackName' in first && 'msPlayed' in first)) return 'account-stream';
    return null;
  }
  if (!isRecord(value)) return null;
  if (value.format === 'muify-import-v1') return 'muify-import';
  if (Array.isArray(value.playlists)) {
    const playlists = value.playlists.filter(isRecord);
    if (playlists.some((playlist) => Array.isArray(playlist.items))) return 'account-playlist';
    if (playlists.some((playlist) => Array.isArray(playlist.tracks))) return 'rich-backup';
  }
  if (Array.isArray(value.tracks)) {
    const tracks = value.tracks;
    if (tracks.some((track) => isRecord(track) && 'track' in track && 'uri' in track)) return 'account-library';
    if (tracks.length === 0 && Array.isArray(value.albums)) return 'account-library';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

function parseAccountData(entries: ClassifiedEntry[]): ParsedBackup {
  const accumulator = new TrackAccumulator();
  const drafts: ParsedPlaylistDraft[] = [];
  const usedIds = new Set<string>();
  const likedKeys: string[] = [];
  let streams = 0;
  let msPlayedTotal = 0;
  const historyKeys = new Set<string>();

  for (const entry of entries) {
    if (entry.kind === 'account-playlist') {
      const playlists = (entry.value as Record<string, unknown>).playlists;
      if (!Array.isArray(playlists)) continue;
      for (const rawPlaylist of playlists) {
        if (!isRecord(rawPlaylist)) continue;
        const name = cleanText(rawPlaylist.name, MAX_NAME) || 'Untitled Playlist';
        const trackKeys: string[] = [];
        const items = Array.isArray(rawPlaylist.items) ? rawPlaylist.items : [];
        for (const item of items) {
          if (!isRecord(item) || !isRecord(item.track)) continue;
          const track = item.track;
          const key = accumulator.upsert(
            {
              title: track.trackName,
              artists: typeof track.artistName === 'string' ? [track.artistName] : [],
              album: track.albumName,
              spotifyUri: track.trackUri
            },
            2
          );
          trackKeys.push(key);
        }
        drafts.push({
          id: makePlaylistId('pl_sp_', `account:${normalizeText(name)}:${drafts.length}`, usedIds),
          name,
          description: 'Imported from Spotify Account Data',
          trackKeys
        });
      }
    } else if (entry.kind === 'account-library') {
      const root = entry.value as Record<string, unknown>;
      const tracks = Array.isArray(root.tracks) ? root.tracks : [];
      for (const rawTrack of tracks) {
        if (!isRecord(rawTrack)) continue;
        const key = accumulator.upsert(
          {
            title: rawTrack.track,
            artists: typeof rawTrack.artist === 'string' ? [rawTrack.artist] : [],
            album: rawTrack.album,
            spotifyUri: rawTrack.uri
          },
          2
        );
        likedKeys.push(key);
      }
    } else if (entry.kind === 'account-stream') {
      const rows = Array.isArray(entry.value) ? entry.value : [];
      for (const row of rows) {
        if (!isRecord(row)) continue;
        const title = cleanText(row.trackName, 300);
        if (!title) continue;
        const artist = cleanText(row.artistName, 200);
        const ms = nonNegativeInt(row.msPlayed);
        const key = accumulator.upsert(
          { title, artists: artist ? [artist] : [], album: '', durationMs: ms },
          1
        );
        accumulator.addStream(key, ms);
        historyKeys.add(key);
        streams += 1;
        msPlayedTotal += ms;
      }
    }
  }

  if (historyKeys.size > 0) {
    const finished = accumulator.finish();
    const keys = [...historyKeys].sort((a, b) => {
      const ta = finished.byKey.get(a);
      const tb = finished.byKey.get(b);
      return (tb?.msPlayed ?? 0) - (ta?.msPlayed ?? 0) || (ta?.title ?? '').localeCompare(tb?.title ?? '');
    });
    drafts.push({
      id: ACCOUNT_HISTORY_PLAYLIST_ID,
      name: 'Spotify Account Data History',
      description: 'Most-played songs from your Spotify Account Data backup',
      trackKeys: keys
    });
    usedIds.add(ACCOUNT_HISTORY_PLAYLIST_ID);
  }

  const finished = finishDrafts(accumulator, drafts, usedIds, likedKeys);
  return {
    kind: 'account-data',
    backupName: BACKUP_NAMES['account-data'],
    files: entries.map((entry) => entry.fileName),
    tracks: finished.tracks,
    playlists: finished.playlists,
    likedTrackIds: finished.likedTrackIds,
    stats: { streams, msPlayed: msPlayedTotal }
  };
}

function parseExtendedHistory(entries: ClassifiedEntry[]): ParsedBackup {
  const accumulator = new TrackAccumulator();
  const historyKeys = new Set<string>();
  let streams = 0;
  let msPlayedTotal = 0;

  for (const entry of entries) {
    const rows = Array.isArray(entry.value) ? entry.value : [];
    for (const row of rows) {
      if (!isRecord(row)) continue;
      const title = cleanText(row.master_metadata_track_name, 300);
      if (!title) continue;
      const artist = cleanText(row.master_metadata_album_artist_name, 200);
      const album = cleanText(row.master_metadata_album_album_name, 300);
      const ms = nonNegativeInt(row.ms_played);
      const key = accumulator.upsert(
        {
          title,
          artists: artist ? [artist] : [],
          album,
          spotifyUri: row.spotify_track_uri,
          durationMs: ms
        },
        1
      );
      accumulator.addStream(key, ms);
      historyKeys.add(key);
      streams += 1;
      msPlayedTotal += ms;
    }
  }

  const finished = accumulator.finish();
  const ordered = [...historyKeys].sort((a, b) => {
    const ta = finished.byKey.get(a);
    const tb = finished.byKey.get(b);
    return (tb?.msPlayed ?? 0) - (ta?.msPlayed ?? 0) || (ta?.title ?? '').localeCompare(tb?.title ?? '');
  });
  const usedIds = new Set<string>();
  const playlists: ImportedBackupPlaylist[] = ordered.length
    ? [
        {
          id: EXTENDED_HISTORY_PLAYLIST_ID,
          name: 'Spotify Extended Streaming History',
          description: 'Tracks from your Spotify Extended Streaming History backup, most played first',
          trackIds: mapTrackIds(ordered, finished.idFor)
        }
      ]
    : [];
  if (playlists.length) usedIds.add(EXTENDED_HISTORY_PLAYLIST_ID);
  return {
    kind: 'extended-history',
    backupName: BACKUP_NAMES['extended-history'],
    files: entries.map((entry) => entry.fileName),
    tracks: finished.tracks.map((track) => ({
      id: track.id,
      title: track.title,
      artists: track.artists,
      album: track.album,
      durationMs: track.durationMs,
      trackNumber: track.trackNumber,
      discNumber: track.discNumber,
      explicit: track.explicit,
      coverUrl: track.coverUrl,
      year: track.year,
      isrc: track.isrc,
      spotifyUri: track.spotifyUri,
      spotifyId: track.spotifyId,
      msPlayed: track.msPlayed,
      playCount: track.playCount
    })),
    playlists,
    likedTrackIds: [],
    stats: { streams, msPlayed: msPlayedTotal }
  };
}

function parseRichBackup(entries: ClassifiedEntry[]): ParsedBackup {
  const accumulator = new TrackAccumulator();
  const drafts: ParsedPlaylistDraft[] = [];
  const usedIds = new Set<string>();
  const likedKeys: string[] = [];
  let streams = 0;

  for (const entry of entries) {
    const root = entry.value as Record<string, unknown>;
    const playlists = Array.isArray(root.playlists) ? root.playlists : [];
    for (const rawPlaylist of playlists) {
      if (!isRecord(rawPlaylist)) continue;
      const name = cleanText(rawPlaylist.name, MAX_NAME) || 'Untitled Playlist';
      const isLiked = normalizeText(name).replace(/\s+/g, '') === 'likedsongs';
      const trackKeys: string[] = [];
      const rawTracks = Array.isArray(rawPlaylist.tracks) ? rawPlaylist.tracks : [];
      for (const wrapper of rawTracks) {
        if (!isRecord(wrapper) || !isRecord(wrapper.track)) continue;
        const track = wrapper.track;
        const albumObj = isRecord(track.album) ? track.album : {};
        const artists = Array.isArray(track.artists)
          ? track.artists
              .map((artist) => (isRecord(artist) ? cleanText(artist.name, 200) : ''))
              .filter(Boolean)
          : [];
        const releaseDate = cleanText(albumObj.release_date, 40);
        const year = /^\d{4}/.test(releaseDate) ? Number(releaseDate.slice(0, 4)) : null;
        const isrcObj = isRecord(track.external_ids) ? track.external_ids : {};
        const key = accumulator.upsert(
          {
            title: track.name,
            artists,
            album: albumObj.name,
            durationMs: track.duration_ms,
            trackNumber: track.track_number,
            discNumber: track.disc_number,
            explicit: track.explicit,
            coverUrl: bestImageUrl(albumObj.images),
            year,
            isrc: isrcObj.isrc,
            spotifyUri: track.uri,
            spotifyId: track.id
          },
          3
        );
        trackKeys.push(key);
        streams += 1;
        if (isLiked) likedKeys.push(key);
      }
      if (isLiked) continue;
      const rawId = cleanText(rawPlaylist.id, 64);
      drafts.push({
        id: makePlaylistId('pl_sp_', `rich:${rawId || normalizeText(name)}:${name}:${drafts.length}`, usedIds),
        name,
        description: cleanText(rawPlaylist.description, MAX_DESCRIPTION) || 'Imported from Spotify Web API Backup',
        trackKeys
      });
    }
  }

  const finished = finishDrafts(accumulator, drafts, usedIds, likedKeys);
  return {
    kind: 'rich-backup',
    backupName: BACKUP_NAMES['rich-backup'],
    files: entries.map((entry) => entry.fileName),
    tracks: finished.tracks,
    playlists: finished.playlists,
    likedTrackIds: finished.likedTrackIds,
    stats: { streams, msPlayed: 0 }
  };
}

function parseMuifyImport(entries: ClassifiedEntry[]): ParsedBackup {
  const accumulator = new TrackAccumulator();
  const usedIds = new Set<string>();
  const sourceIdToKey = new Map<string, string>();
  const likedBundleIds: string[] = [];
  const draftSpecs: Array<{ id?: string; name: string; description: string; bundleTrackIds: string[] }> = [];
  let backupName = BACKUP_NAMES['muify-import'];

  for (const entry of entries) {
    const root = entry.value as Record<string, unknown>;
    const bundleName = cleanText(root.name, 120);
    if (bundleName) backupName = bundleName;
    const tracks = Array.isArray(root.tracks) ? root.tracks : [];
    for (const rawTrack of tracks) {
      if (!isRecord(rawTrack)) continue;
      const artists = Array.isArray(rawTrack.artists)
        ? rawTrack.artists.map((name) => cleanText(name, 200)).filter(Boolean)
        : [];
      const key = accumulator.upsert(
        {
          title: rawTrack.title,
          artists,
          album: rawTrack.album,
          durationMs: rawTrack.durationMs,
          trackNumber: rawTrack.trackNumber,
          discNumber: rawTrack.discNumber,
          explicit: rawTrack.explicit,
          coverUrl: rawTrack.coverUrl,
          year: rawTrack.year,
          isrc: rawTrack.isrc,
          spotifyUri: rawTrack.spotifyUri,
          spotifyId: rawTrack.spotifyId
        },
        4
      );
      const sourceId = cleanText(rawTrack.id, 100);
      if (sourceId) sourceIdToKey.set(sourceId, key);
    }
    const playlists = Array.isArray(root.playlists) ? root.playlists : [];
    for (const rawPlaylist of playlists) {
      if (!isRecord(rawPlaylist)) continue;
      const name = cleanText(rawPlaylist.name, MAX_NAME) || 'Untitled Playlist';
      const description = cleanText(rawPlaylist.description, MAX_DESCRIPTION) || 'Imported from a Muify import bundle';
      const trackIds = Array.isArray(rawPlaylist.trackIds)
        ? rawPlaylist.trackIds.map((id) => cleanText(id, 100)).filter(Boolean)
        : [];
      draftSpecs.push({ id: cleanText(rawPlaylist.id, 64) || undefined, name, description, bundleTrackIds: trackIds });
    }
    const liked = Array.isArray(root.liked) ? root.liked : [];
    for (const id of liked) {
      const cleanId = cleanText(id, 100);
      if (cleanId) likedBundleIds.push(cleanId);
    }
  }

  const drafts: ParsedPlaylistDraft[] = [];
  for (const spec of draftSpecs) {
    const trackKeys: string[] = [];
    for (const bundleId of spec.bundleTrackIds) {
      const key = sourceIdToKey.get(bundleId);
      if (key) trackKeys.push(key);
    }
    let id = spec.id && PLAYLIST_ID_RE.test(spec.id) ? spec.id : undefined;
    if (id && usedIds.has(id)) id = undefined;
    if (id) usedIds.add(id);
    drafts.push({
      id: id ?? makePlaylistId('pl_sp_', `bundle:${backupName}:${spec.name}:${drafts.length}`, usedIds),
      name: spec.name,
      description: spec.description,
      trackKeys
    });
  }
  const likedKeys = likedBundleIds.map((id) => sourceIdToKey.get(id)).filter((key): key is string => Boolean(key));

  // A bundle track id that could not be referenced by a playlist is still a valid track.
  const finished = finishDrafts(accumulator, drafts, usedIds, likedKeys);
  return {
    kind: 'muify-import',
    backupName,
    files: entries.map((entry) => entry.fileName),
    tracks: finished.tracks,
    playlists: finished.playlists,
    likedTrackIds: finished.likedTrackIds,
    stats: { streams: 0, msPlayed: 0 }
  };
}

export function parseSpotifyBackupFiles(files: ImportFileInput[]): ParsedBackup[] {
  const buckets = new Map<EntryKind, ClassifiedEntry[]>();
  for (const file of files) {
    if (typeof file?.text !== 'string') continue;
    let value: unknown;
    try {
      value = JSON.parse(file.text);
    } catch {
      continue;
    }
    const kind = classify(value);
    if (!kind) continue;
    let bucket = buckets.get(kind);
    if (!bucket) {
      bucket = [];
      buckets.set(kind, bucket);
    }
    bucket.push({ kind, value, fileName: file.name });
  }
  const backups: ParsedBackup[] = [];
  const accountEntries = [
    ...(buckets.get('account-playlist') ?? []),
    ...(buckets.get('account-library') ?? []),
    ...(buckets.get('account-stream') ?? [])
  ];
  if (accountEntries.length > 0) backups.push(parseAccountData(accountEntries));
  const extended = buckets.get('extended-history');
  if (extended && extended.length > 0) backups.push(parseExtendedHistory(extended));
  const rich = buckets.get('rich-backup');
  if (rich && rich.length > 0) backups.push(parseRichBackup(rich));
  const bundle = buckets.get('muify-import');
  if (bundle && bundle.length > 0) backups.push(parseMuifyImport(bundle));
  return backups;
}

// ---------------------------------------------------------------------------
// Apply to the Linux library
// ---------------------------------------------------------------------------

function trackTitleArtistAlbumKey(title: string, artist: string, album: string): string {
  return `${normalizeText(title)}|${normalizeText(artist)}|${normalizeText(album)}`;
}

function trackTitleArtistKey(title: string, artist: string): string {
  return `${normalizeText(title)}|${normalizeText(artist)}`;
}

function importedArtist(track: ImportedBackupTrack): string {
  return track.artists[0] ?? '';
}

function createImportedTrack(track: ImportedBackupTrack, now: number): Track {
  const artist = importedArtist(track) || 'Unknown Artist';
  const coverUrl = track.coverUrl && coverIdForUrl(track.coverUrl) ? track.coverUrl : null;
  const coverId = coverUrl ? coverIdForUrl(coverUrl) : null;
  return {
    id: track.id,
    path: '',
    title: track.title || 'Unknown Track',
    artist,
    album: track.album || 'Unknown Album',
    albumArtist: artist,
    trackNumber: track.trackNumber,
    discNumber: track.discNumber,
    year: track.year,
    genre: null,
    durationMs: track.durationMs,
    coverId,
    format: 'Spotify',
    bitrate: null,
    sampleRate: null,
    lyrics: null,
    size: 0,
    mtimeMs: 0,
    addedAt: now,
    updatedAt: now,
    source: 'spotify',
    coverUrl,
    isrc: track.isrc,
    explicit: track.explicit,
    spotifyUri: track.spotifyUri,
    spotifyId: track.spotifyId
  };
}

function mergeImportedTrack(existing: Track, imported: ImportedBackupTrack, now: number): Track {
  const hasLocalAudio = existing.path.length > 0;
  const artist = importedArtist(imported);
  const coverUrl = imported.coverUrl && coverIdForUrl(imported.coverUrl) ? imported.coverUrl : null;
  const coverId = coverUrl ? coverIdForUrl(coverUrl) : null;
  const next: Track = { ...existing };
  let changed = false;
  const set = <K extends keyof Track>(key: K, value: Track[K]): void => {
    if (next[key] !== value) {
      next[key] = value;
      changed = true;
    }
  };

  if (hasLocalAudio) {
    if ((next.title === 'Unknown Title' || !next.title) && imported.title) set('title', imported.title);
    if ((next.artist === 'Unknown Artist' || !next.artist) && artist) set('artist', artist);
    if ((!next.album || next.album === 'Unknown Album') && imported.album) set('album', imported.album);
    if ((!next.albumArtist || next.albumArtist === 'Unknown Artist') && artist) set('albumArtist', artist);
    if (!next.durationMs && imported.durationMs > 0) set('durationMs', imported.durationMs);
    if ((next.trackNumber === null || next.trackNumber === undefined) && imported.trackNumber) set('trackNumber', imported.trackNumber);
    if ((next.discNumber === null || next.discNumber === undefined) && imported.discNumber) set('discNumber', imported.discNumber);
    if ((next.year === null || next.year === undefined) && imported.year) set('year', imported.year);
    if (!next.isrc && imported.isrc) set('isrc', imported.isrc);
    if (next.explicit === undefined) set('explicit', imported.explicit);
    if (!next.spotifyUri && imported.spotifyUri) set('spotifyUri', imported.spotifyUri);
    if (!next.spotifyId && imported.spotifyId) set('spotifyId', imported.spotifyId);
    if (!next.coverId && coverUrl && coverId) {
      set('coverUrl', coverUrl);
      set('coverId', coverId);
    }
  } else {
    if (imported.title && imported.title !== 'Unknown Track') set('title', imported.title);
    if (artist) {
      set('artist', artist);
      if (existing.source !== 'cloud' || !next.albumArtist || next.albumArtist === 'Unknown Artist') {
        set('albumArtist', artist);
      }
    }
    if (imported.album) set('album', imported.album);
    if (imported.durationMs > 0) set('durationMs', imported.durationMs);
    if (imported.trackNumber) set('trackNumber', imported.trackNumber);
    if (imported.discNumber) set('discNumber', imported.discNumber);
    if (imported.year) set('year', imported.year);
    if (imported.isrc) set('isrc', imported.isrc);
    if (typeof imported.explicit === 'boolean') set('explicit', imported.explicit);
    if (imported.spotifyUri) set('spotifyUri', imported.spotifyUri);
    if (imported.spotifyId) set('spotifyId', imported.spotifyId);
    if (coverUrl && coverId) {
      set('coverUrl', coverUrl);
      set('coverId', coverId);
    }
    if (existing.source === undefined) set('source', 'spotify');
    if (existing.source === 'spotify' && (!existing.format || existing.format === 'Audio')) set('format', 'Spotify');
  }
  if (!changed) return existing;
  next.updatedAt = now;
  return next;
}

export function applyImportedBackups(
  library: LibraryData,
  playlists: PlaylistsData,
  backups: ParsedBackup[],
  now: number = Date.now()
): ImportApplyResult {
  const nextTracks: Record<string, Track> = { ...library.tracks };
  const nextPlaylists: Playlist[] = playlists.playlists.slice();
  const liked: string[] = playlists.likedTrackIds.slice();
  let libraryChanged = false;
  let playlistsChanged = false;
  let likedChanged = false;

  const byUri = new Map<string, string>();
  const bySpotifyId = new Map<string, string>();
  const byIsrc = new Map<string, string>();
  const byTitleArtistAlbum = new Map<string, string>();
  const byTitleArtist = new Map<string, Set<string>>();
  const addIndex = (track: Track): void => {
    if (track.spotifyUri) byUri.set(track.spotifyUri, track.id);
    if (track.spotifyId) bySpotifyId.set(track.spotifyId, track.id);
    if (track.isrc) byIsrc.set(track.isrc.toUpperCase(), track.id);
    const ta = trackTitleArtistKey(track.title, track.artist);
    byTitleArtistAlbum.set(trackTitleArtistAlbumKey(track.title, track.artist, track.album), track.id);
    let set = byTitleArtist.get(ta);
    if (!set) {
      set = new Set();
      byTitleArtist.set(ta, set);
    }
    set.add(track.id);
  };
  for (const track of Object.values(nextTracks)) addIndex(track);

  const findExisting = (imported: ImportedBackupTrack): string | null => {
    if (nextTracks[imported.id]) return imported.id;
    const uri = spotifyTrackUri(imported.spotifyUri);
    if (uri && byUri.has(uri)) return byUri.get(uri)!;
    if (imported.spotifyId && bySpotifyId.has(imported.spotifyId)) return bySpotifyId.get(imported.spotifyId)!;
    if (imported.isrc && byIsrc.has(imported.isrc.toUpperCase())) return byIsrc.get(imported.isrc.toUpperCase())!;
    const artist = importedArtist(imported);
    if (imported.album) {
      const albumKey = trackTitleArtistAlbumKey(imported.title, artist, imported.album);
      if (byTitleArtistAlbum.has(albumKey)) return byTitleArtistAlbum.get(albumKey)!;
    }
    const taKey = trackTitleArtistKey(imported.title, artist);
    const candidates = byTitleArtist.get(taKey);
    if (candidates && candidates.size === 1) {
      const candidateId = [...candidates][0];
      const candidate = nextTracks[candidateId];
      if (candidate && (!imported.album || !candidate.album || candidate.album === 'Unknown Album' || normalizeText(candidate.album) === normalizeText(imported.album))) {
        return candidateId;
      }
    }
    return null;
  };

  const summaries: BackupApplySummary[] = [];
  for (const backup of backups) {
    let tracksAdded = 0;
    let tracksUpdated = 0;
    let playlistsCreated = 0;
    let playlistsUpdated = 0;
    let likedAdded = 0;
    const idMap = new Map<string, string>();

    for (const imported of backup.tracks) {
      const existingId = findExisting(imported);
      if (existingId) {
        const existing = nextTracks[existingId];
        const merged = mergeImportedTrack(existing, imported, now);
        idMap.set(imported.id, existingId);
        if (merged !== existing) {
          nextTracks[existingId] = merged;
          tracksUpdated += 1;
          libraryChanged = true;
          addIndex(merged);
        }
      } else {
        const created = createImportedTrack(imported, now);
        nextTracks[created.id] = created;
        idMap.set(imported.id, created.id);
        tracksAdded += 1;
        libraryChanged = true;
        addIndex(created);
      }
    }

    const usedPlaylistIds = new Set(nextPlaylists.map((playlist) => playlist.id));
    for (const importedPlaylist of backup.playlists) {
      const mappedIds: string[] = [];
      const seenIds = new Set<string>();
      for (const impId of importedPlaylist.trackIds) {
        const localId = idMap.get(impId) ?? impId;
        if (nextTracks[localId] && !seenIds.has(localId)) {
          seenIds.add(localId);
          mappedIds.push(localId);
        }
      }
      let playlistId = importedPlaylist.id;
      if (!PLAYLIST_ID_RE.test(playlistId)) {
        playlistId = makePlaylistId('pl_sp_', `${backup.kind}:${importedPlaylist.name}`, usedPlaylistIds);
      }
      const existingIndex = nextPlaylists.findIndex((playlist) => playlist.id === playlistId);
      const name = (importedPlaylist.name || 'Untitled Playlist').slice(0, MAX_NAME);
      const description = (importedPlaylist.description || '').slice(0, MAX_DESCRIPTION);
      if (existingIndex >= 0) {
        const existing = nextPlaylists[existingIndex];
        const mergedTrackIds = existing.trackIds.slice();
        const present = new Set(mergedTrackIds);
        for (const id of mappedIds) {
          if (!present.has(id)) {
            present.add(id);
            mergedTrackIds.push(id);
          }
        }
        const nextName = existing.name || name;
        const nextDescription = description || existing.description;
        if (
          nextName !== existing.name ||
          nextDescription !== existing.description ||
          mergedTrackIds.length !== existing.trackIds.length
        ) {
          nextPlaylists[existingIndex] = {
            ...existing,
            name: nextName,
            description: nextDescription,
            trackIds: mergedTrackIds,
            updatedAt: now
          };
          playlistsUpdated += 1;
          playlistsChanged = true;
        }
      } else {
        nextPlaylists.push({
          id: playlistId,
          name,
          description,
          trackIds: mappedIds,
          createdAt: now,
          updatedAt: now
        });
        usedPlaylistIds.add(playlistId);
        playlistsCreated += 1;
        playlistsChanged = true;
      }
    }

    for (const importedId of backup.likedTrackIds) {
      const localId = idMap.get(importedId) ?? importedId;
      if (nextTracks[localId] && !liked.includes(localId)) {
        liked.push(localId);
        likedAdded += 1;
        likedChanged = true;
      }
    }

    summaries.push({
      backupName: backup.backupName,
      kind: backup.kind,
      tracksAdded,
      tracksUpdated,
      playlistsCreated,
      playlistsUpdated,
      likedAdded,
      totalTracks: backup.tracks.length,
      totalPlaylists: backup.playlists.length
    });
  }

  return {
    library: libraryChanged ? { ...library, tracks: nextTracks } : library,
    playlists: playlistsChanged || likedChanged
      ? {
          ...playlists,
          likedTrackIds: liked,
          likedUpdatedAt: likedChanged ? now : playlists.likedUpdatedAt,
          playlists: playlistsChanged ? nextPlaylists : playlists.playlists
        }
      : playlists,
    summaries
  };
}
