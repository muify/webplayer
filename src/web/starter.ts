import { sha1Hex } from '../shared/covers';
import type { LibraryData, PlaylistsData, Track } from '../shared/types';

/**
 * Bundled CC-licensed starter library served directly from `public/assets/`.
 * Gives brand-new users instant, offline-capable playback with zero server calls.
 * Uses deterministic `t_<16hex>` IDs matching the Linux/Android schema.
 */

const STARTER_NOW = 1735000000000;

function starterId(slug: string): string {
  return `t_${sha1Hex(`starter:${slug}`).slice(0, 16)}`;
}

const TRACK_DEFS: Array<{
  slug: string;
  title: string;
  artist: string;
  album: string;
  year: number;
  genre: string;
  trackNumber: number;
  durationMs: number;
  path: string;
  size: number;
  coverUrl: string;
  license: string;
  attribution: string;
  sourceUrl: string;
  liked?: boolean;
  playlist: 'open-road' | 'acoustic';
}> = [
  {
    slug: 'kai-engel-seeker',
    title: 'Seeker',
    artist: 'Kai Engel',
    album: 'The Run',
    year: 2017,
    genre: 'Instrumental',
    trackNumber: 1,
    durationMs: 276_870,
    path: './assets/audio/kai_engel_seeker.mp3',
    size: 5_013_787,
    coverUrl: './assets/covers/the_run.webp',
    license: 'CC BY 3.0',
    attribution: 'Kai Engel — The Run (CC BY 3.0)',
    sourceUrl: 'https://archive.org/details/KaiEngelTheRun',
    playlist: 'open-road'
  },
  {
    slug: 'kai-engel-harbor',
    title: 'Harbor',
    artist: 'Kai Engel',
    album: 'The Run',
    year: 2017,
    genre: 'Instrumental',
    trackNumber: 2,
    durationMs: 240_040,
    path: './assets/audio/kai_engel_harbor.mp3',
    size: 4_424_464,
    coverUrl: './assets/covers/the_run.webp',
    license: 'CC BY 3.0',
    attribution: 'Kai Engel — The Run (CC BY 3.0)',
    sourceUrl: 'https://archive.org/details/KaiEngelTheRun',
    liked: true,
    playlist: 'open-road'
  },
  {
    slug: 'kai-engel-imminence',
    title: 'Imminence',
    artist: 'Kai Engel',
    album: 'The Run',
    year: 2017,
    genre: 'Instrumental',
    trackNumber: 3,
    durationMs: 160_210,
    path: './assets/audio/kai_engel_imminence.mp3',
    size: 3_147_184,
    coverUrl: './assets/covers/the_run.webp',
    license: 'CC BY 3.0',
    attribution: 'Kai Engel — The Run (CC BY 3.0)',
    sourceUrl: 'https://archive.org/details/KaiEngelTheRun',
    playlist: 'open-road'
  },
  {
    slug: 'kai-engel-scenery',
    title: 'Scenery',
    artist: 'Kai Engel',
    album: 'The Run',
    year: 2017,
    genre: 'Instrumental',
    trackNumber: 4,
    durationMs: 168_830,
    path: './assets/audio/kai_engel_scenery.mp3',
    size: 3_285_109,
    coverUrl: './assets/covers/the_run.webp',
    license: 'CC BY 3.0',
    attribution: 'Kai Engel — The Run (CC BY 3.0)',
    sourceUrl: 'https://archive.org/details/KaiEngelTheRun',
    liked: true,
    playlist: 'open-road'
  },
  {
    slug: 'jason-shaw-one-fine-day',
    title: 'One Fine Day',
    artist: 'Jason Shaw',
    album: 'Audionautix: Acoustic',
    year: 2011,
    genre: 'Acoustic',
    trackNumber: 1,
    durationMs: 103_340,
    path: './assets/audio/jason_shaw_one_fine_day.mp3',
    size: 2_565_663,
    coverUrl: './assets/covers/audionautix_acoustic.webp',
    license: 'CC BY 3.0 US',
    attribution: 'Jason Shaw — Audionautix: Acoustic (CC BY 3.0 US)',
    sourceUrl: 'https://archive.org/details/Audionautix_Acoustic-9870',
    playlist: 'acoustic'
  },
  {
    slug: 'jason-shaw-lazy-day',
    title: 'Lazy Day',
    artist: 'Jason Shaw',
    album: 'Audionautix: Acoustic',
    year: 2011,
    genre: 'Acoustic',
    trackNumber: 2,
    durationMs: 133_900,
    path: './assets/audio/jason_shaw_lazy_day.mp3',
    size: 3_054_671,
    coverUrl: './assets/covers/audionautix_acoustic.webp',
    license: 'CC BY 3.0 US',
    attribution: 'Jason Shaw — Audionautix: Acoustic (CC BY 3.0 US)',
    sourceUrl: 'https://archive.org/details/Audionautix_Acoustic-9870',
    liked: true,
    playlist: 'acoustic'
  },
  {
    slug: 'jason-shaw-mountain-sun',
    title: 'Mountain Sun',
    artist: 'Jason Shaw',
    album: 'Audionautix: Acoustic',
    year: 2011,
    genre: 'Acoustic',
    trackNumber: 3,
    durationMs: 153_180,
    path: './assets/audio/jason_shaw_mountain_sun.mp3',
    size: 3_363_125,
    coverUrl: './assets/covers/audionautix_acoustic.webp',
    license: 'CC BY 3.0 US',
    attribution: 'Jason Shaw — Audionautix: Acoustic (CC BY 3.0 US)',
    sourceUrl: 'https://archive.org/details/Audionautix_Acoustic-9870',
    playlist: 'acoustic'
  }
];

