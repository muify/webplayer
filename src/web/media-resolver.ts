import { audioGet, coverGet } from './idb';
import type { Track } from '../shared/types';

/**
 * Browser media resolver replacing Electron's `muify://` custom protocol.
 * - Bundled starter assets resolve directly to `./assets/...`.
 * - Downloaded/imported tracks resolve to cached Blob object URLs from IndexedDB.
 * - Cloud Archive tracks resolve to `/v1/tracks/{id}/audio` (same-origin cookie auth
 *   or authenticated Blob fetch when using a Bearer `mfy_` API key).
 */

const objectUrlCache = new Map<string, string>();
const coverUrlCache = new Map<string, string>();
const trackRegistry = new Map<string, Track>();

let apiBaseUrl = '';
let authBearerToken: string | null = null;
let onTrackResolverHook: ((trackId: string) => Track | null) | null = null;

export function configureMediaResolver(opts: {
  baseUrl?: string;
  token?: string | null;
  getTrack?: (trackId: string) => Track | null;
}): void {
  if (opts.baseUrl !== undefined) {
    apiBaseUrl = opts.baseUrl.replace(/\/+$/, '');
  }
  if (opts.token !== undefined) {
    authBearerToken = opts.token || null;
  }
  if (opts.getTrack) {
    onTrackResolverHook = opts.getTrack;
  }
}

export function getMediaApiBase(): string {
  return apiBaseUrl;
}

export function getMediaBearerToken(): string | null {
  return authBearerToken;
}

export function registerTracksForMedia(tracks: Track[] | Record<string, Track>): void {
  const list = Array.isArray(tracks) ? tracks : Object.values(tracks);
  for (const track of list) {
    trackRegistry.set(track.id, track);
  }
}

export function registerTrackForMedia(track: Track): void {
  trackRegistry.set(track.id, track);
}

export function unregisterTrackMediaUrl(trackId: string): void {
  const existing = objectUrlCache.get(trackId);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // ignore
    }
    objectUrlCache.delete(trackId);
  }
}

export function setCachedAudioBlobUrl(trackId: string, blob: Blob): string {
  unregisterTrackMediaUrl(trackId);
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(trackId, url);
  return url;
}

export function setCachedCoverBlobUrl(coverId: string, blob: Blob): string {
  const existing = coverUrlCache.get(coverId);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // ignore
    }
  }
  const url = URL.createObjectURL(blob);
  coverUrlCache.set(coverId, url);
  return url;
}

export function isDirectHttpOrDataUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^(https?:\/\/|data:|blob:|\.\/|\/)/i.test(value);
}

export function getCloudStreamEndpoint(track: Track | null | undefined): string | null {
  if (!track?.cloud) return null;
  const rawStream = track.cloud.streamPath?.trim();
  const cloudId = track.cloud.trackId?.trim();
  const path =
    rawStream && rawStream.startsWith('/') && !rawStream.startsWith('//')
      ? rawStream
      : cloudId
        ? `/v1/tracks/${encodeURIComponent(cloudId)}/audio`
        : null;
  if (!path) return null;
  if (apiBaseUrl) {
    return `${apiBaseUrl}${path}`;
  }
  return path;
}

export function getCloudDownloadEndpoint(track: Track | null | undefined): string | null {
  if (!track?.cloud) return null;
  const cloudId = track.cloud.trackId?.trim();
  if (!cloudId) return null;
  const path = `/v1/tracks/${encodeURIComponent(cloudId)}/download`;
  return apiBaseUrl ? `${apiBaseUrl}${path}` : path;
}

export function resolveCoverUrl(coverId: string | null | undefined): string | null {
  if (!coverId) return null;
  if (isDirectHttpOrDataUrl(coverId)) return coverId;
  return coverUrlCache.get(coverId) ?? null;
}

export async function resolveCoverUrlAsync(coverId: string | null | undefined): Promise<string | null> {
  const sync = resolveCoverUrl(coverId);
  if (sync) return sync;
  if (!coverId) return null;
  const stored = await coverGet(coverId);
  if (!stored) return null;
  return setCachedCoverBlobUrl(coverId, stored.blob);
}

export function resolveAudioUrlSync(trackId: string, track?: Track | null): string | null {
  const cached = objectUrlCache.get(trackId);
  if (cached) return cached;
  const resolved = track ?? onTrackResolverHook?.(trackId) ?? trackRegistry.get(trackId) ?? null;
  if (!resolved) return null;
  if (resolved.path && isDirectHttpOrDataUrl(resolved.path)) {
    return resolved.path;
  }
  return getCloudStreamEndpoint(resolved);
}

export async function resolveAudioUrl(
  trackId: string,
  track?: Track | null
): Promise<{ url: string; isCrossOriginStream: boolean; isLocalBlob: boolean } | null> {
  const cached = objectUrlCache.get(trackId);
  if (cached) {
    return { url: cached, isCrossOriginStream: false, isLocalBlob: true };
  }

  const stored = await audioGet(trackId);
  if (stored?.blob) {
    const url = setCachedAudioBlobUrl(trackId, stored.blob);
    return { url, isCrossOriginStream: false, isLocalBlob: true };
  }

  const resolved = track ?? onTrackResolverHook?.(trackId) ?? trackRegistry.get(trackId) ?? null;
  if (!resolved) return null;

  if (resolved.path && isDirectHttpOrDataUrl(resolved.path)) {
    const isRemote = /^https?:\/\//i.test(resolved.path) && !isSameOrigin(resolved.path);
    return { url: resolved.path, isCrossOriginStream: isRemote, isLocalBlob: false };
  }

  const cloudUrl = getCloudStreamEndpoint(resolved);
  if (!cloudUrl) return null;

  if (authBearerToken) {
    const response = await fetch(cloudUrl, {
      headers: { Authorization: `Bearer ${authBearerToken}` },
      redirect: 'follow'
    });
    if (!response.ok) {
      const errCode = await extractErrorCode(response);
      const err = new Error(errCode || `HTTP ${response.status}`);
      (err as Error & { status?: number; code?: string }).status = response.status;
      (err as Error & { status?: number; code?: string }).code = errCode;
      throw err;
    }
    const blob = await response.blob();
    const blobUrl = setCachedAudioBlobUrl(trackId, blob);
    return { url: blobUrl, isCrossOriginStream: false, isLocalBlob: true };
  }

  // Same-origin cookie mode: `<audio>` sends the HttpOnly `muify_session` cookie automatically
  // and follows the 307 redirect straight to S3 so zero audio bytes stream through Node/Caddy.
  return { url: cloudUrl, isCrossOriginStream: true, isLocalBlob: false };
}

export function isCloudRedirectStream(track: Track | null | undefined): boolean {
  if (!track?.cloud?.audioAvailable) return false;
  if (objectUrlCache.has(track.id)) return false;
  if (track.path && isDirectHttpOrDataUrl(track.path)) return false;
  return Boolean(getCloudStreamEndpoint(track));
}

function isSameOrigin(url: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

async function extractErrorCode(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: { code?: string; message?: string } };
    return data?.error?.code || data?.error?.message || `http_${response.status}`;
  } catch {
    return `http_${response.status}`;
  }
}

export function resetMediaResolverForTests(): void {
  for (const url of objectUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  objectUrlCache.clear();
  for (const url of coverUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  coverUrlCache.clear();
  trackRegistry.clear();
  apiBaseUrl = '';
  authBearerToken = null;
  onTrackResolverHook = null;
}
