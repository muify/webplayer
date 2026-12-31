# 01 — Product, Screens and UX

## Identity and shell

- **UX-01** The product name is **Muify**. Clients MUST use the green rounded-square note
  mark consistently for app icon, launcher/desktop entry, window icon, favicon and internal
  placeholders; the secondary typeface is Figtree when bundled.
- **UX-02** A desktop client SHOULD use four zones: navigation sidebar (Home, Search, Your
  Library, playlists, Create playlist, Add music), main scrollable content, toggleable Now
  Playing side panel (Queue / Lyrics / Info), and a persistent bottom playback bar.
- **UX-03** A mobile client MAY replace the sidebar with a bottom navigation bar (Home,
  Search, Library), use a mini-player above it and a full-screen Now Playing sheet. The
  information architecture in this spec still applies.
- **UX-04** Navigation history MUST support back and forward across screens, preserving
  scroll/selection where practical. Deep links to albums, artists, playlists, collections,
  archive releases and settings sections MUST be representable as routes.
- **UX-05** Destructive actions and destructive-looking operations MUST require clear
  labelling; deleting a playlist, removing a folder, deleting a device file and clearing
  finished downloads are distinct actions and MUST NOT be conflated.

## Routes / screens

Every client MUST provide these destinations (or platform equivalents):

| Route | Purpose |
| --- | --- |
| Home | Greeting, quick actions, recently played, playlists, downloaded albums, discovery |
| Search | Local search + filters, recent searches, remote catalogue/archive results |
| Library | Playlists / Artists / Albums tabs, sort/filter, list/grid, Downloaded view |
| Playlist / Liked | Playlist detail, editable or system playlists, play controls |
| Album | Album metadata, complete tracklist, download action, related albums |
| Artist | Artist profile, counts, popular tracks, discography, appears-on |
| Artist collection | Liked or Downloaded tracks for one artist (`kind: liked \| downloaded`) |
| Archive search | Internet Archive search with licence-aware release cards |
| Archive release | Internet Archive item view with track states and download release |
| Downloads | Active/paused/failed/completed downloads, torrents, storage summary |
| Settings | Library, Downloads, Music sources, Software updates, About |

### Home (HOME-01…)

- **HOME-01** Show a time-aware greeting and the user's name/library summary without
  asking for an account.
- **HOME-02** Provide quick actions: Play Liked Songs, Shuffle Library, Search, Add music.
- **HOME-03** Show **Jump back in** from recently played albums/artists/playlists/mixes,
  newest first, without duplicates; remove stale IDs gracefully.
- **HOME-04** Show the user's playlists, recently played tracks ("Recent plays"),
  recently downloaded albums, and downloaded albums missing from "Jump back in".
- **HOME-05** Provide generated mixes/cards when enough library data exists (genre-based,
  liked-based, library shuffle), each with a stable route `mix/<id>`.
- **HOME-06** When online discovery is enabled, show an **Internet Archive** discover card
  leading to archive search; when unconfigured it may be hidden or clearly labelled.
- **HOME-07** When the library is empty, show a first-run empty state focused on adding a
  folder and importing a backup; do not show a wall of empty carousels.

### Search

See [05-discovery-and-search.md](05-discovery-and-search.md) for indexing and ranking.

- **SRCH-UI-01** Search input MUST debounce remote work (~180 ms) while local results stay
  responsive; provide clear (×) and Escape-to-clear behaviour.
- **SRCH-UI-02** Show recent searches when the query is empty; selecting one re-runs it.
  Recent searches are removable individually and clearable.
- **SRCH-UI-03** Filter chips MUST include All, Songs, Artists, Albums, Playlists.
- **SRCH-UI-04** In All mode, show a top result, then grouped sections; a selected result
  opens details or starts playback using the shared activation rule.
- **SRCH-UI-05** Remote sections ("From the catalogue", "From the Internet Archive") MUST
  appear separately from local results and show spinners, empty states and retry on error.
