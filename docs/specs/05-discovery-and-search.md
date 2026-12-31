# 05 — Search and Discovery

## Local search

- **SEARCH-01** Local search is instant and works offline over the current library:
  tracks, albums, artists, playlists, mixes. Match case-insensitively and diacritic-
  insensitively on normalized fields: title, artist, album/albumArtist, genre, playlist
  name/description, catalogue tags, ISRC if present.
- **SEARCH-02** Ranking MUST prefer exact/prefix title matches, then artist/album matches,
  then token/substring fuzzy matches; stable alphabetical/recency tiebreak. Use fuzzy
  subsequence or bounded-edit-distance matching so minor typos still find results without
  flooding unrelated results.
- **SEARCH-03** Search results grouped by type with counts. Filters: All, Songs, Artists,
  Albums, Playlists. In All, show top result first plus limited per-type groups with
  "see all".
- **SEARCH-04** Empty query shows recent searches (see HIST-03) and optional browse
  categories/discover cards; clear button resets to that state.
- **SEARCH-05** Local search MUST not wait on network. Remote queries are debounced
  (~180 ms) and cancelled/ignored when stale (out-of-order responses must not replace newer
  results). Local search MUST cache a pre-normalized index per library snapshot (and derive
  albums/artists once) so keystroke queries do not re-normalize every field; with 10k tracks
  warm queries should be single-digit milliseconds rather than hundreds. Sort ties use a
  cached collator, and large result sets use bounded top-K selection instead of full sorts.
  Typing must not re-render unrelated navigation/screens and may defer local result
  computation while keeping the input responsive. Index caches MUST invalidate when library or
  playlist snapshots change.
- **SEARCH-06** Selecting a local album/artist/playlist navigates; selecting a track uses
  the shared activation rule (playable → play now in context, else smart download / source
  actions).
- **SEARCH-07** Library tab has its own in-library filter across the active tab and sort
  controls; it does not trigger network.

## Quick navigation and recents

- **DISC-01** Home "Jump back in" uses persisted recently played entities (albums, artists,
  playlists, mixes) plus history; max reasonable carousel length, newest first, stale IDs
  skipped gracefully.
- **DISC-02** Home includes recently played tracks from History (capped preview + link to
  Recent Plays system playlist) and recently downloaded albums.
- **DISC-03** Mixes: deterministic generated collections (`mix` route) based on genre,
  liked tracks and library shuffle, with title/description/subtitle/cover seed. Stable ID
  per seed; recomputed safely when library changes.
- **DISC-04** Discovery cards for Internet Archive/catalogue search are shown only when
  relevant/available; opening them enters the archive search flow.

## Catalogue search (remote metadata)

- **SEARCH-10** When the user searches, show a separate "From the catalogue" section
  populated by the catalogue client (iTunes/Deezer/MusicBrainz aggregation). It appears
  after local results; network failure shows an inline retry and never hides local results.
- **SEARCH-11** Catalogue results show kind icon, title, artist, album/year/duration and
  provider badge; actions:
  - open catalogue album/artist as a local metadata-only entity,
  - add a track as metadata-only,
  - download legal preview/track if a `downloadUrl` with acceptable licence exists,
  - open source page via safe external link.
- **SEARCH-12** Adding a catalogue track/album dedupes against existing metadata-only/local
  tracks and immediately makes it visible in Library/Downloads flow.

## Internet Archive discovery

- **ARCH-01** Search Internet Archive advancedsearch for audio releases. Baseline query
  filters: audio mediatype; prefer/require netlabel or explicitly permissive collections;
  exclude low-quality/derivative files (e.g. 64 kbps, spectrograms); only items with a
  Creative Commons/Public Domain licence URL by default. `includeRestrictedLicenses`
  setting MAY relax licence filtering only with clear UI warning; default MUST remain safe.
- **ARCH-02** Archive search accepts query, page (1-based) and rows (default ~20, bounded);
  returns identifier, title, creator, year/date, description, downloads, licence URL/label,
  collection badges, thumbnail/cover URL where available.
- **ARCH-03** Fetching an item (`getArchiveItem(identifier)`) formats the item metadata into
  release details and audio files: only audio formats (primarily MP3; skip non-audio,
  spectrograms, zero-byte/low-bitrate junk); dedupe alternative encodings of the same
  recording keeping the largest/best-quality file; cap at **80 tracks** per release; require
  allowed licence for audio eligibility; construct attribution text (creator/title/
  licence/source URL) and licence link; sort tracks by track number/filename.
- **ARCH-04** Archive search result cards show title, creator, year, track count when known,
  licence badge and "View release"; opening routes to the archive release screen.
- **ARCH-05** Archive network/schema failures return typed errors with user-readable
  messages; no partial/corrupt release is stored until download.

## Search and discovery data flow

- **SEARCH-13** Search index is derived from current library state + playlists; updates
  when library/playlists change without restarting. Results limit per group (e.g. 6–12 in
  All; more when filter selected) with stable ordering.
- **SEARCH-14** Use shared normalisation helpers (`normalizeSearchText`, token matching)
  across clients to keep ranking predictable.
- **SEARCH-15** **Provider-Driven Search v2**: `GET /v1/search` returns `schemaVersion: 2`
  and an authoritative `topResult` (`{ kind, id }`). Clients treat the provider as the
  primary remote search source (falling back to direct open-catalog / Internet Archive
  search only when the provider is unreachable), preserve provider ordering for remote
  items when `schemaVersion >= 2`, honor `topResult` when present, and route remote
  artist/album clicks through `GET /v1/artists/{id}?name=<name>` first so ranking,
  deduplication, artwork backfill, preview hydration, and priority queueing can evolve
  purely server-side without client releases.
