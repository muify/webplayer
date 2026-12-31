# 06 — Music Sources, Downloads, Internet Archive and Torrents

This spec covers acquisition of audio onto the device. The legal baseline is mandatory:
Muify downloads only audio the user has the right to download, records licence/attribution
where provided, never circumvents DRM, and never ships or auto-enables unlicensed torrent
search.

## Source types

- **SRC-01** Track `source` values: `local` (folder), `cloud`, `spotify`, `telegram`,
  `archive`, `direct`, `torrent`, `catalog`, `import`. Downloads preserve/attach the true
  origin and store in the app downloads directory (or user-chosen downloads folder), then
  are imported into the library as local playable files, often also appearing in **Local
  Files** and **Recently Downloaded**.
- **SRC-02** Downloading an existing metadata-only track attaches the downloaded file to
  that same track ID (preserving playlist/history references) rather than creating a
  duplicate. If a matching local track already exists/dedupe matches, reuse it.
- **SRC-03** Downloads MUST NOT overwrite an unrelated existing file. Sanitize filenames
  (strip path separators, control chars, trailing dots/spaces, limit length, preserve
  extension); if collision, suffix ` (2)` etc. Use a `.part` temporary file and atomic
  rename on completion.
- **SRC-04** Audio validation: reject responses that are HTML/JSON/plain text/error pages
  (by Content-Type and/or leading bytes), zero-byte, or clearly not audio; enforce timeout
  and maximum size limits. HTTPS required except explicitly allowed provider/local tests
  and never block private/loopback targets for public URL imports (SSRF guard).
- **SRC-05** When `includeRestrictedLicenses=false` (default), source finders/archive
  downloads reject items without a recognized permissive license URL. User opt-in is
  required to relax this and UI must explain the change.

## Download queue and engine

- **DL-01** Download state persists (`downloads.json`, versioned) with tasks: id/trackId,
  URL, title/artist/album, source kind/label/licence/attribution/sourceUrl, target path,
  temp path, status, bytes received/total, createdAt/startedAt/finishedAt, error, retry
  count. Statuses: `queued`, `resolving`/`smart`, `downloading`, `paused`, `failed`,
  `completed`, `canceled`.
- **DL-02** HTTP engine supports HTTP Range resumption: on pause/resume/restart continue
  from `.part` size with `Range: bytes=N-` when server supports it (handle 200 restart),
  persist received bytes/progress. Validate final size if Content-Length known.
- **DL-03** Concurrency is bounded (default 2 active HTTP downloads) with a queue for the
  rest. Operations: enqueue, pause, resume, cancel/stop (delete .part), retry failed, remove
  task (optionally delete completed file), pause all, resume all, stop all, retry all
  failed, clear finished. Progress updates are throttled and emitted to UI; persisting task
  state before mutating in-memory list avoids races.
- **DL-04** On completion: read tags/cover through the normal metadata pipeline, import into
  library (attaching existing metadata-only track if applicable), record download history,
  update system playlists, optionally auto-enrich, and notify UI. Failure stores readable
  error (HTTP status, invalid content, disk error) and allows retry.
- **DL-05** On app startup restore persisted incomplete/paused tasks; don't auto-resume
  canceled/failed; queued tasks may resume if user preference permits (default queue
  resumes unless explicitly stopped—document behavior).
- **DL-06** Storage summary reports download/library sizes (walk directories safely), free
  space when available, completed count, and torrent totals; bounded computation.

## Direct URL import

- **DL-10** Accept `{ url, title?, artist?, album?, attachTrackId? }`; require valid
  `https://` (or allowed http where policy allows) URL with no credentials; reject
  localhost/private/link-local/metadata IPs; show clear validation errors.
