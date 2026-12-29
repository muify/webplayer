import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TRACKS, UI } from "../src/content/data.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "out");
const read = (rel) => readFile(path.join(out, rel), "utf8");

function playerData(html) {
  const m = html.match(/<script type="application\/json" id="wp-data">([\s\S]*?)<\/script>/);
  assert.ok(m, "player embeds #wp-data");
  return JSON.parse(m[1]);
}

test("build produces pages, server and local bundles", async () => {
  for (const rel of ["pages/index.html", "server/index.html", "local/player/index.html", "local/webplayer/index.html"]) {
    assert.ok(existsSync(path.join(out, rel)), rel);
  }
  assert.ok(existsSync(path.join(out, "pages/.nojekyll")));
  assert.ok(existsSync(path.join(out, "pages/404.html")));
});

test("English Pages bundle is LTR and rooted at /webplayer/", async () => {
  const html = await read("pages/index.html");
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.ok(html.includes('href="/webplayer/styles/player.css"'));
  assert.ok(html.includes('src="/webplayer/scripts/player.js"'));
  assert.ok(html.includes('href="/webplayer/manifest.webmanifest"'));
  assert.ok(html.includes('href="https://muify.github.io/"'));
  assert.ok(!html.includes("/player/assets/"));
  const manifest = JSON.parse(await read("pages/manifest.webmanifest"));
  assert.equal(manifest.start_url, "/webplayer/");
  assert.equal(manifest.scope, "/webplayer/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.lang, "en");
  assert.equal(manifest.dir, "ltr");
  assert.equal(manifest.short_name, "μ");
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith("/webplayer/assets/brand/"), icon.src);
    assert.ok(existsSync(path.join(out, "pages", icon.src.replace("/webplayer/", ""))), icon.src);
  }
});

test("Persian server bundle is RTL, rooted at /player/, and never uses «میو»", async () => {
  const html = await read("server/index.html");
  assert.match(html, /<html lang="fa" dir="rtl">/);
  assert.ok(html.includes('href="/player/styles/player.css"'));
  assert.ok(html.includes('src="/player/scripts/player.js"'));
  assert.ok(html.includes('href="/player/manifest.webmanifest"'));
  assert.ok(html.includes('href="/"'));
  assert.ok(!html.includes("/webplayer/"));
  assert.ok(!/مویفای|(^|[^\p{L}])میو([^\p{L}]|$)/u.test(html), "brand is written μ only");
  const manifest = JSON.parse(await read("server/manifest.webmanifest"));
  assert.equal(manifest.start_url, "/player/");
  assert.equal(manifest.scope, "/player/");
  assert.equal(manifest.lang, "fa");
  assert.equal(manifest.dir, "rtl");
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith("/player/assets/brand/"), icon.src);
    assert.ok(existsSync(path.join(out, "server", icon.src.replace("/player/", ""))), icon.src);
  }
});

test("player is standalone, not embedded in a landing page", async () => {
  for (const rel of ["pages/index.html", "server/index.html"]) {
    const html = await read(rel);
    assert.ok(html.includes('class="player-page"'));
    assert.ok(html.includes('class="player-root"'));
    assert.equal((html.match(/id="demo-player"/g) || []).length, 1, `${rel} holds exactly one player`);
    assert.equal((html.match(/<header/g) || []).length, 0, `${rel} has no landing header`);
    assert.ok(html.includes('<main class="player-root">'), `${rel} mounts the player full-screen`);
    assert.ok(!/<h1[^>]*class="hero|<footer/.test(html), `${rel} has no landing markup`);
  }
});

test("all seven starter tracks are embedded with bundled sources", async () => {
  assert.equal(TRACKS.length, 7);
  for (const [rel, base] of [["pages/index.html", "/webplayer"], ["server/index.html", "/player"]]) {
    const data = playerData(await read(rel));
    assert.equal(data.tracks.length, 7);
    for (const t of data.tracks) {
      assert.ok(t.src.startsWith(`${base}/assets/audio/`), t.src);
      assert.ok(t.cover.startsWith(`${base}/assets/covers/`), t.cover);
      const assetRoot = rel.split("/")[0];
      assert.ok(existsSync(path.join(out, assetRoot, t.src.replace(`${base}/`, ""))), t.src);
      assert.ok(existsSync(path.join(out, assetRoot, t.cover.replace(`${base}/`, ""))), t.cover);
    }
    assert.ok(data.liked.length >= 1);
    assert.ok(data.playlists.some((p) => p.id === "liked"));
    assert.equal(data.ui.playerTitle, UI[data.lang].playerTitle);
  }
});

test("player script persists preferences in localStorage", async () => {
  const js = await read("pages/scripts/player.js");
  for (const key of ["muify-web-liked", "muify-web-volume", "muify-web-muted", "muify-web-shuffle", "muify-web-repeat"]) {
    assert.ok(js.includes(key), key);
  }
  assert.ok(js.includes("localStorage.getItem"));
  assert.ok(js.includes("localStorage.setItem"));
  assert.ok(!/\bfetch\s*\(/.test(js), "player never calls the network");
});

test("bundle carries fonts, brand icons and stylesheet", async () => {
  for (const rel of [
    "pages/styles/player.css",
    "pages/styles/webplayer.css",
    "pages/styles/tokens.css",
    "pages/styles/base.css",
    "pages/assets/fonts/vazirmatn-arabic-wght-normal.woff2",
    "pages/assets/fonts/OFL-Vazirmatn.txt",
    "pages/assets/brand/muify-icon.svg",
    "server/assets/brand/favicon-32.png",
  ]) {
    const s = await stat(path.join(out, rel));
    assert.ok(s.size > 0, rel);
  }
});

test("no Cloud Archive or third-party runtime in the player", async () => {
  for (const rel of ["pages/index.html", "server/index.html"]) {
    const html = await read(rel);
    assert.ok(!/cloud archive|فضای ابری|cloudArchive/i.test(html), rel);
    assert.ok(!/<script[^>]+src="https?:/i.test(html), rel);
    assert.ok(!/<link[^>]+href="https?:/i.test(html), rel);
  }
});
