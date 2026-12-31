# 08 — Settings, Security, Privacy and Platform Integration

## Settings

- **SET-01** All settings live in `settings.json` (`Settings` v1) with validated patch
  updates (only known fields, correct types/ranges). Invalid updates are rejected with a
  readable error; UI reverts optimistic toggles on failure.
- **SET-02** Defaults and meanings:

| Field | Default | Range / behaviour |
| --- | --- | --- |
| `autoCheckUpdates` | `true` | Check releases on launch and every 6 h while open (throttled to once per 24 h) |
| `lastUpdateCheckAt` | `null` | Bookkeeping timestamp |
| `downloadQuality` | `'high'` | `normal \| high \| very_high` preference for licensed sources/archive/cloud quality selection (best effort by source) |
| `includeRestrictedLicenses` | `false` | Allow archive/source items without confirmed permissive CC/PD licence; UI warning |
| `autoEnrichOnImport` | `true` | Auto-enrich up to 25 newly imported/downloaded tracks |
| `torrentsEnabled` | `false` | Explicit opt-in; all torrent operations blocked until true |
| `normalizeVolume` | `false` | Loudness normalisation on audio chain |

Gapless playback is always on with no stored toggle or crossfade setting (shown
informationally in Settings); legacy `crossfadeSeconds` fields are dropped on load.

| `equalizerPreset` | `'flat'` | `flat\|bass\|rock\|pop\|vocal\|electronic` |
| `playbackSpeed` | `1` | 0.5–2.0× playback rate default |
| `autoWatchFolders` | `true` | Inotify/poll rescan for library folders |

- **SET-03** Settings changes persist immediately, emit updated settings/state to all
  views; dependent behaviour (watchers, torrent gating, enrichment auto-run) reacts live.
