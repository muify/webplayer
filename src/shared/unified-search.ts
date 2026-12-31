import type { ArchiveSearchItem } from './archive';
import type { CatalogAlbum, CatalogArtist, CatalogSearchResult, CatalogTrackHit } from './catalog';
import { foldIdentity } from './cloud-identity';
import { editDistanceWithin } from './search';
import type { SearchResults } from './search';
import type { Album, Artist, Playlist, Track } from './types';

/**
 * Pure unified search merger for the Muify Web App.
 * Combines local library hits, unified server hits (Cloud Archive + external),
 * and Internet Archive releases into one deduplicated, artwork-enriched view.
 */

export type UnifiedTrackItem =
  | { origin: 'local'; key: string; score: number; track: Track; coverUrl: string | null }
  | { origin: 'catalog'; key: string; score: number; hit: CatalogTrackHit; coverUrl: string | null };

export type UnifiedArtistItem =
  | { origin: 'local'; key: string; score: number; artist: Artist; imageUrl: string | null }
  | { origin: 'catalog'; key: string; score: number; artist: CatalogArtist; imageUrl: string | null };

export type UnifiedAlbumItem =
  | { origin: 'local'; key: string; score: number; album: Album; coverUrl: string | null; year: number | null }
  | { origin: 'catalog'; key: string; score: number; album: CatalogAlbum; coverUrl: string | null; year: number | null }
  | { origin: 'archive'; key: string; score: number; item: ArchiveSearchItem; coverUrl: string | null; year: number | null };

export type UnifiedTopResult =
  | { kind: 'track'; item: UnifiedTrackItem }
  | { kind: 'artist'; item: UnifiedArtistItem }
  | { kind: 'album'; item: UnifiedAlbumItem }
  | { kind: 'playlist'; playlist: Playlist };

export interface UnifiedSearchView {
  query: string;
  top: UnifiedTopResult | null;
  songs: UnifiedTrackItem[];
  artists: UnifiedArtistItem[];
  albums: UnifiedAlbumItem[];
  playlists: Playlist[];
}

export interface UnifiedSearchInput {
  query: string;
  local: SearchResults;
  catalog: CatalogSearchResult | null;
  archive: ArchiveSearchItem[];
}

function artistKey(name: string | null | undefined): string {
  return foldIdentity(name ?? '');
}

function trackKey(title: string, artist: string): string {
  return `${foldIdentity(title)}|${foldIdentity(artist)}`;
}

function albumKey(title: string, artist: string): string {
  const t = foldIdentity(title).replace(/\b(deluxe|remastered|edition|expanded|anniversary|live|ep|single)\b/g, '').replace(/\s+/g, ' ').trim();
  return `${foldIdentity(artist)}|${t || foldIdentity(title)}`;
}

export function scoreUnifiedQuery(rawQuery: string, primaryText: string, secondaryText = ''): number {
  const q = foldIdentity(rawQuery);
  if (!q) return 0;
  const p = foldIdentity(primaryText);
  const s = foldIdentity(secondaryText);
  const combined = `${p} ${s}`.trim();
  const tokens = q.split(' ').filter((tok) => tok.length >= 2);

  if (p && p === q) return 120;
  if (p && p.startsWith(q)) return 96 + Math.min(8, Math.round((q.length / p.length) * 8));
  if (p && ` ${p}`.includes(` ${q}`)) return 82;
  if (tokens.length >= 2 && p && tokens.every((tok) => p.includes(tok))) return 74;
  if (tokens.length >= 2 && combined && tokens.every((tok) => combined.includes(tok))) return 68;
  if (p && p.includes(q)) return 62;
  if (s && s === q) return 58;
  if (s && s.startsWith(q)) return 52;
  if (s && ` ${s}`.includes(` ${q}`)) return 44;
  if (s && s.includes(q)) return 36;

  if (q.length >= 4 && p) {
    const qMax = q.length >= 7 ? 2 : 1;
    if (editDistanceWithin(q, p, qMax) <= qMax) return 48;
    const pWords = p.split(' ').filter((w) => w.length >= 3);
    if (tokens.length > 0 && pWords.length > 0) {
      const allClose = tokens.every((tok) => {
        if (combined.includes(tok)) return true;
        const maxD = tok.length >= 7 ? 2 : tok.length >= 4 ? 1 : 0;
        if (maxD === 0) return false;
        return pWords.some((w) => editDistanceWithin(tok, w, maxD) <= maxD);
      });
      if (allClose) return 38;
    }
  }
  return 10;
}

