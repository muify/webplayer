/** Pure torrent helpers: bencode inspection, magnet parsing, quality ranking and task types. */

export type TorrentQuality = 'hi_res' | 'lossless' | 'high' | 'mp3' | 'other' | 'unknown';

export interface TorrentSearchHit {
  id: string;
  providerId: string;
  providerName: string;
  title: string;
  infoHash: string;
  magnetUri: string;
  sizeBytes: number;
  seeders: number | null;
  leechers: number | null;
  quality: TorrentQuality;
  sourceUrl: string | null;
  publishedAt: number | null;
  category: string;
}

export interface TorrentSearchResult {
  hits: TorrentSearchHit[];
  errors: string[];
}

export interface TorrentFileEntry {
  index: number;
  path: string;
  sizeBytes: number;
  audio: boolean;
}

export interface TorrentPreview {
  name: string;
  files: TorrentFileEntry[];
  totalBytes: number;
  trackers: string[];
  urlSeeds: string[];
}

export type TorrentTaskStatus =
  | 'fetching'
  | 'downloading'
  | 'paused'
  | 'importing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface TorrentTask {
  id: string;
  name: string;
  infoHash: string | null;
  sourceKind: 'magnet' | 'torrent' | 'url';
  sourceUri: string;
  savedTorrentPath: string | null;
  originLabel: string;
  status: TorrentTaskStatus;
  totalBytes: number;
  downloadedBytes: number;
  downloadSpeed: number;
  peers: number;
  files: TorrentFileEntry[];
  selectedIndices: number[];
  saveDir: string;
  error: string | null;
  importedTrackIds: string[];
  licenseLabel?: string | null;
  attribution?: string | null;
  sourcePageUrl?: string | null;
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface TorrentState {
  version: 1;
  tasks: TorrentTask[];
}

export function defaultTorrentState(): TorrentState {
  return { version: 1, tasks: [] };
}

export const TORRENT_AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'wav', 'webm', 'm4b']);

export const PUBLIC_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.dler.org:6969/announce'
];

// ---------------------------------------------------------------------------
// Magnets
// ---------------------------------------------------------------------------

function base32ToHex(raw: string): string | null {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let buffer = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (const ch of raw.toUpperCase()) {
    const value = alphabet.indexOf(ch);
    if (value < 0) return null;
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 0xff);
    }
  }
  if (bytes.length !== 20) return null;
  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function extractMagnetInfoHash(magnet: string): string | null {
  if (typeof magnet !== 'string') return null;
  const trimmed = magnet.trim();
  if (!/^magnet:\?/i.test(trimmed)) return null;
  const match = /(?:^|[?&])xt=urn(?:%3A|:)btih(?:%3A|:)([A-Za-z0-9]+)/i.exec(trimmed);
  if (!match) return null;
  const raw = match[1];
  if (raw.length === 40) {
    const lower = raw.toLowerCase();
    return /^[0-9a-f]{40}$/.test(lower) ? lower : null;
  }
  if (raw.length === 32) return base32ToHex(raw);
  return null;
}

export function isValidMagnetUri(magnet: string): boolean {
  return extractMagnetInfoHash(magnet) !== null;
}

export function magnetDisplayName(magnet: string): string {
  const match = /(?:^|[?&])dn=([^&]+)/i.exec(magnet);
  if (match?.[1]) {
    try {
      const decoded = decodeURIComponent(match[1].replace(/\+/g, '%2B')).trim();
      if (decoded) return decoded.slice(0, 120);
    } catch {
      // fall through
    }
  }
  const hash = extractMagnetInfoHash(magnet);
  return hash ? `Torrent ${hash.slice(0, 12)}…` : 'Magnet download';
}

export function buildMagnet(infoHash: string, name: string): string {
  const hash = infoHash.trim().toLowerCase();
  const parts = [`magnet:?xt=urn:btih:${hash}`, `dn=${encodeURIComponent(name.trim())}`];
  for (const tracker of PUBLIC_TRACKERS) parts.push(`tr=${encodeURIComponent(tracker)}`);
  return parts.join('&');
}

// ---------------------------------------------------------------------------
// Bencode + .torrent inspection
// ---------------------------------------------------------------------------