- **SRCH-UI-06** Tapping a track row that is playable plays it immediately; tapping an
  unplayable/metadata-only row starts the smart download flow (or opens its unavailable
  action sheet) rather than appearing broken.

### Library

- **LIB-UI-01** Tabs: Playlists, Artists, Albums, Downloaded. Each supports sorting and
  filtering/search within the library.
- **LIB-UI-02** Playlists tab lists pinned playlists first, then Liked Songs, then user
  playlists ordered by most recently updated; system playlists (Local Files, Recent Plays,
  Recently Downloaded, Cloud Archive, Telegram Files) appear with clear badges and cannot
  be deleted.
- **LIB-UI-03** Albums/Artists support list and grid layouts; show pin/ownership/download
  indicators where meaningful.
- **LIB-UI-04** Downloaded view lists only albums/artists/tracks with local audio.
- **LIB-UI-05** Folder and storage controls live under Settings → Library; file verification
  reports checked/missing/unreadable counts.

### Playlist detail

- **PL-UI-01** Show cover mosaic, title, description, track count, total duration, owner
  (system/user), play, shuffle, download-missing, sort, and overflow menu.
- **PL-UI-02** Special system playlists:
  - **Liked Songs** (`liked`): always available, heart toggle on every track, custom hero.
  - **Local Files** (`pl_local_files`): every local/devices audio track, auto-maintained.
  - **Recent Plays** (`pl_recent_plays`): unique tracks newest-first, max 100, read-only.
  - **Recently Downloaded** (`pl_recently_downloaded`): downloaded tracks newest-first.
  - **Cloud Archive**, **Telegram Files** (and any backup-specific playlists): generated
    by optional integrations.
- **PL-UI-03** User playlists support rename, description edit, delete, pin/unpin (max 4
  pins), drag reorder (`Sort` mode toggled by `Done`), add/remove tracks, and bulk download
  of missing tracks with a bounded batch (1–25).
- **PL-UI-04** Long playlists MUST paginate/virtualise (start with 100 rows per page; a
  "Show more" increments without blocking UI). All operations act on selected/paged rows
  correctly.
- **PL-UI-05** Create/Edit playlist modal validates non-empty names, trims whitespace,
  shows character limits and preserves tracks when metadata changes.
- **PL-UI-06** Tracks that are missing locally show their status/action; rows remain in
  place after restart.

### Album detail

- **ALB-UI-01** Opening an album MUST show known metadata immediately, then automatically
  request a complete tracklist if it is incomplete, stale, or missing.
- **ALB-UI-02** Show cover, title, artist link, year, album type, label, genres, total
  duration, description/review where available, and an explicit refresh-metadata action.
- **ALB-UI-03** Tracklist shows every track in disc/track order, including metadata-only
  tracks that have no local file, with per-row status (playable / downloadable / queued /
  downloading / failed / remote).
- **ALB-UI-04** Provide **Download** for missing tracks (bulk smart/cloud/archive download
  with progress), plus Play and Shuffle for playable tracks.
- **ALB-UI-05** Show **More by this artist** and related release links when available.

### Artist detail

- **ART-UI-01** Opening an artist automatically enriches the profile when missing/stale;
  render known local data while loading.
- **ART-UI-02** Header shows image, name, genres, bio/about with source link, members, and
  Play / Shuffle and **Download best matches** actions.
- **ART-UI-03** Show **Liked** and **Downloaded** count bars for this artist; selecting a
  bar opens the artist collection route (`collection/<artistId>/liked|downloaded`).
- **ART-UI-04** Show Popular tracks (top 5 by play count/likes, expandable), Discography
  (albums, max 40, local and catalogue), and Appears on.
- **ART-UI-05** Show a refresh-metadata control and clear empty/error states.

### Artist collection

- **COL-UI-01** A single screen lists either the artist's liked tracks or downloaded/local
  tracks with sorting, Play/Shuffle, Download missing (downloaded view may omit), and
  navigation back to the artist.

