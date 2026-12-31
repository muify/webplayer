# 02 — Library, Playlists, History and Storage Model

## Data model

### Track

A Track is either a device/local audio file or a metadata-only record. Fields (camelCase):

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Stable ID. Local: deterministic `t_<16 hex>` from normalised path; remote/import/catalogue IDs derived from stable source IDs. |
| `path` | string | Absolute audio path, or `''` for metadata-only. |
| `title`, `artist`, `album`, `albumArtist` | string | Never null; empty string allowed. |
| `trackNumber`, `discNumber`, `year` | number \| null | Disc/track ordering. |
| `genre` | string \| null | Primary tag genre. |
| `durationMs` | number | Milliseconds; 0 when unknown. |
| `coverId` | string \| null | Cached cover filename or remote cover ID from `coverIdForUrl`. |
| `format`, `bitrate`, `sampleRate`, `size`, `mtimeMs` | values | From file metadata when local. |
| `lyrics` | string \| null | Embedded tags; online LRCLIB lyrics are resolved/cached at playback. |
| `addedAt`, `updatedAt` | epoch ms | User-significant timestamps. |
| `source` | enum? | Omitted/`local` for folder files; `cloud`, `spotify`, `telegram`, `archive`, `direct`, `torrent`, `catalog`, `import`. |
| `cloud` | `CloudTrackLink \| null` | Provider link, audio availability/status, licence/source. |
| `coverUrl` | string \| null | HTTPS remote cover; proxied through app cover protocol. |
| `isrc`, `spotifyUri`, `spotifyId`, `explicit` | optional | Import/matching hints. |
| `sourceUrl`, `attribution`, `license` | optional | Provenance and legal attribution. |
| `downloadUrl`, `previewUrl` | optional | Known direct licensed audio/preview URLs. |
| `mbid` | optional | MusicBrainz recording/work ID. |
| `genres`, `tags`, `label`, `releaseDate`, `albumType` | optional enrichment | From metadata providers. |
| `enrichedAt`, `enrichmentSources`, `enrichmentConfidence` | optional | 0–1 confidence and provider names. |

- **DATA-01** Track IDs MUST be stable across rescans and restarts and MUST NOT be reused for
  a different file/track. Path-based local IDs change if the file moves to a different path;
  playlist/history entries referencing the old ID become unavailable, not corrupt.
- **DATA-02** Metadata-only tracks MUST have `path: ''` and carry enough information
  (`title`, `artist`, `album`, duration, source identifiers) to search/download/enrich later.
  They MUST never be sent to the audio element as a local file.
- **DATA-03** Local files take precedence when the same recording exists both locally and
  remotely. A local file may also keep cloud/attribution metadata for provenance.

### Library

`LibraryData { version: 1, folders: LibraryFolder[], tracks: Record<string, Track>,
lastScanAt }`.

- **LIB-01** Adding a folder MUST scan recursively for supported audio files:
  `mp3, flac, m4a, m4b, aac, ogg, oga, opus, wav, webm` (case-insensitive).
- **LIB-02** Read title, artist, album, album artist, track/disc, year, genre, duration,
  bitrate, sample rate, embedded lyrics and embedded cover art. Missing tags fall back to
  sensible filename/folder defaults (never crash the scan). Cover lookup falls back to
  folder art named `cover`, `folder`, `front`, `album`, `artwork` (common image formats).
- **LIB-03** Covers are stored in the app data `covers/` directory keyed by content hash;
  remote covers are fetched lazily over HTTPS and cached by remote-cover ID.
- **LIB-04** Scans are incremental: unchanged files (path + mtime/size) are skipped;
  changed files refresh while preserving `addedAt`; files missing from existing folders are
  removed from the active track map; tracks under an unavailable/removed folder are handled
  without wiping playlists. Removing a folder removes tracks that belong to it only.
- **LIB-05** Scanning reports progress phases `discovering`, `reading`, `saving`, `done`,
  `error`, with found/total/processed/added/updated/removed and warnings. A scan error MUST
  leave the previous library intact.
- **LIB-06** Folder watching (`autoWatchFolders`): while enabled, watch added folders and
  trigger a debounced incremental rescan on changes, plus a periodic fallback poll
  (about 15 minutes). Ignore duplicate/partial events; never scan inside app data.
- **LIB-07** Library verification reports `{ checked, missing, unreadable }` counts for
  local tracks/audio without deleting them silently; UI presents findings and repairs.

### Albums and Artists

- Albums and artists are **derived views** over tracks, re-grouped deterministically after
  library/enrichment changes. An album groups tracks by normalised album title + album
  artist (case-insensitive); an artist groups by album artist/artist name. IDs are stable
  deterministic hashes (`al_…`, `ar_…`).
- **LIB-08** Album and artist views include metadata-only tracks and must reflect enrichment
  fields (genres, label, year, cover, type, bio) when available.
- **LIB-09** Album/artist tracks sort by disc number, track number, then title (stable).
  Album duration is the sum of track durations; artists aggregate track/album lists.

### Playlists

`PlaylistsData { version: 1, likedTrackIds: string[], likedUpdatedAt: number,
playlists: Playlist[] }`; `Playlist { id, name, description, trackIds, createdAt,
updatedAt, pinned?, system? }`.