export function buildUnifiedSearchView(input: UnifiedSearchInput): UnifiedSearchView {
  const query = input.query.trim();
  if (!query) return { query: '', top: null, songs: [], artists: [], albums: [], playlists: [] };

  const artistsMap = new Map<string, UnifiedArtistItem>();
  const addArtist = (key: string, candidate: UnifiedArtistItem) => {
    if (!key) return;
    const existing = artistsMap.get(key);
    if (!existing) {
      artistsMap.set(key, candidate);
      return;
    }
    if (!existing.imageUrl && candidate.imageUrl) {
      artistsMap.set(key, { ...existing, imageUrl: candidate.imageUrl });
    }
  };
  for (const artist of input.local.artists) {
    addArtist(artistKey(artist.name), {
      origin: 'local',
      key: `local-ar-${artist.id}`,
      score: scoreUnifiedQuery(query, artist.name, artist.genre ?? ''),
      artist,
      imageUrl: null
    });
  }
  for (const artist of input.catalog?.artists ?? []) {
    addArtist(artistKey(artist.name), {
      origin: 'catalog',
      key: `cat-ar-${artist.providerId}-${artist.providerItemId ?? artist.name}`,
      score: scoreUnifiedQuery(query, artist.name, artist.genres.join(' ')),
      artist,
      imageUrl: artist.imageUrl ?? null
    });
  }

  const albumsMap = new Map<string, UnifiedAlbumItem>();
  const albumCovers = new Map<string, string>();
  const addAlbum = (key: string, candidate: UnifiedAlbumItem, title: string, artistName: string) => {
    if (!key) return;
    if (candidate.coverUrl) {
      const taKey = trackKey(title, artistName);
      if (!albumCovers.has(taKey)) albumCovers.set(taKey, candidate.coverUrl);
    }
    const existing = albumsMap.get(key);
    if (!existing) {
      albumsMap.set(key, candidate);
      return;
    }
    const coverUrl = existing.coverUrl ?? candidate.coverUrl;
    const year = existing.year ?? candidate.year;
    if (coverUrl !== existing.coverUrl || year !== existing.year) {
      albumsMap.set(key, { ...existing, coverUrl, year });
    }
  };
  for (const album of input.local.albums) {
    addAlbum(
      albumKey(album.title, album.artist),
      {
        origin: 'local',
        key: `local-al-${album.id}`,
        score: scoreUnifiedQuery(query, album.title, album.artist),
        album,
        coverUrl: null,
        year: album.year ?? null
      },
      album.title,
      album.artist
    );
  }
  for (const album of input.catalog?.albums ?? []) {
    addAlbum(
      albumKey(album.title, album.artistName),
      {
        origin: 'catalog',
        key: `cat-al-${album.providerId}-${album.providerItemId ?? album.title}`,
        score: scoreUnifiedQuery(query, album.title, album.artistName),
        album,
        coverUrl: album.coverUrl ?? null,
        year: album.year ?? null
      },
      album.title,
      album.artistName
    );
  }
  for (const item of input.archive) {
    const creator = item.creator || 'Unknown Artist';
    addAlbum(
      albumKey(item.title, creator),
      {
        origin: 'archive',
        key: `ia-al-${item.identifier}`,
        score: scoreUnifiedQuery(query, item.title, creator),
        item,
        coverUrl: item.coverUrl,
        year: item.year
      },
      item.title,
      creator
    );
  }

  const songsMap = new Map<string, UnifiedTrackItem>();
  const addSong = (key: string, candidate: UnifiedTrackItem) => {
    if (!key) return;
    const existing = songsMap.get(key);
    if (!existing) {
      songsMap.set(key, candidate);
      return;
    }
    if (!existing.coverUrl && candidate.coverUrl) {
      songsMap.set(key, { ...existing, coverUrl: candidate.coverUrl });
    }
  };
  for (const track of input.local.songs) {
    const primaryArtist = track.artist || track.albumArtist || '';
    const coverUrl = track.coverUrl ?? albumCovers.get(trackKey(track.album, primaryArtist)) ?? null;
    addSong(trackKey(track.title, primaryArtist), {
      origin: 'local',
      key: `local-tr-${track.id}`,
      score: scoreUnifiedQuery(query, track.title, `${track.artist} ${track.album}`),
      track,
      coverUrl
    });
  }
  for (const hit of input.catalog?.tracks ?? []) {
    const primaryArtist = hit.track.artists[0] ?? hit.albumArtist ?? '';
    const coverUrl = hit.albumCoverUrl ?? (hit.albumTitle ? albumCovers.get(trackKey(hit.albumTitle, primaryArtist)) ?? null : null);
    addSong(trackKey(hit.track.title, primaryArtist), {
      origin: 'catalog',
      key: `cat-tr-${hit.providerId}-${hit.track.providerId ?? hit.track.title}`,
      score: scoreUnifiedQuery(query, hit.track.title, `${primaryArtist} ${hit.albumTitle}`),
      hit,
      coverUrl
    });
  }

  const v2 = Boolean(input.catalog?.schemaVersion && input.catalog.schemaVersion >= 2);
  const orderedArtists: UnifiedArtistItem[] = [];
  const orderedAlbums: UnifiedAlbumItem[] = [];
  const orderedSongs: UnifiedTrackItem[] = [];

  if (v2) {
    const localArtistByKey = new Map<string, UnifiedArtistItem>();
    for (const artist of input.local.artists) {
      localArtistByKey.set(artistKey(artist.name), {
        origin: 'local',
        key: `local-ar-${artist.id}`,
        score: scoreUnifiedQuery(query, artist.name, artist.genre ?? ''),
        artist,
        imageUrl: null
      });
    }
    const usedArtistKeys = new Set<string>();
    for (const artist of input.catalog?.artists ?? []) {
      const k = artistKey(artist.name);
      if (k && usedArtistKeys.has(k)) continue;
      if (k) usedArtistKeys.add(k);
      const local = k ? localArtistByKey.get(k) : undefined;
      if (local) {
        orderedArtists.push({ ...local, imageUrl: local.imageUrl ?? artist.imageUrl ?? null });
        artistsMap.set(k, orderedArtists[orderedArtists.length - 1]);
      } else {
        const item: UnifiedArtistItem = {
          origin: 'catalog',
          key: `cat-ar-${artist.providerId}-${artist.providerItemId ?? artist.name}`,
          score: scoreUnifiedQuery(query, artist.name, artist.genres.join(' ')),
          artist,
          imageUrl: artist.imageUrl ?? null
        };
        orderedArtists.push(item);
        if (k) artistsMap.set(k, item);
      }
    }
    for (const [k, local] of localArtistByKey.entries()) {
      if (!usedArtistKeys.has(k)) orderedArtists.push(local);
    }

    const localAlbumByKey = new Map<string, UnifiedAlbumItem>();
    for (const album of input.local.albums) {
      localAlbumByKey.set(albumKey(album.title, album.artist), {
        origin: 'local',
        key: `local-al-${album.id}`,
        score: scoreUnifiedQuery(query, album.title, album.artist),
        album,
        coverUrl: null,
        year: album.year ?? null
      });
    }
    const usedAlbumKeys = new Set<string>();
    for (const album of input.catalog?.albums ?? []) {
      const k = albumKey(album.title, album.artistName);
      if (k && usedAlbumKeys.has(k)) continue;
      if (k) usedAlbumKeys.add(k);
      const local = k ? localAlbumByKey.get(k) : undefined;
      if (local) {
        const merged: UnifiedAlbumItem = { ...local, coverUrl: local.coverUrl ?? album.coverUrl ?? null, year: local.year ?? album.year ?? null };
        orderedAlbums.push(merged);
        albumsMap.set(k, merged);
      } else {
        const item: UnifiedAlbumItem = {
          origin: 'catalog',
          key: `cat-al-${album.providerId}-${album.providerItemId ?? album.title}`,
          score: scoreUnifiedQuery(query, album.title, album.artistName),
          album,
          coverUrl: album.coverUrl ?? null,
          year: album.year ?? null
        };
        orderedAlbums.push(item);
        if (k) albumsMap.set(k, item);
      }
    }
    for (const item of input.archive) {
      const creator = item.creator || 'Unknown Artist';
      const k = albumKey(item.title, creator);
      if (k && usedAlbumKeys.has(k)) continue;
      if (k) usedAlbumKeys.add(k);
      orderedAlbums.push({
        origin: 'archive',
        key: `ia-al-${item.identifier}`,
        score: scoreUnifiedQuery(query, item.title, creator),
        item,
        coverUrl: item.coverUrl,
        year: item.year
      });
    }
    for (const [k, local] of localAlbumByKey.entries()) {
      if (!usedAlbumKeys.has(k)) orderedAlbums.push(local);
    }

    const localSongByKey = new Map<string, UnifiedTrackItem>();
    for (const track of input.local.songs) {
      const primaryArtist = track.artist || track.albumArtist || '';
      const coverUrl = track.coverUrl ?? albumCovers.get(trackKey(track.album, primaryArtist)) ?? null;
      localSongByKey.set(trackKey(track.title, primaryArtist), {
        origin: 'local',
        key: `local-tr-${track.id}`,
        score: scoreUnifiedQuery(query, track.title, `${track.artist} ${track.album}`),
        track,
        coverUrl
      });
    }
    const usedSongKeys = new Set<string>();
    for (const hit of input.catalog?.tracks ?? []) {
      const primaryArtist = hit.track.artists[0] ?? hit.albumArtist ?? '';
      const k = trackKey(hit.track.title, primaryArtist);
      if (k && usedSongKeys.has(k)) continue;
      if (k) usedSongKeys.add(k);
      const local = k ? localSongByKey.get(k) : undefined;
      if (local) {
        const merged: UnifiedTrackItem = { ...local, coverUrl: local.coverUrl ?? hit.albumCoverUrl ?? null };
        orderedSongs.push(merged);
        songsMap.set(k, merged);
      } else {
        const coverUrl = hit.albumCoverUrl ?? (hit.albumTitle ? albumCovers.get(trackKey(hit.albumTitle, primaryArtist)) ?? null : null);
        const item: UnifiedTrackItem = {
          origin: 'catalog',
          key: `cat-tr-${hit.providerId}-${hit.track.providerId ?? hit.track.title}`,
          score: scoreUnifiedQuery(query, hit.track.title, `${primaryArtist} ${hit.albumTitle}`),
          hit,
          coverUrl
        };
        orderedSongs.push(item);
        if (k) songsMap.set(k, item);
      }
    }
    for (const [k, local] of localSongByKey.entries()) {
      if (!usedSongKeys.has(k)) orderedSongs.push(local);
    }
  }

  const songs = v2
    ? orderedSongs
    : Array.from(songsMap.values()).sort(
        (a, b) =>
          b.score - a.score ||
          (b.origin === 'local' ? 1 : 0) - (a.origin === 'local' ? 1 : 0) ||
          (b.coverUrl ? 1 : 0) - (a.coverUrl ? 1 : 0)
      );
  const artists = v2
    ? orderedArtists
    : Array.from(artistsMap.values()).sort(
        (a, b) =>
          b.score - a.score ||
          (b.origin === 'local' ? 1 : 0) - (a.origin === 'local' ? 1 : 0) ||
          (b.imageUrl ? 1 : 0) - (a.imageUrl ? 1 : 0)
      );
  const albums = v2
    ? orderedAlbums
    : Array.from(albumsMap.values()).sort(
        (a, b) =>
          b.score - a.score ||
          (b.origin === 'local' ? 1 : 0) - (a.origin === 'local' ? 1 : 0) ||
          (b.origin === 'catalog' ? 1 : 0) - (a.origin === 'catalog' ? 1 : 0) ||
          (b.coverUrl ? 1 : 0) - (a.coverUrl ? 1 : 0)
      );
  const playlists = input.local.playlists;

  if (v2 && input.catalog?.topResult) {
    const { kind, id } = input.catalog.topResult;
    let providerTop: UnifiedTopResult | null = null;
    if (kind === 'artist') {
      const cat = input.catalog.artists.find((a) => a.providerItemId === id);
      const item = cat ? artistsMap.get(artistKey(cat.name)) : artists.find((a) => a.origin === 'catalog' && a.artist.providerItemId === id);
      if (item) providerTop = { kind: 'artist', item };
    } else if (kind === 'album') {
      const cat = input.catalog.albums.find((a) => a.providerItemId === id);
      const item = cat ? albumsMap.get(albumKey(cat.title, cat.artistName)) : albums.find((a) => a.origin === 'catalog' && a.album.providerItemId === id);
      if (item) providerTop = { kind: 'album', item };
    } else if (kind === 'track') {
      const cat = input.catalog.tracks.find((t) => t.track.providerId === id);
      const item = cat ? songsMap.get(trackKey(cat.track.title, cat.track.artists[0] ?? cat.albumArtist ?? '')) : songs.find((t) => t.origin === 'catalog' && t.hit.track.providerId === id);
      if (item) providerTop = { kind: 'track', item };
    }
    if (providerTop) {
      return { query, top: providerTop, songs, artists, albums, playlists };
    }
  }

  const topCandidates: Array<{ top: UnifiedTopResult; rank: number; tie: number }> = [];
  if (songs[0]) {
    topCandidates.push({ top: { kind: 'track', item: songs[0] }, rank: songs[0].score + (songs[0].origin === 'local' ? 6 : 0), tie: 4 });
  }
  if (artists[0]) {
    topCandidates.push({ top: { kind: 'artist', item: artists[0] }, rank: artists[0].score + (artists[0].origin === 'local' ? 6 : 0), tie: 3 });
  }
  if (albums[0]) {
    topCandidates.push({ top: { kind: 'album', item: albums[0] }, rank: albums[0].score + (albums[0].origin === 'local' ? 6 : 0), tie: 2 });
  }
  if (playlists[0]) {
    topCandidates.push({
      top: { kind: 'playlist', playlist: playlists[0] },
      rank: scoreUnifiedQuery(query, playlists[0].name, playlists[0].description) + 4,
      tie: 1
    });
  }
  topCandidates.sort((a, b) => b.rank - a.rank || b.tie - a.tie);

  return { query, top: topCandidates[0]?.top ?? null, songs, artists, albums, playlists };
}
