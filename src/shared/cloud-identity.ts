/** Naming-variant-tolerant identity matching for the cloud archive (Linux client).
 *
 * Mirrors the provider-side rules: Unicode/diacritic folding, Persian/Arabic and
 * Cyrillic lookalike folding, `&` -> `and`, apostrophes/periods dropped, neutral
 * edition markers (remaster/deluxe/explicit/feat...) ignored, distinct versions
 * (live/acoustic/remix/demo/...) kept apart, and duration used as a guard.
 */

const CHAR_MAP: Record<string, string> = {
  'ي': 'ی',
  'ى': 'ی',
  'ئ': 'ی',
  'ك': 'ک',
  'ة': 'ه',
  'ۀ': 'ه',
  'أ': 'ا',
  'إ': 'ا',
  'آ': 'ا',
  'ٱ': 'ا',
  'ؤ': 'و',
  'ـ': '',
  '‌': '',
  '‍': '',
  '‎': '',
  '‏': '',
  '﻿': '',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x',
  'і': 'i', 'ј': 'j', 'ѕ': 's', 'ԁ': 'd', 'ӏ': 'l', 'һ': 'h', 'ԛ': 'q', 'ԝ': 'w'
};

export function foldIdentity(value: unknown): string {
  if (typeof value !== 'string') return '';
  let text = value.normalize('NFKC');
  text = Array.from(text, (ch) => CHAR_MAP[ch] ?? ch).join('');
  text = text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  text = text.replace(/&/g, ' and ');
  text = text.replace(/['’‘`ʼ]/g, '').replace(/\./g, '');
  text = text.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  text = text.replace(/_/g, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

function compact(text: string): string {
  return text.replace(/ /g, '');
}

function cleanArtistName(raw: string): string {
  let text = raw.trim();
  if (!text) return '';
  text = text.split(/\s*[(\[]?\s*\b(?:feat\.?|ft\.?|featuring)\b/i)[0] ?? '';
  text = text.replace(/\s*[([][^)\]]*\b(?:duet\s+with|with)\b[^)\]]*[)\]]/gi, '');
  text = text.replace(/\s*[([][^)\]]*\b(?:band|official|music|artist|official artist)\b[^)\]]*[)\]]\s*$/i, '');
  text = text.replace(/\s*[-–—]\s*topic\s*$/i, '');
  return text.replace(/^[\s\-–—,]+|[\s\-–—,]+$/g, '').trim();
}

function artistParts(cleaned: string): string[] {
  if (!cleaned) return [];
  const parts = [cleaned];
  const segments = cleaned.split(/\s*(?:,|،|;|\s+x\s+|\s+×\s+)\s*/);
  if (segments.length > 1) {
    for (const raw of segments) {
      const segment = raw.replace(/^[\s\-–—,]+|[\s\-–—,]+$/g, '').trim();
      if (segment && !parts.includes(segment)) parts.push(segment);
    }
  }
  return parts;
}

export function artistIdentityKeys(name: unknown, extraNames: unknown[] = []): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  const add = (key: string): void => {
    if (key && !seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  };
  const rawNames = [name, ...extraNames].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
  for (const raw of rawNames) {
    for (const part of artistParts(cleanArtistName(raw))) {
      let folded = foldIdentity(part);
      if (!folded) continue;
      if (folded.startsWith('the ') && folded.length > 4) folded = folded.slice(4).trim();
      add(compact(folded));
      add(folded);
    }
  }
  return keys;
}

