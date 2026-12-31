import type { Playlist, PlaylistsData, Track } from './types';

/** Pure playlist + Liked Songs mutations. All functions return new objects. */

export const MAX_PLAYLIST_NAME = 100;
export const MAX_PLAYLIST_DESCRIPTION = 300;
export const MAX_PLAYLISTS = 500;
export const MAX_PLAYLIST_TRACKS = 250000;
export const MAX_PINNED_PLAYLISTS = 4;

export type PlaylistSortMode = 'title' | 'artist' | 'album' | 'added' | 'duration';

const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

export function isValidPlaylistId(id: string): boolean {
  return typeof id === 'string' && PLAYLIST_ID_RE.test(id);
}

export interface PlaylistValidation {
  name: string;
  description: string;
  error: string | null;
}

export function validatePlaylistFields(name: string, description = ''): PlaylistValidation {
  const cleanName = name.replace(/\s+/g, ' ').trim();
  const cleanDescription = description.trim();
  let error: string | null = null;
  if (cleanName.length === 0) error = 'Give your playlist a name.';
  else if (cleanName.length > MAX_PLAYLIST_NAME) error = `Names can be up to ${MAX_PLAYLIST_NAME} characters.`;
  else if (cleanDescription.length > MAX_PLAYLIST_DESCRIPTION) {
    error = `Descriptions can be up to ${MAX_PLAYLIST_DESCRIPTION} characters.`;
  }
  return { name: cleanName, description: cleanDescription, error };
}

export interface CreatePlaylistInput {
  id: string;
  name: string;
  description?: string;
  trackIds?: string[];
  now?: number;
}

export interface CreatePlaylistResult {
  data: PlaylistsData;
  playlist: Playlist;
}

export function createPlaylist(data: PlaylistsData, input: CreatePlaylistInput): CreatePlaylistResult {
  if (!isValidPlaylistId(input.id)) throw new Error('Invalid playlist id.');
  if (data.playlists.some((playlist) => playlist.id === input.id)) throw new Error('Playlist id already exists.');
  if (data.playlists.length >= MAX_PLAYLISTS) throw new Error('Playlist limit reached.');
  const validation = validatePlaylistFields(input.name, input.description ?? '');
  if (validation.error) throw new Error(validation.error);
  const now = input.now ?? Date.now();
  const playlist: Playlist = {
    id: input.id,
    name: validation.name,
    description: validation.description,
    trackIds: [...new Set(input.trackIds ?? [])].slice(0, MAX_PLAYLIST_TRACKS),
    createdAt: now,
    updatedAt: now
  };
  return { data: { ...data, playlists: [...data.playlists, playlist] }, playlist };
}

export function updatePlaylistDetails(
  data: PlaylistsData,
  id: string,
  patch: { name?: string; description?: string },
  now: number = Date.now()
): PlaylistsData {
  const existing = data.playlists.find((playlist) => playlist.id === id);
  if (!existing) return data;
  const validation = validatePlaylistFields(patch.name ?? existing.name, patch.description ?? existing.description);
  if (validation.error) throw new Error(validation.error);
  if (validation.name === existing.name && validation.description === existing.description) return data;
  return {
    ...data,
    playlists: data.playlists.map((playlist) =>
      playlist.id === id
        ? { ...playlist, name: validation.name, description: validation.description, updatedAt: now }
        : playlist
    )
  };
}

export function deletePlaylist(data: PlaylistsData, id: string): PlaylistsData {
  if (!data.playlists.some((playlist) => playlist.id === id)) return data;
  return { ...data, playlists: data.playlists.filter((playlist) => playlist.id !== id) };
}

/** Append tracks that are not already in the playlist. Returns the same object when nothing changed. */
export function addTracksToPlaylist(
  data: PlaylistsData,
  id: string,
  trackIds: readonly string[],
  now: number = Date.now()
): PlaylistsData {
  const existing = data.playlists.find((playlist) => playlist.id === id);
  if (!existing) return data;
  const present = new Set(existing.trackIds);
  const additions: string[] = [];
  for (const trackId of trackIds) {
    if (typeof trackId !== 'string' || trackId.length === 0) continue;
    if (present.has(trackId)) continue;
    present.add(trackId);
    additions.push(trackId);
    if (existing.trackIds.length + additions.length >= MAX_PLAYLIST_TRACKS) break;
  }
  if (additions.length === 0) return data;
  return {
    ...data,
    playlists: data.playlists.map((playlist) =>
      playlist.id === id
        ? { ...playlist, trackIds: [...playlist.trackIds, ...additions], updatedAt: now }
        : playlist
    )
  };
}

export function removeTrackFromPlaylist(
  data: PlaylistsData,
  id: string,
  trackId: string,
  now: number = Date.now()
): PlaylistsData {
  const existing = data.playlists.find((playlist) => playlist.id === id);
  if (!existing || !existing.trackIds.includes(trackId)) return data;
  return {
    ...data,
    playlists: data.playlists.map((playlist) =>
      playlist.id === id
        ? { ...playlist, trackIds: playlist.trackIds.filter((entry) => entry !== trackId), updatedAt: now }
        : playlist
    )
  };
}

