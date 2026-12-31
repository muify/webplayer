import { sha1Hex } from '../shared/covers';
import { sanitizeCloudStats } from '../shared/cloud-merge';
import type { CloudStats } from '../shared/cloud-merge';
import type { CatalogAlbum, CatalogArtist, CatalogSearchResult, CatalogTrackHit } from '../shared/catalog';
import type { CloudTrackLink, Track } from '../shared/types';

/**
 * Browser Cloud Archive client.
 * - Uses public cached `GET /v1/search` with an in-memory LRU cache (90s TTL, 80 entries)
 *   and `AbortController` so rapid typing never burdens the server.
 * - Stores rich Cloud audio metadata keyed by cloud track id so `catalogHitToTrack()`
 *   attaches a full `CloudTrackLink` while keeping `CatalogSearchResult` strictly typed.
 */

const CACHE_TTL_MS = 90_000;
const CACHE_MAX_ENTRIES = 80;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

function unescapeHtml(text: string): string {
  if (!text || !text.includes('&')) return text;
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function canonicalAlbumTitleKey(title: string): string {
  return unescapeHtml(title)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s*[-–—]\s*(single|ep)\s*$/i, '')
    .replace(/\s*[([][^)\]]*\b(feat\.?|ft\.?|featuring)\b[^)\]]*[)\]]/gi, '')
    .replace(/[^a-z0-9\u0600-\u06ff]+/gi, ' ')
    .trim();
}

function canonicalTrackTitleKey(title: string): string {
  return unescapeHtml(title)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/gi, ' ')
    .trim();
}

class MemoryTtlCache<T> {
  private readonly map = new Map<string, CacheEntry<T>>();

  get(key: string): T | null {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return null;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    while (this.map.size > CACHE_MAX_ENTRIES) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }
}

export interface CloudTrackMeta {
  trackId: string;
  artistId: string | null;
  albumId: string | null;
  streamPath: string | null;
  audioAvailable: boolean;
  audioStatus: string;
  contentType: string | null;
  sizeBytes: number;
  bitrateKbps: number | null;
  provider: string | null;
  license: string | null;
  sourceUrl: string | null;
  coverUrl: string | null;
  updatedAt: number;
}

export interface CloudArtistDetailPayload {
  id: string;
  name: string;
  bio: string | null;
  imageUrl: string | null;
  genres: string[];
  country: string | null;
  formedYear: number | null;
  members: string[];
  albums: CatalogAlbum[];
  tracks: CatalogTrackHit[];
}

export interface CloudApiError extends Error {
  status: number;
  code: string;
}

const ENTITLEMENT_COPY: Record<string, string> = {
  unauthorized: 'Please sign in to stream or download from the Cloud Archive.',
  daily_stream_limit: 'You’ve reached today’s streaming limit. It resets at midnight.',
  daily_download_limit: 'You’ve reached today’s download limit. It resets at midnight.',
  daily_request_limit: 'You’ve reached today’s request limit. It resets at midnight.',
  download_quota_exceeded: 'Your download allowance is used up.',
  plan_required: 'This feature needs a Premium subscription.',
  rate_limited: 'Too many requests right now. Please try again in a moment.',
  server_busy: 'The server is busy right now. Try again shortly.'
};

