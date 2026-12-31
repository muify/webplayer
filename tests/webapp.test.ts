import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebAccountApi } from '../src/web/account-api';
import {
  catalogHitToTrack,
  clearCloudTrackMetaForTests,
  normalizeCloudSearchResponse,
  WebCloudApi
} from '../src/web/cloud-api';
import { audioGet, audioPut, audioStats, kvGet, kvSet, resetMemoryStoresForTests } from '../src/web/idb';
import {
  configureMediaResolver,
  getCloudStreamEndpoint,
  isCloudRedirectStream,
  registerTracksForMedia,
  resetMediaResolverForTests,
  resolveAudioUrlSync,
  resolveCoverUrl
} from '../src/web/media-resolver';
import { createStarterLibrary, createStarterPlaylists, STARTER_TRACKS } from '../src/web/starter';

describe('starter library and IndexedDB fallback store', () => {
  beforeEach(() => {
    resetMemoryStoresForTests();
  });

  it('creates 7 valid starter tracks with deterministic t_<hex> ids', () => {
    const lib = createStarterLibrary();
    const ids = Object.keys(lib.tracks);
    expect(ids).toHaveLength(7);
    for (const id of ids) {
      expect(id).toMatch(/^t_[a-f0-9]{16}$/);
      expect(lib.tracks[id].path).toMatch(/^\.\/assets\/audio\/.+\.mp3$/);
      expect(lib.tracks[id].coverUrl).toMatch(/^\.\/assets\/covers\/.+\.webp$/);
    }
    const playlists = createStarterPlaylists();
    expect(playlists.likedTrackIds).toHaveLength(3);
    expect(playlists.playlists).toHaveLength(2);
    for (const id of playlists.likedTrackIds) {
      expect(lib.tracks[id]).toBeDefined();
    }
  });

  it('persists kv and audioBlobs records in fallback memory storage', async () => {
    await kvSet('settings', { language: 'en' });
    expect(await kvGet<{ language: string }>('settings')).toEqual({ language: 'en' });

    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mpeg' });
    await audioPut({
      trackId: 't_1234567890abcdef',
      blob,
      sizeBytes: 4,
      contentType: 'audio/mpeg',
      fileName: 'test.mp3',
      savedAt: Date.now()
    });
    const stored = await audioGet('t_1234567890abcdef');
    expect(stored?.sizeBytes).toBe(4);
    expect(await audioStats()).toEqual({ count: 1, totalBytes: 4 });
  });
});

describe('media-resolver', () => {
  beforeEach(() => {
    resetMediaResolverForTests();
  });

  it('resolves starter assets and cover URLs directly', () => {
    const track = STARTER_TRACKS[0];
    registerTracksForMedia([track]);
    expect(resolveAudioUrlSync(track.id)).toBe(track.path);
    expect(resolveCoverUrl(track.coverUrl)).toBe(track.coverUrl);
    expect(resolveCoverUrl('https://muify.ir/v1/images/cache/abc.jpg')).toBe(
      'https://muify.ir/v1/images/cache/abc.jpg'
    );
  });

  it('detects cross-origin cloud redirect streams', () => {
    configureMediaResolver({ baseUrl: 'https://muify.ir' });
    const cloudTrack = {
      ...STARTER_TRACKS[0],
      id: 't_aaaaaaaaaaaaaaaa',
      path: '',
      cloud: {
        trackId: 'tr-123',
        artistId: 'ar-1',
        albumId: 'al-1',
        streamPath: '/v1/tracks/tr-123/audio',
        audioAvailable: true,
        audioStatus: 'available',
        sha256: null,
        sizeBytes: 12345,
        downloadedAt: null,
        contentType: 'audio/flac',
        provider: 'netease',
        license: null,
        sourceUrl: null,
        updatedAt: Date.now()
      }
    };
    expect(getCloudStreamEndpoint(cloudTrack)).toBe('https://muify.ir/v1/tracks/tr-123/audio');
    expect(isCloudRedirectStream(cloudTrack)).toBe(true);
    expect(isCloudRedirectStream(STARTER_TRACKS[0])).toBe(false);
  });
});