- **DL-11** Direct URL modal MUST require a rights checkbox ("I have the right to download
  and keep this audio") before submission; once accepted create download task with source
  `direct`, optional metadata overrides, attach to `attachTrackId` when provided.
- **DL-12** URL import supports common audio extensions/response content types; filename
  derived from URL path or metadata; never executes remote content.

## Smart download (legacy "download missing play" flow)

- **DL-20** When user activates an unplayable/metadata-only track/album/playlist row,
  smart download checks sources in order until one succeeds or queues:
  1. when the cloud archive is connected and `useForDownloads` is on (default): if the
     track has archive audio available, download it from the cloud immediately; otherwise
     queue it through cloud `POST /v1/requests` and show **Queued in Cloud archive**;
     if the archive cannot queue/find it, show **Not found in Cloud archive** (or the
     exact provider error) instead of a generic failure — do not silently fall through to
     unrelated sources,
  2. when cloud is not used: known direct `downloadUrl` with acceptable license (SRC-05),
  3. Internet Archive exact-ish licensed match,
  4. licensed source finder matches,
  5. torrent search **only if `torrentsEnabled`**.
  Cloud sync itself never mirrors archive audio in the background; archive downloads are
  user-driven/on-demand only.
- **DL-21** Match target carries title, artist, album, duration, ISRC/MBID/album track
  number. Candidate matching normalizes text (lowercase, strip punctuation/feat./remaster),
  scores title/artist/album/duration similarity, rejects junk/wrong media, and yields a
  confidence/verdict (`exact`, `likely`, `weak`/`manual`). Auto-download only for
  sufficiently strong matches; otherwise return "no exact licensed source" and list manual
  options.
- **DL-22** Smart state per track is persisted in memory/UI: idle, searching, downloading
  (progress), queued (cloud archive queue with message), completed, failed (reason; shown
  inline in the track row, e.g. "Not found in Cloud archive"), needsManual (candidates).
  Emits `onSmartDownloadsState`; queued/failed cloud states clear when the library receives
  playable audio for that track.
- **DL-23** Batch smart download (`smartDownloadTracks`, e.g. album/playlist download
  missing, max 25 per invocation or bounded) processes requests with bounded concurrency,
  prioritises order, and reports aggregate via task list + toasts; already playable tracks
  skipped. Pause/resume/stop-all of downloads also affects smart tasks.
- **DL-24** `findLegalSources(trackId)` returns ranked `LegalSourceMatch` entries (source
  archive/catalogue/direct/etc., title/artist/album/format bitrate duration/licence/
  attribution/sourceUrl/downloadUrl, match score/reasons, requiresTorrents?). UI must show
  licence/quality; download action routes through queue with attribution stored.

## Album, artist, playlist and cloud downloads

- **DL-30** Album **Download** downloads missing tracks (metadata-only/remote-not-local) in
  order with bounded batch; already downloaded tracks skipped; shows aggregate progress and
  per-row status; failures don't abort entire batch, summary lists success/fail counts.
- **DL-31** Artist **Download best matches** selects best available licensed source for
  missing top/popular tracks (capped batch, e.g. 10–25) and queues sequentially; exact-match
  requirement applies.
- **DL-32** Playlist **Download missing** queues up to max 25 missing tracks per action
  (repeatable), preserving playlist order; shows summary and updates rows.
- **DL-33** Cloud archive track download is on demand (never bulk-mirrored during sync):
  requires configured cloud provider with cloud-first downloads enabled; stores source
  attribution/licence; local copy makes track playable offline and updates playlists.
  Missing tracks queue through provider `/v1/requests`; album/artist request actions also
  use `/v1/requests` and show provider track counts/status (see module 07).

## Internet Archive downloads

- **DL-40** Archive release "Download release" queues the release's eligible tracks as
  cloud/archive downloads with per-file URL, licence and attribution, limited by batch
  bounds and skipping tracks already local; per-track download button does the same for
  one file. Store attribution/license/sourceUrl on each imported track and show in track
  info/details.
- **DL-41** Archive search release track list must display attribution/licence footer;
  downloaded tracks in Local Files retain link to original release.

## Torrents (opt-in only)

- **TOR-01** Torrents are **disabled by default** (`torrentsEnabled=false`). All torrent
  IPC/operations except status/opt-in setting MUST reject or no-op while disabled. Enabling
  requires explicit confirmation explaining copyright responsibility; users can disable
  and stop/remove tasks. UI hides torrent search/results until enabled and labels results
  clearly.
- **TOR-02** Torrent search runs user queries against public indexes (e.g. Torrents-CSV,
  BT4G RSS, Knaben HTML, apibay cat=100) with timeouts/retries, parses title/seeders/size/
  magnet/infoHash/source page/date, filters obvious junk (non-audio/extensions/adult spam/
  malicious patterns) and ranks by audio-quality keywords (FLAC/lossless > 320 > 256 > 128),
  seeders and source; dedupes by infoHash. Return typed results/errors; partial provider
  failure must still return others.
- **TOR-03** Adding a torrent supports `.torrent` file, magnet URI and URL to a `.torrent`.
  Parse/validate magnet (`xt=urn:btih:…`, trackers) and torrent metadata; preview name,
  total size and file list; select **audio-only** files by default (audio extensions,
  skip samples/videos/images/text) exposing selection UI. Enforce size limits and path
  safety. Torrent engine store (download dir) is app-controlled; user must not target
  arbitrary existing dirs silently.
- **TOR-04** Torrent tasks persist (`torrents.json`) without raw magnet secrets? store
  metadata needed to resume; tasks have status (`queued`, `downloading`, `seeding`?,
  `paused`, `completed`, `failed`, `canceled`), progress bytes/speed/peers, selected files,
  output dir, name, origin/licence/sourcePage if provided, error.
- **TOR-05** Task controls: pause, resume, cancel/stop, remove, set file selection while
  metadata available; pause all/resume all/stop all/clear finished; engine lifecycle handled
  cleanly on quit. On completion, audio files are imported into library as local tracks
  with `source: 'torrent'` (preserve attribution/sourcePage/license where supplied),
  Local Files/Recently Downloaded updated, smart-download waiters resolved.
- **TOR-06** Torrent UI: opt-in card + confirmation, search box/results with quality badges
  and magnet/open actions, "Add torrent" (file/magnet/URL) inspect sheet with file selection
  and progress, task list in Downloads screen and settings warning; explicit notice that
  Muify does not host/provide copyrighted content and user is responsible.

## Failure, retries and partial state

- **DL-50** Every failed task surfaces a concise reason and retry where retry can succeed
  (network/HTTP 5xx/timeout). Permanent failures (invalid content/rights/licence/missing
  source) say why and offer another source/manual action.
- **DL-51** Cancelling removes `.part`/temporary files; removing a completed task asks
  whether to delete the downloaded audio file (and if deleted from library, update
  playlists/files safely). No operation deletes user's original folders.
- **DL-52** Download and smart task events are emitted via structured state; UI state
  survives navigation. Concurrency/races are serialised per task and store writes atomic.
