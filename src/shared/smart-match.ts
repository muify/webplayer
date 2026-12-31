import { normalizeText } from './library';
import type { ArchiveTrack } from './archive';

/** Pure track-to-candidate matching rules used by the legal source finder and smart downloads. */

export type MatchVerdict = 'exact' | 'strong' | 'possible' | 'reject';

export interface MatchTarget {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  year?: number | null;
  isrc?: string | null;
  mbid?: string | null;
}

export interface MatchCandidate {
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  year?: number | null;
  isrc?: string | null;
  mbid?: string | null;
}

export interface TrackMatchResult {
  verdict: MatchVerdict;
  pinnable: boolean;
  score: number;
  confidence: number;
  reasons: string[];
}

const VERSION_PATTERN =
  /\b(live|acoustic|demo|remix|instrumental|karaoke|cover|mono|remaster(?:ed)?|extended|edit|radio edit|version)\b/gi;

function baseTitle(raw: string): string {
  return raw
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s[-–—]\s*(?:remaster(?:ed)?|live|acoustic|deluxe|expanded|bonus|special|mono|stereo|edit|version|remix).*$/i, ' ')
    .trim();
}

function versionFlags(raw: string): Set<string> {
  const flags = new Set<string>();
  const lower = raw.toLowerCase();
  let match: RegExpExecArray | null;
  VERSION_PATTERN.lastIndex = 0;
  while ((match = VERSION_PATTERN.exec(lower)) !== null) {
    const flag = match[1].toLowerCase().replace(/\s+/g, '');
    flags.add(flag.startsWith('remaster') ? 'remaster' : flag === 'radioedit' ? 'edit' : flag);
  }
  return flags;
}

function tokens(raw: string): string[] {
  return normalizeText(raw).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
}

function diceSimilarity(a: string, b: string): number {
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

function normalizedName(raw: string): string {
  return tokens(raw).join(' ');
}

function reject(reason: string): TrackMatchResult {
  return { verdict: 'reject', pinnable: false, score: 0, confidence: 0, reasons: [reason] };
}

export function matchTrackCandidate(target: MatchTarget, candidate: MatchCandidate): TrackMatchResult {
  const reasons: string[] = [];
  const targetIsrc = (target.isrc ?? '').trim().toUpperCase();
  const candidateIsrc = (candidate.isrc ?? '').trim().toUpperCase();
  if (targetIsrc && candidateIsrc && targetIsrc !== candidateIsrc) {
    return reject('ISRC mismatch');
  }
  const targetMbid = (target.mbid ?? '').trim().toLowerCase();
  const candidateMbid = (candidate.mbid ?? '').trim().toLowerCase();
  if (targetMbid && candidateMbid && targetMbid !== candidateMbid) {
    return reject('MusicBrainz id mismatch');
  }
  if ((targetIsrc && candidateIsrc && targetIsrc === candidateIsrc) || (targetMbid && candidateMbid && targetMbid === candidateMbid)) {
    return {
      verdict: 'exact',
      pinnable: true,
      score: 160,
      confidence: 1,
      reasons: [targetIsrc ? 'ISRC match' : 'MusicBrainz id match']
    };
  }

  const targetFlags = versionFlags(target.title);
  const candidateFlags = versionFlags(candidate.title);
  const flagsEqual = targetFlags.size === candidateFlags.size && [...targetFlags].every((flag) => candidateFlags.has(flag));
  if (!flagsEqual) return reject('Version mismatch');

  const targetBase = baseTitle(target.title);
  const candidateBase = baseTitle(candidate.title);
  const targetNorm = tokens(targetBase).join(' ');
  const candidateNorm = tokens(candidateBase).join(' ');
  if (!targetNorm || !candidateNorm) return reject('Missing title');

  let titleScore = 0;
  if (targetNorm === candidateNorm) {
    titleScore = 80;
    reasons.push('Exact title');
  } else if (tokens(targetBase).sort().join(' ') === tokens(candidateBase).sort().join(' ')) {
    titleScore = 65;
    reasons.push('Title word reorder');
  } else {
    const compactTarget = targetNorm.replace(/ /g, '');
    const compactCandidate = candidateNorm.replace(/ /g, '');
    const similarity = Math.max(diceSimilarity(targetNorm, candidateNorm), diceSimilarity(compactTarget, compactCandidate));
    if (similarity >= 0.92) {
      titleScore = 66;
      reasons.push('Very close title');
    } else if (similarity >= 0.84) {
      titleScore = 40;
      reasons.push('Similar title');
    } else if (
      Math.min(targetNorm.length, candidateNorm.length) >= 6 &&
      (targetNorm.includes(candidateNorm) || candidateNorm.includes(targetNorm))
    ) {
      titleScore = 42;
      reasons.push('Title containment');
    } else {
      return reject('Title does not match');
    }
  }

  const targetArtist = normalizedName(target.artist);
  const candidateArtistNames = candidate.artists.map(normalizedName).filter(Boolean);
  if (targetArtist && targetArtist !== 'unknown artist') {
    const exact = candidateArtistNames.some((name) => name === targetArtist);
    const contained = candidateArtistNames.some(
      (name) => name.length >= 3 && (name.includes(targetArtist) || targetArtist.includes(name))
    );
    if (!exact && !contained) return reject('Artist mismatch');
    reasons.push(exact ? 'Artist match' : 'Artist close match');
  }
  const artistScore = candidateArtistNames.length > 0 && targetArtist && targetArtist !== 'unknown artist' ? 45 : 0;
  const artistEvidence = artistScore > 0;

  const targetDuration = target.durationMs ?? 0;
  const candidateDuration = candidate.durationMs ?? 0;
  let durationScore = 0;
  let durationDiff: number | null = null;
  if (targetDuration > 0 && candidateDuration > 0) {
    durationDiff = Math.abs(targetDuration - candidateDuration);
    if (durationDiff <= 1500) durationScore = 35;
    else if (durationDiff <= 3000) durationScore = 28;
    else if (durationDiff <= 6000) durationScore = 16;
    else if (durationDiff <= 10000) durationScore = 4;
    else return reject('Duration mismatch');
    reasons.push('Duration match');
  }

  let score = titleScore + artistScore + durationScore;
  if (target.album && candidate.album) {
    const targetAlbum = normalizedName(target.album);
    const candidateAlbum = normalizedName(candidate.album);
    if (targetAlbum && candidateAlbum) {
      if (targetAlbum === candidateAlbum) {
        score += 18;
        reasons.push('Album match');
      } else if (targetAlbum.includes(candidateAlbum) || candidateAlbum.includes(targetAlbum)) {
        score += 9;
        reasons.push('Album close match');
      }
    }
  }
  if (target.year && candidate.year && target.year === candidate.year) {
    score += 6;
    reasons.push('Year match');
  }

  const verdict: MatchVerdict = score >= 150 ? 'exact' : score >= 120 ? 'strong' : score >= 85 ? 'possible' : 'reject';
  const pinnable =
    verdict !== 'reject' &&
    artistEvidence &&
    titleScore >= 60 &&
    durationDiff !== null &&
    durationDiff <= 8000 &&
    score >= 120;
  return {
    verdict,
    pinnable,
    score,
    confidence: Math.max(0, Math.min(1, score / 180)),
    reasons
  };
}

export interface LegalSourceMatch extends TrackMatchResult {
  identifier: string;
  itemTitle: string;
  itemPageUrl: string;
  track: ArchiveTrack;
}