const NEUTRAL_PATTERNS: RegExp[] = [
  /^remaster(?:ed)?(?:\s+(?:in\s+)?\d{4})?$/i,
  /^\d{4}\s+remaster(?:ed)?$/i,
  /^digitally\s+remaster(?:ed)?$/i,
  /^deluxe(?:\s+(?:edition|version))?$/i,
  /^expanded(?:\s+edition)?$/i,
  /^anniversary(?:\s+edition)?$/i,
  /^special(?:\s+edition)?$/i,
  /^collector'?s?(?:\s+edition)?$/i,
  /^bonus\s+track(?:\s+version)?$/i,
  /^explicit(?:\s+(?:version|content))?$/i,
  /^clean(?:\s+version)?$/i,
  /^dirty(?:\s+version)?$/i,
  /^album\s+version$/i,
  /^single\s+version$/i,
  /^original(?:\s+(?:mix|version))?$/i,
  /^mono$/i,
  /^stereo$/i,
  /^hi[- ]?res$/i,
  /^24[- ]?bit(?:\s+remaster(?:ed)?)?$/i,
  /^24bit\s+remaster(?:ed)?$/i,
  /^from\s+.+$/i,
  /.*\bsoundtrack\b.*/i,
  /^original\s+motion\s+picture\s+soundtrack$/i,
  /^\bost\b$/i,
  /^international\s+version$/i,
  /^standard\s+version$/i,
  /^radio\s+version$/i,
  /^explicit\s+content$/i
];

const ALBUM_NEUTRAL_PATTERNS: RegExp[] = [/^(?:the\s+)?(?:single|ep|mixtape)$/i];

const FEATURE_RE = /^\s*(?:feat\.?|ft\.?|featuring|with|duet\s+with|special\s+guest)\b/i;