describe('WebAccountApi', () => {
  it('handles captcha, register, me, csrf logout, and captcha_required on login', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; method: string }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method || 'GET',
        headers: (init?.headers as Record<string, string>) || {}
      });
      if (url.endsWith('/v1/auth/captcha')) {
        return new Response(JSON.stringify({ id: 'cap-1', prompt: '3 + 4 = ?' }), { status: 200 });
      }
      if (url.endsWith('/v1/auth/register')) {
        return new Response(
          JSON.stringify({
            user: { id: 'u-1', username: 'alice', displayName: 'Alice', plan: 'free', status: 'active' },
            usage: {
              day: '2026-12-31',
              resetsInMs: 3600,
              plan: 'free',
              streams: { used: 2, limit: 100 },
              downloads: { used: 0, limit: 2 },
              downloadBytes: 0,
              downloadQuotaBytes: null
            },
            csrfToken: 'csrf-xyz'
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/auth/logout')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith('/v1/auth/login')) {
        return new Response(
          JSON.stringify({ error: { code: 'captcha_required', message: 'Enter captcha' } }),
          { status: 400 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const api = new WebAccountApi('https://muify.ir', mockFetch as unknown as typeof fetch);
    const cap = await api.getCaptcha();
    expect(cap.ok).toBe(true);
    expect(cap.captcha?.prompt).toBe('3 + 4 = ?');

    const reg = await api.register({
      username: 'alice',
      password: 'longpassword123',
      captchaId: 'cap-1',
      captchaAnswer: '7'
    });
    expect(reg.ok).toBe(true);
    expect(reg.status.signedIn).toBe(true);
    expect(reg.status.username).toBe('alice');
    expect(api.getCsrfToken()).toBe('csrf-xyz');

    await api.signOut();
    expect(api.getStatus().signedIn).toBe(false);
    const logoutCall = calls.find((c) => c.url.endsWith('/v1/auth/logout'));
    expect(logoutCall?.headers['X-Muify-CSRF']).toBe('csrf-xyz');

    const loginRes = await api.login({ identifier: 'alice', password: 'wrong' });
    expect(loginRes.ok).toBe(false);
    expect(loginRes.error?.code).toBe('captcha_required');
    expect(loginRes.captcha?.id).toBe('cap-1');
  });
});

describe('WebCloudApi', () => {
  beforeEach(() => {
    clearCloudTrackMetaForTests();
  });

  it('normalizes search, caches repeated queries, and maps CatalogTrackHit to CloudTrackLink', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          query: 'anathema',
          artists: [
            { id: 'ar-1', name: 'Anathema', imageUrl: 'https://muify.ir/v1/images/a.jpg', bio: 'Liverpool band' }
          ],
          albums: [
            {
              id: 'al-1',
              artistId: 'ar-1',
              title: 'Distant Satellites',
              artistName: 'Anathema',
              year: 2014,
              coverUrl: 'https://muify.ir/v1/images/al.jpg'
            }
          ],
          tracks: [
            {
              id: 'tr-1',
              artistId: 'ar-1',
              albumId: 'al-1',
              albumTitle: 'Distant Satellites',
              title: 'Anathema',
              artists: ['Anathema'],
              durationMs: 400000,
              audio: {
                status: 'available',
                provider: 'netease',
                sizeBytes: 43104761,
                contentType: 'audio/flac',
                bitrateKbps: 860,
                available: true,
                streamUrl: '/v1/tracks/tr-1/audio'
              }
            }
          ]
        }),
        { status: 200 }
      )
    );

    const cloud = new WebCloudApi('https://muify.ir', mockFetch as unknown as typeof fetch);
    const first = await cloud.searchCatalog('Anathema');
    const second = await cloud.searchCatalog('anathema');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(first.artists).toHaveLength(1);
    expect(first.albums[0].coverUrl).toBe('/v1/images/al.jpg');
    expect(second.tracks).toHaveLength(1);

    const track = catalogHitToTrack(first.tracks[0]);
    expect(track.id).toMatch(/^t_[a-f0-9]{16}$/);
    expect(track.source).toBe('cloud');
    expect(track.format).toBe('FLAC');
    expect(track.cloud?.trackId).toBe('tr-1');
    expect(track.cloud?.audioAvailable).toBe(true);
    expect(track.cloud?.streamPath).toBe('/v1/tracks/tr-1/audio');
    expect(track.coverUrl).toBe('/v1/images/al.jpg');
  });

  it('surfaces daily_download_limit error cleanly', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: { code: 'daily_download_limit', message: 'Limit reached' } }), {
        status: 429
      })
    );
    const cloud = new WebCloudApi('https://muify.ir', mockFetch as unknown as typeof fetch);
    await expect(cloud.downloadTrack('tr-1', 'Anathema - Anathema')).rejects.toMatchObject({
      status: 429,
      code: 'daily_download_limit'
    });
  });

  it('sends requests and reports queued status', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({ requestId: 'req-1', kind: 'track', queued: 1, alreadyQueued: 0, alreadyAvailable: 0 }),
        { status: 200 }
      )
    );
    const cloud = new WebCloudApi('https://muify.ir', mockFetch as unknown as typeof fetch);
    const res = await cloud.createRequest({ kind: 'track', artist: 'Anathema', title: 'Fragile Dreams' });
    expect(res.ok).toBe(true);
    expect(res.queued).toBe(1);
    expect(res.requestId).toBe('req-1');
  });

  it('handles empty/malformed search responses without crashing', () => {
    const normalized = normalizeCloudSearchResponse(null);
    expect(normalized).toEqual({ artists: [], albums: [], tracks: [] });
  });
});
