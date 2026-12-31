import { compareText, getAlbums, getArtists, normalizeText } from './library';
import type { Album, Artist, LibraryData, Playlist, PlaylistsData, Track } from './types';

/** Pure local search across songs, albums, artists and playlists. */

export type SearchTop =
  | { type: 'track'; track: Track }
  | { type: 'album'; album: Album }
  | { type: 'artist'; artist: Artist }
  | { type: 'playlist'; playlist: Playlist };

export interface SearchResults {
  query: string;
  songs: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  top: SearchTop | null;
}

export interface SearchOptions {
  limitPerSection?: number;
  /** Optional already-derived views from the current library snapshot. */
  albums?: Album[];
  artists?: Artist[];
}

interface IndexedField {
  text: string;
  weight: number;
}

interface IndexedTrack {
  item: Track;
  fields: IndexedField[];
}

interface IndexedAlbum {
  item: Album;
  fields: IndexedField[];
}

interface IndexedArtist {
  item: Artist;
  fields: IndexedField[];
}

interface IndexedPlaylist {
  item: Playlist;
  fields: IndexedField[];
}

interface LibrarySearchIndex {
  tracks: IndexedTrack[];
  albums: IndexedAlbum[];
  artists: IndexedArtist[];
}

interface Scored<T> {
  item: T;
  score: number;
  order: number;
}

const libraryIndexCache = new WeakMap<LibraryData, LibrarySearchIndex>();
const playlistIndexCache = new WeakMap<readonly Playlist[], IndexedPlaylist[]>();

function createNormalizer(): (value: string | null | undefined) => string {
  const cache = new Map<string, string>();
  return (value) => {
    if (typeof value !== 'string' || value.length === 0) return '';
    let text = cache.get(value);
    if (text === undefined) {
      text = normalizeText(value);
      if (cache.size < 8000) cache.set(value, text);
    }
    return text;
  };
}

function fields(
  entries: Array<[string | null | undefined, number]>,
  normalize: (value: string | null | undefined) => string
): IndexedField[] {
  const out: IndexedField[] = [];
  for (const [value, weight] of entries) {
    const text = normalize(value);
    if (text) out.push({ text, weight });
  }
  return out;
}

/**
 * Pre-normalising every searchable field makes keystroke searches cheap: the
 * expensive Unicode normalisation and case folding happens once per library
 * snapshot instead of once per track per token on every keystroke.
 */
function libraryIndex(library: LibraryData, providedAlbums?: Album[], providedArtists?: Artist[]): LibrarySearchIndex {
  const cached = libraryIndexCache.get(library);
  if (cached) return cached;
  const albums = providedAlbums ?? getAlbums(library);
  const artists = providedArtists ?? getArtists(library, albums);
  const normalize = createNormalizer();
  const index: LibrarySearchIndex = {
    tracks: Object.values(library.tracks).map((track) => ({
      item: track,
      fields: fields(
        [
          [track.title, 12],
          [track.artist, 7],
          [track.album, 5],
          [track.albumArtist, 4],
          [track.genre, 2]
        ],
        normalize
      )
    })),
    albums: albums.map((album) => ({
      item: album,
      fields: fields(
        [
          [album.title, 12],
          [album.albumArtist, 7],
          [album.genre, 4],
          [album.year ? String(album.year) : '', 1]
        ],
        normalize
      )
    })),
    artists: artists.map((artist) => ({
      item: artist,
      fields: fields(
        [
          [artist.name, 12],
          [artist.genre, 2]
        ],
        normalize
      )
    }))
  };
  libraryIndexCache.set(library, index);
  return index;
}

function playlistIndex(playlists: readonly Playlist[]): IndexedPlaylist[] {
  const cached = playlistIndexCache.get(playlists);
  if (cached) return cached;
  const normalize = createNormalizer();
  const index = playlists.map((playlist) => ({
    item: playlist,
    fields: fields(
      [
        [playlist.name, 12],
        [playlist.description, 3]
      ],
      normalize
    )
  }));
  playlistIndexCache.set(playlists, index);
  return index;
}

/** Build the cached search index ahead of the first keystroke (idempotent). */
export function warmSearchIndex(
  library: LibraryData,
  playlistsData: PlaylistsData,
  albums?: Album[],
  artists?: Artist[]
): void {
  libraryIndex(library, albums, artists);
  playlistIndex(playlistsData.playlists);
}

