import { coverIdForUrl, sha1Hex } from './covers';
import {
  matchCloudIdentity,
  normalizeIsrc,
  parseTitleVersions,
  recordingKeys
} from './cloud-identity';
import { normalizeText } from './library';
import { MAX_PLAYLIST_TRACKS } from './playlists';
import type { CloudTrackLink, LibraryData, Playlist, PlaylistsData, Track } from './types';

/** Pure merge of Muify Cloud archive manifest documents into the local library. */

export interface CloudArtistDoc {
  _id?: string;
  id?: string;
  name?: string;
  imageUrl?: string | null;
  genres?: string[];
}

export interface CloudAlbumDoc {
  _id?: string;
  id?: string;
  artistId?: string | null;
  title?: string;
  year?: number | null;
  coverUrl?: string | null;
  genres?: string[];
}

export interface CloudAudioDoc {
  status?: string;
  provider?: string | null;
  sha256?: string | null;
  sizeBytes?: number;
  downloadedAt?: number | null;
  contentType?: string | null;
  bitrateKbps?: number | null;
  available?: boolean;
  streamUrl?: string | null;
}

export interface CloudTrackDoc {
  _id?: string;
  id?: string;
  artistId?: string | null;
  albumId?: string | null;
  albumTitle?: string | null;
  title?: string;
  artists?: string[];
  durationMs?: number;
  trackNumber?: number;
  discNumber?: number;
  isrc?: string | null;
  explicit?: boolean;
  audio?: CloudAudioDoc | null;
  license?: string | null;
  sourceUrl?: string | null;
  attribution?: string | null;
  genre?: string | null;
  coverUrl?: string | null;
  year?: number | null;
  updatedAt?: number;
}

export interface CloudMergeInput {
  artists: CloudArtistDoc[];
  albums: CloudAlbumDoc[];
  tracks: CloudTrackDoc[];
  now?: number;
  /** When false, metadata-only archive placeholders without audio are skipped and pruned. */
  includeUnavailableTracks?: boolean;
}

export interface CloudMergeSummary {
  tracksAdded: number;
  tracksUpdated: number;
  tracksMatched: number;
  cloudTracks: number;
  cloudArtists: number;
  cloudAlbums: number;
  cloudAudioAvailable: number;
  playlistTracks: number;
  tracksRemoved: number;
}

export interface CloudMergeResult {
  library: LibraryData;
  playlists: PlaylistsData;
  summary: CloudMergeSummary;
}

export const CLOUD_ARCHIVE_PLAYLIST_ID = 'pl_cloud_archive';
export const CLOUD_ARCHIVE_PLAYLIST_NAME = 'Cloud Archive';
export const CLOUD_ARCHIVE_PLAYLIST_DESCRIPTION = 'Tracks linked from your Muify Cloud archive';

export function cloudTrackLocalId(cloudTrackId: string): string {
  return `t_${sha1Hex(`cloud:${cloudTrackId}`).slice(0, 16)}`;
}

function docId(doc: { _id?: string; id?: string }): string {
  return typeof doc._id === 'string' && doc._id.trim() ? doc._id.trim() : typeof doc.id === 'string' ? doc.id.trim() : '';
}

function cleanText(value: unknown, max = 500): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : null;
}

function nonNegativeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
}

function cleanUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return trimmed;
  } catch {
    return null;
  }
}

function cleanSha256(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > 128) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

function artistKey(value: string): string {
  return normalizeText(value);
}

function trackNameKey(title: string, artist: string, album: string): string {
  return `${artistKey(title)}|${artistKey(artist)}|${artistKey(album)}`;
}

interface PreparedCloudTrack {
  cloudId: string;
  title: string;
  primaryArtist: string;
  artists: string[];
  albumTitle: string;
  albumArtist: string;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  genre: string | null;
  durationMs: number;
  isrc: string | null;
  isrcNormalized: string | null;
  recordingKeys: string[];
  titleBaseKey: string;
  variantTags: string[];
  explicit: boolean | undefined;
  coverUrl: string | null;
  coverId: string | null;
  sourceUrl: string | null;
  attribution: string | null;
  updatedAt: number;
  audio: CloudAudioDoc;
  audioAvailable: boolean;
  streamPath: string | null;
  sizeBytes: number;
  bitrate: number | null;
  provider: string | null;
  license: string | null;
  link: CloudTrackLink;
}

