import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TRACKS, UI } from "../src/content/data.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "out");
const read = (rel) => readFile(path.join(out, rel), "utf8");

let built = false;
function buildAll() {
  if (built) return;
  built = true;
  execFileSync("node", [path.join(root, "scripts/build.mjs")], { stdio: "pipe" });
}

function playerData(html) {
  const m = html.match(/<script type="application\/json" id="wp-data">([\s\S]*?)<\/script>/);
  assert.ok(m, "player embeds #wp-data");
  return JSON.parse(m[1]);
}

const PAGES = ["pages/index.html", "pages/fa/index.html", "server/index.html", "server/en/index.html"];

test("build produces bilingual pages, server and local bundles", () => {
  buildAll();
  for (const rel of [
    "pages/index.html", "pages/fa/index.html",
    "server/index.html", "server/en/index.html",
    "local/player/index.html", "local/player/en/index.html",
    "local/webplayer/index.html", "local/webplayer/fa/index.html",
  ]) {
    assert.ok(existsSync(path.join(out, rel)), rel);
  }
  assert.ok(existsSync(path.join(out, "pages/.nojekyll")));
  assert.ok(existsSync(path.join(out, "pages/404.html")));
});

test("English Pages bundle: LTR at /webplayer/, Persian under /webplayer/fa/", async () => {
  buildAll();
  const en = await read("pages/index.html");
  assert.match(en, /<html lang="en" dir="ltr">/);
  assert.ok(en.includes('href="/webplayer/styles/player.css"'));
  assert.ok(en.includes('src="/webplayer/scripts/player.js"'));
  assert.ok(en.includes('href="/webplayer/manifest.webmanifest"'));
  assert.ok(en.includes('href="https://muify.github.io/"'));
  assert.ok(en.includes('class="wp__lang" href="/webplayer/fa/" hreflang="fa" lang="fa"'));
  assert.ok(!en.includes("/player/assets/"));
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

  const fa = await read("pages/fa/index.html");
  assert.match(fa, /<html lang="fa" dir="rtl">/);
  assert.ok(fa.includes('href="/webplayer/styles/player.css"'), "nested page shares the root assets");
  assert.ok(fa.includes('class="wp__lang" href="/webplayer/" hreflang="en" lang="en"'));
  assert.ok(fa.includes('href="https://muify.github.io/"'));
  assert.ok(!/مویفای|(^|[^\p{L}])میو([^\p{L}]|$)/u.test(fa), "brand is written μ only");
});

test("Persian server bundle: RTL at /player/, English under /player/en/", async () => {
  buildAll();
  const fa = await read("server/index.html");
  assert.match(fa, /<html lang="fa" dir="rtl">/);
  assert.ok(fa.includes('href="/player/styles/player.css"'));
  assert.ok(fa.includes('src="/player/scripts/player.js"'));
  assert.ok(fa.includes('href="/player/manifest.webmanifest"'));
  assert.ok(fa.includes('class="wp__back" href="/"'));
  assert.ok(fa.includes('class="wp__lang" href="/player/en/" hreflang="en" lang="en"'));
  assert.ok(!fa.includes("/webplayer/"));
  assert.ok(!/مویفای|(^|[^\p{L}])میو([^\p{L}]|$)/u.test(fa), "brand is written μ only");
  const manifest = JSON.parse(await read("server/manifest.webmanifest"));
  assert.equal(manifest.start_url, "/player/");
  assert.equal(manifest.scope, "/player/");
  assert.equal(manifest.lang, "fa");
  assert.equal(manifest.dir, "rtl");
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith("/player/assets/brand/"), icon.src);
    assert.ok(existsSync(path.join(out, "server", icon.src.replace("/player/", ""))), icon.src);
  }

  const en = await read("server/en/index.html");
  assert.match(en, /<html lang="en" dir="ltr">/);
  assert.ok(en.includes('href="/player/styles/player.css"'), "nested page shares the root assets");
  assert.ok(en.includes('class="wp__lang" href="/player/" hreflang="fa" lang="fa"'));
  assert.ok(en.includes('class="wp__back" href="/en/"'));
  assert.ok(en.includes('href="/player/manifest.webmanifest"'));
});

test("language preference redirects to the matching language page", async () => {
  buildAll();
  for (const [rel, other, alt] of [
    ["pages/index.html", "fa", "/webplayer/fa/"],
    ["pages/fa/index.html", "en", "/webplayer/"],
    ["server/index.html", "en", "/player/en/"],
    ["server/en/index.html", "fa", "/player/"],
  ]) {
    const html = await read(rel);
    assert.ok(html.includes('localStorage.getItem("muify-lang")'), `${rel} reads the stored language`);
    assert.ok(html.includes(`p==="${other}"`), `${rel} checks the other language`);
    assert.ok(html.includes(`window.location.replace(${JSON.stringify(alt)})`), `${rel} redirects to ${alt}`);
  }
});

