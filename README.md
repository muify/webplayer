# μ web player

The standalone, full-screen web player for Muify's bundled starter tracks. It is a static
site: plain HTML, CSS, a small script and the audio files. There is no framework, no build
dependency and no runtime on the server.

Both deployments are bilingual (Persian RTL with Vazirmatn, English LTR with Figtree);
the language switch sits at the bottom of the sidebar and the choice is remembered in
`localStorage` (`muify-lang`), so returning to the root URL opens the matching language page.

- Live on the Muify server (Persian root, English under `/en/`): <https://muify.45-135-242-168.nip.io/player/>
  and <https://muify.45-135-242-168.nip.io/player/en/> (raw IP mirror: <http://45.135.242.168/player/>)
- Live on GitHub Pages (English root, Persian under `/fa/`): <https://muify.github.io/webplayer/>
  and <https://muify.github.io/webplayer/fa/>

Only the seven tracks bundled in `src/assets/audio/` can be played; the playlist data is
embedded in the page (`#wp-data`) and every `src` points at a bundled file. Search combines
those starter tracks with the Muify Cloud Archive search API (`/v1/search`, public and
cached). The server build calls it same-origin; the GitHub Pages build calls
`https://muify.45-135-242-168.nip.io/v1/search` (CORS enabled on the server). Results are
metadata only (artists, albums, tracks, with a “playable in the app” badge when archive audio
exists); archive tracks are not streamed in the browser. Archive requests are debounced
(260 ms), abortable, timed out after 8 s and cached in memory (40 queries) so typing stays
instant, and all requests carry `credentials: "omit"`. Nothing is fetched from third-party
hosts.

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
| `out/pages` | English at `/webplayer/`, Persian at `/webplayer/fa/` | `/webplayer` | branch `gh-pages` of `muify/webplayer` → GitHub Pages |
| `out/server` | Persian at `/player/`, English at `/player/en/` | `/player` | `/srv/muify-site/player/` on the Muify server (Caddy) |
| `out/local` | both, nested language pages | `/player`, `/webplayer` | local preview only |

## Preferences

Language (`muify-lang`), likes (`muify-web-liked`), volume (`muify-web-volume`,
`muify-web-muted`), shuffle (`muify-web-shuffle`) and repeat (`muify-web-repeat`) are kept in
`localStorage`, so they survive reloads and updates. Each language page carries a small head
script that redirects to the other language page when the stored preference does not match;
the switch link stores the target language before navigating.

## Credits

Starter tracks are CC-licensed works by Kai Engel and Jason Shaw (see the `license`,
`licenseUrl` and `source` fields in `src/content/data.mjs`). Fonts are Figtree and Vazirmatn
under the SIL Open Font License (`src/assets/fonts/OFL-*.txt`). The μ mark and icons are
Muify brand assets.