- **PL-01** Liked Songs is a virtual playlist backed by `likedTrackIds`. Liking MUST prepend
  the track (newest first) and dedupe; unliking removes it; ordering is preserved.
- **PL-02** User playlist order defaults to `updatedAt` descending; pinned playlists come
  first, then Liked Songs, then unpinned user playlists. Maximum **4 pinned** playlists;
  pinning a fifth is rejected/clarified, never silently drops another.
- **PL-03** A track may appear once per playlist (dedupe on add); add operations preserve
  order and update `updatedAt`. Adding many tracks is bounded and atomic.
- **PL-04** Playlist track cap is 100,000. Saving validates shape, IDs, duplicate rules and
  dedupes stale/nonexistent track IDs on display without deleting history definitions unless
  explicitly removed. Unknown fields are preserved/dropped per validation policy.
- **PL-05** System playlists (`system: true`) cannot be renamed, deleted or manually
  reordered/edited; their tracks are generated:
  - `pl_local_files` — all local/device tracks (incl. imported downloads/torrents), sorted
    by added/updated or title.
  - `pl_recent_plays` — recent play history ID order (max 100), unique newest-first.
  - `pl_recently_downloaded` — downloaded track IDs newest-first.
  - `pl_cloud_archive`, `pl_telegram_files` — integration-generated.
- **PL-06** Playlist sorting modes: title, artist, album, added order, duration; explicit
  apply (not permanent mutation of source order unless user sorts a user playlist). System
  playlists ignore persisted manual order.
- **PL-07** Deleting a user playlist removes only the playlist, never tracks/files.
  Removing a track from a playlist removes only the membership entry.

### History

`HistoryState { version: 1, recentTrackIds: string[], playCounts: Record<string, number>,
lastPlayedAt: Record<string, number>, downloadedTrackIds: string[],
lastDownloadedAt: Record<string, number>, recentSearches: string[] }`.

- **HIST-01** Recording a play inserts the track ID at the front of `recentTrackIds`,
  removing prior duplicates, capped at 100, increments `playCounts` and updates
  `lastPlayedAt`. Playback start (or meaningful play, e.g. once per track start) records;
  repeated seeks/restarts MUST NOT spam history.
- **HIST-02** Recording a download prepends the track to `downloadedTrackIds` (deduped,
  capped 100/appropriate) and updates `lastDownloadedAt`. Removing downloaded audio removes
  it from downloaded-only views.
- **HIST-03** Recent searches keep at most 12 entries, trimmed, case-insensitively deduped
  (newest moved to front); ignore queries shorter than 2 characters or longer than a sane
  bound (120); allow remove one and clear all.
- **HIST-04** History changes update system playlists (Recent Plays, Recently Downloaded)
  and are persisted atomically; mutating operations are serialised so concurrent events
  cannot reorder or lose updates.

### Settings

See [08-settings-security-and-platform.md](08-settings-security-and-platform.md#settings).
Defaults include: `autoCheckUpdates=true`, `downloadQuality='high'`,
`includeRestrictedLicenses=false`, `autoEnrichOnImport=true`, `torrentsEnabled=false`,
`normalizeVolume=false`, `equalizerPreset='flat'`, `playbackSpeed=1`,
`autoWatchFolders=true`. Gapless playback is always on and has no setting; legacy
`crossfadeSeconds` values in old files are ignored on load.

## Persistence and files

- **STORE-01** Data directory defaults to the OS app-data location (`~/.config/Muify` on
  Linux; `app.getPath('userData')` for Electron). It contains:
  `library.json`, `playlists.json`, `settings.json`, `state.json`, `history.json`,
  `enrichment.json`, `downloads.json`, `torrents.json`, `cloud.json`, `telegram.json`,
  `imports.json`, plus `covers/`, `downloads/` (audio), `updates/`.
- **STORE-02** Every JSON write MUST be atomic: write temp file in the same directory,
  fsync/close, rename over target; set restrictive permissions (`0600` files) because tokens
  and paths are private. Serialize compact JSON (no pretty-print whitespace) so large
  libraries and archives stay smaller and faster to write/parse. Loaders MUST tolerate missing files, older/unknown fields and
  corrupt JSON by starting from a safe default while preserving the corrupt file for
  recovery (never crash on boot, never overwrite silently unread before user-visible warning
  where feasible).
- **STORE-03** Validate all data at boundaries: IPC payloads, settings patches, loaded
  files and network responses. Reject invalid IDs, paths, URLs and limits with clear errors.
- **STORE-04** Persist playback queue/state separately from library/playlists; flush
  pending state on pause, quit and window unload. Playback position throttles (~2.5 s),
  structural queue changes persist immediately.
- **STORE-05** Schema `version` fields MUST be present; future migrations upgrade known older
  versions deterministically.

## Library display helpers

- **CALC-01** Total duration, track counts, album/artist cover mosaics, initials fallback
  covers, and search text normalisation are pure/deterministic helpers shared by clients
  where possible.
- **CALC-02** An album/artist is "downloaded" when at least its playable local tracks exist;
  "Liked" counts derive from `likedTrackIds` intersection. Collection count bars use those
  sets.
