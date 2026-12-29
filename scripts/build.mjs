#!/usr/bin/env node
/* Builds the standalone Muify web player: static HTML/CSS/JS/audio, no runtime, no dependencies.
 * Bilingual: every deployment ships both languages with a switch link and a remembered preference.
 * Output:
 *   out/local     preview bundle (player/ = Persian root + English under en/, webplayer/ = English root + Persian under fa/)
 *   out/pages     GitHub Pages bundle for muify/webplayer (English at /webplayer/, Persian at /webplayer/fa/)
 *   out/server    Persian player bundle deployed under /player/ on the Muify server (Persian at /player/, English at /player/en/) */
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UI } from "../src/content/data.mjs";
import { renderPlayerPage } from "../src/templates/player.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "out");
const src = path.join(root, "src");
const STATIC = ["assets", "styles", "scripts"];
const ARCHIVE_SEARCH_URL = "https://muify.45-135-242-168.nip.io/v1/search";

function manifest(lang, base, playerHref) {
  const u = UI[lang];
  return JSON.stringify(
    {
      name: u.playerManifestName,
      short_name: "μ",
      start_url: playerHref,
      scope: playerHref,
      display: "standalone",
      background_color: "#0a0f0c",
      theme_color: "#1ed760",
      lang,
      dir: lang === "fa" ? "rtl" : "ltr",
      icons: [
        { src: `${base}/assets/brand/muify-icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: `${base}/assets/brand/muify-icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any maskable" },
      ],
    },
    null,
    2
  );
}

async function copyStatic(dest) {
  for (const dir of STATIC) {
    await cp(path.join(src, dir), path.join(dest, dir), { recursive: true });
  }
}

/* Root language at dest/index.html, the other language under dest/<lang>/index.html.
 * All asset paths stay on the deployment base so both pages share one copy of the audio. */
async function writeBundle(dest, { base, playerHref, rootLang, rootHome, altHome, searchUrl }) {
  const altLang = rootLang === "fa" ? "en" : "fa";
  const altHref = `${playerHref}${altLang}/`;
  await mkdir(dest, { recursive: true });
  await copyStatic(dest);
  await writeFile(
    path.join(dest, "index.html"),
    renderPlayerPage(rootLang, { base, playerHref, homeHref: rootHome, altHref, searchUrl })
  );
  await writeFile(path.join(dest, "manifest.webmanifest"), manifest(rootLang, base, playerHref));
  await mkdir(path.join(dest, altLang), { recursive: true });
  await writeFile(
    path.join(dest, altLang, "index.html"),
    renderPlayerPage(altLang, { base, playerHref, homeHref: altHome, altHref: playerHref, searchUrl })
  );
}

const notFound = `<!doctype html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Not found: μ Player</title>
  <link rel="icon" href="/webplayer/assets/brand/favicon-32.png" sizes="32x32" type="image/png">
  <link rel="stylesheet" href="/webplayer/styles/player.css">
</head>
<body class="player-page">
  <main class="player-root">
    <div style="margin:auto;padding:24px;text-align:center">
      <h1 style="margin:0 0 8px;font-size:24px">This page is not here.</h1>
      <p style="margin:0 0 16px">The μ player lives at <a href="/webplayer/">/webplayer/</a>.</p>
      <p style="margin:0"><a href="/webplayer/">Open the player</a></p>
    </div>
  </main>
</body>
</html>
`;

async function build() {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  /* Local preview: /player/ (fa root, en under /player/en/) and /webplayer/ (en root, fa under /webplayer/fa/) */
  await writeBundle(path.join(out, "local", "player"), {
    base: "/player",
    playerHref: "/player/",
    rootLang: "fa",
    rootHome: "/",
    altHome: "/",
    searchUrl: "/v1/search",
  });
  await writeBundle(path.join(out, "local", "webplayer"), {
    base: "/webplayer",
    playerHref: "/webplayer/",
    rootLang: "en",
    rootHome: "/",
    altHome: "/",
    searchUrl: "/v1/search",
  });

  /* GitHub Pages project site: https://muify.github.io/webplayer/ (English root, Persian /webplayer/fa/) */
  const pages = path.join(out, "pages");
  await writeBundle(pages, {
    base: "/webplayer",
    playerHref: "/webplayer/",
    rootLang: "en",
    rootHome: "https://muify.github.io/",
    altHome: "https://muify.github.io/",
    searchUrl: ARCHIVE_SEARCH_URL,
  });
  await writeFile(path.join(pages, "404.html"), notFound);
  await writeFile(path.join(pages, ".nojekyll"), "");
  await writeFile(path.join(pages, "robots.txt"), "User-agent: *\nAllow: /\n");

  /* Server bundle: copied to /srv/muify-site/player/ (Persian root /player/, English /player/en/) */
  await writeBundle(path.join(out, "server"), {
    base: "/player",
    playerHref: "/player/",
    rootLang: "fa",
    rootHome: "/",
    altHome: "/en/",
    searchUrl: "/v1/search",
  });

  console.log("built out/local, out/pages, out/server");
}

await build();

if (!existsSync(path.join(out, "pages", "index.html"))) process.exit(1);
if (!existsSync(path.join(out, "server", "index.html"))) process.exit(1);