function makeCloudError(status: number, code: string, serverMessage?: string): CloudApiError {
  const msg = ENTITLEMENT_COPY[code] || serverMessage || `Cloud request failed (${status})`;
  const err = new Error(msg) as CloudApiError;
  err.status = status;
  err.code = code;
  return err;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeImageUrl(value: unknown): string | null {
  const raw = str(value);
  if (!raw) return null;
  // Use same-origin relative path for Muify Cloud cached images so they work
  // through local dev proxy AND production without cross-origin errors.
  try {
    const parsed = new URL(raw);
    if (parsed.pathname.startsWith('/v1/images/')) {
      return parsed.pathname + parsed.search;
    }
  } catch {
    // already relative or non-URL
  }
  return raw;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function audioFormatFromMime(contentType: string | null): string | undefined {
  if (!contentType) return undefined;
  const lower = contentType.toLowerCase();
  if (lower.includes('flac')) return 'FLAC';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'MP3';
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'M4A';
  if (lower.includes('ogg')) return 'OGG';
  if (lower.includes('opus')) return 'OPUS';
  if (lower.includes('wav')) return 'WAV';
  if (lower.includes('webm')) return 'WEBM';
  return undefined;
}

export function cloudLocalTrackId(cloudTrackId: string): string {
  return `t_${sha1Hex(`cloud:${cloudTrackId}`).slice(0, 16)}`;
}

const cloudTrackMetaRegistry = new Map<string, CloudTrackMeta>();

export function getCloudTrackMeta(cloudTrackId: string | null | undefined): CloudTrackMeta | null {
  if (!cloudTrackId) return null;
  return cloudTrackMetaRegistry.get(cloudTrackId) ?? null;
}

export function clearCloudTrackMetaForTests(): void {
  cloudTrackMetaRegistry.clear();
}

export function normalizeCloudSearchResponse(raw: unknown): CatalogSearchResult {
  const obj = asRecord(raw) ?? {};
  const rawArtists = Array.isArray(obj.artists) ? obj.artists : [];
  const rawAlbums = Array.isArray(obj.albums) ? obj.albums : [];
  const rawTracks = Array.isArray(obj.tracks) ? obj.tracks : [];

  const artists: CatalogArtist[] = [];
  for (const item of rawArtists) {
    const a = asRecord(item);
    if (!a) continue;
    const id = str(a.id || a._id);
    const name = unescapeHtml(str(a.name));
    if (!id || !name) continue;
    const extRaw = asRecord(a.externalIds);
    const externalIds: Record<string, string> = {};
    if (extRaw) {
      for (const [k, v] of Object.entries(extRaw)) {
        const val = str(v);
        if (k && val) externalIds[k] = val;
      }
    }
    artists.push({
      providerId: a.inArchive === false ? 'external' : 'muify-cloud',
      providerItemId: id,
      name,
      imageUrl: normalizeImageUrl(a.imageUrl),
      genres: Array.isArray(a.genres) ? a.genres.map((g) => str(g)).filter(Boolean) : [],
      sourceUrl: null,
      mbid: null,
      disambiguation: str(a.bio) ? str(a.bio).slice(0, 120) : null,
      inArchive: a.inArchive !== false,
      ...(Object.keys(externalIds).length > 0 ? { externalIds } : {})
    });
  }

  const albums: CatalogAlbum[] = [];
  const coverByAlbumId = new Map<string, string>();
  for (const item of rawAlbums) {
    const al = asRecord(item);
    if (!al) continue;
    const id = str(al.id || al._id);
    const title = unescapeHtml(str(al.title));
    if (!id || !title) continue;
    const coverUrl = normalizeImageUrl(al.coverUrl);
    if (coverUrl) coverByAlbumId.set(id, coverUrl);
    const extRaw = asRecord(al.externalIds);
    const externalIds: Record<string, string> = {};
    if (str(al.artistId)) externalIds.muifyCloudArtistId = str(al.artistId);
    if (extRaw) {
      for (const [k, v] of Object.entries(extRaw)) {
        const val = str(v);
        if (k && val) externalIds[k] = val;
      }
    }
    albums.push({
      providerId: al.inArchive === false ? 'external' : 'muify-cloud',
      providerItemId: id,
      title,
      artistName: str(al.artistName) || 'Unknown artist',
      year: num(al.year),
      releaseDate: str(al.releaseDate) || null,
      albumType: str(al.albumType) || 'album',
      coverUrl,
      trackCount: num(al.trackCount),
      label: str(al.label) || null,
      genres: Array.isArray(al.genres) ? al.genres.map((g) => str(g)).filter(Boolean) : [],
      tags: [],
      mbid: null,
      description: null,
      sourceUrl: null,
      externalIds,
      tracks: [],
      sources: [al.inArchive === false ? 'external' : 'muify-cloud'],
      inArchive: al.inArchive !== false
    });
  }

  const tracks: CatalogTrackHit[] = [];
  for (const item of rawTracks) {
    const tr = asRecord(item);
    if (!tr) continue;
    const id = str(tr.id || tr._id);
    const title = unescapeHtml(str(tr.title));
    if (!id || !title) continue;
    const artistList = Array.isArray(tr.artists) ? tr.artists.map((v) => str(v)).filter(Boolean) : [];
    const primaryArtist = artistList[0] || 'Unknown artist';
    const albumId = str(tr.albumId) || null;
    const audio = asRecord(tr.audio);
    const status = str(audio?.status) || 'none';
    const available = Boolean(audio?.available) || status === 'available';
    const streamPath = str(audio?.streamUrl) || (available ? `/v1/tracks/${encodeURIComponent(id)}/audio` : null);
    const coverUrl = normalizeImageUrl(tr.coverUrl) || (albumId ? coverByAlbumId.get(albumId) ?? null : null);

    cloudTrackMetaRegistry.set(id, {
      trackId: id,
      artistId: str(tr.artistId) || null,
      albumId,
      streamPath,
      audioAvailable: available,
      audioStatus: status,
      contentType: str(audio?.contentType) || null,
      sizeBytes: num(audio?.sizeBytes) ?? 0,
      bitrateKbps: num(audio?.bitrateKbps),
      provider: str(audio?.provider) || null,
      license: str(tr.license) || null,
      sourceUrl: str(tr.sourceUrl) || null,
      coverUrl,
      updatedAt: num(tr.updatedAt) ?? Date.now()
    });

    const extRaw = asRecord(tr.externalIds);
    const externalIds: Record<string, string> = {};
    if (extRaw) {
      for (const [k, v] of Object.entries(extRaw)) {
        const val = str(v);
        if (k && val) externalIds[k] = val;
      }
    }
    tracks.push({
      track: {
        title,
        artists: artistList.length > 0 ? artistList : [primaryArtist],
        durationMs: num(tr.durationMs) ?? 0,
        trackNumber: num(tr.trackNumber) ?? 1,
        discNumber: num(tr.discNumber) ?? 1,
        explicit: Boolean(tr.explicit),
        isrc: str(tr.isrc) || null,
        mbid: null,
        providerId: id
      },
      albumTitle: str(tr.albumTitle) || 'Single',
      albumArtist: primaryArtist,
      albumProviderId: albumId,
      albumCoverUrl: coverUrl,
      year: num(tr.year),
      releaseDate: str(tr.releaseDate) || null,
      albumType: str(tr.albumType) || 'album',
      providerId: tr.inArchive === false ? 'external' : 'muify-cloud',
      genres: [],
      inArchive: tr.inArchive !== false,
      ...(Object.keys(externalIds).length > 0 ? { externalIds } : {})
    });
  }

  const topRaw = asRecord(obj.topResult);
  const topKind = topRaw ? str(topRaw.kind) : '';
  const topId = topRaw ? str(topRaw.id) : '';
  const topResult =
    (topKind === 'artist' || topKind === 'album' || topKind === 'track') && topId
      ? { kind: topKind as 'artist' | 'album' | 'track', id: topId }
      : null;
  const schemaVersion = num(obj.schemaVersion) ?? undefined;
  return {
    ...(schemaVersion !== undefined ? { schemaVersion } : {}),
    ...(topResult ? { topResult } : {}),
    artists,
    albums,
    tracks
  };
}

export function catalogHitToTrack(hit: CatalogTrackHit, existing?: Track | null): Track {
  const now = Date.now();
  const cloudId = hit.track.providerId || '';
  const meta = getCloudTrackMeta(cloudId);
  const localId = existing?.id || (cloudId ? cloudLocalTrackId(cloudId) : `t_${sha1Hex(`cat:${hit.albumArtist}|${hit.track.title}`).slice(0, 16)}`);
  const artist = hit.track.artists[0] || hit.albumArtist || existing?.artist || 'Unknown artist';
  const coverUrl = meta?.coverUrl || hit.albumCoverUrl || existing?.coverUrl || null;
  const available = Boolean(meta?.audioAvailable);
  const cloudLink: CloudTrackLink | null = cloudId
    ? {
        trackId: cloudId,
        artistId: meta?.artistId ?? existing?.cloud?.artistId ?? null,
        albumId: meta?.albumId ?? hit.albumProviderId ?? existing?.cloud?.albumId ?? null,
        streamPath: meta?.streamPath ?? existing?.cloud?.streamPath ?? (available ? `/v1/tracks/${encodeURIComponent(cloudId)}/audio` : null),
        audioAvailable: available || Boolean(existing?.cloud?.audioAvailable),
        audioStatus: meta?.audioStatus ?? existing?.cloud?.audioStatus ?? (available ? 'available' : 'none'),
        sha256: existing?.cloud?.sha256 ?? null,
        sizeBytes: meta?.sizeBytes ?? existing?.cloud?.sizeBytes ?? 0,
        downloadedAt: existing?.cloud?.downloadedAt ?? null,
        contentType: meta?.contentType ?? existing?.cloud?.contentType ?? null,
        provider: meta?.provider ?? existing?.cloud?.provider ?? null,
        license: meta?.license ?? existing?.cloud?.license ?? null,
        sourceUrl: meta?.sourceUrl ?? existing?.cloud?.sourceUrl ?? null,
        updatedAt: meta?.updatedAt ?? now
      }
    : existing?.cloud ?? null;

  return {
    id: localId,
    path: existing?.path || '',
    title: hit.track.title || existing?.title || 'Untitled',
    artist,
    album: hit.albumTitle || existing?.album || 'Single',
    albumArtist: hit.albumArtist || artist,
    trackNumber: hit.track.trackNumber ?? existing?.trackNumber ?? null,
    discNumber: hit.track.discNumber ?? existing?.discNumber ?? 1,
    year: hit.year ?? existing?.year ?? null,
    genre: hit.genres?.[0] ?? existing?.genre ?? null,
    durationMs: hit.track.durationMs || existing?.durationMs || 0,
    coverId: coverUrl || existing?.coverId || null,
    coverUrl,
    format: audioFormatFromMime(meta?.contentType ?? null) || existing?.format || (available ? 'MP3' : ''),
    bitrate: meta?.bitrateKbps ? meta.bitrateKbps * 1000 : existing?.bitrate ?? null,
    sampleRate: existing?.sampleRate ?? null,
    lyrics: existing?.lyrics ?? null,
    size: meta?.sizeBytes || existing?.size || 0,
    mtimeMs: existing?.mtimeMs || now,
    addedAt: existing?.addedAt || now,
    updatedAt: now,
    source: cloudId ? 'cloud' : 'catalog',
    cloud: cloudLink,
    isrc: hit.track.isrc ?? existing?.isrc ?? null,
    explicit: hit.track.explicit ?? existing?.explicit,
    license: meta?.license ?? existing?.license ?? null,
    sourceUrl: meta?.sourceUrl ?? existing?.sourceUrl ?? null
  };
}

export class WebCloudApi {
  private readonly searchCache = new MemoryTtlCache<CatalogSearchResult>();
  private readonly artistCache = new MemoryTtlCache<CloudArtistDetailPayload>();
  private activeSearchController: AbortController | null = null;
  private bearerToken: string | null = null;

  constructor(
    private baseUrl = '',
    private readonly fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  setBaseUrl(url: string): void {
    const next = url.replace(/\/+$/, '');
    if (next !== this.baseUrl) {
      this.baseUrl = next;
      this.searchCache.clear();
      this.artistCache.clear();
    }
  }

  setBearerToken(token: string | null): void {
    this.bearerToken = token || null;
  }

  getBearerToken(): string | null {
    return this.bearerToken;
  }

  private endpoint(pathname: string): string {
    return this.baseUrl ? `${this.baseUrl}${pathname}` : pathname;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const out: Record<string, string> = { Accept: 'application/json', ...extra };
    if (this.bearerToken) out.Authorization = `Bearer ${this.bearerToken}`;
    return out;
  }

  private async fetchJson(
    pathname: string,
    init: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal; auth?: boolean } = {}
  ): Promise<unknown> {
    const headers = init.auth === false ? { Accept: 'application/json' } : this.headers();
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await this.fetchImpl(this.endpoint(pathname), {
      method: init.method ?? 'GET',
      headers,
      credentials: init.auth === false ? 'omit' : 'include',
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal
    });
    if (!response.ok) {
      let code = response.status === 401 ? 'unauthorized' : response.status === 429 ? 'rate_limited' : `http_${response.status}`;
      let msg = '';
      try {
        const parsed = (await response.json()) as { error?: { code?: string; message?: string } };
        if (parsed?.error?.code) code = parsed.error.code;
        if (parsed?.error?.message) msg = parsed.error.message;
      } catch {
        // ignore non-JSON error body
      }
      throw makeCloudError(response.status, code, msg);
    }
    return response.json();
  }

  async fetchStats(): Promise<CloudStats | null> {
    const raw = await this.fetchJson('/v1/stats', { auth: false });
    return sanitizeCloudStats(raw);
  }

  async searchCatalog(query: string): Promise<CatalogSearchResult> {
    const clean = query.trim().slice(0, 80);
    if (clean.length < 2) {
      return { artists: [], albums: [], tracks: [] };
    }
    const cacheKey = clean.toLowerCase();
    const cached = this.searchCache.get(cacheKey);
    if (cached) return cached;

    if (this.activeSearchController) {
      this.activeSearchController.abort();
    }
    const controller = new AbortController();
    this.activeSearchController = controller;

    try {
      const qs = new URLSearchParams({ q: clean, type: 'all', limit: '20' });
      const raw = await this.fetchJson(`/v1/search?${qs.toString()}`, {
        signal: controller.signal,
        auth: false
      });
      const result = normalizeCloudSearchResponse(raw);
      this.searchCache.set(cacheKey, result);
      return result;
    } finally {
      if (this.activeSearchController === controller) {
        this.activeSearchController = null;
      }
    }
  }

  async discoverArtists(
    artists: Array<{
      name: string;
      albumTitle?: string;
      trackTitle?: string;
      externalIds?: Record<string, string>;
    }>,
    csrfToken?: string | null
  ): Promise<void> {
    const cleaned = artists.filter((a) => a.name && a.name.trim());
    if (cleaned.length === 0) return;
    try {
      const headers = this.headers({ 'Content-Type': 'application/json' });
      if (csrfToken) headers['X-Muify-CSRF'] = csrfToken;
      await this.fetchImpl(this.endpoint('/v1/search/discover'), {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ artists: cleaned })
      });
    } catch {
      // Best-effort background discovery; ignore 401/404/405/network errors.
    }
  }

  async fetchArtistDetail(
    artistId: string,
    options?: { name?: string; bypassCache?: boolean }
  ): Promise<CloudArtistDetailPayload | null> {
    const cleanId = artistId.trim();
    const nameHint = options?.name?.trim() || '';
    if (!cleanId && !nameHint) return null;
    const cacheKey = cleanId || `name:${nameHint.toLowerCase()}`;
    if (!options?.bypassCache) {
      const cached = this.artistCache.get(cacheKey);
      if (cached) return cached;
    }

    const qs = new URLSearchParams();
    if (nameHint) qs.set('name', nameHint);
    const detailPath = `/v1/artists/${encodeURIComponent(cleanId || `ar-lookup`)}${qs.toString() ? `?${qs.toString()}` : ''}`;
    const detailRaw = await this.fetchJson(detailPath, { auth: false });
    const detail = asRecord(detailRaw) ?? {};
    const artistObj = asRecord(detail.artist) ?? detail;
    const resolvedId = str(artistObj.id || artistObj._id) || cleanId;
    const name = unescapeHtml(str(artistObj.name)) || unescapeHtml(nameHint) || 'Unknown artist';
    const tracksRaw = resolvedId
      ? await this.fetchJson(`/v1/artists/${encodeURIComponent(resolvedId)}/tracks?limit=250`, { auth: false }).catch(
          () => ({ items: [] })
        )
      : { items: [] };
    const rawAlbums = Array.isArray(detail.albums) ? detail.albums : [];
    const albumsByKey = new Map<string, CatalogAlbum>();
    const coverByAlbumId = new Map<string, string>();
    for (const item of rawAlbums) {
      const al = asRecord(item);
      if (!al) continue;
      const id = str(al.id || al._id);
      const title = unescapeHtml(str(al.title));
      if (!id || !title) continue;
      const coverUrl = normalizeImageUrl(al.coverUrl);
      if (coverUrl) coverByAlbumId.set(id, coverUrl);
      const mappedAlbum: CatalogAlbum = {
        providerId: 'muify-cloud',
        providerItemId: id,
        title,
        artistName: name,
        year: num(al.year),
        releaseDate: str(al.releaseDate) || null,
        albumType: str(al.albumType) || 'album',
        coverUrl,
        trackCount: num(al.trackCount),
        label: str(al.label) || null,
        genres: Array.isArray(al.genres) ? al.genres.map((g) => str(g)).filter(Boolean) : [],
        tags: [],
        mbid: null,
        description: null,
        sourceUrl: null,
        externalIds: { muifyCloudArtistId: resolvedId },
        tracks: [],
        sources: ['muify-cloud']
      };
      const akey = canonicalAlbumTitleKey(title) || id;
      const existing = albumsByKey.get(akey);
      if (!existing) {
        albumsByKey.set(akey, mappedAlbum);
      } else {
        const exScore = (existing.trackCount ?? 0) * 10 + (existing.coverUrl ? 2 : 0) + (/\s*[-–—]\s*(single|ep)$/i.test(existing.title) ? 0 : 1);
        const newScore = (mappedAlbum.trackCount ?? 0) * 10 + (mappedAlbum.coverUrl ? 2 : 0) + (/\s*[-–—]\s*(single|ep)$/i.test(mappedAlbum.title) ? 0 : 1);
        if (newScore > exScore) {
          albumsByKey.set(akey, {
            ...mappedAlbum,
            coverUrl: mappedAlbum.coverUrl || existing.coverUrl,
            year: mappedAlbum.year || existing.year
          });
        } else if (!existing.coverUrl && mappedAlbum.coverUrl) {
          existing.coverUrl = mappedAlbum.coverUrl;
        }
      }
    }
    const albums = Array.from(albumsByKey.values());

    const tracksContainer = asRecord(tracksRaw) ?? {};
    const tracksByKey = new Map<string, CatalogTrackHit>();
    for (const hit of normalizeCloudSearchResponse({ tracks: tracksContainer.items ?? [] }).tracks) {
      const cloudId = hit.track.providerId || '';
      const meta = getCloudTrackMeta(cloudId);
      const coverUrl = hit.albumCoverUrl || (meta?.albumId ? coverByAlbumId.get(meta.albumId) ?? null : null);
      if (meta && coverUrl && !meta.coverUrl) {
        cloudTrackMetaRegistry.set(cloudId, { ...meta, coverUrl });
      }
      const enrichedHit = { ...hit, albumTitle: unescapeHtml(hit.albumTitle), albumCoverUrl: coverUrl };
      const tkey = `${hit.albumProviderId || canonicalAlbumTitleKey(hit.albumTitle)}|${canonicalTrackTitleKey(hit.track.title)}`;
      const existing = tracksByKey.get(tkey);
      if (!existing) {
        tracksByKey.set(tkey, enrichedHit);
      } else {
        const exMeta = getCloudTrackMeta(existing.track.providerId);
        const exScore = (exMeta?.audioAvailable ? 10 : 0) + (exMeta?.bitrateKbps ?? 0) / 1000 + (existing.track.durationMs > 0 ? 1 : 0);
        const newScore = (meta?.audioAvailable ? 10 : 0) + (meta?.bitrateKbps ?? 0) / 1000 + (enrichedHit.track.durationMs > 0 ? 1 : 0);
        if (newScore > exScore) tracksByKey.set(tkey, enrichedHit);
      }
    }
    const normalizedTracks = Array.from(tracksByKey.values());

    const payload: CloudArtistDetailPayload = {
      id: resolvedId,
      name,
      bio: str(artistObj.bio) || str(artistObj.shortBio) || null,
      imageUrl: normalizeImageUrl(artistObj.imageUrl),
      genres: Array.isArray(artistObj.genres) ? artistObj.genres.map((g) => str(g)).filter(Boolean) : [],
      country: str(artistObj.country) || null,
      formedYear: num(artistObj.formedYear),
      members: Array.isArray(artistObj.members) ? artistObj.members.map((m) => str(m)).filter(Boolean) : [],
      albums,
      tracks: normalizedTracks
    };
    if (payload.albums.length > 0 || payload.tracks.length > 0) {
      this.artistCache.set(cacheKey, payload);
      if (resolvedId && resolvedId !== cacheKey) this.artistCache.set(resolvedId, payload);
    }
    return payload;
  }

  async createRequest(body: {
    kind: 'track' | 'album' | 'artist';
    trackId?: string;
    albumId?: string;
    artistId?: string;
    title?: string;
    artist?: string;
    album?: string;
  }): Promise<{ ok: boolean; requestId: string; queued: number; alreadyQueued: number; alreadyAvailable: number; message: string; code?: string }> {
    try {
      const data = asRecord(await this.fetchJson('/v1/requests', { method: 'POST', body }));
      const queued = num(data?.queued) ?? 0;
      const alreadyQueued = num(data?.alreadyQueued) ?? 0;
      const alreadyAvailable = num(data?.alreadyAvailable) ?? 0;
      const requestId = str(data?.requestId) || `req_${Date.now()}`;
      const message =
        alreadyAvailable > 0 && queued === 0
          ? 'Already available in the Cloud Archive.'
          : queued > 0
            ? 'Queued in the Cloud Archive.'
            : 'Request sent to the Cloud Archive.';
      return { ok: true, requestId, queued, alreadyQueued, alreadyAvailable, message };
    } catch (err) {
      const cloudErr = err as Partial<CloudApiError>;
      return {
        ok: false,
        requestId: '',
        queued: 0,
        alreadyQueued: 0,
        alreadyAvailable: 0,
        code: cloudErr.code || 'request_failed',
        message: cloudErr.message || 'Could not send request to the Cloud Archive.'
      };
    }
  }

  async downloadTrack(
    cloudTrackId: string,
    suggestedName: string
  ): Promise<
    | { mode: 'blob'; blob: Blob; contentType: string; fileName: string; sizeBytes: number }
    | { mode: 'redirect'; url: string; fileName: string }
  > {
    const path = `/v1/tracks/${encodeURIComponent(cloudTrackId)}/download`;
    const url = this.endpoint(path);
    const safeName = suggestedName.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').trim() || `${cloudTrackId}.mp3`;

    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers: this.headers(),
        credentials: 'include',
        redirect: 'follow'
      });
      if (!response.ok) {
        let code = response.status === 401 ? 'unauthorized' : response.status === 429 ? 'rate_limited' : `http_${response.status}`;
        let msg = '';
        try {
          const parsed = (await response.json()) as { error?: { code?: string; message?: string } };
          if (parsed?.error?.code) code = parsed.error.code;
          if (parsed?.error?.message) msg = parsed.error.message;
        } catch {
          // ignore
        }
        throw makeCloudError(response.status, code, msg);
      }
      const contentType = response.headers.get('content-type') || 'audio/mpeg';
      const blob = await response.blob();
      if (contentType.includes('text/html') || contentType.includes('application/json') || blob.size === 0) {
        throw makeCloudError(502, 'invalid_audio', 'Server returned an invalid audio response.');
      }
      const ext = contentType.includes('flac') ? '.flac' : contentType.includes('ogg') ? '.ogg' : contentType.includes('mp4') ? '.m4a' : '.mp3';
      const fileName = /\.(mp3|flac|m4a|ogg|opus|wav|webm)$/i.test(safeName) ? safeName : `${safeName}${ext}`;
      return { mode: 'blob', blob, contentType, fileName, sizeBytes: blob.size };
    } catch (err) {
      if (err && typeof err === 'object' && 'status' in err && typeof (err as CloudApiError).status === 'number') {
        throw err;
      }
      if (this.bearerToken) {
        throw makeCloudError(0, 'cors_blocked', 'Browser could not read the cross-origin audio file with API key auth.');
      }
      return { mode: 'redirect', url, fileName: safeName };
    }
  }
}

export function triggerBrowserDownload(url: string, fileName: string): void {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => anchor.remove(), 250);
}
