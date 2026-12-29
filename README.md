# μ web player

The standalone, full-screen web player for Muify's bundled starter tracks. It is a static
site: plain HTML, CSS, a small script and the audio files. There is no framework, no build
dependency and no runtime on the server.

- Live (Persian, RTL, default): <https://muify.45-135-242-168.nip.io/player/>
- Live (English, LTR): <https://muify.github.io/webplayer/>
- Persian mirror on the raw IP: <http://45.135.242.168/player/>

Only the seven tracks bundled in `src/assets/audio/` can be played; the playlist data is
embedded in the page (`#wp-data`) and every `src` points at a bundled file. Nothing is
fetched from third-party hosts, and nothing here touches Cloud Archive.

## Structure

```
src/
  content/data.mjs      UI strings (fa/en), starter tracks, playlists, liked order
  templates/player.mjs  player page markup, icon sprite, embedded player data
  scripts/player.js     queue, playback, search, likes, volume/shuffle/repeat (localStorage)
  styles/               tokens.css, base.css, webplayer.css, player.css
  assets/               audio/, covers/, fonts/ (OFL), brand/
scripts/
  build.mjs             renders out/local, out/pages, out/server
  serve.mjs             static preview server with Range support for audio seeking
tests/
  player.test.mjs       build output, assets, manifest, RTL/LTR, persistence keys
```

## Build and test

```bash
npm run build
npm test
npm run serve        # http://127.0.0.1:4173/webplayer/ (en), /player/ (fa)
```

`npm run build` writes:

| Directory | Locale | Base path | Deployed to |
| --- | --- | --- | --- |
| `out/pages` | English (`ltr`) | `/webplayer` | branch `gh-pages` of `muify/webplayer` → GitHub Pages |
| `out/server` | Persian (`rtl`) | `/player` | `/srv/muify-site/player/` on the Muify server (Caddy) |
| `out/local` | both | `/player`, `/webplayer` | local preview only |

## Preferences

Likes (`muify-web-liked`), volume (`muify-web-volume`, `muify-web-muted`), shuffle
(`muify-web-shuffle`) and repeat (`muify-web-repeat`) are kept in `localStorage`, so they
survive reloads and updates.

## Credits

Starter tracks are CC-licensed works by Kai Engel and Jason Shaw (see the `license`,
`licenseUrl` and `source` fields in `src/content/data.mjs`). Fonts are Figtree and Vazirmatn
under the SIL Open Font License (`src/assets/fonts/OFL-*.txt`). The μ mark and icons are
Muify brand assets.