export function cloudDocAudioAvailable(doc: CloudTrackDoc): boolean {
  const audio = doc.audio && typeof doc.audio === 'object' ? doc.audio : {};
  return typeof audio.available === 'boolean' ? audio.available : audio.status === 'available';
}

function prepareTrack(
  doc: CloudTrackDoc,
  artistsById: Map<string, CloudArtistDoc>,
  albumsById: Map<string, CloudAlbumDoc>,
  now: number
): PreparedCloudTrack | null {
  const cloudId = docId(doc);
  if (!cloudId || cloudId.length > 128) return null;
  const artistDoc = doc.artistId ? artistsById.get(doc.artistId) : undefined;
  const albumDoc = doc.albumId ? albumsById.get(doc.albumId) : undefined;
  const artistNames = (Array.isArray(doc.artists) ? doc.artists : []).map((name) => cleanText(name, 200)).filter(Boolean);
  const artistDocName = cleanText(artistDoc?.name, 200);
  const primaryArtist = artistNames[0] ?? (artistDocName || 'Unknown Artist');
  const allArtists = [...new Set([...artistNames, ...(artistDocName ? [artistDocName] : [])])];
  if (allArtists.length === 0) allArtists.push(primaryArtist);
  const albumArtistDoc = albumDoc?.artistId ? artistsById.get(albumDoc.artistId) : undefined;
  const albumArtist = cleanText(albumArtistDoc?.name, 200) || artistDocName || primaryArtist;

  const albumTitle = cleanText(doc.albumTitle, 300) || cleanText(albumDoc?.title, 300) || 'Unknown Album';
  const title = cleanText(doc.title, 300) || 'Unknown Title';
  const year = positiveInt(albumDoc?.year) ?? positiveInt(doc.year);
  const genre = cleanText((albumDoc?.genres ?? [])[0], 120) || cleanText(doc.genre, 120) || null;
  const rawCover = cleanUrl(albumDoc?.coverUrl) ?? cleanUrl(doc.coverUrl);
  const coverId = rawCover ? coverIdForUrl(rawCover) : null;
  const coverUrl = coverId ? rawCover : null;

  const audio = doc.audio && typeof doc.audio === 'object' ? doc.audio : {};
  const audioAvailable = cloudDocAudioAvailable(doc);
  const rawStream = typeof audio.streamUrl === 'string' ? audio.streamUrl.trim() : '';
  const streamPath = audioAvailable
    ? rawStream.startsWith('/v1/')
      ? rawStream.slice(0, 2048)
      : `/v1/tracks/${encodeURIComponent(cloudId)}/audio`
    : null;
  const audioStatus = cleanText(audio.status, 40) || (audioAvailable ? 'available' : 'none');
  const bitrateKbps = positiveInt(audio.bitrateKbps);
  const updatedAt =
    typeof doc.updatedAt === 'number' && Number.isFinite(doc.updatedAt) && doc.updatedAt > 0 ? Math.trunc(doc.updatedAt) : now;
  const isrc = cleanText(doc.isrc, 40) || null;
  const isrcNormalized = normalizeIsrc(isrc);
  const titleVersions = parseTitleVersions(title);
  const identityKeys = recordingKeys(allArtists, title);
  const sizeBytes = nonNegativeInt(audio.sizeBytes) ?? 0;

  const link: CloudTrackLink = {
    trackId: cloudId,
    artistId: typeof doc.artistId === 'string' && doc.artistId.trim() ? doc.artistId.trim().slice(0, 128) : null,
    albumId: typeof doc.albumId === 'string' && doc.albumId.trim() ? doc.albumId.trim().slice(0, 128) : null,
    streamPath,
    audioAvailable,
    audioStatus,
    sha256: cleanSha256(audio.sha256),
    sizeBytes,
    downloadedAt: positiveInt(audio.downloadedAt),
    contentType: cleanText(audio.contentType, 120) || null,
    provider: cleanText(audio.provider, 60) || null,
    license: cleanText(doc.license, 200) || null,
    sourceUrl: cleanUrl(doc.sourceUrl),
    updatedAt
  };

  return {
    cloudId,
    title,
    primaryArtist,
    artists: allArtists,
    albumTitle,
    albumArtist,
    trackNumber: positiveInt(doc.trackNumber),
    discNumber: positiveInt(doc.discNumber),
    year,
    genre,
    durationMs: nonNegativeInt(doc.durationMs) ?? 0,
    isrc,
    isrcNormalized,
    recordingKeys: identityKeys,
    titleBaseKey: titleVersions.base,
    variantTags: titleVersions.tags,
    explicit: typeof doc.explicit === 'boolean' ? doc.explicit : undefined,
    coverUrl,
    coverId,
    sourceUrl: cleanUrl(doc.sourceUrl),
    attribution: cleanText(doc.attribution, 600) || null,
    updatedAt,
    audio,
    audioAvailable,
    streamPath,
    sizeBytes,
    bitrate: bitrateKbps ? bitrateKbps * 1000 : null,
    provider: link.provider,
    license: link.license,
    link
  };
}

