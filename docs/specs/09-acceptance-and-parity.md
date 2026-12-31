# 09 — Acceptance Checklist and Client Parity Matrix

Use this checklist when building a new client or reviewing parity. "Required" core rows
must work offline with local files; optional modules may be hidden until configured, but
must meet the same behavioural contract once exposed.

## Core acceptance checklist

### Library and data

- [ ] Add folder recursively scans all supported formats, reads tags/cover, shows progress.
- [ ] Rescan is incremental; unchanged files skipped; removed/changed files handled without
      wiping playlists; unavailable folders don't destroy metadata unexpectedly.
- [ ] Add/remove music folder, watch changes (`autoWatchFolders`), verify library files.
- [ ] Liked Songs like/unlike works from rows, Now Playing and playlist; newest-first.
- [ ] Create/edit/delete user playlists; add/remove/reorder tracks; sort modes; pin max 4;
      pinned ordering pinned → Liked → updatedAt desc.
- [ ] Local Files, Recent Plays (max 100, unique newest-first), Recently Downloaded system
      playlists update automatically and are read-only.
- [ ] Recent searches (max 12, min 2 chars, case-insensitive dedupe) persist/add/remove/clear.
- [ ] Playlists/settings/history/library/playback state persist atomically across restart;
      corrupt/missing files don't crash boot.
- [ ] Tracks support metadata-only state (`path: ''`) with status/action everywhere.

### Playback

- [ ] Play/pause/next/previous/seek/volume/mute/shuffle/repeat off-all-one; queue persists
      and restores paused with position.
- [ ] Queue: play now, play next, add to queue, reorder, remove, jump, clear; duplicate
      tracks tracked by unique entry ID; huge queue supported.
- [ ] Missing/metadata-only tracks are never sent to audio; cloud streams with Range and
      auth; local protocol supports Range/206 seeking.
- [ ] Playback error shows message and auto-skips; stops after repeated failures.
- [ ] Gapless always on (no crossfade/fade): PCM normalized to 48 kHz stereo, edge
      silence trimmed per Android rules, next source scheduled sample-accurately; works
      for medleys, seek/skip/pause/repeat-one, and cloud streams with audible output.
- [ ] Speed (0.5–2×), normalize volume, equalizer presets, sleep timer.
- [ ] Hardware media keys + OS media session metadata/actions; stop clears state.
- [ ] Playing a track records recent play once (not on resumes/seeks).
- [ ] Lyrics: embedded fallback, LRCLIB synced/plain/instrumental, duration match, cache,
      tap-line seek, offline graceful.

### Search and discovery

- [ ] Local search across songs/albums/artists/playlists/mixes, fuzzy/diacritic-insensitive,
      top result + filters, instant offline; recent searches on empty query.
- [ ] Remote catalogue and Internet Archive sections appear separately, debounce/cancel
      stale queries, errors/retries don't hide local results.
- [ ] Tap rule: playable row plays; unplayable starts smart download/source actions.
- [ ] Home greeting, quick actions, Jump back in, Recently played, playlists, downloaded
      albums, mixes, archive card (when relevant), first-run empty state.

### Views and enrichment

- [ ] Album view shows metadata, auto-completes missing tracklist from catalogue, adds
      metadata-only catalog rows, Download missing batch, refresh metadata, More by artist.
- [ ] Artist view auto-enriches; shows bio/members/image/genres/source link, Liked and
      Downloaded count bars → artist collection screen, popular (top 5 expandable),
      discography ≤40, appears on, Download best matches, refresh.
- [ ] Enrichment fills missing fields only, idempotent, fresh ~7 days, prioritises liked,
      auto-enrich import/download max 25, progress + cancel + Enrich missing summary.
- [ ] Catalogue search materialises metadata-only tracks/albums/artists without duplicates.

### Downloads, archive, torrents

- [ ] Downloads queue persists, bounded concurrency, Range resume with `.part`, pause/
      resume/cancel/retry/remove, pause/resume/stop/retry-all-failed/clear-finished.
- [ ] HTML/JSON/plain/empty responses rejected; filenames sanitized; collisions suffixed.
- [ ] Direct URL modal validates URL, requires rights checkbox, optional metadata/attach.
- [ ] Smart download resolves direct/cloud/archive/licensed/torrent-if-enabled, matches
      exact/likely only, shows state, falls back to manual sources; batch album/artist/
      playlist download skips playable tracks and reports aggregate.
- [ ] Downloads screen sections, controls, per-task progress/actions, storage summary.
- [ ] Internet Archive search filters netlabels/CC-PD, licence/attribution, skips junk,
      dedupes encodings, cap 80 tracks; release screen 4 row states + Download release.
- [ ] Torrents off by default, confirmation to enable, blocked operations when off; search
      across providers ranked quality/seeders; add file/magnet/URL, inspect, audio-only
      selection, pause/resume/cancel/remove, import to library/Local Files.

### Integrations

- [ ] Cloud archive configure/disconnect/sync (incremental, 10 min), merge rules keep
      local tracks/playlists, Cloud Archive playlist, stream Range+auth, download local,
      request track/album/artist, status errors.
- [ ] Telegram connect/disconnect/sync (5 min), dedupe file_unique_id, Telegram Files
      playlist, 20 MB pending-large → local Bot API up to 2GB, status.