test("player is standalone, not embedded in a landing page", async () => {
  buildAll();
  for (const rel of PAGES) {
    const html = await read(rel);
    assert.ok(html.includes('class="player-page"'));
    assert.ok(html.includes('class="player-root"'));
    assert.equal((html.match(/id="demo-player"/g) || []).length, 1, `${rel} holds exactly one player`);
    assert.equal((html.match(/<header/g) || []).length, 0, `${rel} has no landing header`);
    assert.ok(html.includes('<main class="player-root">'), `${rel} mounts the player full-screen`);
    assert.ok(!/<h1[^>]*class="hero|<footer/.test(html), `${rel} has no landing markup`);
  }
});

test("all seven starter tracks are embedded with bundled sources in both languages", async () => {
  buildAll();
  assert.equal(TRACKS.length, 7);
  for (const [rel, base, assetRoot] of [
    ["pages/index.html", "/webplayer", "pages"],
    ["pages/fa/index.html", "/webplayer", "pages"],
    ["server/index.html", "/player", "server"],
    ["server/en/index.html", "/player", "server"],
  ]) {
    const data = playerData(await read(rel));
    assert.equal(data.tracks.length, 7);
    for (const t of data.tracks) {
      assert.ok(t.src.startsWith(`${base}/assets/audio/`), t.src);
      assert.ok(t.cover.startsWith(`${base}/assets/covers/`), t.cover);
      assert.ok(existsSync(path.join(out, assetRoot, t.src.replace(`${base}/`, ""))), t.src);
      assert.ok(existsSync(path.join(out, assetRoot, t.cover.replace(`${base}/`, ""))), t.cover);
    }
    assert.ok(data.liked.length >= 1);
    assert.ok(data.playlists.some((p) => p.id === "liked"));
    assert.equal(data.ui.playerTitle, UI[data.lang].playerTitle);
  }
});

test("player script persists preferences and language in localStorage", async () => {
  buildAll();
  const js = await read("pages/scripts/player.js");
  for (const key of ["muify-web-liked", "muify-web-volume", "muify-web-muted", "muify-web-shuffle", "muify-web-repeat", "muify-lang"]) {
    assert.ok(js.includes(key), key);
  }
  assert.ok(js.includes("localStorage.getItem"));
  assert.ok(js.includes("localStorage.setItem"));
});

test("bundle carries fonts for both languages, brand icons and stylesheets", async () => {
  buildAll();
  for (const rel of [
    "pages/styles/player.css",
    "pages/styles/webplayer.css",
    "pages/styles/tokens.css",
    "pages/styles/base.css",
    "pages/assets/fonts/vazirmatn-arabic-wght-normal.woff2",
    "pages/assets/fonts/figtree-latin-wght-normal.woff2",
    "pages/assets/fonts/OFL-Vazirmatn.txt",
    "pages/assets/brand/muify-icon.svg",
    "server/assets/brand/favicon-32.png",
  ]) {
    const s = await stat(path.join(out, rel));
    assert.ok(s.size > 0, rel);
  }
});

test("archive search uses the Muify Cloud API and no third-party runtime is loaded", async () => {
  buildAll();
  for (const [rel, expected] of [
    ["pages/index.html", "https://api.muify.ir/v1/search"],
    ["pages/fa/index.html", "https://api.muify.ir/v1/search"],
    ["server/index.html", "/v1/search"],
    ["server/en/index.html", "/v1/search"],
    ["local/webplayer/index.html", "/v1/search"],
  ]) {
    const html = await read(rel);
    assert.equal(playerData(html).searchUrl, expected, `${rel} search endpoint`);
    assert.ok(!/<script[^>]+src="https?:/i.test(html), rel);
    assert.ok(!/<link[^>]+href="https?:/i.test(html), rel);
  }
  const en = await read("pages/index.html");
  assert.ok(en.includes('id="wp-search-results"'));
  assert.ok(en.includes('id="wp-archive-results"'));
  assert.ok(en.includes('id="wp-search-status"'));
  assert.ok(en.includes('id="wp-archive-artists"'));
  assert.ok(en.includes('id="wp-archive-albums"'));
  assert.ok(en.includes('id="wp-archive-tracks"'));
  assert.ok(en.includes("Cloud Archive"));
  const fa = await read("server/index.html");
  assert.ok(fa.includes("آرشیو ابری μ"));
  assert.ok(!/مویفای|(^|[^\p{L}])میو([^\p{L}]|$)/u.test(fa), "brand is written μ only");
});

test("archive search is debounced, abortable and cached so typing stays fast", async () => {
  buildAll();
  const js = await read("pages/scripts/player.js");
  assert.ok(js.includes("var SEARCH_DEBOUNCE_MS = 260;"));
  assert.ok(js.includes("var SEARCH_CACHE_MAX = 40;"));
  assert.ok(js.includes("new AbortController()"));
  assert.ok(js.includes("controller.abort()"));
  assert.ok(js.includes('credentials: "omit"'));
  assert.ok(js.includes("storeArchiveResult"));
  assert.ok(/fetch\(url,/.test(js), "only the configured search endpoint is fetched");
  assert.ok(!/fetch\(["']https?:/.test(js), "no hardcoded network host in the player script");
  assert.ok(js.includes("SEARCH_MAX_CHARS = 80"));
  assert.ok(js.includes("normalizeSearchKey"));
  assert.ok(js.includes("SEARCH_RETRY_DELAY_MS"));
});