function cloudProvidedAlbum(prepared: PreparedCloudTrack): boolean {
  return prepared.albumTitle !== 'Unknown Album';
}

function cloudProvidedArtist(prepared: PreparedCloudTrack): boolean {
  return prepared.primaryArtist !== 'Unknown Artist';
}

function mergeIntoExisting(base: Track, prepared: PreparedCloudTrack): Track {
  const next: Track = {
    ...base,
    title: prepared.title !== 'Unknown Title' ? prepared.title : base.title,
    artist: cloudProvidedArtist(prepared) ? prepared.primaryArtist : base.artist,
    album: cloudProvidedAlbum(prepared) ? prepared.albumTitle : base.album,
    albumArtist: cloudProvidedAlbum(prepared) ? prepared.albumArtist : base.albumArtist,
    trackNumber: prepared.trackNumber ?? base.trackNumber,
    discNumber: prepared.discNumber ?? base.discNumber,
    year: prepared.year ?? base.year,
    genre: prepared.genre ?? base.genre,
    durationMs: prepared.durationMs > 0 ? prepared.durationMs : base.durationMs,
    isrc: prepared.isrc ?? base.isrc ?? null,
    explicit: prepared.explicit ?? base.explicit,
    sourceUrl: prepared.sourceUrl ?? base.sourceUrl ?? null,
    attribution: prepared.attribution ?? base.attribution ?? null,
    cloud: prepared.link
  };
  if (prepared.coverUrl && prepared.coverId) {
    next.coverUrl = prepared.coverUrl;
    next.coverId = prepared.coverId;
  }
  if (prepared.sizeBytes > 0 && !base.path) next.size = prepared.sizeBytes;
  if (prepared.bitrate && !base.path) next.bitrate = prepared.bitrate;
  if (base.path === '') {
    if (base.source === undefined || base.source === 'local') next.source = 'cloud';
    if (!base.path) next.format = base.format && base.format !== 'Audio' ? base.format : 'Cloud';
  }
  next.updatedAt = prepared.updatedAt;
  return next;
}