- [ ] Spotify Account Data vs Extended Streaming History detected/named separately;
      Spotify API playlists and muify-import-v1; zip/JSON/folder import; offline, safe zip,
      idempotent, counts/warnings, no duplicate playlists/tracks.
- [ ] Settings sections/labels/defaults per spec; privacy/security constraints; Linux
      desktop identity/icon/pinning (`com.muify.linux`, desktop entry, icons 16–512 + SVG,
      installer fallback and legacy migration); in-app updates checksum/atomic.
- [ ] Accessibility/keyboard: focus rings/labels/tabs/menus/dialog focus trap/Escape/arrows/
      Space behavior/reduced motion; offline mode retains local experience.

## Reference client parity matrix

Status legend: **Done** implemented and covered by tests (UI noted where verified by build);
**Partial** backend/API present but UI or sub-behaviour incomplete; **Planned** specified
for future work. Keep this table updated as clients evolve.

| Capability | Android baseline | Linux desktop (v1.3.4) | Web player (`muify/webplayer`) |
| --- | --- | --- | --- |
| Local library scan/metadata/covers | Done | Done (existing + tests) | Done (browser file/folder picker → IndexedDB `audioBlobs` + 7 CC starter tracks) |
| Folder watching / verify files | Phone folders + sync | Partial: watch/poll + verify backend; folder sync UX simplified | N/A (browser sandbox; storage summary via `navigator.storage.estimate()`) |
| Playlists/Liked/pin/sort/reorder | Done | UI/persistence updated; pin/sort helpers tested | Done (persisted in IndexedDB) |
| History, recent plays, recent searches, system playlists | Done | Backend + tests done; UI wiring this release | Done (IndexedDB) |
| Playback queue/persist/repeat/shuffle/seek | Done | Existing; media session/recording enhanced this release | Done (persisted queue, Media Session API, starter + cloud + local) |
| Gapless (no crossfade) | Android seamless PCM pipeline | Android-matched Web Audio scheduling + edge-silence trimmer | Done for local/starter blobs; direct element streaming for cross-origin S3 cloud redirects |
| Speed / normalize / equalizer / sleep timer | Android player | This release (UI + Web Audio chain where supported) | Done (Web Audio chain for local/starter; native rate/volume for S3 redirects) |
| Lyrics (embedded + LRCLIB synced) | Done | Service + parser tested; UI overlay this release | Done (LRCLIB direct + IndexedDB 14-day cache) |
| Metadata enrichment / complete album tracklist | Done | Service/client/merge tested; Album/Artist UI this release | Partial (on-demand from Cloud Archive `/v1/artists/{id}`) |
| Artist profile + liked/downloaded collections | Done | Service tested; screens this release | Done (Cloud Archive artist/album materialization) |
| Search local/recent/filters/catalogue/archive | Done | Local existing; recent/filter/remote UI this release | Done (local + live public `/v1/search` with 90s LRU cache + Internet Archive) |
| Internet Archive search/release/download | Done | Client/download tested; ArchiveScreen this release | Done (direct browser fetch to `archive.org`) |
| Downloads queue (pause/resume/retry/batch) + screen | Done | Service tested; Downloads screen this release | Partial (cloud download to IndexedDB + browser download fallback on S3 CORS redirect) |
| Smart licensed source finder & download | Done | Services tested; UI actions this release | Partial (Cloud-first download + Internet Archive manual download) |
| Torrents opt-in search/add/engine | Done | Search/engine/service tested; sheets + opt-in UI this release | N/A (native P2P unavailable in browser) |
| Cloud archive sync/merge/stream/download/request | Implemented in app | On-demand cloud-first download/queue with inline queued/not-found states; no background mirroring | Done (on-demand search, auth, direct S3 stream/download, requests, no mirroring) |
| Account auth & Premium subscriptions | In-app username/device auth | In-app username auth + built-in cloud endpoint | Done (cookie auth `client:"web"`, captcha, TopBar plan pill, Premium modal & Telegram CTA) |
| Telegram bot inbox + local Bot API pending | Implemented in app | Done (prior work; backend + Settings card + playlist) | N/A (requires native/local Bot API) |
| Spotify Account Data + Extended History imports | Backup import | Done (prior work; verified with real zips) | Partial (client-side JSON import) |
| Direct URL import with rights attestation | Android | Backend done; modal this release | Done (HTTPS direct URL import) |
| Settings sections/privacy/update | Done | Expanded this release; updates existing | Done (EN/FA shared `muify-lang`, IndexedDB cache controls; no desktop updater) |
| Linux desktop icon/pinning identity | N/A | Fixed in v1.0.1 (`com.muify.linux`, icons, migration) | N/A |
| Media Session/MPRIS metadata | Android media session | This release via navigator.mediaSession + keys | Done (`navigator.mediaSession` + keyboard shortcuts) |
| Share track/playlist | Share sheet | Clipboard/copy info; platform share where available | Done (Clipboard API) |

## New-client definition of done

A new client is feature-complete when the core checklist passes on all platforms it ships
to, every optional module it exposes passes its section, data files remain schema-compatible
and portable, security/privacy requirements are enforced at boundaries, accessibility and
offline behaviours are verified, and automated tests + production build pass. Platform-only
differences (file pickers, share sheet vs clipboard, background service rules, storage
locations) must be documented in the client README without weakening the behavioural
contract.