### Archive release

- **ARCH-UI-01** Show release metadata: title, creator, date/year, description, licence and
  attribution (with link), source link, cover/track list.
- **ARCH-UI-02** Each track has one of four states: PLAYABLE (already local), DOWNLOADING
  (queued/in-progress), FAILED (retryable), REMOTE (not local; downloadable). Tapping a
  REMOTE row downloads/attaches it; tapping PLAYABLE plays it.
- **ARCH-UI-03** Provide **Download release** as a batch with remaining-track progress and
  per-track selection where supported; dedupe existing local tracks.
- **ARCH-UI-04** Display licence/attribution footer and link out safely; never store
  attribution-less archive audio as if it were user-owned.
- **ARCH-UI-05** Handle loading, not-found, no-audio, partial-failure and offline states.

### Downloads

- **DL-UI-01** Sections: active/downloading, paused, failed, completed/recent, plus torrent
  tasks when enabled. Each task shows name/artist, source, progress (bytes/percent), speed
  or state, and actions valid for that state.
- **DL-UI-02** Offer Pause all, Resume all, Stop all, Retry failed, Clear finished; show
  counts and disable actions with nothing to act on.
- **DL-UI-03** Show storage summary: downloads size, library size, free disk space (if
  available), torrents summary.
- **DL-UI-04** Task actions: pause, resume, retry, cancel/stop, remove (remove partial files
  after confirmation). Completed downloads link to the resulting track/album and can reveal
  the file in the OS file manager where supported.
- **DL-UI-05** Smart-download resolution shows its phase (finding sources, trying source,
  queued, needs manual action) on the track row and in the downloads screen.

### Now Playing, queue and mini player

- **NP-UI-01** Now Playing shows artwork, title, artist/album links, heart, source/context
  badge, seek bar with elapsed/remaining, previous/play/next, shuffle, repeat, speed,
  queue toggle, lyrics toggle, add-to-playlist, track info/menu.
- **NP-UI-02** Lyrics overlay supports synced (highlight active line, tap line to seek),
  plain text, instrumentation/no-lyrics state, and loading/error/retry.
- **NP-UI-03** Queue overlay groups **Playing next** (context queue) and **Manually added**
  tracks, allows jump-to-track and drag reorder, remove single item, clear queue/manual
  section, and shows current entry clearly.
- **NP-UI-04** Go-to menu offers Album and Artist (when known), and Copy track info/source.
- **NP-UI-05** Playback errors are visible inline/toast and auto-skip tracks that cannot be
  decoded or resolved, stopping after repeated consecutive failures.
- **NP-UI-06** A desktop mini playback bar remains visible on every screen; on mobile a
  compact mini-player expands into Now Playing.

### Menus, sheets and modals

- **UI-MENU-01** Track menu (right-click, ⋯, Shift+F10/ContextMenu) MUST contain only
  valid actions: Play, Play next, Add to queue (only if playable), Add to playlist, Like,
  Go to album, Go to artist, Remove from playlist (in playlist context), Remove download,
  Delete from device, Refresh metadata, Find exact licensed source, Search torrents (if
  enabled), Search Internet Archive, Attach audio from link, Import audio files, Copy
  info/share, Track info. For metadata-only tracks, acquisition actions replace play-only
  actions as appropriate.
- **UI-MENU-02** Playlist menu: Play, Shuffle, Pin/Unpin (max 4), Download missing,
  Edit, Copy link/info, Share (platform share sheet or clipboard), Delete for user
  playlists.
- **UI-MODAL-01** Add music / Sources sheet groups: Local folders, Direct URL, Import
  backup (Spotify/Muify), Telegram, Cloud archive, Internet Archive, Torrents, Folder
  watching.
- **UI-MODAL-02** Direct URL modal requires a URL and a mandatory "I have the right to
  download this audio" checkbox; optional title/artist/album; explains local-only storage.