function buildNewCloudTrack(prepared: PreparedCloudTrack, now: number): Track {
  const id = cloudTrackLocalId(prepared.cloudId);
  const track: Track = {
    id,
    path: '',
    title: prepared.title,
    artist: prepared.primaryArtist,
    album: prepared.albumTitle,
    albumArtist: prepared.albumArtist,
    trackNumber: prepared.trackNumber,
    discNumber: prepared.discNumber,
    year: prepared.year,
    genre: prepared.genre,
    durationMs: prepared.durationMs,
    coverId: prepared.coverId,
    format: 'Cloud',
    bitrate: prepared.bitrate,
    sampleRate: null,
    lyrics: null,
    size: prepared.sizeBytes,
    mtimeMs: 0,
    addedAt: now,
    updatedAt: prepared.updatedAt,
    source: 'cloud',
    cloud: prepared.link,
    coverUrl: prepared.coverUrl,
    isrc: prepared.isrc,
    explicit: prepared.explicit,
    sourceUrl: prepared.sourceUrl,
    attribution: prepared.attribution
  };
  return track;
}

const COMPARE_FIELDS: Array<keyof Track> = [
  'title',
  'artist',
  'album',
  'albumArtist',
  'trackNumber',
  'discNumber',
  'year',
  'genre',
  'durationMs',
  'coverId',
  'coverUrl',
  'bitrate',
  'size',
  'format',
  'source',
  'isrc',
  'explicit',
  'sourceUrl',
  'attribution',
  'updatedAt'
];

function sameCloudValues(a: Track, b: Track): boolean {
  if (JSON.stringify(a.cloud ?? null) !== JSON.stringify(b.cloud ?? null)) return false;
  for (const field of COMPARE_FIELDS) {
    if (JSON.stringify(a[field] ?? null) !== JSON.stringify(b[field] ?? null)) return false;
  }
  return true;
}

function updateCloudPlaylist(
  playlists: PlaylistsData,
  orderedCloudTrackIds: string[],
  now: number
): PlaylistsData {
  if (orderedCloudTrackIds.length === 0) {
    if (!playlists.playlists.some((playlist) => playlist.id === CLOUD_ARCHIVE_PLAYLIST_ID)) return playlists;
    return {
      ...playlists,
      playlists: playlists.playlists.filter((playlist) => playlist.id !== CLOUD_ARCHIVE_PLAYLIST_ID)
    };
  }
  const existing = playlists.playlists.find((playlist) => playlist.id === CLOUD_ARCHIVE_PLAYLIST_ID);
  if (
    existing &&
    existing.name === CLOUD_ARCHIVE_PLAYLIST_NAME &&
    existing.description === CLOUD_ARCHIVE_PLAYLIST_DESCRIPTION &&
    existing.trackIds.length === orderedCloudTrackIds.length &&
    existing.trackIds.every((id, index) => id === orderedCloudTrackIds[index])
  ) {
    return playlists;
  }
  const playlist: Playlist = existing
    ? {
        ...existing,
        name: CLOUD_ARCHIVE_PLAYLIST_NAME,
        description: CLOUD_ARCHIVE_PLAYLIST_DESCRIPTION,
        trackIds: orderedCloudTrackIds,
        updatedAt: now
      }
    : {
        id: CLOUD_ARCHIVE_PLAYLIST_ID,
        name: CLOUD_ARCHIVE_PLAYLIST_NAME,
        description: CLOUD_ARCHIVE_PLAYLIST_DESCRIPTION,
        trackIds: orderedCloudTrackIds,
        createdAt: now,
        updatedAt: now
      };
  return {
    ...playlists,
    playlists: existing
      ? playlists.playlists.map((entry) => (entry.id === CLOUD_ARCHIVE_PLAYLIST_ID ? playlist : entry))
      : [...playlists.playlists, playlist]
  };
}

