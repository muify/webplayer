import { describe, expect, it } from 'vitest';
import { editDistanceWithin, searchLibrary } from '../src/shared/search';
import { buildUnifiedSearchView, scoreUnifiedQuery } from '../src/shared/unified-search';
import type { LibraryData, PlaylistsData, Track } from '../src/shared/types';

function makeTrack(overrides: Partial<Track> & { id: string; title: string; artist: string; album: string }): Track {
  return {
    path: '',
    albumArtist: overrides.artist,
    trackNumber: 1,
    discNumber: 1,
    year: 2014,
    genre: 'Rock',
    durationMs: 240000,
    coverId: null,
    format: 'MP3',
    bitrate: 320000,
    sampleRate: 44100,
    lyrics: null,
    size: 0,
    mtimeMs: 1,
    addedAt: 1,
    updatedAt: 1,
    source: 'local',
    ...overrides
  };
}

describe('webapp unified search', () => {
  it('supports typo-tolerant local search', () => {
    expect(editDistanceWithin('satelites', 'satellites', 2)).toBe(1);
    const t = makeTrack({ id: 't1', title: 'Distant Satellites', artist: 'Anathema', album: 'Distant Satellites' });
    const library: LibraryData = { version: 1, folders: [], tracks: { t1: t }, lastScanAt: 1 };
    const playlists: PlaylistsData = { version: 1, likedTrackIds: [], likedUpdatedAt: 1, playlists: [] };
    const local = searchLibrary(library, playlists, 'distant satelites');
    expect(local.songs.map((s) => s.title)).toEqual(['Distant Satellites']);
  });

  it('merges local, server catalog, and Internet Archive into one deduped view with artwork backfill', () => {
    const t = makeTrack({ id: 't1', title: 'Distant Satellites', artist: 'Anathema', album: 'Distant Satellites', coverUrl: null });
    const library: LibraryData = { version: 1, folders: [], tracks: { t1: t }, lastScanAt: 1 };
    const playlists: PlaylistsData = { version: 1, likedTrackIds: [], likedUpdatedAt: 1, playlists: [] };
    const local = searchLibrary(library, playlists, 'distant satellites');

    const view = buildUnifiedSearchView({
      query: 'distant satellites',
      local,
      catalog: {
        artists: [
          { providerId: 'muify-cloud', providerItemId: 'ar-1', name: 'Anathema', imageUrl: 'https://cdn.example/a.jpg', genres: [] }
        ],
        albums: [
          {
            providerId: 'muify-cloud',
            providerItemId: 'al-1',
            title: 'Distant Satellites',
            artistName: 'Anathema',
            year: 2014,
            coverUrl: 'https://cdn.example/ds.jpg',
            genres: [],
            tags: [],
            externalIds: {},
            tracks: [],
            sources: ['muify-cloud']
          }
        ],
        tracks: [
          {
            providerId: 'muify-cloud',
            track: { title: 'Distant Satellites', artists: ['Anathema'], durationMs: 497000, trackNumber: 1, discNumber: 1, explicit: false },
            albumTitle: 'Distant Satellites',
            albumArtist: 'Anathema',
            albumCoverUrl: 'https://cdn.example/ds.jpg'
          }
        ]
      },
      archive: [
        {
          identifier: 'ds-cc',
          title: 'Distant Satellites Sessions',
          creator: 'Indie Crew',
          year: 2019,
          licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
          licenseLabel: 'CC BY',
          coverUrl: 'https://archive.org/services/img/ds-cc',
          downloads: 42,
          pageUrl: 'https://archive.org/details/ds-cc'
        }
      ]
    });

    expect(view.songs).toHaveLength(1);
    expect(view.songs[0].coverUrl).toBe('https://cdn.example/ds.jpg');
    expect(view.artists).toHaveLength(1);
    expect(view.artists[0].imageUrl).toBe('https://cdn.example/a.jpg');
    expect(view.albums.some((item) => item.origin === 'archive')).toBe(true);
    expect(view.top?.kind).toBe('track');
    expect(scoreUnifiedQuery('distant satellites', 'Distant Satellites')).toBeGreaterThan(
      scoreUnifiedQuery('distant satelites', 'Distant Satellites')
    );
  });

  it('preserves provider ordering and honors topResult when schemaVersion >= 2', () => {
    const view = buildUnifiedSearchView({
      query: 'test',
      local: { query: 'test', top: null, songs: [], artists: [], albums: [], playlists: [] },
      catalog: {
        schemaVersion: 2,
        topResult: { kind: 'album', id: 'al-2' },
        artists: [
          { providerId: 'muify-cloud', providerItemId: 'ar-b', name: 'Beta', genres: [] },
          { providerId: 'muify-cloud', providerItemId: 'ar-a', name: 'Test', genres: [] }
        ],
        albums: [
          { providerId: 'muify-cloud', providerItemId: 'al-2', title: 'Record Two', artistName: 'Test', genres: [], tags: [], externalIds: {}, tracks: [], sources: [] },
          { providerId: 'muify-cloud', providerItemId: 'al-1', title: 'Test Album', artistName: 'Test', genres: [], tags: [], externalIds: {}, tracks: [], sources: [] }
        ],
        tracks: []
      },
      archive: []
    });
    expect(view.artists.map((a) => (a.origin === 'catalog' ? a.artist.name : a.artist.name))).toEqual(['Beta', 'Test']);
    expect(view.albums.map((a) => (a.origin === 'catalog' ? a.album.title : ''))).toEqual(['Record Two', 'Test Album']);
    expect(view.top?.kind).toBe('album');
    expect(view.top?.kind === 'album' && view.top.item.origin === 'catalog' ? view.top.item.album.providerItemId : null).toBe('al-2');
  });
});
