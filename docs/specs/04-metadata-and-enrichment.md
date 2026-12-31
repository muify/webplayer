# 04 — Metadata Enrichment, Complete Albums and Artist Profiles

Enrichment is an optional online assistance layer. It fills missing/weak metadata and
completes album/artist views without replacing the user's local files or tags. Every
provider request is user-enabled or triggered by opening/importing content; errors degrade
gracefully and never block playback.

## State and policy

- **ENR-01** Persist enrichment state (`enrichment.json`, versioned): album profiles,
  artist profiles, pending/failed operations, last refresh timestamps and summary counters.
  Profiles keep provider source names, URLs and fetch timestamps.
- **ENR-02** Enrichment **fills missing fields only** by default; it MUST NOT overwrite
  meaningful local values (title/artist/album/year/genre/cover) unless the user explicitly
  refreshes with force and confirms. Merging is deterministic and idempotent: re-running
  with the same provider data makes no changes and sets no new `enrichedAt`.
- **ENR-03** Set `enrichedAt`, `enrichmentSources` (unique provider list) and
  `enrichmentConfidence` (0–1) on tracks when metadata changes. Track-level fields that may
  be filled: `mbid`, `genres`, `tags`, `label`, `releaseDate`, `albumType`, `coverId`/
  `coverUrl`, `lyrics`? (lyrics handled separately), `durationMs` only if missing/zero.
- **ENR-04** Freshness: profile/album/artist data is stale after ~7 days and auto-refreshed
  on next open; manual refresh forces a fetch. Failed fetches keep prior data and expose
  retry.
- **ENR-05** Enrichment queue prioritises liked tracks, then recently played/visible,
  then library order; bounded batch for manual "Enrich missing" (e.g. default 25/50 entries
  per run or all with progress) and **auto-enrich on import/download** runs for at most the
  first 25 newly imported tracks when `autoEnrichOnImport=true`. Queue supports progress
  events and cancellation; cancellation finishes the in-flight item and stops pending work.
- **ENR-06** Provider clients respect rate limits (MusicBrainz max ~1 request/second),
  timeouts, retries/backoff and a descriptive `User-Agent`; never log or expose API tokens.
  All requests are HTTPS (or configured local endpoints only where spec allows).

## Provider responsibilities

| Provider | Use |
| --- | --- |
| MusicBrainz | Recording/release lookup, MBID, genres/tags, label, release date, album type |
| Wikipedia | Artist biography/extract, members, source page URL |
| Deezer | Track/album/artist search, album tracklists, cover URLs, genres |
| iTunes Search/Lookup | Album tracklists and fallback metadata/artwork |
| Cover Art Archive | Album/artist artwork by MBID |
| LRCLIB | Synced/plain lyrics (see playback spec) |

- **ENR-07** Provider host allowlist and URL validation apply to all remote URLs used for
  links, covers and audio previews; only HTTPS links are stored. Remote cover images are
  proxied and cached by cover ID.

## Album tracklist completion

- **ENR-10** For any album, compute whether its tracklist needs completion:
  - album has fewer tracks than the profile track count, or missing metadata-only tracks,
  - album has no profile yet,
  - profile is stale (>7 days) or `force=true`,
  - local library only has a subset (e.g. user owns 3 of 10 tracks).
- **ENR-11** `ensureAlbumTracklist(albumId, force?)` searches catalogue providers (iTunes,
  Deezer, MusicBrainz as fallback) for the release matching album title + artist (+ year
  when available), picks best candidate deterministically, fetches full tracklist
  (including disc numbers, track numbers, durations, ISRC/preview/cover where available)
  and merges into the album:
  - Existing local files are matched by track number/disc then title/duration and receive
    missing metadata; they keep their `path`, `id`, local file fields and `source`.
  - Missing tracks are materialised into the library as metadata-only tracks
    (`source: 'catalog'`, `path: ''`, album/artist/track numbers/duration/cover, `sourceUrl`
    to licensed/catalogue page, `downloadUrl`/`previewUrl` only when license-safe).
  - Existing user-enriched or local values are preserved unless blank.
  - Result reports `{ albumId, status: 'complete' | 'updated' | 'not_found' | 'error',
    addedTracks, updatedTracks, profile, error? }` (or equivalent typed result).
- **ENR-12** Materialising a catalogue hit (`materializeCatalogTrack`) creates/reuses a
  metadata-only track with dedupe by source IDs/ISRC/title-artist-album-duration; returns
  an existing ID when already present. It must not create duplicates on repeated opens.
- **ENR-13** `ensureCatalogAlbum`/`ensureCatalogArtist` create local placeholder entities
  from catalogue search results so users can open a remote album/artist page and download
  tracks/albums via the acquisition flow.
- **ENR-14** Album profile fields: title, artist, year, albumType, label, genres,
  description, cover URL/ID, track count, source URLs, provider, fetchedAt. "More by this
  artist" can be derived from catalogue search results and refreshed with the album.
- **ENR-15** Calls for the same album/artist MUST coalesce/dedupe concurrent requests and
  serialize writes so rapid navigation doesn't create duplicate tracks/profiles.

## Artist profiles

- **ENR-20** `enrichArtist(artistId, nameHint?, force?)` combines MusicBrainz (MBID,
  genres, members, discography), Wikipedia (bio/extract, page URL) and Deezer/iTunes
  (image, top albums fallback). Match by MBID/name and prefer exact/case-insensitive name.
- **ENR-21** Artist profile fields: name, bio, image URL/cover ID, genres, members,
  country/area, formed year, source links (Wikipedia/MusicBrainz), discography (max **40**
  releases, deduped, marking local albums where owned), appears-on/related, fetchedAt.
- **ENR-22** Discography entries can be opened as catalogue albums; local matching albums
  link to their local album IDs. Missing entries appear as catalogue releases and can be
  downloaded.
- **ENR-23** If no online profile exists, local aggregate data still renders; profile fetch
  errors show retry without breaking the artist page.

## Track enrichment

- **ENR-30** `enrichTrack(trackId, force?)` queries providers by ISRC/MBID or
  artist+title (+ album/duration) and fills the fields in ENR-03. It may also fill album
  cover/year/genre across tracks sharing that album only where missing.
- **ENR-31** `enrichMissing({force?, limit?})` iterates tracks lacking key metadata
  (`mbid`/genres/cover/year), highest priority liked → recent → added; updates progress
  state `{running, total, done, currentTrackId, startedAt, finishedAt, error?}` and emits
  progress events throttled; summary counts updated/skipped/failed.
- **ENR-32** An enrichment summary/status object is included in app bootstrap and emits
  state events so Settings/Artist/Album screens reflect running progress and last result.

## Catalogue search

- **ENR-40** Search catalogue by free text combining providers with graceful partial
  failures; return up to reasonable per-provider caps, deduped by provider ID/ISRC, with
  kinds: tracks, albums, artists. Each result carries provider name/source URL and enough
  metadata to materialise/open.
- **ENR-41** Catalogue results are always labelled as external/online and offer
  playable-if-local, download/preview (when licensed) or "add to library as metadata-only"
  actions; never present catalogue streaming as owned/offline playback.