- **SET-04** Settings screen content and sections follow [01-product-and-ux.md](01-product-and-ux.md#settings).
- **SET-05** Available-update prompt: a compact, politely announced bottom card above the
  playback bar shows on every route when a newer release with a compatible asset is found.
  Swiping left, right or down with mouse or touch (upward drags never dismiss) or an
  accessible dismiss button hides it for that version across restarts; a newer version
  shows it again. Update opens Settings → Software updates, the card leaves
  immediately when the update is unavailable, respects reduced motion, and shifts toasts
  upward so they do not overlap. Checking never installs automatically.

## Security

- **SEC-01** Keep the renderer sandboxed with `contextIsolation: true`, `nodeIntegration:
  false`, `sandbox: true`, `webSecurity: true`, no `webviewTag`, no navigation to arbitrary
  URLs, `window.open` denied/handled safely. Expose a narrow typed preload API only
  (`contextBridge`); all IPC payloads are validated/whitelisted in main.
- **SEC-02** Protocol handlers (`muify://audio`, `muify://cover`, etc.) resolve only through
  validated IDs; prevent path traversal/symlinks escaping allowed directories, never serve
  arbitrary filesystem paths. Cover/remote media fetches allow HTTPS only (except explicit
  local provider config), reject private/loopback/link-local/metadata IPs and redirects to
  them (SSRF protection with DNS resolution/allowlist as applicable), enforce size/time
  limits and content-type checks.
- **SEC-03** External links: allowlist known safe hosts/protocols (`https`) or validate via
  shared `isAllowedExternalUrl`; source links use a broader but safe `openWebUrl` validator
  that still restricts to http(s) and blocks local/executable schemes (`javascript:`,
  `file:`, etc.). Never pass user-provided URLs to shell.
- **SEC-04** Zip import validates entry paths/sizes/counts (zip slip/bomb protection);
  torrent file paths sanitized; direct URLs validated (no private network, credentials,
  unsupported schemes); downloaded filenames sanitized.
- **SEC-05** Update system: fetch official GitHub Releases API over HTTPS, validate asset
  names/URLs belong to repo, verify SHA-256 checksum before install, refuse draft/
  prerelease/invalid SemVer, atomic replace of AppImage only with write permission, never
  run sudo, never overwrite running binary unsafely; non-AppImage installs reveal verified
  file and give manual command. No auto-install without user action.
- **SEC-06** Secrets/tokens are stored with 0600, never logged or sent to renderer; error
  messages redact tokens/auth headers. Cloud/Telegram provider URLs and redirects validated.
- **SEC-07** Rate-limit and timeout outbound requests; cap response sizes when parsing JSON/
  HTML/RSS/torrent metadata to avoid memory abuse. Treat all network/imported data as
  untrusted (no eval/dynamic code).
- **SEC-08** No telemetry/analytics. Network requests occur only for user-configured or
  user-triggered features (updates check, enrichment, archive/catalogue search, cloud,
  Telegram, downloads, lyrics lookup) and can be minimized/offline.

## Privacy and data ownership

- **PRIV-01** Library, playlists, history, enrichment and credentials live under the user
  data dir only; users can inspect/back up the JSON + covers. No accounts required.
- **PRIV-02** Cache cleanup policies keep covers/remote images bounded; downloads and
  temp `.part` files are under app downloads dir with clear removal actions.
- **PRIV-03** Privacy summary in Settings/README states what is local, what optional
  services contact, what data is sent (search terms to public archives/catalogues/lyrics,
  cloud token to configured provider, Telegram token to Telegram API) and that no telemetry
  exists.

## Linux desktop integration (reference implementation)

- **LINUX-01** Electron app MUST call `app.setName('Muify')` and
  `app.setDesktopName('com.muify.linux.desktop')` before `ready`; `package.json` sets
  `desktopName` accordingly and electron-builder `linux.syncDesktopName: true` so the
  Wayland `app_id` and X11 `WM_CLASS` equal `com.muify.linux` and match the installed
  `.desktop` file name (`com.muify.linux.desktop`). electron-builder desktop entry
  `StartupWMClass=com.muify.linux`.
- **LINUX-02** Bundle and install app icons in standard sizes 16, 24, 32, 48, 64, 128, 192,
  256, 512 px PNG plus SVG into hicolor theme as name `muify`; `BrowserWindow` sets `icon`
  from packaged resources (extraResources) and `Icon=muify` is used in desktop entries.
- **LINUX-03** `install.sh` downloads latest/tagged AppImage + checksum, verifies, installs
  `~/.local/bin/muify`, installs icons (raster + guaranteed vector fallback), writes
  `~/.local/share/applications/com.muify.linux.desktop` with quoted Exec and
  `StartupWMClass=com.muify.linux`, refreshes desktop/icon caches, and removes only the
  legacy Muify `muify.desktop` entry (identified by Name=Muify). Missing icon downloads
  MUST NOT skip the desktop entry.
- **LINUX-04** On startup, packaged app (or dev session where legacy entry exists) migrates
  an old Muify `muify.desktop` entry to `com.muify.linux.desktop` (preserving its Exec),
  copies fallback icon if the hicolor icon is missing, and removes the legacy file. When
  running from an AppImage, startup MUST also repair/refresh the canonical
  `com.muify.linux.desktop` (`Exec="<APPIMAGE>" %U`) and `muify` icons to point at the
  currently running executable path, recovering launchers left pointing at a deleted or
  renamed binary after updates/re-integration. Non-AppImage/dev runs leave existing entries
  untouched. This ensures in-app AppImage updates fix dash/dock association and pinning
  without requiring reinstall; `.deb` upgrades replace the entry via package manager.
- **LINUX-05** Package targets x86_64 AppImage and `.deb`; AppImage includes desktop entry,
  icons and mime metadata. In-app updates replace AppImage atomically with checksum; media
  keys via globalShortcut with in-window fallback; MPRIS/desktop integration follows
  platform APIs. AppImage packaging MUST NOT use XZ compression (which makes the legacy
  FUSE2 runtime spend ~30–40 s decompressing Electron at startup); use normal gzip
  compression for fast startup.
- **LINUX-06** Desktop entry `Exec`/icon paths must be valid, executable file mode 755,
  desktop file readable 644; do not depend solely on remote icon download at install time.

## Other platforms (guidance for new clients)

- **PLAT-01** Mobile: request runtime permissions only when feature used (notifications,
  storage/audio picker, background playback); use system media session/notification,
  background playback foreground service, share sheet (fallback copy), SAF/MediaStore on
  Android, offline files in app-scoped storage; Wi-Fi-only downloads setting.
- **PLAT-02** Web (`muify/webplayer`): browser-first SPA with zero SSR and zero background
  cloud mirroring. Persist app state, offline/imported audio blobs, covers and cached
  lyrics in IndexedDB (`muify-webapp-v1`); sync language preference via `localStorage`
  (`muify-lang`). Use same-origin HttpOnly cookie auth (`client: "web"`) + `X-Muify-CSRF`
  for Cloud Archive actions, debounce/cache `/v1/search` in memory (90 s TTL), and follow
  307 presigned S3 redirects directly in `<audio>` and browser downloads so media bytes
  bypass the web server. Disable desktop-only features (BitTorrent daemon, Telegram local
  Bot API, AppImage updater). Surface Free vs Premium plan limits and upgrade CTA cleanly.
- **PLAT-03** Every platform implements standard media controls (headset/keys/media
  session), safe area/accessibility, reduced motion and locale-aware formatting.
- **PLAT-04** Storage locations differ but schema/logical files stay identical; export/
  import (muify-import-v1) enables moving between clients.

## Performance and quality gates

- **PERF-01** Large libraries (10k+ tracks) render lists with pagination/windowing, avoid
  O(n²) operations on scans/searches, debounce remote calls, throttle progress events and
  state persistence; UI remains responsive during scanning/downloading/enrichment.
- **PERF-02** Unit tests are required for pure/shared logic (validation, merging, matching,
  playlist/history rules, parsing, download/torrent state, import schemas) and service
  layers with mocked fetch/clock. Run typecheck, tests and production build before release.
- **PERF-03** No release build with `--no-sandbox`; CI verifies tag == package.json version
  before packaging, checksums published for every artifact.
- **PERF-04** Desktop clients avoid background cloud-audio mirroring (downloads are
  user-driven/on-demand), keep startup lightweight (metadata pruning before bootstrap, lazy
  covers/screens), AppImages use fast gzip compression instead of XZ, and the Linux Electron
  build uses software compositing to roughly halve idle memory and avoid the
  Wayland/Vulkan initialization path.
