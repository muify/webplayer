# 07 — Cloud Archive, Telegram Inbox and Backup Imports

These integrations are optional and user-configured. None may activate or send data
without explicit configuration/action. Credentials live only in the local data folder with
restrictive permissions and are never sent to the renderer or logged.

## Cloud archive (Muify Cloud Provider)

- **CLOUD-01** Configuration requires provider base URL (HTTPS; local dev HTTP allowed only
  for loopback as configured) and API token; no server URL is hardcoded or prefilled — a
  fresh install starts with an empty server URL field. Validate URL/token, store token securely
  (`cloud.json`, mode 0600), expose only connection status/masked info to UI. Disconnect
  clears token and stops sync/timers. Optional `useForDownloads`.
- **CLOUD-02** Protocol:
  - `GET /v1/stats` connectivity/version/status.
  - `GET /v1/archive/artists|albums|tracks?since=<cursor>&limit<=500` incremental
    manifests returning items, `nextCursor`, `serverTime`; paginate until complete.
  - `GET /v1/tracks/<id>/audio` audio streaming/download with Range and HEAD support,
    Bearer auth, S3-backed redirects allowed only to safe hosts/HTTPS (validate redirect).
  - `POST /v1/requests` for track/album/artist requests with typed request body/result.
- **CLOUD-03** Sync (manual and automatically every ~10 minutes while connected; startup
  sync) merges provider manifests into the local library:
  - merge by stable provider/source IDs + ISRC/fingerprint where appropriate, with **cloud
    metadata precedence on conflicts** (title/artist/album/cover/link) while preserving
    local-only tracks, local file paths, folders and playlists;
  - cloud tracks get `source: 'cloud'`/`cloud` link with audioAvailable/status/provider/
    licence/sourceUrl; metadata-only when no local audio; existing local download attached
    without losing local path;
  - by default (`includeUnavailableTracks: false`) sync links only tracks with archive audio
    and ignores/discards unavailable metadata-only docs while paging the manifest so large
    catalogues do not bloat the library. Unavailable `source: 'cloud'`, pathless placeholder
    rows are pruned immediately on startup (before renderer bootstrap) and when the setting
    is turned off; local tracks, downloaded files, imports and available cloud links are
    preserved. The opt-in setting requires a full manifest resync (cursor reset) and warns
    about the size cost;
  - sync never bulk-downloads available archive audio; local files are created only by
    explicit per-track downloads from the cloud archive or smart download;
  - preserve original `addedAt` and user playlist references; removal from provider does
    not delete local-only tracks or downloaded files (mark link unavailable), document
    tombstone behavior; writes atomic and manifest cursors persisted per entity type.
- **CLOUD-04** System playlist **Cloud Archive** (`pl_cloud_archive`) collects cloud-linked
  tracks. Cloud track rows show streamable/downloadable state; playing streams via
  authenticated app protocol with Range seeking; downloading saves local copy (source
  cloud, attribution/licence) and attaches to existing track.
- **CLOUD-05** Request actions: request track (metadata-only or existing), request album
  (all tracks), request artist (albums/tracks) call `/v1/requests`, show result status and
  pending state ("Queued in Cloud archive"/"Already queued"), and update once provider
  makes audio available on next sync (queued row state clears when the library sees
  playable audio). With cloud-first downloads, Download/Download missing uses this path
  automatically before other sources; an unqueueable/missing track shows a clear
  "Not found in Cloud archive" or provider error. Handle unsupported/unauthorized
  gracefully; never retry forever without user feedback.
- **CLOUD-06** Sync state/errors/lastSync emitted to UI (`onCloudState`). Concurrent
  sync/request operations serialised; stale token shows reconnect guidance. Manifest
  pagination reports live per-page item counts in progress (throttled UI updates) and every
  request has a timeout; users can stop an in-progress sync, which aborts the active request
  and resets syncing state cleanly. The Cloud Archive playlist is capped to the playlist
  track limit (250,000) without failing the whole sync, and the download toggle remains
  interactive while a sync runs. Sync never bulk-downloads archive audio or emits library
  updates per file; manual/on-demand downloads attach one track at a time and reconcile
  queued smart states when audio becomes playable.

## Telegram bot inbox

- **TELEGRAM-01** Configuration takes a BotFather bot token, optional self-hosted local
  Bot API server URL and optional HTTP(S) proxy URL (`http://` or `https://`, e.g.
  `http://127.0.0.1:10808`); validate each value, store in `telegram.json` 0600. The proxy is
  scoped ONLY to Telegram Bot API checks and Telegram file downloads — all other app network
  features connect directly. Changing the proxy while connected triggers a Telegram check
  with the new route. Disconnect stops polling, clears the token and preserves server/proxy
  preferences. Sync runs manually and periodically (about every 5 min) while connected.