const DISTINCT_RULES: Array<[string, RegExp]> = [
  ['live', /\blive\b/i],
  ['unplugged', /\bunplugged\b/i],
  ['acoustic', /\bacoustic\b/i],
  ['instrumental', /\binstrumental(?:s)?\b/i],
  ['karaoke', /\bkaraoke\b/i],
  ['acapella', /\ba\s*capp?ella\b|\bacapella\b/i],
  ['cover', /\bcover\b/i],
  ['remix', /\bremix(?:ed)?\b|\brmx\b/i],
  ['bootleg', /\bbootleg\b/i],
  ['mashup', /\bmash[\s-]?up\b/i],
  ['dub', /\bdub\b/i],
  ['extended', /\bextended(?:\s+(?:mix|version|edit))?\b/i],
  ['radio_edit', /\bradio\s+edit\b/i],
  ['single_edit', /\bsingle\s+edit\b/i],
  ['edit', /\b(?:club|short|cut|edit)\b/i],
  ['demo', /\bdemo\b/i],
  ['piano', /\b(?:for\s+)?piano(?:\s+solo)?\b/i],
  ['orchestral', /\borchestral\b/i],
  ['sped_up', /\bsped[\s-]?up\b|\bspeed[\s-]?up\b/i],
  ['nightcore', /\bnightcore\b/i],
  ['slowed', /\bslowed(?:\s*\+\s*reverb)?\b/i],
  ['reverb', /\breverb\b/i],
  ['8d', /\b8d\b/i],
  ['session', /\bsession(?:s)?\b/i],
  ['rehearsal', /\brehearsal\b/i],
  ['taylors_version', /\btaylor'?s\s+version\b/i],
  ['re_recorded', /\bre[- ]?recorded\b/i]
];

const VERSION_SUFFIX_RE = /^(.+?)\s+version$/i;
const NEUTRAL_VERSION_WORDS = new Set([
  'album', 'single', 'original', 'radio', 'explicit', 'clean', 'deluxe', 'expanded', 'special',
  'anniversary', 'standard', 'international', 'instrumental', 'live', 'acoustic', 'remix', 'demo',
  'extended', 'edit'
]);

function matchVersionTag(segment: string): string | null {
  const text = segment.trim();
  if (!text || FEATURE_RE.test(text)) return null;
  for (const [tag, pattern] of DISTINCT_RULES) {
    if (pattern.test(text)) return tag;
  }
  const match = VERSION_SUFFIX_RE.exec(text);
  if (match) {
    const word = foldIdentity(match[1]);
    if (word && !NEUTRAL_VERSION_WORDS.has(word)) return `version:${compact(word)}`;
  }
  return null;
}

function isNeutralSegment(segment: string, album: boolean): boolean {
  const text = segment.trim();
  if (!text || FEATURE_RE.test(text)) return true;
  if (NEUTRAL_PATTERNS.some((pattern) => pattern.test(text))) return true;
  if (album && ALBUM_NEUTRAL_PATTERNS.some((pattern) => pattern.test(text))) return true;
  return false;
}

export interface TitleVersions {
  base: string;
  tags: string[];
}

export function parseTitleVersions(raw: unknown, album = false): TitleVersions {
  const source = typeof raw === 'string' ? raw.trim() : '';
  if (!source) return { base: '', tags: [] };
  const tags = new Set<string>();
  const handle = (segment: string): boolean => {
    const seg = segment.replace(/^[\s\-–—,;:]+|[\s\-–—,;:]+$/g, '').trim();
    if (!seg) return true;
    const tag = matchVersionTag(seg);
    if (tag) {
      tags.add(tag);
      return true;
    }
    return isNeutralSegment(seg, album);
  };
  let base = source;
  const bracketPattern = /[([{]([^()[\]{}]*)[)\]}]/g;
  for (let guard = 0; guard < 8; guard += 1) {
    let replaced = false;
    base = base.replace(bracketPattern, (whole, inner: string) => {
      if (handle(inner)) {
        replaced = true;
        return ' ';
      }
      return whole;
    });
    if (!replaced) break;
  }
  for (let guard = 0; guard < 8; guard += 1) {
    const match = /\s+[-–—]\s+(.+)$/.exec(base);
    if (!match) break;
    if (handle(match[1])) base = base.slice(0, match.index).trimEnd();
    else break;
  }
  base = base.replace(/\s+/g, ' ').replace(/^[\s\-–—,;:]+|[\s\-–—,;:]+$/g, '').trim();
  return { base: foldIdentity(base), tags: [...tags].sort() };
}

export function titleIdentityKey(title: unknown, album = false): string {
  const { base, tags } = parseTitleVersions(title, album);
  if (!base && tags.length === 0) return '';
  return tags.length > 0 ? `${base}|${tags.join('+')}` : base;
}

export function albumIdentityKeys(title: unknown): string[] {
  const { base, tags } = parseTitleVersions(title, true);
  const keys: string[] = [];
  for (const value of [base, compact(base)]) {
    if (value && !keys.includes(value)) keys.push(value);
  }
  if (tags.length === 0) return keys;
  const suffix = `|${tags.join('+')}`;
  return keys.map((key) => `${key}${suffix}`);
}

function artistList(artists: unknown): string[] {
  if (typeof artists === 'string') return artists.trim() ? [artists] : [];
  if (Array.isArray(artists)) {
    return artists.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  }
  return [];
}

export function recordingKeys(artists: unknown, title: unknown): string[] {
  const tkey = titleIdentityKey(title);
  const names = artistList(artists);
  if (!tkey || names.length === 0) return [];
  const keys: string[] = [];
  const seen = new Set<string>();
  const add = (artistKeys: string[]): void => {
    for (const artistKey of artistKeys) {
      const key = `${artistKey}|${tkey}`;
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
  };
  if (names.length > 1) add(artistIdentityKeys(names.join(', ')));
  for (const name of names) add(artistIdentityKeys(name));
  return keys;
}

export function normalizeIsrc(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[^a-z0-9]/gi, '').toUpperCase();
  return cleaned.length === 12 ? cleaned : null;
}

export function durationCompatible(a: unknown, b: unknown): boolean {
  const first = typeof a === 'number' && Number.isFinite(a) ? Math.max(0, Math.trunc(a)) : 0;
  const second = typeof b === 'number' && Number.isFinite(b) ? Math.max(0, Math.trunc(b)) : 0;
  if (first <= 0 || second <= 0) return true;
  const tolerance = Math.max(1500, Math.min(4000, Math.trunc(0.02 * Math.max(first, second))));
  return Math.abs(first - second) <= tolerance;
}

export interface IdentityTrackInput {
  title: string;
  artist?: string;
  artists?: string[];
  album?: string;
  durationMs?: number;
  isrc?: string | null;
  mbid?: string | null;
}

export type IdentityMatchTier = 'isrc' | 'mbid' | 'exact' | 'variant' | 'fuzzy';

export interface IdentityMatchResult {
  tier: IdentityMatchTier;
  score: number;
}

function dice(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const gram = a.slice(i, i + 2);
    bigrams.set(gram, (bigrams.get(gram) ?? 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const gram = b.slice(i, i + 2);
    const count = bigrams.get(gram) ?? 0;
    if (count > 0) {
      bigrams.set(gram, count - 1);
      matches += 1;
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

function inputArtistNames(input: IdentityTrackInput): string[] {
  const names = artistList(input.artists);
  if (names.length > 0) return names;
  const single = artistList(input.artist);
  return single.length > 0 ? single : ['Unknown Artist'];
}

/** Match a local track against a cloud track by identity, strongest tier first. */
export function matchCloudIdentity(local: IdentityTrackInput, cloud: IdentityTrackInput): IdentityMatchResult | null {
  const localIsrc = normalizeIsrc(local.isrc);
  const cloudIsrc = normalizeIsrc(cloud.isrc);
  if (localIsrc && cloudIsrc) {
    if (localIsrc !== cloudIsrc) return null;
    return { tier: 'isrc', score: 120 };
  }
  const localMbid = typeof local.mbid === 'string' ? local.mbid.trim().toLowerCase() : '';
  const cloudMbid = typeof cloud.mbid === 'string' ? cloud.mbid.trim().toLowerCase() : '';
  if (localMbid && cloudMbid) {
    if (localMbid !== cloudMbid) return null;
    return { tier: 'mbid', score: 115 };
  }

  const localTitle = parseTitleVersions(local.title);
  const cloudTitle = parseTitleVersions(cloud.title);
  if (localTitle.tags.join('+') !== cloudTitle.tags.join('+')) return null;
  if (!localTitle.base || localTitle.base !== cloudTitle.base) return null;
  if (!durationCompatible(local.durationMs, cloud.durationMs)) return null;

  const localArtists = inputArtistNames(local);
  const cloudArtists = inputArtistNames(cloud);
  const localKeys = new Set<string>();
  for (const name of localArtists) for (const key of artistIdentityKeys(name)) localKeys.add(key);
  const cloudKeys = new Set<string>();
  for (const name of cloudArtists) for (const key of artistIdentityKeys(name)) cloudKeys.add(key);
  for (const key of localKeys) {
    if (cloudKeys.has(key)) {
      const exactTitle = foldIdentity(local.title) === foldIdentity(cloud.title);
      const albumMatch = Boolean(local.album && cloud.album && foldIdentity(local.album) === foldIdentity(cloud.album));
      return { tier: exactTitle && albumMatch ? 'exact' : 'variant', score: exactTitle ? 100 : 90 };
    }
  }

  // Conservative fuzzy artist fallback: same canonical title + variants,
  // close spelling and both durations known within tolerance.
  const localDuration = local.durationMs ?? 0;
  const cloudDuration = cloud.durationMs ?? 0;
  if (localDuration <= 0 || cloudDuration <= 0) return null;
  const primaryLocal = artistIdentityKeys(localArtists[0])[0] ?? '';
  const primaryCloud = artistIdentityKeys(cloudArtists[0])[0] ?? '';
  if (!primaryLocal || !primaryCloud) return null;
  const similarity = Math.max(dice(primaryLocal, primaryCloud), dice(compact(primaryLocal), compact(primaryCloud)));
  if (similarity >= 0.92) return { tier: 'fuzzy', score: 80 };
  return null;
}