export function decodeBencode(input: Buffer | Uint8Array): unknown {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  let index = 0;
  function value(depth: number): unknown {
    if (depth > 32 || index >= bytes.length) throw new Error('Invalid bencode');
    const ch = String.fromCharCode(bytes[index]);
    if (ch === 'i') {
      index += 1;
      const end = bytes.indexOf(0x65, index);
      if (end < 0) throw new Error('Unterminated integer');
      const text = bytes.toString('ascii', index, end);
      if (!/^-?\d+$/.test(text)) throw new Error('Invalid integer');
      index = end + 1;
      return Number(text);
    }
    if (ch === 'l') {
      index += 1;
      const items: unknown[] = [];
      while (index < bytes.length && bytes[index] !== 0x65) items.push(value(depth + 1));
      if (index >= bytes.length) throw new Error('Unterminated list');
      index += 1;
      return items;
    }
    if (ch === 'd') {
      index += 1;
      const result: Record<string, unknown> = {};
      while (index < bytes.length && bytes[index] !== 0x65) {
        const key = value(depth + 1);
        if (typeof key !== 'string') throw new Error('Invalid dictionary key');
        result[key] = value(depth + 1);
      }
      if (index >= bytes.length) throw new Error('Unterminated dictionary');
      index += 1;
      return result;
    }
    if (ch >= '0' && ch <= '9') {
      const colon = bytes.indexOf(0x3a, index);
      if (colon < 0) throw new Error('Invalid string length');
      const length = Number(bytes.toString('ascii', index, colon));
      if (!Number.isInteger(length) || length < 0 || colon + 1 + length > bytes.length) {
        throw new Error('Invalid string length');
      }
      const raw = bytes.subarray(colon + 1, colon + 1 + length);
      index = colon + 1 + length;
      return raw.toString('utf8');
    }
    throw new Error('Unexpected bencode token');
  }
  return value(0);
}