function tokenize(query: string): string[] {
  return normalizeText(query)
    .split(' ')
    .filter((token) => token.length > 0);
}

/** Fast bounded Damerau-Levenshtein distance; returns maxDist + 1 when exceeded. */
export function editDistanceWithin(a: string, b: string, maxDist: number): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  let prev2 = new Array<number>(lb + 1).fill(0);
  let prev = new Array<number>(lb + 1).fill(0);
  let curr = new Array<number>(lb + 1).fill(0);
  for (let j = 0; j <= lb; j += 1) prev[j] = j;
  for (let i = 1; i <= la; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
        val = Math.min(val, prev2[j - 2] + 1);
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const swap = prev2;
    prev2 = prev;
    prev = curr;
    curr = swap;
  }
  return prev[lb] <= maxDist ? prev[lb] : maxDist + 1;
}

/** Match every token against at least one field; returns null when not all match. */
function scoreFields(fieldList: IndexedField[], tokens: string[], normalizedQuery: string): number | null {
  if (tokens.length === 0) return null;
  let total = 0;
  for (const token of tokens) {
    let best = 0;
    const maxDist = token.length >= 7 ? 2 : token.length >= 4 ? 1 : 0;
    for (const field of fieldList) {
      const text = field.text;
      let tokenScore = 0;
      if (text === token) tokenScore = field.weight * 6;
      else if (text.startsWith(token)) tokenScore = field.weight * 3 + (token.length / text.length) * 2;
      else {
        const idx = text.indexOf(token);
        if (idx >= 0) tokenScore = field.weight * 1.5 + token.length / text.length + Math.max(0, 1 - idx * 0.05);
        else if (maxDist > 0) {
          const words = text.split(' ');
          for (const word of words) {
            if (word.length < 3) continue;
            const dist = editDistanceWithin(token, word, maxDist);
            if (dist <= maxDist) {
              const fuzzyScore = field.weight * (dist === 1 ? 1.05 : 0.75);
              if (fuzzyScore > tokenScore) tokenScore = fuzzyScore;
            }
          }
        }
      }
      if (tokenScore > best) best = tokenScore;
    }
    if (best <= 0) return null;
    total += best;
  }
  // Whole-query bonuses make exact titles/names rise above partial matches.
  // Only the single best-matching field contributes, so an artist name that
  // appears in two tag fields (artist + album artist) doesn't outrank the
  // artist itself.
  let bestWholeQueryBonus = 0;
  for (const field of fieldList) {
    const text = field.text;
    let bonus = 0;
    if (text === normalizedQuery) bonus = field.weight * 6 + 60;
    else if (text.startsWith(normalizedQuery)) bonus = field.weight * 2 + 20;
    else if (text.includes(normalizedQuery)) bonus = field.weight + 8;
    if (bonus > bestWholeQueryBonus) bestWholeQueryBonus = bonus;
  }
  return total + bestWholeQueryBonus;
}

function compareScored<T>(a: Scored<T>, b: Scored<T>, compareItems: (a: T, b: T) => number): number {
  if (a.score !== b.score) return b.score - a.score;
  const itemCmp = compareItems(a.item, b.item);
  if (itemCmp !== 0) return itemCmp;
  return a.order - b.order;
}

/**
 * Keep the best `limit` entries without sorting every hit. Broad one-character
 * queries can match the entire library; a bounded heap avoids the full sort.
 */