export const STARTER_TRACKS: Track[] = TRACK_DEFS.map((def) => ({
  id: starterId(def.slug),
  path: def.path,
  title: def.title,
  artist: def.artist,
  album: def.album,
  albumArtist: def.artist,
  trackNumber: def.trackNumber,
  discNumber: 1,
  year: def.year,
  genre: def.genre,
  durationMs: def.durationMs,
  coverId: def.coverUrl,
  coverUrl: def.coverUrl,
  format: 'MP3',
  bitrate: 128_000,
  sampleRate: 44_100,
  lyrics: null,
  size: def.size,
  mtimeMs: STARTER_NOW,
  addedAt: STARTER_NOW,
  updatedAt: STARTER_NOW,
  source: 'archive',
  license: def.license,
  attribution: def.attribution,
  sourceUrl: def.sourceUrl
}));

export function createStarterLibrary(): LibraryData {
  const tracks: Record<string, Track> = {};
  for (const track of STARTER_TRACKS) {
    tracks[track.id] = { ...track };
  }
  return {
    version: 1,
    folders: [],
    tracks,
    lastScanAt: STARTER_NOW
  };
}

export function createStarterPlaylists(): PlaylistsData {
  const likedTrackIds = TRACK_DEFS.filter((d) => d.liked).map((d) => starterId(d.slug));
  const openRoadIds = TRACK_DEFS.filter((d) => d.playlist === 'open-road').map((d) => starterId(d.slug));
  const acousticIds = TRACK_DEFS.filter((d) => d.playlist === 'acoustic').map((d) => starterId(d.slug));
  return {
    version: 1,
    likedTrackIds,
    likedUpdatedAt: STARTER_NOW,
    playlists: [
      {
        id: 'pl_starter_open_road',
        name: 'Open Road',
        description: 'Calm instrumentals for deep work. Released under Creative Commons.',
        trackIds: openRoadIds,
        createdAt: STARTER_NOW,
        updatedAt: STARTER_NOW,
        pinned: true
      },
      {
        id: 'pl_starter_acoustic',
        name: 'Acoustic Morning',
        description: 'Warm acoustic starter tracks by Jason Shaw (CC BY 3.0 US).',
        trackIds: acousticIds,
        createdAt: STARTER_NOW,
        updatedAt: STARTER_NOW,
        pinned: false
      }
    ]
  };
}

export function isStarterAudioPath(trackPath: string | null | undefined): boolean {
  return typeof trackPath === 'string' && trackPath.startsWith('./assets/audio/');
}
