/** Open-catalog search, album tracklists, artist profiles and enrichment payloads. */

export interface CatalogTrack {
  title: string;
  artists: string[];
  durationMs: number;
  trackNumber: number;
  discNumber: number;
  explicit: boolean;
  isrc?: string | null;
  mbid?: string | null;
  providerId?: string | null;
}

export interface CatalogAlbum {
  providerId: string;
  providerItemId?: string | null;
  title: string;
  artistName: string;
  year?: number | null;
  releaseDate?: string | null;
  albumType?: string | null;
  coverUrl?: string | null;
  trackCount?: number | null;
  label?: string | null;
  genres: string[];
  tags: string[];
  mbid?: string | null;
  description?: string | null;
  sourceUrl?: string | null;
  externalIds: Record<string, string>;
  tracks: CatalogTrack[];
  sources: string[];
  inArchive?: boolean;
}

export interface CatalogArtist {
  providerId: string;
  providerItemId?: string | null;
  name: string;
  imageUrl?: string | null;
  genres: string[];
  sourceUrl?: string | null;
  mbid?: string | null;
  disambiguation?: string | null;
  inArchive?: boolean;
  externalIds?: Record<string, string>;
}

export interface CatalogTrackHit {
  track: CatalogTrack;
  albumTitle: string;
  albumArtist: string;
  albumProviderId?: string | null;
  albumCoverUrl?: string | null;
  year?: number | null;
  releaseDate?: string | null;
  albumType?: string | null;
  providerId: string;
  genres?: string[];
  inArchive?: boolean;
  externalIds?: Record<string, string>;
}

export interface CatalogSearchTopResult {
  kind: 'artist' | 'album' | 'track';
  id: string;
}

export interface CatalogSearchResult {
  schemaVersion?: number;
  topResult?: CatalogSearchTopResult | null;
  albums: CatalogAlbum[];
  artists: CatalogArtist[];
  tracks: CatalogTrackHit[];
}

export interface TrackEnrichment {
  title?: string | null;
  artists?: string[];
  albumTitle?: string;
  durationMs?: number;
  trackNumber?: number;
  discNumber?: number;
  year?: number | null;
  releaseDate?: string | null;
  albumType?: string | null;
  explicit?: boolean;
  isrc?: string | null;
  mbid?: string | null;
  genres?: string[];
  tags?: string[];
  label?: string | null;
  coverUrl?: string | null;
  sources?: string[];
  confidence?: number;
  enrichedAt?: number;
}

export interface LyricLine {
  timeMs: number;
  text: string;
}

export interface LyricsResult {
  synced: LyricLine[];
  plain: string;
  instrumental: boolean;
}
