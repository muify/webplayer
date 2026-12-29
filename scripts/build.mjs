#!/usr/bin/env node
/* Builds the standalone Muify web player: static HTML/CSS/JS/audio, no runtime, no dependencies.
 * Output:
 *   out/local     preview bundle (player/ = Persian, webplayer/ = English)
 *   out/pages     GitHub Pages bundle for muify/webplayer (English at /webplayer/)
 *   out/server    Persian player bundle deployed under /player/ on the Muify server */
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

async function writeBundle(dest, lang, opts) {
  await mkdir(dest, { recursive: true });
  await copyStatic(dest);
  await writeFile(path.join(dest, "index.html"), renderPlayerPage(lang, opts));
  await writeFile(path.join(dest, "manifest.webmanifest"), manifest(lang, opts.base, opts.playerHref));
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

  /* Local preview: /player/ (fa) and /webplayer/ (en) */
  await writeBundle(path.join(out, "local", "player"), "fa", { base: "/player", playerHref: "/player/", homeHref: "/" });
  await writeBundle(path.join(out, "local", "webplayer"), "en", { base: "/webplayer", playerHref: "/webplayer/", homeHref: "/" });

  /* GitHub Pages project site: https://muify.github.io/webplayer/ */
  const pages = path.join(out, "pages");
  await writeBundle(pages, "en", { base: "/webplayer", playerHref: "/webplayer/", homeHref: "https://muify.github.io/" });
  await writeFile(path.join(pages, "404.html"), notFound);
  await writeFile(path.join(pages, ".nojekyll"), "");
  await writeFile(path.join(pages, "robots.txt"), "User-agent: *\nAllow: /\n");

  /* Server bundle: copied to /srv/muify-site/player/ (Persian at /player/) */
  await writeBundle(path.join(out, "server"), "fa", { base: "/player", playerHref: "/player/", homeHref: "/" });

  console.log("built out/local, out/pages, out/server");
}

await build();

if (!existsSync(path.join(out, "pages", "index.html"))) process.exit(1);
if (!existsSync(path.join(out, "server", "index.html"))) process.exit(1);