function rank<T>(entries: Scored<T>[], limit: number, compareItems: (a: T, b: T) => number): T[] {
  if (limit <= 0 || entries.length === 0) return [];
  const compare = (a: Scored<T>, b: Scored<T>): number => compareScored(a, b, compareItems);
  if (entries.length <= limit) {
    return entries.sort(compare).map((entry) => entry.item);
  }
  const better = (a: Scored<T>, b: Scored<T>): boolean => compare(a, b) < 0;
  const worse = (a: Scored<T>, b: Scored<T>): boolean => compare(a, b) > 0;
  const heap: Scored<T>[] = [];
  const swap = (i: number, j: number): void => {
    const tmp = heap[i];
    heap[i] = heap[j];
    heap[j] = tmp;
  };
  const push = (entry: Scored<T>): void => {
    heap.push(entry);
    let index = heap.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!worse(heap[index], heap[parent])) break;
      swap(index, parent);
      index = parent;
    }
  };
  const replaceWorst = (entry: Scored<T>): void => {
    heap[0] = entry;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      let worstIndex = index;
      if (left < heap.length && worse(heap[left], heap[worstIndex])) worstIndex = left;
      if (right < heap.length && worse(heap[right], heap[worstIndex])) worstIndex = right;
      if (worstIndex === index) break;
      swap(index, worstIndex);
      index = worstIndex;
    }
  };
  for (const entry of entries) {
    if (heap.length < limit) push(entry);
    else if (better(entry, heap[0])) replaceWorst(entry);
  }
  return heap.sort(compare).map((entry) => entry.item);
}

function collectHits<T>(
  indexed: Array<{ item: T; fields: IndexedField[] }>,
  tokens: string[],
  normalizedQuery: string
): { hits: Scored<T>[]; best: Scored<T> | null } {
  const hits: Scored<T>[] = [];
  let best: Scored<T> | null = null;
  for (const entry of indexed) {
    const score = scoreFields(entry.fields, tokens, normalizedQuery);
    if (score === null) continue;
    const scored: Scored<T> = { item: entry.item, score, order: hits.length };
    hits.push(scored);
    if (!best || score > best.score) best = scored;
  }
  return { hits, best };
}

function emptyResults(query: string): SearchResults {
  return { query, songs: [], albums: [], artists: [], playlists: [], top: null };
}

function searchUncached(
  index: LibrarySearchIndex,
  playlists: IndexedPlaylist[],
  query: string,
  limit: number
): SearchResults {
  const tokens = tokenize(query);
  if (tokens.length === 0) return emptyResults(query);
  const normalizedQuery = tokens.join(' ');

  const songResult = collectHits(index.tracks, tokens, normalizedQuery);
  const albumResult = collectHits(index.albums, tokens, normalizedQuery);
  const artistResult = collectHits(index.artists, tokens, normalizedQuery);
  const playlistResult = collectHits(playlists, tokens, normalizedQuery);

  const songs = rank(songResult.hits, limit, (a, b) => compareText(a.title, b.title));
  const albums = rank(albumResult.hits, limit, (a, b) => compareText(a.title, b.title));
  const artists = rank(artistResult.hits, limit, (a, b) => compareText(a.name, b.name));
  const playlistResults = rank(playlistResult.hits, limit, (a, b) => compareText(a.name, b.name));

  // Top result compares the best hit from each category with a small tie-break
  // preference for songs, then albums, artists and playlists.
  const candidates: Array<{ top: SearchTop; score: number; tie: number }> = [];
  if (songResult.best) {
    candidates.push({ top: { type: 'track', track: songResult.best.item }, score: songResult.best.score, tie: 4 });
  }
  if (albumResult.best) {
    candidates.push({ top: { type: 'album', album: albumResult.best.item }, score: albumResult.best.score, tie: 3 });
  }
  if (artistResult.best) {
    candidates.push({ top: { type: 'artist', artist: artistResult.best.item }, score: artistResult.best.score, tie: 2 });
  }
  if (playlistResult.best) {
    candidates.push({ top: { type: 'playlist', playlist: playlistResult.best.item }, score: playlistResult.best.score, tie: 1 });
  }
  candidates.sort((a, b) => b.score - a.score || b.tie - a.tie);

  return {
    query,
    songs,
    albums,
    artists,
    playlists: playlistResults,
    top: candidates[0]?.top ?? null
  };
}

export function searchLibrary(
  library: LibraryData,
  playlistsData: PlaylistsData,
  rawQuery: string,
  options: SearchOptions = {}
): SearchResults {
  const query = rawQuery.trim();
  const tokens = tokenize(query);
  const limit = options.limitPerSection ?? 50;
  if (tokens.length === 0) {
    return emptyResults(query);
  }
  return searchUncached(libraryIndex(library, options.albums, options.artists), playlistIndex(playlistsData.playlists), query, limit);
}

export function searchTotal(results: SearchResults): number {
  return results.songs.length + results.albums.length + results.artists.length + results.playlists.length;
}