- **UI-MODAL-03** Torrent opt-in modal explains legality and that torrent is off by
  default; enabling requires explicit confirmation and persists `torrentsEnabled=true`.
  Search/add UI is hidden/disabled while off.
- **UI-MODAL-04** Legal source finder lists candidate matches with source badge, quality,
  licence/attribution, confidence and action (Download/Open source), and can report no
  match.
- **UI-MODAL-05** Folder sync modal shows watched folders, sync mode (mirror) and last
  verified status.

### Settings

Sections MUST be reachable directly by route:

- **SET-UI-01 Library:** folders (add/remove/rescan), file verification, folder watching,
  auto-enrich toggle, enrich missing + progress, storage summary.
- **SET-UI-02 Downloads:** download quality, Wi-Fi-only (mobile), concurrent limit/summary,
  queue controls, storage, normalize volume, equalizer preset, playback speed default,
  include restricted licences; gapless playback is shown as informational (always on, no
  crossfade control).
- **SET-UI-03 Music sources:** Cloud archive card, Telegram card, Internet Archive
  permissive search toggle/licenses, Torrents opt-in + safety text, Direct URL, Spotify
  backup import, local folders, provider registry/credits.
- **SET-UI-04 Software updates:** current version, check/download/install, release notes,
  progress, automatic check toggle, error states. When a newer compatible release is
  available, a compact update card slides up from the bottom above the playback bar across
  all routes, announced politely. It can be swiped away in either horizontal direction or
  downward (mouse or touch), dismissed with an accessible close button, or opened with
  **Update**, which routes to Settings → Software updates. It stays hidden for that version
  across restarts, respects reduced motion, shifts the toast stack upward so they never
  overlap, and clears immediately when the update is no longer available. Automatic checks
  run at launch and every six hours while the app stays open, still throttled to once per
  24 hours and gated by `autoCheckUpdates`.
- **SET-UI-05 About:** version, licences/attribution (Figtree OFL, samples CC-BY), source
  link, privacy summary.

## Cross-cutting UI rules

- **UI-STATE-01** Every asynchronous screen MUST have loading, empty, error-with-retry,
  partial-data and offline states. Skeletons/spinners MUST not blank already-known data.
- **UI-ROW-01** Track row status precedence is deterministic: playing > error/missing >
  downloading/resolving > downloaded/playable > remote/metadata-only. The primary action
  reflects that state.
- **UI-A11Y-01** Use semantic controls: buttons for actions, real dialog with focus trap
  and Escape for modals, menus with roving focus and keyboard activation, visible focus
  rings, labelled sliders, `aria-pressed`/`aria-current` for toggles/tabs/navigation, and
  adequate contrast.
- **UI-KBD-01** Space toggles play/pause except while typing, on sliders, or inside
  dialogs/menus; arrows seek/change volume where applicable; Shift+F10 opens context menu;
  Enter activates focused row; shortcuts are discoverable in tooltips/shortcuts help.
- **UI-MOTION-01** Respect `prefers-reduced-motion`; never gate playback controls behind
  animation completion.
- **UI-FEEDBACK-01** Toasts are announced politely, do not steal focus for routine success,
  and errors include a next step (retry, configure, open settings).
- **UI-RESP-01** Desktop layouts adapt from 960 px minimum upwards; mobile layouts stack
  cards and keep touch targets ≥ 44 px.
- **UI-OFFLINE-01** Starting offline MUST still show library, playlists, downloads and
  cached enrichment; remote actions show a concise offline message without discarding
  queued local work.

## Visual language

- Dark-first, high-contrast surfaces with green accent; CSS variables for colours, spacing
  4/8 px rhythm, 12–16 px card radii, restrained shadows. Existing Linux CSS tokens are
  the visual reference; new clients SHOULD preserve hierarchy (page title, section heading,
  metadata, captions) and cover-art-forward cards.
