import { archiveTrackLocalId } from '../shared/archive';
import type { ArchiveItem, ArchiveSearchItem, ArchiveTrack } from '../shared/archive';
import type { LyricLine, LyricsResult } from '../shared/catalog';
import { lyricsGet, lyricsPut } from './idb';

/**
 * Browser-direct clients for optional legal sources:
 * - Internet Archive (`archive.org`) CC/PD audio search & release inspection
 * - LRCLIB (`lrclib.net`) synced/plain lyrics with IndexedDB cache
 */

const IA_SEARCH_URL = 'https://archive.org/advancedsearch.php';
const IA_META_URL = 'https://archive.org/metadata/';
const AUDIO_EXT_RE = /\.(mp3|flac|ogg|opus|m4a|wav)$/i;
const LYRICS_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function shortLicenseLabel(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('publicdomain/zero') || lower.includes('cc0')) return 'CC0';
  if (lower.includes('publicdomain')) return 'Public Domain';
  if (lower.includes('by-nc-sa')) return 'CC BY-NC-SA';
  if (lower.includes('by-nc-nd')) return 'CC BY-NC-ND';
  if (lower.includes('by-nc')) return 'CC BY-NC';
  if (lower.includes('by-sa')) return 'CC BY-SA';
  if (lower.includes('by/')) return 'CC BY';
  return 'Creative Commons';
}

function parseSyncedLyrics(raw: string | null | undefined): LyricLine[] {
  if (!raw) return [];
  const lines: LyricLine[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const match = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/.exec(line.trim());
    if (!match) continue;
    const min = Number.parseInt(match[1], 10);
    const sec = Number.parseInt(match[2], 10);
    const frac = match[3] ? Number.parseInt(match[3].padEnd(3, '0').slice(0, 3), 10) : 0;
    const timeMs = (min * 60 + sec) * 1000 + frac;
    lines.push({ timeMs, text: match[4].trim() });
  }
  return lines;
}

