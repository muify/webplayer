import type {
  Album,
  Artist,
  LibraryData,
  Mix,
  Playlist,
  PlaylistsData,
  Track
} from './types';

/** Pure formatting, identity and library-derivation helpers. */

export type TrackMap = Record<string, Track>;

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatDuration(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  return `${minutes}:${ss}`;
}

export function formatLongDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 min';
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 1) return 'less than a minute';
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const digits = value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unitIndex]}`;
}

export function formatBitrate(bps: number | null | undefined): string {
  if (typeof bps !== 'number' || !Number.isFinite(bps) || bps <= 0) return 'Unknown';
  return `${Math.round(bps / 1000)} kbps`;
}

export function formatSampleRate(hz: number | null | undefined): string {
  if (typeof hz !== 'number' || !Number.isFinite(hz) || hz <= 0) return 'Unknown';
  const khz = hz / 1000;
  return `${Number.isInteger(khz) ? khz.toFixed(0) : khz.toFixed(1)} kHz`;
}

export function formatDate(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

export function formatDateTime(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date);
}

export function formatRelativeTime(value: number | null | undefined, now: number = Date.now()): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 'Never';
  const diff = Math.max(0, now - value);
  const minute = 60000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return 'Just now';
  if (diff < hour) return `${Math.floor(diff / minute)} min ago`;
  if (diff < day) return `${Math.floor(diff / hour)} hr ago`;
  if (diff < 2 * day) return 'Yesterday';
  if (diff < 7 * day) return `${Math.floor(diff / day)} days ago`;
  return formatDate(value);
}

export function pluralize(count: number, singular: string, plural?: string): string {
  const word = count === 1 ? singular : plural ?? `${singular}s`;
  return `${count} ${word}`;
}

export function songCountLabel(count: number): string {
  return pluralize(count, 'song');
}

// ---------------------------------------------------------------------------
// Identity + text normalization
// ---------------------------------------------------------------------------

export function normalizeText(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const TEXT_COLLATOR = new Intl.Collator('en', { sensitivity: 'base' });

/** Cached collator comparison; localeCompare with options is ~50x slower in hot sort paths. */
export function compareText(a: string, b: string): number {
  return TEXT_COLLATOR.compare(a, b);
}

function identityKey(input: string): string {
  return input.normalize('NFC').trim().toLowerCase();
}

export function albumIdFor(albumArtist: string, album: string): string {
  return `album:${encodeURIComponent(identityKey(albumArtist))}|${encodeURIComponent(identityKey(album))}`;
}

export function artistIdFor(name: string): string {
  return `artist:${encodeURIComponent(identityKey(name))}`;
}

export function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// ---------------------------------------------------------------------------
// Library derivation
// ---------------------------------------------------------------------------

export function getAllTracks(library: LibraryData): Track[] {
  return Object.values(library.tracks);
}

export function countTracks(trackIds: readonly string[], tracksById: TrackMap): number {
  let count = 0;
  for (const id of trackIds) if (tracksById[id]) count += 1;
  return count;
}

export function resolveTracks(trackIds: readonly string[], tracksById: TrackMap): Track[] {
  const out: Track[] = [];
  for (const id of trackIds) {
    const track = tracksById[id];
    if (track) out.push(track);
  }
  return out;
}

export function compareAlbumTrackOrder(a: Track, b: Track): number {
  const discA = a.discNumber ?? 1;
  const discB = b.discNumber ?? 1;
  if (discA !== discB) return discA - discB;
  const trackA = a.trackNumber ?? Number.MAX_SAFE_INTEGER;
  const trackB = b.trackNumber ?? Number.MAX_SAFE_INTEGER;
  if (trackA !== trackB) return trackA - trackB;
  return compareText(a.title, b.title);
}

export function getAlbums(library: LibraryData): Album[] {
  const albums = new Map<string, Album & { _genreCounts: Map<string, number> }>();
  for (const track of Object.values(library.tracks)) {
    const key = albumIdFor(track.albumArtist, track.album);
    let album = albums.get(key);
    if (!album) {
      album = {
        id: key,
        title: track.album,
        artist: track.albumArtist,
        albumArtist: track.albumArtist,
        year: null,
        genre: null,
        trackIds: [],
        coverId: null,
        durationMs: 0,
        addedAt: 0,
        _genreCounts: new Map()
      };
      albums.set(key, album);
    }
    album.trackIds.push(track.id);
    album.durationMs += track.durationMs;
    album.addedAt = Math.max(album.addedAt, track.addedAt);
    if (album.coverId === null && track.coverId) album.coverId = track.coverId;
    if (album.year === null && track.year) album.year = track.year;
    if (track.genre) album._genreCounts.set(track.genre, (album._genreCounts.get(track.genre) ?? 0) + 1);
  }
  const byId = library.tracks;
  const list: Album[] = [];
  for (const album of albums.values()) {
    const { _genreCounts, ...rest } = album;
    rest.trackIds.sort((a, b) => {
      const ta = byId[a];
      const tb = byId[b];
      if (!ta || !tb) return 0;
      return compareAlbumTrackOrder(ta, tb);
    });
    let bestGenre: string | null = null;
    let bestCount = 0;
    for (const [genre, count] of _genreCounts) {
      if (count > bestCount) {
        bestGenre = genre;
        bestCount = count;
      }
    }
    rest.genre = bestGenre;
    list.push(rest);
  }
  list.sort((a, b) => compareText(a.title, b.title));
  return list;
}

export function getArtists(library: LibraryData, albums?: Album[]): Artist[] {
  const albumList = albums ?? getAlbums(library);
  const albumById = new Map(albumList.map((album) => [album.id, album]));
  const artists = new Map<string, Artist & { _albumIds: Set<string> }>();
  for (const track of Object.values(library.tracks)) {
    const key = artistIdFor(track.artist);
    let artist = artists.get(key);
    if (!artist) {
      artist = {
        id: key,
        name: track.artist,
        trackIds: [],
        albumIds: [],
        coverId: null,
        genre: null,
        durationMs: 0,
        addedAt: 0,
        _albumIds: new Set()
      };
      artists.set(key, artist);
    }
    artist.trackIds.push(track.id);
    artist.durationMs += track.durationMs;
    artist.addedAt = Math.max(artist.addedAt, track.addedAt);
    if (artist.coverId === null && track.coverId) artist.coverId = track.coverId;
    if (artist.genre === null && track.genre) artist.genre = track.genre;
    artist._albumIds.add(albumIdFor(track.albumArtist, track.album));
  }
  const list: Artist[] = [];
  for (const artist of artists.values()) {
    const { _albumIds, ...rest } = artist;
    rest.albumIds = [..._albumIds].filter((id) => albumById.has(id));
    rest.trackIds.sort((a, b) => {
      const ta = library.tracks[a];
      const tb = library.tracks[b];
      if (!ta || !tb) return 0;
      const yearA = ta.year ?? Number.MAX_SAFE_INTEGER;
      const yearB = tb.year ?? Number.MAX_SAFE_INTEGER;
      if (yearA !== yearB) return yearA - yearB;
      const albumCmp = compareText(ta.album, tb.album);
      if (albumCmp !== 0) return albumCmp;
      return compareAlbumTrackOrder(ta, tb);
    });
    // Prefer cover art from the artist's earliest album that has art.
    const orderedAlbums = rest.albumIds
      .map((id) => albumById.get(id))
      .filter((album): album is Album => Boolean(album))
      .sort((a, b) => (a.year ?? Number.MAX_SAFE_INTEGER) - (b.year ?? Number.MAX_SAFE_INTEGER));
    rest.coverId = orderedAlbums.find((album) => album.coverId)?.coverId ?? rest.coverId;
    list.push(rest);
  }
  list.sort((a, b) => compareText(a.name, b.name));
  return list;
}

export function getGenres(library: LibraryData): Array<{ name: string; count: number }> {
  const counts = new Map<string, { name: string; count: number }>();
  for (const track of Object.values(library.tracks)) {
    if (!track.genre) continue;
    const genre = track.genre.trim();
    if (!genre) continue;
    const key = normalizeText(genre);
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { name: genre, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || compareText(a.name, b.name));
}

export function coverIdsForTracks(tracks: readonly Track[], limit = 4): string[] {
  const covers: string[] = [];
  for (const track of tracks) {
    if (track.coverId && !covers.includes(track.coverId)) {
      covers.push(track.coverId);
      if (covers.length >= limit) break;
    }
  }
  return covers;
}

export function playlistCoverIds(playlist: Playlist, tracksById: TrackMap, limit = 4): string[] {
  const covers: string[] = [];
  for (const id of playlist.trackIds) {
    const coverId = tracksById[id]?.coverId;
    if (coverId && !covers.includes(coverId)) {
      covers.push(coverId);
      if (covers.length >= limit) break;
    }
  }
  return covers;
}

export function playlistDurationMs(trackIds: readonly string[], tracksById: TrackMap): number {
  let total = 0;
  for (const id of trackIds) {
    const track = tracksById[id];
    if (track) total += track.durationMs;
  }
  return total;
}

export interface LibraryStats {
  trackCount: number;
  albumCount: number;
  artistCount: number;
  totalDurationMs: number;
}

export function getLibraryStats(library: LibraryData): LibraryStats {
  const tracks = Object.values(library.tracks);
  const albums = new Set<string>();
  const artists = new Set<string>();
  let totalDurationMs = 0;
  for (const track of tracks) {
    albums.add(albumIdFor(track.albumArtist, track.album));
    artists.add(artistIdFor(track.artist));
    totalDurationMs += track.durationMs;
  }
  return { trackCount: tracks.length, albumCount: albums.size, artistCount: artists.size, totalDurationMs };
}

const LIBRARY_MIX_ID = 'mix:library';
const LIKED_MIX_ID = 'mix:liked';
const MAX_MIXES = 4;

function mixArtistsSubtitle(tracks: readonly Track[]): string {
  const names: string[] = [];
  for (const track of tracks) {
    if (!names.includes(track.artist)) names.push(track.artist);
    if (names.length >= 3) break;
  }
  if (names.length === 0) return 'From your library';
  if (names.length === 1) return names[0];
  return names.join(', ');
}

/**
 * "Made for you" mixes generated from the local library: genre mixes first,
 * then a Liked Songs mix and a deterministic Library mix to avoid sparse rows.
 */
export function getMixes(library: LibraryData, playlistsData: PlaylistsData): Mix[] {
  const tracks = Object.values(library.tracks);
  if (tracks.length === 0) return [];
  const mixes: Mix[] = [];
  const genres = getGenres(library);
  const tracksByGenre = new Map<string, Track[]>();
  for (const track of tracks) {
    if (!track.genre) continue;
    const key = normalizeText(track.genre);
    const bucket = tracksByGenre.get(key);
    if (bucket) bucket.push(track);
    else tracksByGenre.set(key, [track]);
  }
  for (const genre of genres) {
    if (mixes.length >= MAX_MIXES) break;
    const genreKey = normalizeText(genre.name);
    const genreTracks = (tracksByGenre.get(genreKey) ?? []).slice().sort((a, b) => {
      const artistCmp = compareText(a.artist, b.artist);
      if (artistCmp !== 0) return artistCmp;
      const albumCmp = compareText(a.album, b.album);
      if (albumCmp !== 0) return albumCmp;
      return compareAlbumTrackOrder(a, b);
    });
    if (genreTracks.length === 0) continue;
    const id = `mix:genre:${encodeURIComponent(genreKey)}`;
    mixes.push({
      id,
      title: `${genre.name} Mix`,
      description: `A blend of ${genre.name} tracks from your own library.`,
      subtitle: mixArtistsSubtitle(genreTracks),
      trackIds: genreTracks.map((track) => track.id),
      coverIds: coverIdsForTracks(genreTracks),
      seed: id
    });
  }
  const likedTracks = resolveTracks(playlistsData.likedTrackIds, library.tracks);
  if (likedTracks.length >= 2 && mixes.length < MAX_MIXES) {
    mixes.push({
      id: LIKED_MIX_ID,
      title: 'Liked Songs Mix',
      description: 'The songs you have liked, gathered into one mix.',
      subtitle: `${songCountLabel(likedTracks.length)} you like`,
      trackIds: likedTracks.map((track) => track.id),
      coverIds: coverIdsForTracks(likedTracks),
      seed: LIKED_MIX_ID
    });
  }
  if (mixes.length < 3) {
    const generatedTracks = tracks.slice().sort((a, b) => {
      const hashA = hashString(`library-mix:${a.id}`);
      const hashB = hashString(`library-mix:${b.id}`);
      return hashA - hashB || compareText(a.id, b.id);
    });
    mixes.push({
      id: LIBRARY_MIX_ID,
      title: 'Library Mix',
      description: 'Every song in your library, shuffled into a fresh order.',
      subtitle: mixArtistsSubtitle(generatedTracks),
      trackIds: generatedTracks.map((track) => track.id),
      coverIds: coverIdsForTracks(generatedTracks),
      seed: LIBRARY_MIX_ID
    });
  }
  return mixes.slice(0, MAX_MIXES);
}