export function isTorrentAudioPath(filePath: string): boolean {
  const name = filePath.split('/').pop() ?? filePath;
  if (name.startsWith('._') || name.startsWith('.')) return false;
  const dot = name.lastIndexOf('.');
  if (dot < 0) return false;
  return TORRENT_AUDIO_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

function stringList(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(stringList);
  return [];
}

export function inspectTorrentBytes(bytes: Buffer): TorrentPreview {
  if (!bytes || bytes.length === 0) throw new Error("That file isn't a valid .torrent.");
  let root: unknown;
  try {
    root = decodeBencode(bytes);
  } catch {
    throw new Error("That file isn't a valid .torrent.");
  }
  if (!root || typeof root !== 'object' || Array.isArray(root)) throw new Error("That file isn't a valid .torrent.");
  const info = (root as Record<string, unknown>).info;
  if (!info || typeof info !== 'object' || Array.isArray(info)) throw new Error("That file isn't a valid .torrent.");
  const infoRecord = info as Record<string, unknown>;
  const name = typeof infoRecord.name === 'string' && infoRecord.name.trim() ? infoRecord.name.trim() : 'Torrent';
  const rawFiles: Array<{ path: string; size: number }> = [];
  if (Array.isArray(infoRecord.files)) {
    for (const entry of infoRecord.files) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const file = entry as Record<string, unknown>;
      const segments = Array.isArray(file.path) ? file.path.map((segment) => String(segment)) : [];
      const filePath = segments.filter(Boolean).join('/');
      if (!filePath) continue;
      const size = typeof file.length === 'number' && Number.isFinite(file.length) ? Math.max(0, Math.trunc(file.length)) : 0;
      rawFiles.push({ path: filePath, size });
    }
  } else if (typeof infoRecord.length === 'number') {
    rawFiles.push({ path: name, size: Math.max(0, Math.trunc(infoRecord.length)) });
  }
  if (rawFiles.length === 0) throw new Error("That .torrent doesn't contain any files.");
  const files: TorrentFileEntry[] = rawFiles.map((file, index) => ({
    index,
    path: file.path,
    sizeBytes: file.size,
    audio: isTorrentAudioPath(file.path)
  }));
  const rootRecord = root as Record<string, unknown>;
  const trackers = new Set<string>();
  for (const tracker of stringList(rootRecord.announce)) trackers.add(tracker);
  const announceList = rootRecord['announce-list'];
  if (Array.isArray(announceList)) {
    for (const tier of announceList) for (const tracker of stringList(tier)) trackers.add(tracker);
  } else {
    for (const tracker of stringList(announceList)) trackers.add(tracker);
  }
  const urlSeeds = [...new Set([...stringList(rootRecord['url-list']), ...stringList(rootRecord.httpseeds)])].filter(
    (url) => /^https?:\/\//i.test(url)
  );
  return {
    name,
    files,
    totalBytes: files.reduce((sum, file) => sum + file.sizeBytes, 0),
    trackers: [...trackers].filter((tracker) => /^(?:https?|udp):\/\//i.test(tracker)),
    urlSeeds
  };
}

// ---------------------------------------------------------------------------
// Quality classification and ranking
// ---------------------------------------------------------------------------

const HI_RES_RE = /\b(24\s*[-/]?\s*(?:bit|\d{2,3})|(?:88|96|176|192)\s*k(?:hz)?|hi-?res|high[- ]resolution|dsd|dsf|dff|dxd|mqa|sacd)\b/i;
const LOSSLESS_RE = /\b(flac|alac|ape|wav|pcm|aiff?|lossless|cd rip|cd-rip|eac|cue)\b/i;
const HIGH_RE = /\b(320|v0|v2|256|aac|m4a|ogg|opus)\b/i;
const MP3_RE = /\b(mp3|128|192|64\s*kbps)\b/i;
const VIDEO_OR_BOOK_RE = /\b(1080p|2160p|720p|x264|x265|bluray|web-?dl|hdtv|dvdrip|epub|mobi|pdf|cbr|cbz)\b/i;
const SUSPICIOUS_RE = /\.(exe|apk|dmg|msi|bat|cmd|scr|jar|m2v|mpg|mpeg|avi|mkv|mov|wmv|flv|vob|iso)\b|\bdownloader\b|\bcrack(?:ed|s)?\b|\bkeygen\b|\bserial key\b|\btrainer\b/i;

export function isJunkTorrentTitle(title: string): boolean {
  return SUSPICIOUS_RE.test(title);
}

export function classifyTorrentQuality(title: string): TorrentQuality {
  const text = title.replace(/_/g, ' ');
  if (SUSPICIOUS_RE.test(text)) return 'other';
  if (HI_RES_RE.test(text)) return 'hi_res';
  if (LOSSLESS_RE.test(text)) return 'lossless';
  if (VIDEO_OR_BOOK_RE.test(text)) return 'other';
  if (/\bmp3\b/i.test(text)) return 'mp3';
  if (HIGH_RE.test(text)) return 'high';
  if (MP3_RE.test(text)) return 'mp3';
  return 'unknown';
}

const QUALITY_SCORE: Record<TorrentQuality, number> = {
  hi_res: 10000,
  lossless: 8000,
  high: 5000,
  mp3: 2500,
  unknown: 1000,
  other: 100
};

export function torrentQualityScore(quality: TorrentQuality): number {
  return QUALITY_SCORE[quality] ?? 100;
}

export function scoreTorrentHit(hit: TorrentSearchHit): number {
  let score = torrentQualityScore(hit.quality);
  score += Math.min(300, Math.max(0, hit.seeders ?? 0)) * 4;
  score += Math.min(100, Math.max(0, hit.leechers ?? 0));
  const lower = hit.title.toLowerCase();
  if (lower.includes('discography') || lower.includes('anthology') || lower.includes('collection')) score += 120;
  if (lower.includes('complete') || lower.includes('full album')) score += 60;
  if (hit.sizeBytes > 0 && hit.sizeBytes < 80 * 1024 * 1024) score -= 80;
  if (hit.providerId === 'torrents_csv' && hit.seeders !== null) score += 40;
  return score;
}

export function rankTorrentHits(hits: TorrentSearchHit[]): TorrentSearchHit[] {
  return hits
    .filter((hit) => hit.quality !== 'other' && !isJunkTorrentTitle(hit.title))
    .map((hit) => ({ hit, score: scoreTorrentHit(hit) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.hit.seeders ?? 0) - (a.hit.seeders ?? 0) ||
        a.hit.title.toLowerCase().localeCompare(b.hit.title.toLowerCase())
    )
    .filter((entry, index, list) => {
      const seen = new Set<string>();
      for (let i = 0; i < index; i += 1) {
        const key = list[i].hit.infoHash.toLowerCase() || list[i].hit.id;
        if (key === (entry.hit.infoHash.toLowerCase() || entry.hit.id)) return false;
      }
      void seen;
      return true;
    })
    .map((entry) => entry.hit);
}

function formatRank(path: string): number {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  switch (ext) {
    case 'flac':
      return 100;
    case 'wav':
      return 95;
    case 'm4a':
    case 'aac':
      return 85;
    case 'mp3':
      return 80;
    case 'opus':
      return 70;
    case 'ogg':
      return 60;
    case 'webm':
      return 40;
    default:
      return 10;
  }
}

/** Prefer the best format per track stem when a release includes MP3 + FLAC + OGG copies. */
export function defaultTorrentSelection(files: TorrentFileEntry[]): number[] {
  const groups = new Map<string, TorrentFileEntry>();
  for (const file of files) {
    if (!file.audio) continue;
    const dot = file.path.lastIndexOf('.');
    const stem = (dot >= 0 ? file.path.slice(0, dot) : file.path).toLowerCase();
    const existing = groups.get(stem);
    if (!existing || formatRank(file.path) > formatRank(existing.path)) groups.set(stem, file);
  }
  return [...groups.values()].map((file) => file.index).sort((a, b) => a - b);
}

const TORRENT_STATUSES: readonly TorrentTaskStatus[] = [
  'fetching',
  'downloading',
  'paused',
  'importing',
  'completed',
  'failed',
  'cancelled'
];

function sanitizeTorrentTask(raw: unknown): TorrentTask | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== 'string' || !/^tor-[a-z0-9]{6,32}$/.test(value.id)) return null;
  if (typeof value.status !== 'string' || !(TORRENT_STATUSES as readonly string[]).includes(value.status)) return null;
  if (typeof value.sourceUri !== 'string' || value.sourceUri.length === 0 || value.sourceUri.length > 4096) return null;
  const sourceKind = value.sourceKind === 'magnet' || value.sourceKind === 'url' || value.sourceKind === 'torrent' ? value.sourceKind : 'magnet';
  const int = (key: string): number => (typeof value[key] === 'number' && Number.isFinite(value[key]) ? Math.max(0, Math.trunc(value[key] as number)) : 0);
  const nullableInt = (key: string): number | null => (typeof value[key] === 'number' && Number.isFinite(value[key]) ? Math.trunc(value[key] as number) : null);
  const text = (key: string, max: number): string => (typeof value[key] === 'string' ? (value[key] as string).slice(0, max) : '');
  const files: TorrentFileEntry[] = [];
  if (Array.isArray(value.files)) {
    value.files.slice(0, 5000).forEach((entry, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      const item = entry as Record<string, unknown>;
      if (typeof item.path !== 'string' || !item.path) return;
      files.push({
        index: typeof item.index === 'number' && Number.isFinite(item.index) ? Math.max(0, Math.trunc(item.index)) : index,
        path: item.path.slice(0, 4096),
        sizeBytes: typeof item.sizeBytes === 'number' && Number.isFinite(item.sizeBytes) ? Math.max(0, Math.trunc(item.sizeBytes)) : 0,
        audio: item.audio === true
      });
    });
  }
  const selectedIndices = Array.isArray(value.selectedIndices)
    ? value.selectedIndices.filter((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry)).map((entry) => Math.trunc(entry))
    : [];
  const importedTrackIds = Array.isArray(value.importedTrackIds)
    ? value.importedTrackIds.filter((entry): entry is string => typeof entry === 'string' && /^t_[a-f0-9]{16}$/.test(entry))
    : [];
  return {
    id: value.id,
    name: text('name', 300) || 'Torrent',
    infoHash: typeof value.infoHash === 'string' ? value.infoHash.slice(0, 64) : null,
    sourceKind,
    sourceUri: value.sourceUri,
    savedTorrentPath: typeof value.savedTorrentPath === 'string' ? value.savedTorrentPath.slice(0, 4096) : null,
    originLabel: text('originLabel', 120) || 'Torrent',
    status: value.status as TorrentTaskStatus,
    totalBytes: int('totalBytes'),
    downloadedBytes: int('downloadedBytes'),
    downloadSpeed: int('downloadSpeed'),
    peers: int('peers'),
    files,
    selectedIndices,
    saveDir: text('saveDir', 4096),
    error: typeof value.error === 'string' ? value.error.slice(0, 500) : null,
    importedTrackIds,
    licenseLabel: typeof value.licenseLabel === 'string' ? value.licenseLabel.slice(0, 200) : null,
    attribution: typeof value.attribution === 'string' ? value.attribution.slice(0, 600) : null,
    sourcePageUrl: typeof value.sourcePageUrl === 'string' ? value.sourcePageUrl.slice(0, 2048) : null,
    createdAt: nullableInt('createdAt') ?? 0,
    updatedAt: nullableInt('updatedAt') ?? 0,
    startedAt: nullableInt('startedAt'),
    finishedAt: nullableInt('finishedAt')
  };
}

export function sanitizeTorrentState(raw: unknown): TorrentState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (value.version !== 1 || !Array.isArray(value.tasks)) return null;
  const tasks: TorrentTask[] = [];
  for (const entry of value.tasks.slice(0, 200)) {
    const clean = sanitizeTorrentTask(entry);
    if (clean) tasks.push(clean);
  }
  return { version: 1, tasks };
}