export function mergeCloudArchive(
  library: LibraryData,
  playlists: PlaylistsData,
  input: CloudMergeInput
): CloudMergeResult {
  const now = input.now ?? Date.now();
  const includeUnavailableTracks = input.includeUnavailableTracks !== false;
  const incomingTracks = Array.isArray(input.tracks) ? input.tracks : [];
  const cloudTracks = includeUnavailableTracks
    ? incomingTracks
    : incomingTracks.filter((doc) => cloudDocAudioAvailable(doc));
  const nextTracks: Record<string, Track> = { ...library.tracks };
  let libraryChanged = false;
  let tracksRemoved = 0;

  if (!includeUnavailableTracks) {
    for (const [trackId, track] of Object.entries(nextTracks)) {
      if (track.source === 'cloud' && track.path === '' && track.cloud?.trackId && !track.cloud.audioAvailable) {
        delete nextTracks[trackId];
        tracksRemoved += 1;
        libraryChanged = true;
      }
    }
  }

  if (cloudTracks.length === 0 && !libraryChanged) {
    return {
      library,
      playlists,
      summary: {
        tracksAdded: 0,
        tracksUpdated: 0,
        tracksMatched: 0,
        cloudTracks: 0,
        cloudArtists: (input.artists ?? []).length,
        cloudAlbums: (input.albums ?? []).length,
        cloudAudioAvailable: 0,
        playlistTracks: 0,
        tracksRemoved: 0
      }
    };
  }

  const artistsById = new Map<string, CloudArtistDoc>();
  for (const artist of input.artists ?? []) {
    const id = docId(artist);
    if (id) artistsById.set(id, artist);
  }
  const albumsById = new Map<string, CloudAlbumDoc>();
  for (const album of input.albums ?? []) {
    const id = docId(album);
    if (id) albumsById.set(id, album);
  }

  const byCloudId = new Map<string, string>();
  const byIsrc = new Map<string, string>();
  const byName = new Map<string, string>();
  const byRecording = new Map<string, string[]>();
  const byTitleBase = new Map<string, string[]>();
  const claimedLocalIds = new Set<string>();
  const matchedCloudByLocal = new Map<string, PreparedCloudTrack>();

  const titleBaseMapKey = (base: string, tags: string[]): string => `${base}|${tags.join('+')}`;

  const registerLocal = (track: Track): void => {
    if (track.cloud?.trackId) byCloudId.set(track.cloud.trackId, track.id);
    const isrc = normalizeIsrc(track.isrc);
    if (isrc) byIsrc.set(isrc, track.id);
    byName.set(trackNameKey(track.title, track.artist, track.album), track.id);
    const versions = parseTitleVersions(track.title);
    const baseKey = titleBaseMapKey(versions.base, versions.tags);
    if (versions.base) {
      const list = byTitleBase.get(baseKey) ?? [];
      if (!list.includes(track.id)) list.push(track.id);
      byTitleBase.set(baseKey, list);
    }
    for (const key of recordingKeys([track.artist], track.title)) {
      const list = byRecording.get(key) ?? [];
      if (!list.includes(track.id)) list.push(track.id);
      byRecording.set(key, list);
    }
  };
  for (const track of Object.values(nextTracks)) registerLocal(track);

  const localInput = (track: Track) => ({
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationMs: track.durationMs,
    isrc: track.isrc,
    mbid: track.mbid
  });
  const cloudInput = (prepared: PreparedCloudTrack) => ({
    title: prepared.title,
    artists: prepared.artists,
    album: prepared.albumTitle,
    durationMs: prepared.durationMs,
    isrc: prepared.isrcNormalized
  });
  const findIdentityMatch = (prepared: PreparedCloudTrack, includeClaimed: boolean): string | null => {
    const candidateIds = new Set<string>();
    for (const key of prepared.recordingKeys) {
      for (const id of byRecording.get(key) ?? []) candidateIds.add(id);
    }
    const baseKey = titleBaseMapKey(prepared.titleBaseKey, prepared.variantTags);
    for (const id of byTitleBase.get(baseKey) ?? []) candidateIds.add(id);
    let best: { id: string; score: number } | null = null;
    for (const id of candidateIds) {
      const track = nextTracks[id];
      if (!track) continue;
      if (!includeClaimed && claimedLocalIds.has(id)) continue;
      const match = matchCloudIdentity(localInput(track), cloudInput(prepared));
      if (!match) continue;
      const albumMatch = normalizeText(track.album) === normalizeText(prepared.albumTitle) ? 5 : 0;
      const durationDiff = Math.abs((track.durationMs ?? 0) - (prepared.durationMs ?? 0));
      const durationBonus = durationDiff <= 500 ? 6 : durationDiff <= 1500 ? 4 : durationDiff > 0 ? 2 : 0;
      const score = match.score + albumMatch + durationBonus;
      if (!best || score > best.score) best = { id, score };
    }
    return best?.id ?? null;
  };

  let tracksAdded = 0;
  let tracksUpdated = 0;
  let tracksMatched = 0;
  let cloudAudioAvailable = 0;
  const playlistOrder = (playlists.playlists.find((playlist) => playlist.id === CLOUD_ARCHIVE_PLAYLIST_ID)?.trackIds ?? []).slice();
  const seenInOrder = new Set<string>();
  const manifestLocalIds: string[] = [];

  for (const doc of cloudTracks) {
    const prepared = prepareTrack(doc, artistsById, albumsById, now);
    if (!prepared) continue;
    if (prepared.audioAvailable) cloudAudioAvailable += 1;

    let targetId: string | null =
      byCloudId.get(prepared.cloudId) ??
      (prepared.isrcNormalized ? byIsrc.get(prepared.isrcNormalized) : undefined) ??
      null;
    if (!targetId) {
      const nameCandidate = byName.get(
        trackNameKey(prepared.title, prepared.primaryArtist, prepared.albumTitle)
      );
      if (nameCandidate && nextTracks[nameCandidate]) {
        // Exact name matches still respect ISRC / distinct-version conflicts.
        if (matchCloudIdentity(localInput(nextTracks[nameCandidate]), cloudInput(prepared))) {
          targetId = nameCandidate;
        }
      }
    }
    if (!targetId) {
      targetId = findIdentityMatch(prepared, false);
      if (!targetId) {
        // Two cloud docs for the same recording (variant editions): keep one
        // local entry and prefer whichever carries playable audio.
        const claimedTarget = findIdentityMatch(prepared, true);
        const previous = claimedTarget ? matchedCloudByLocal.get(claimedTarget) : undefined;
        if (claimedTarget && previous && previous.cloudId !== prepared.cloudId) {
          if (prepared.audioAvailable && !previous.audioAvailable) {
            targetId = claimedTarget;
          } else {
            byCloudId.set(prepared.cloudId, claimedTarget);
            manifestLocalIds.push(claimedTarget);
            continue;
          }
        }
      }
    }

    if (targetId && nextTracks[targetId]) {
      const previous = matchedCloudByLocal.get(targetId);
      if (previous && previous.cloudId !== prepared.cloudId && !(prepared.audioAvailable && !previous.audioAvailable)) {
        byCloudId.set(prepared.cloudId, targetId);
        manifestLocalIds.push(targetId);
        continue;
      }
      const existing = nextTracks[targetId];
      const merged = mergeIntoExisting(existing, prepared);
      if (!sameCloudValues(existing, merged)) {
        nextTracks[targetId] = merged;
        tracksUpdated += 1;
        libraryChanged = true;
      }
      tracksMatched += 1;
      claimedLocalIds.add(targetId);
      matchedCloudByLocal.set(targetId, prepared);
      byCloudId.set(prepared.cloudId, targetId);
      registerLocal(nextTracks[targetId]);
      manifestLocalIds.push(targetId);
    } else {
      let newId = cloudTrackLocalId(prepared.cloudId);
      if (nextTracks[newId]) newId = `t_${sha1Hex(`cloud:${prepared.cloudId}:${now}`).slice(0, 16)}`;
      const created = buildNewCloudTrack({ ...prepared, cloudId: prepared.cloudId }, now);
      const track: Track = { ...created, id: newId };
      nextTracks[newId] = track;
      claimedLocalIds.add(newId);
      matchedCloudByLocal.set(newId, prepared);
      registerLocal(track);
      manifestLocalIds.push(newId);
      tracksAdded += 1;
      libraryChanged = true;
    }
  }

  // Preserve the existing Cloud Archive order, then append newly seen cloud tracks in manifest order.
  const linkedIds = new Set(
    Object.values(nextTracks)
      .filter((track) => Boolean(track.cloud?.trackId))
      .map((track) => track.id)
  );
  const orderedIds: string[] = [];
  for (const id of playlistOrder) {
    if (linkedIds.has(id) && !seenInOrder.has(id)) {
      seenInOrder.add(id);
      orderedIds.push(id);
    }
  }
  for (const id of manifestLocalIds) {
    if (linkedIds.has(id) && !seenInOrder.has(id)) {
      seenInOrder.add(id);
      orderedIds.push(id);
    }
  }
  for (const track of Object.values(nextTracks)) {
    if (track.cloud?.trackId && !seenInOrder.has(track.id)) {
      seenInOrder.add(track.id);
      orderedIds.push(track.id);
    }
  }

  const playlistIds = orderedIds.slice(0, MAX_PLAYLIST_TRACKS);
  const nextLibrary: LibraryData = libraryChanged ? { ...library, tracks: nextTracks } : library;
  const nextPlaylists = updateCloudPlaylist(playlists, playlistIds, now);
  return {
    library: nextLibrary,
    playlists: nextPlaylists,
    summary: {
      tracksAdded,
      tracksUpdated,
      tracksMatched,
      cloudTracks: cloudTracks.length,
      cloudArtists: (input.artists ?? []).length,
      cloudAlbums: (input.albums ?? []).length,
      cloudAudioAvailable,
      playlistTracks: playlistIds.length,
      tracksRemoved
    }
  };
}

