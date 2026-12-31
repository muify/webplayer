import { sha1Hex } from './covers';

/** Keyless Internet Archive netlabels / Creative Commons audio types. */

export interface ArchiveSearchItem {
  identifier: string;
  title: string;
  creator: string;
  year: number | null;
  licenseUrl: string | null;
  licenseLabel: string;
  coverUrl: string;
  downloads: number;
  pageUrl: string;
}

export interface ArchiveTrack {
  id: string;
  title: string;
  artists: string[];
  durationMs: number;
  trackNumber: number | null;
  fileName: string;
  downloadUrl: string;
  sizeBytes: number;
  coverUrl: string;
  licenseUrl: string | null;
  license: string;
  sourceUrl: string;
  attribution: string;
}

export interface ArchiveItem {
  identifier: string;
  title: string;
  creator: string;
  description: string;
  year: number | null;
  licenseUrl: string | null;
  licenseLabel: string;
  coverUrl: string;
  pageUrl: string;
  tracks: ArchiveTrack[];
  truncated: boolean;
}

export function archiveTrackLocalId(identifier: string, fileName: string): string {
  return `t_${sha1Hex(`archive:${identifier}/${fileName}`).slice(0, 16)}`;
}
