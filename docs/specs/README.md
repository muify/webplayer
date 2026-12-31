# Muify Client Specifications

These documents are the implementation-neutral behavioural specification for Muify music
clients. They describe **what** a client must do so that a new desktop, mobile, web or
embedded client can be built without reverse-engineering the Android or Linux apps. The
Linux Electron client in this repository is the reference implementation; the Android app
is the feature-parity baseline.

## Reading the specs

- **MUST / MUST NOT / SHOULD / MAY** use their RFC 2119 meanings.
- Requirement identifiers such as `LIB-04` are stable. Tests, pull requests and parity
  matrices should refer to them.
- A *client* is any UI shell (desktop, mobile, web). A *backend* is the layer that owns
  persistence, scanning, networking and media resolution. A backend MAY live in the same
  process as the UI (desktop) or in a service/worker (mobile/web).
- Schemas are JSON unless stated otherwise. Field names match the shared TypeScript model
  in `src/shared/types.ts`; other clients SHOULD keep the same wire names so data folders
  stay portable between clients.

## Core principles

1. **Local-first.** A user's own folders and files are always the primary library. The app
   is fully usable offline for local playback, playlists, search, imports and settings.
2. **Provider-independent.** Cloud archive, Telegram, metadata enrichment, Internet Archive
   and torrent search are optional modules behind explicit user configuration or action.
   No network request happens merely because the app started.
3. **Legal audio only.** Clients MUST NOT bundle or silently enable unlicensed downloaders,
   stream rippers or DRM circumvention. Torrents are strictly opt-in and user-driven. Every
   download records its source/licence when available.
4. **Metadata-only records are first-class.** A track can exist without a local audio file
   (catalogue, Spotify import, archive preview, cloud archive, requested release). Missing
   audio is a normal state with an action, never a broken row.
5. **Never lose user state.** Writes are atomic; validation runs on load and IPC boundaries;
   unknown fields are preserved or safely dropped without wiping the library.
6. **Explain state and failures.** Every long operation (scan, sync, download, enrichment,
   torrent) exposes progress, pause/stop where applicable, and the terminal success or
   failure reason in plain language.

## Modules

| Capability | Specification | Core or optional |
| --- | --- | --- |
| Product, screens, navigation and UX | [01-product-and-ux.md](01-product-and-ux.md) | Core |
| Library, playlists, history and storage model | [02-library-and-data-model.md](02-library-and-data-model.md) | Core |
| Playback, queue, gapless (no crossfade), lyrics, media keys | [03-playback.md](03-playback.md) | Core |
| Metadata enrichment, complete albums and artist profiles | [04-metadata-and-enrichment.md](04-metadata-and-enrichment.md) | Optional online |
| Search and discovery | [05-discovery-and-search.md](05-discovery-and-search.md) | Core local; optional remote |
| Sources, downloads, Internet Archive, torrents | [06-acquisition-and-downloads.md](06-acquisition-and-downloads.md) | Optional |
| Cloud archive, Telegram inbox, backup imports | [07-cloud-telegram-and-imports.md](07-cloud-telegram-and-imports.md) | Optional |
| Settings, security, privacy, platform integration | [08-settings-security-and-platform.md](08-settings-security-and-platform.md) | Core |
| Acceptance checklist and client parity matrix | [09-acceptance-and-parity.md](09-acceptance-and-parity.md) | Reference |

## Building a new client

A new client can be delivered in layers:

1. **Core player (minimum viable):** local folder library + scan, playlists, Liked Songs,
   playback queue, play/pause/seek/shuffle/repeat, search, settings, persistence and atomic
   writes.
2. **Comfort layer:** history, recent searches, system playlists (Local Files, Recent Plays,
   Recently Downloaded), album/artist views, queue reordering, lyrics, media keys/OS media
   session, downloaded/missing state indicators.
3. **Online assistance layer:** metadata enrichment, complete album tracklists, artist
   profiles, catalogue search, Internet Archive search, smart licensed-source download.
4. **Optional integrations:** cloud archive, Telegram bot inbox, Spotify/backup import,
   direct URLs, torrent search/download (opt-in), folder watching and file verification.

Keep the shared behaviours (IDs, source enum, playlist rules, smart-source verdict,
download states, enrichment policies) identical in every client so backup files and user
expectations transfer unchanged.