/** Move a track inside a playlist (used by drag-and-drop / move up & down). */
export function movePlaylistTrack(
  data: PlaylistsData,
  id: string,
  fromIndex: number,
  toIndex: number,
  now: number = Date.now()
): PlaylistsData {
  const existing = data.playlists.find((playlist) => playlist.id === id);
  if (!existing) return data;
  const length = existing.trackIds.length;
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= length ||
    toIndex >= length ||
    fromIndex === toIndex
  ) {
    return data;
  }
  const trackIds = existing.trackIds.slice();
  const [moved] = trackIds.splice(fromIndex, 1);
  trackIds.splice(toIndex, 0, moved);
  return {
    ...data,
    playlists: data.playlists.map((playlist) => (playlist.id === id ? { ...playlist, trackIds, updatedAt: now } : playlist))
  };
}

export function isTrackLiked(data: PlaylistsData, trackId: string): boolean {
  return data.likedTrackIds.includes(trackId);
}

/** Toggle a track in Liked Songs. New likes are placed at the top. */
export function toggleLikedTrack(data: PlaylistsData, trackId: string, now: number = Date.now()): PlaylistsData {
  if (typeof trackId !== 'string' || trackId.length === 0) return data;
  if (data.likedTrackIds.includes(trackId)) {
    return {
      ...data,
      likedTrackIds: data.likedTrackIds.filter((id) => id !== trackId),
      likedUpdatedAt: now
    };
  }
  return {
    ...data,
    likedTrackIds: [trackId, ...data.likedTrackIds],
    likedUpdatedAt: now
  };
}

export function setTrackLiked(
  data: PlaylistsData,
  trackId: string,
  liked: boolean,
  now: number = Date.now()
): PlaylistsData {
  if (isTrackLiked(data, trackId) === liked) return data;
  return toggleLikedTrack(data, trackId, now);
}

/** Resolve the next automatic playlist name ("My Playlist 2", etc.). */
export function nextPlaylistName(data: PlaylistsData): string {
  const names = new Set(data.playlists.map((playlist) => playlist.name.toLowerCase()));
  for (let i = 1; i < 10000; i += 1) {
    const candidate = i === 1 ? 'My Playlist' : `My Playlist ${i}`;
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
  return `My Playlist ${Date.now()}`;
}

export function setPlaylistPinned(
  data: PlaylistsData,
  id: string,
  pinned: boolean,
  now: number = Date.now()
): PlaylistsData {
  const existing = data.playlists.find((playlist) => playlist.id === id);
  if (!existing) return data;
  if (Boolean(existing.pinned) === pinned) return data;
  if (pinned) {
    const pinnedCount = data.playlists.filter((playlist) => playlist.pinned && playlist.id !== id).length;
    if (pinnedCount >= MAX_PINNED_PLAYLISTS) {
      throw new Error(`You can pin up to ${MAX_PINNED_PLAYLISTS} items. Unpin one first.`);
    }
  }
  return {
    ...data,
    playlists: data.playlists.map((playlist) => {
      if (playlist.id !== id) return playlist;
      if (pinned) return { ...playlist, pinned: true, updatedAt: now };
      const { pinned: _removed, ...rest } = playlist;
      return { ...rest, updatedAt: now };
    })
  };
}

/** Sort a playlist's known tracks; unknown ids stay in their original order at the end. */
export function sortPlaylistTracks(
  data: PlaylistsData,
  id: string,
  mode: PlaylistSortMode,
  tracksById: Record<string, Track>,
  now: number = Date.now()
): PlaylistsData {
  const existing = data.playlists.find((playlist) => playlist.id === id);
  if (!existing) return data;
  const known: Track[] = [];
  const missing: string[] = [];
  for (const trackId of existing.trackIds) {
    const track = tracksById[trackId];
    if (track) known.push(track);
    else missing.push(trackId);
  }
  const compareText = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'base' });
  known.sort((a, b) => {
    let result = 0;
    switch (mode) {
      case 'title':
        result = compareText(a.title, b.title);
        break;
      case 'artist':
        result = compareText(a.artist, b.artist) || compareText(a.album, b.album);
        break;
      case 'album':
        result = compareText(a.album, b.album) || (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0);
        break;
      case 'added':
        result = b.addedAt - a.addedAt;
        break;
      case 'duration':
        result = a.durationMs - b.durationMs;
        break;
    }
    return result || compareText(a.title, b.title) || a.id.localeCompare(b.id);
  });
  const trackIds = [...known.map((track) => track.id), ...missing];
  if (trackIds.every((trackId, index) => trackId === existing.trackIds[index])) return data;
  return {
    ...data,
    playlists: data.playlists.map((playlist) =>
      playlist.id === id ? { ...playlist, trackIds, updatedAt: now } : playlist
    )
  };
}