export async function searchInternetArchive(
  query: string,
  options: { page?: number; rows?: number } = {}
): Promise<ArchiveSearchItem[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const rows = Math.max(1, Math.min(25, options.rows ?? 10));
  const page = Math.max(1, options.page ?? 1);
  const lucene = `(${clean.replace(/["()]/g, ' ')}) AND mediatype:audio AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)`;
  const qs = new URLSearchParams({
    q: lucene,
    'fl[]': 'identifier,title,creator,year,licenseurl,downloads',
    rows: String(rows),
    page: String(page),
    output: 'json'
  });
  const response = await fetch(`${IA_SEARCH_URL}?${qs.toString()}`, { credentials: 'omit' });
  if (!response.ok) throw new Error(`Internet Archive returned HTTP ${response.status}`);
  const data = (await response.json()) as {
    response?: { docs?: Array<Record<string, unknown>> };
  };
  const docs = Array.isArray(data.response?.docs) ? data.response!.docs : [];
  const items: ArchiveSearchItem[] = [];
  for (const doc of docs) {
    const identifier = typeof doc.identifier === 'string' ? doc.identifier : '';
    const title = typeof doc.title === 'string' ? doc.title : identifier;
    if (!identifier) continue;
    const creatorRaw = doc.creator;
    const creator = Array.isArray(creatorRaw) ? String(creatorRaw[0] ?? '') : typeof creatorRaw === 'string' ? creatorRaw : '';
    const yearNum = typeof doc.year === 'number' ? doc.year : typeof doc.year === 'string' ? Number.parseInt(doc.year, 10) : NaN;
    const licenseUrl = typeof doc.licenseurl === 'string' ? doc.licenseurl : null;
    items.push({
      identifier,
      title,
      creator: creator || 'Unknown creator',
      year: Number.isFinite(yearNum) ? yearNum : null,
      licenseUrl,
      licenseLabel: licenseUrl ? shortLicenseLabel(licenseUrl) : 'Open license',
      coverUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
      downloads: typeof doc.downloads === 'number' ? doc.downloads : 0,
      pageUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`
    });
  }
  return items;
}

export async function getInternetArchiveItem(identifier: string): Promise<ArchiveItem> {
  const cleanId = identifier.trim();
  const response = await fetch(`${IA_META_URL}${encodeURIComponent(cleanId)}`, { credentials: 'omit' });
  if (!response.ok) throw new Error(`Internet Archive item returned HTTP ${response.status}`);
  const data = (await response.json()) as {
    metadata?: Record<string, unknown>;
    files?: Array<Record<string, unknown>>;
  };
  const meta = data.metadata ?? {};
  const files = Array.isArray(data.files) ? data.files : [];
  const licenseUrl = typeof meta.licenseurl === 'string' ? meta.licenseurl : null;
  const licenseLabel = licenseUrl ? shortLicenseLabel(licenseUrl) : 'Creative Commons';
  const coverUrl = `https://archive.org/services/img/${encodeURIComponent(cleanId)}`;
  const pageUrl = `https://archive.org/details/${encodeURIComponent(cleanId)}`;
  const creator = typeof meta.creator === 'string' ? meta.creator : 'Unknown creator';
  const tracks: ArchiveTrack[] = [];
  const seenTitles = new Set<string>();
  let truncated = false;
  for (const file of files) {
    const name = typeof file.name === 'string' ? file.name : '';
    if (!name || !AUDIO_EXT_RE.test(name)) continue;
    const rawTitle = (typeof file.title === 'string' && file.title.trim()) || name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    const key = rawTitle.toLowerCase();
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    if (tracks.length >= 80) {
      truncated = true;
      break;
    }
    const lenRaw = typeof file.length === 'string' ? Number.parseFloat(file.length) : typeof file.length === 'number' ? file.length : 0;
    const sizeRaw = typeof file.size === 'string' ? Number.parseInt(file.size, 10) : typeof file.size === 'number' ? file.size : 0;
    const artist = typeof file.creator === 'string' && file.creator.trim() ? file.creator.trim() : creator;
    tracks.push({
      id: archiveTrackLocalId(cleanId, name),
      title: rawTitle,
      artists: [artist],
      durationMs: Number.isFinite(lenRaw) && lenRaw > 0 ? Math.round(lenRaw * 1000) : 0,
      trackNumber: typeof file.track === 'string' ? Number.parseInt(file.track, 10) || null : null,
      fileName: name,
      downloadUrl: `https://archive.org/download/${encodeURIComponent(cleanId)}/${encodeURIComponent(name)}`,
      sizeBytes: Number.isFinite(sizeRaw) && sizeRaw > 0 ? sizeRaw : 0,
      coverUrl,
      licenseUrl,
      license: licenseLabel,
      sourceUrl: pageUrl,
      attribution: `${artist} — ${typeof meta.title === 'string' ? meta.title : cleanId} (${licenseLabel})`
    });
  }
  return {
    identifier: cleanId,
    title: typeof meta.title === 'string' ? meta.title : cleanId,
    creator,
    description: typeof meta.description === 'string' ? meta.description.replace(/<[^>]+>/g, '').slice(0, 600) : '',
    year: typeof meta.year === 'string' ? Number.parseInt(meta.year, 10) || null : typeof meta.year === 'number' ? meta.year : null,
    licenseUrl,
    licenseLabel,
    coverUrl,
    pageUrl,
    tracks,
    truncated
  };
}

export async function fetchLyricsCached(artist: string, title: string, album?: string, durationMs?: number): Promise<LyricsResult | null> {
  const cleanArtist = artist.trim();
  const cleanTitle = title.trim();
  if (!cleanArtist || !cleanTitle) return null;
  const cacheKey = `${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}`;
  const cached = await lyricsGet(cacheKey);
  if (cached && Date.now() - cached.savedAt < LYRICS_TTL_MS) {
    return (cached.value as LyricsResult | null) ?? null;
  }

  try {
    const qs = new URLSearchParams({ artist_name: cleanArtist, track_name: cleanTitle });
    if (album) qs.set('album_name', album);
    if (durationMs && durationMs > 0) qs.set('duration', String(Math.round(durationMs / 1000)));
    const response = await fetch(`https://lrclib.net/api/get?${qs.toString()}`, { credentials: 'omit' });
    if (!response.ok) {
      await lyricsPut({ key: cacheKey, value: null, savedAt: Date.now() });
      return null;
    }
    const data = (await response.json()) as {
      plainLyrics?: string | null;
      syncedLyrics?: string | null;
      instrumental?: boolean;
    };
    const result: LyricsResult = {
      synced: parseSyncedLyrics(data.syncedLyrics),
      plain: data.plainLyrics || '',
      instrumental: Boolean(data.instrumental)
    };
    await lyricsPut({ key: cacheKey, value: result, savedAt: Date.now() });
    return result;
  } catch {
    return null;
  }
}