- **TELEGRAM-02** Poll updates via Bot API `getUpdates` (long-poll/timeout with offset
  persistence), discover joined chats, and accept audio/voice/document files that are audio
  media. Support official Bot API (`api.telegram.org`) and local Bot API server
  (loopback/self-hosted configured URL) with appropriate file download URLs.
- **TELEGRAM-03** Dedupe by `file_unique_id` persisted so repeated updates/polls never
  import duplicate tracks. Import audio into the app/library (downloaded file via bot API
  token or local server path), store metadata (title/performer/file name, duration, mime,
  source `telegram`, original chat/message refs), cover if thumb available, and add to
  system playlist **Telegram Files** (`pl_telegram_files`). Keep user library playlists
  intact.
- **TELEGRAM-04** Size limits: official cloud Bot API files above 20 MB cannot be
  downloaded; mark them **pending-large** with clear UI explanation and automatically
  retry/import when a local Bot API server is configured (limit up to 2 GB/local server
  constraint). Do not lose update offset for pending items; record failure reason.
- **TELEGRAM-05** Planner/state persists offset, known chats, processed file unique IDs and
  pending items in `telegram.json`; downloads serialised/bounded, failures recorded with
  retry on next sync; emits `onTelegramState` status (connected, chats, imported count,
  pending, error, lastSync). Imported files obey library validation and appear in Local
  Files? (at least downloaded state + Telegram Files + playable local).

## Backup imports (Spotify and Muify bundles)

- **IMPORT-01** Import is offline/local: never send backup contents to any server. Accept
  `.zip`, JSON files and folders via file/folder picker or dropped path; validate archive
  safely (zip-slip protection, entry size/count limits, no execution/extraction outside
  temp dir, ignore unknown entries). Clean temp files after import.
- **IMPORT-02** Detect and name each backup distinctly by schema/source:
  - **Spotify Account Data** export (`Playlist1.json`, `YourLibrary.json`,
    `StreamingHistory_music_*.json`): derive liked songs and playlists; map playlist items
    to tracks (metadata-only), import local files tracking if present; streaming history
    maps to recent-play/history playlist(s) with track metadata when available.
  - **Spotify Extended Streaming History** (`Streaming_History_Audio_*.json`): import
    streamed tracks/plays (deduped by Spotify track URI/episode; skip podcasts/video if not
    music unless supported) into a named backup history playlist/recent plays; counts
    verified with real export (e.g. thousands of tracks).
  - **Muify backup** (`muify-import-v1`, optional rich bundle): restore/merge library
    tracks, playlists, liked songs, history metadata in a versioned validated format
    without overwriting newer/richer existing data.
  - **Spotify Web API backup** (`playlists.json` shape): import playlists and tracks.
- **IMPORT-03** Each import creates/records a named import (backup label distinguishing
  "Spotify Account Data" vs "Spotify Extended Streaming History" etc.) in `imports.json`
  with status, counts and timestamp; import playlists carry backup name; never merges two
  different schemas under one ambiguous playlist name.
- **IMPORT-04** Merge rules: metadata-only tracks get stable deterministic IDs from source
  IDs/ISRC/spotifyUri; import is idempotent (re-importing same file updates counts/records
  without duplicating tracks, playlists or Liked Songs entries); playlist import preserves
  order and dedupes; Liked Songs merge prepends/adds missing without removing existing
  likes; duration takes max/existing correct value; do not create duplicate local file
  entries; no file paths from archive are trusted.
- **IMPORT-05** Report imported/skipped/updated counts and warnings per import file; show
  status/history in Settings → Music sources (Spotify import) and allow re-pick; errors are
  actionable (unsupported schema, corrupt zip, limits exceeded).
- **IMPORT-06** Streaming history entries can populate history play counts/recent plays
  where timestamps exist, bounded/sanitized; naming distinguishes account data vs extended
  history so user can keep both backups imported side by side.

## Shared integration requirements

- **INT-01** Background timers only run while configured/connected and are cleared on quit;
  network failures never crash the app and surface in status.
- **INT-02** All imported/downloaded files go through the same library metadata/cover/
  validation pipeline and trigger state updates (library, playlists, history, enrichment)
  so every screen stays consistent.
- **INT-03** Credentials (`cloud.token`, Telegram bot token) must never appear in logs,
  renderer bootstrap, error messages or exported debug info; redact secrets in errors.