export interface CloudStats {
  updatedAt: number;
  artists: {
    total: number;
    followed: number;
    saved: number;
    metadataDone: number;
    metadataPending: number;
    metadataError: number;
    verified: number;
    autoVerified: number;
    needsReview: number;
    unverified: number;
  };
  albums: { total: number };
  tracks: {
    total: number;
    withAudio: number;
    queued: number;
    downloading: number;
    failed: number;
    needsSource: number;
    noAudio: number;
  };
  audio: { bytes: number };
  archive: { completionPercent: number; metadataPercent: number };
  jobs: { queued: number; running: number; done: number; failed: number; needsSource: number };
}

function statInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

function statFloat(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function sanitizeCloudStats(raw: unknown): CloudStats | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const block = (key: string): Record<string, unknown> => {
    const entry = value[key];
    return entry && typeof entry === 'object' && !Array.isArray(entry) ? (entry as Record<string, unknown>) : {};
  };
  const artists = block('artists');
  const albums = block('albums');
  const tracks = block('tracks');
  const audio = block('audio');
  const archive = block('archive');
  const jobs = block('jobs');
  return {
    updatedAt: statInt(value.updatedAt),
    artists: {
      total: statInt(artists.total),
      followed: statInt(artists.followed),
      saved: statInt(artists.saved),
      metadataDone: statInt(artists.metadataDone),
      metadataPending: statInt(artists.metadataPending),
      metadataError: statInt(artists.metadataError),
      verified: statInt(artists.verified),
      autoVerified: statInt(artists.autoVerified),
      needsReview: statInt(artists.needsReview),
      unverified: statInt(artists.unverified)
    },
    albums: { total: statInt(albums.total) },
    tracks: {
      total: statInt(tracks.total),
      withAudio: statInt(tracks.withAudio),
      queued: statInt(tracks.queued),
      downloading: statInt(tracks.downloading),
      failed: statInt(tracks.failed),
      needsSource: statInt(tracks.needsSource),
      noAudio: statInt(tracks.noAudio)
    },
    audio: { bytes: statInt(audio.bytes) },
    archive: {
      completionPercent: statFloat(archive.completionPercent),
      metadataPercent: statFloat(archive.metadataPercent)
    },
    jobs: {
      queued: statInt(jobs.queued),
      running: statInt(jobs.running),
      done: statInt(jobs.done),
      failed: statInt(jobs.failed),
      needsSource: statInt(jobs.needsSource)
    }
  };
}
