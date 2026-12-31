# Muify Web Player (`muify/webplayer`)

The full, browser-first, mobile-friendly web player for **Muify**, live at **https://player.muify.ir/** (English: **https://player.muify.ir/?lang=en**). Matches the Linux desktop client (`muify/linux`) UI, features, and client specification while keeping almost all work in the user's browser.

## Why client-first?

- **Zero SSR & zero backend session load for browsing** — built as a static, code-split React + Vite SPA.
- **Browser-side persistence** — library, playlists, Liked Songs, playback state, history, imported audio files, and cached LRCLIB lyrics live in IndexedDB (`muify-webapp-v1`).
- **Cached, abortable search** — queries public `GET /v1/search` with debouncing, `AbortController`, and an in-memory LRU cache (90 s TTL, 80 entries).
- **Direct-to-S3 streaming & downloads** — audio streams and downloads follow the provider's `307 Temporary Redirect` straight to presigned S3 object storage (`s3.cloudistorage.ir`), keeping media bytes off the web server.
- **No background archive mirroring** — nothing is downloaded or mirrored in the background on startup.
- **Instant offline starter library** — 7 CC-licensed tracks by Kai Engel and Jason Shaw play immediately on first launch with zero server calls.

## Features

- **Desktop & mobile friendly**: Full 4-zone Linux desktop layout on wide screens, switching cleanly to a bottom tab bar (`Home`, `Search`, `Library`, `Downloads`, `Settings`), compact mini-player, full-screen Now Playing sheet, and 2-column grids on phones in both RTL and LTR.
- **Bilingual RTL/LTR**: Persian (default, RTL, Vazirmatn) and English (LTR, Figtree), sharing `localStorage['muify-lang']` with `muify.ir` and `muify/webplayer`.
- **Cloud Archive**: Live search across artists, albums, and tracks; on-demand artist/album materialization; streaming and downloading; track/album/artist requests.
- **Accounts & Premium subscriptions**: Same-origin HttpOnly cookie auth (`client: "web"`) with `X-Muify-CSRF`, captcha on signup, TopBar account/plan pill, and a Premium modal displaying live daily usage, pricing (1 month: 300,000 Tomans / 3 months: 810,000 Tomans), and Telegram support (`@muifysupport`) activation.
- **Local imports & legal sources**: Import local audio files into IndexedDB, import JSON metadata backups, direct HTTPS audio URLs, Internet Archive (`archive.org`) CC/PD search, and LRCLIB synced/plain lyrics.

## Project structure

```text
src/
  shared/      Pure shared types, search, playlists, queue, cloud & account helpers (ported from muify/linux)
  renderer/    React UI, CSS design tokens, RTL/LTR styles, EN/FA i18n, audio engines, Premium modal
  web/         Client-first browser backend (IndexedDB, starter library, media resolver, Account/Cloud/Archive APIs)
public/
  assets/      Bundled CC starter audio & covers
  fonts/       Self-hosted Figtree & Vazirmatn woff2 fonts (SIL OFL)
  icons/       Muify app icons (16–512 px + SVG)
scripts/
  serve.mjs    Zero-dependency preview server (SPA fallback, Range audio, optional API_PROXY)
tests/
  webapp.test.ts  Vitest unit tests
docs/specs/    Shared Muify client specifications & parity matrix (including Web App column)
```

## Development, build & test

```bash
npm install
npm run typecheck
npm test
npm run build
```

Preview the production build locally against the live Muify Cloud API:

```bash
API_PROXY=https://muify.ir PORT=4175 node scripts/serve.mjs
# Open http://127.0.0.1:4175/
```

## Deployment (Caddy)

Build `dist/` and serve it statically on the same origin as `/v1/*` so HttpOnly cookie auth works without CORS:

```caddy
muify.ir {
    handle /app/* {
        uri strip_prefix /app
        root * /srv/muify-webapp
        try_files {path} /index.html
        file_server
    }
    handle /v1/* {
        reverse_proxy 127.0.0.1:8787
    }
}
```

## License

MIT — see [LICENSE](LICENSE). Fonts are licensed under SIL OFL; starter audio is CC BY 3.0 (Kai Engel) and CC BY 3.0 US (Jason Shaw).
