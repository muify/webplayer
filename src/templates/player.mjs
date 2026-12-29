/* Standalone Muify web player: sprite, markup and the seven bundled starter tracks. */
import { UI, TRACKS, STARTER_PLAYLISTS, LIKED_ORDER } from "../content/data.mjs";

const DIR = { en: "ltr", fa: "rtl" };

const icon = (name, cls = "icon") =>
  `<svg class="${cls}" width="24" height="24" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;

const SPRITE = `
<svg class="sprite" aria-hidden="true" hidden>
  <symbol id="i-mu" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.8 7v12.2c0 2.2-1.2 3.4-2.9 3.4-1.2 0-2.1-.6-2.6-1.5"/><path d="M6.8 7v4.2c0 4.4 2.3 6.8 5.2 6.8s5.2-2.4 5.2-6.8V7"/></g></symbol>
  <symbol id="i-home" viewBox="0 0 24 24"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></symbol>
  <symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></symbol>
  <symbol id="i-library" viewBox="0 0 24 24"><path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/></symbol>
  <symbol id="i-chevron-left" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></symbol>
  <symbol id="i-chevron-right" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></symbol>
  <symbol id="i-menu" viewBox="0 0 24 24"><line x1="4" x2="20" y1="7" y2="7"/><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="17" y2="17"/></symbol>
  <symbol id="i-play" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M7 4.6v14.8a.6.6 0 0 0 .92.5l11.6-7.4a.6.6 0 0 0 0-1L7.92 4.1A.6.6 0 0 0 7 4.6z"/></symbol>
  <symbol id="i-pause" viewBox="0 0 24 24"><rect x="6" y="4" width="4.4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="13.6" y="4" width="4.4" height="16" rx="1" fill="currentColor" stroke="none"/></symbol>
  <symbol id="i-prev" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M19 20 9 12l10-8z"/><rect x="4.4" y="4.4" width="2.2" height="15.2" rx="1" fill="currentColor" stroke="none"/></symbol>
  <symbol id="i-next" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M5 4l10 8-10 8z"/><rect x="17.4" y="4.4" width="2.2" height="15.2" rx="1" fill="currentColor" stroke="none"/></symbol>
  <symbol id="i-shuffle" viewBox="0 0 24 24"><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/><path d="m18 14 4 4-4 4"/></symbol>
  <symbol id="i-repeat" viewBox="0 0 24 24"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></symbol>
  <symbol id="i-repeat-1" viewBox="0 0 24 24"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/></symbol>
  <symbol id="i-heart" viewBox="0 0 24 24"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></symbol>
  <symbol id="i-copy" viewBox="0 0 24 24"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></symbol>
  <symbol id="i-volume" viewBox="0 0 24 24"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/></symbol>
  <symbol id="i-volume-x" viewBox="0 0 24 24"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/></symbol>
  <symbol id="i-queue" viewBox="0 0 24 24"><path d="M21 15V6"/><path d="M18.5 18a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/><path d="M12 12H3"/><path d="M16 6H3"/><path d="M12 18H3"/></symbol>
  <symbol id="i-fullscreen" viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></symbol>
  <symbol id="i-fullscreen-exit" viewBox="0 0 24 24"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></symbol>
</svg>`;

function normalizeBase(base) {
  return String(base || "").replace(/\/+$/, "");
}

function asset(base, rel) {
  return `${normalizeBase(base)}/assets/${rel}`;
}

function tracksFor(base) {
  return TRACKS.map((t) => ({ ...t, src: asset(base, t.src), cover: asset(base, t.cover) }));
}

function webPlayerData(lang, base, searchUrl) {
  const ui = UI[lang];
  return JSON.stringify({
    lang,
    dir: DIR[lang] || "ltr",
    ui,
    likedName: ui.liked,
    searchUrl: typeof searchUrl === "string" ? searchUrl : "",
    tracks: tracksFor(base),
    playlists: STARTER_PLAYLISTS,
    liked: LIKED_ORDER,
  }).replace(/</g, "\\u003c");
}

function coverMosaic(playlist, tracks) {
  if (playlist.id === "liked") {
    return `<span class="wp-cover wp-cover--liked" aria-hidden="true">${icon("heart", "icon icon--fill")}</span>`;
  }
  const covers = [...new Set(playlist.trackIds.map((id) => tracks.find((t) => t.id === id)?.cover).filter(Boolean))];
  if (covers.length === 1) {
    return `<span class="wp-cover"><img src="${covers[0]}" width="300" height="300" alt="" loading="lazy" decoding="async"></span>`;
  }
  const four = [0, 1, 2, 3].map((i) => covers[i % covers.length]);
  return `<span class="wp-cover wp-cover--mosaic" aria-hidden="true">${four
    .map((src) => `<img src="${src}" width="150" height="150" alt="" loading="lazy" decoding="async">`)
    .join("")}</span>`;
}

function renderTracksList(tracks) {
  return tracks
    .map((t, i) => {
      const liked = LIKED_ORDER.includes(t.id);
      return `
          <li class="wp-row" data-track="${t.id}">
            <button class="wp-row__main" type="button" data-play="${t.id}">
              <span class="wp-row__idx" aria-hidden="true"><span class="wp-row__index num">${i + 1}</span><span class="wp-row__eq"><i></i><i></i><i></i></span></span>
              <img class="wp-row__cover" src="${t.cover}" width="44" height="44" alt="">
              <span class="wp-row__title">${t.title}</span>
              <span class="wp-row__artist">${t.artist}</span>
              <span class="wp-row__album">${t.album}</span>
              <span class="wp-row__heart${liked ? " is-liked" : ""}" aria-hidden="true">${icon("heart", "icon icon--16 icon--fill")}</span>
              <span class="wp-row__dur num" aria-hidden="true">${fmtTime(t.duration)}</span>
            </button>
          </li>`;
    })
    .join("");
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function renderPlayerApp(lang, opts = {}) {
  const u = UI[lang];
  const base = normalizeBase(opts.base);
  const homeHref = opts.homeHref || "/";
  const altHref = opts.altHref || homeHref;
  const searchUrl = typeof opts.searchUrl === "string" ? opts.searchUrl : "";
  const altLang = lang === "fa" ? "en" : "fa";
  const altLabel = u.otherLang;
  const altTitle = u.otherLangTitle;
  const tracks = tracksFor(base);
  const first = tracks.find((t) => t.id === "sample-kai-engel-harbor") || tracks[0];
  const playlists = STARTER_PLAYLISTS;
  const quickIds = ["liked", "all", "sample-focus-flow", "sample-acoustic-mornings", "sample-late-night-drive", "sample-sunday-slowdown"];
  const quick = quickIds
    .map((id) => {
      const pl = id === "all" ? { id: "all", trackIds: tracks.map((t) => t.id) } : playlists.find((x) => x.id === id);
      const name = id === "liked" ? u.liked : id === "all" ? u.starter : pl.name;
      return `<button class="wp-tile" type="button" data-open-playlist="${pl.id}">
            ${coverMosaic(pl, tracks)}
            <span class="wp-tile__name">${name}</span>
          </button>`;
    })
    .join("\n          ");
  const sidePlaylists = playlists
    .map((pl) => {
      const name = pl.id === "liked" ? u.liked : pl.name;
      return `<li><button class="wp__sideitem" type="button" data-open-playlist="${pl.id}">
            ${coverMosaic(pl, tracks)}
            <span class="wp__sideitem__text"><span class="wp__sideitem__name">${name}</span></span>
          </button></li>`;
    })
    .join("\n            ");
  const liked = LIKED_ORDER.includes(first.id);
  const queueNext = tracks.filter((t) => t.id !== first.id).slice(0, 1);
  const queueRows = queueNext
    .map((t, i) => `<li class="wp-qitem" data-track="${t.id}"><button class="wp-qitem__btn" type="button" data-play="${t.id}"><span class="wp-qitem__n num" aria-hidden="true">${i + 1}</span><img src="${t.cover}" width="36" height="36" alt=""><span class="wp-qitem__meta"><span class="wp-qitem__title">${t.title}</span><span class="wp-qitem__artist">${t.artist}</span></span></button></li>`)
    .join("");

  return `
<div class="wp theme-app player-app" id="demo-player" role="region" aria-label="${u.region}">
      <noscript><p class="wp__noscript">${u.noscript}</p></noscript>
      <div class="wp__body">
        <aside class="wp__side" aria-label="${u.viewsLabel}">
          <a class="wp__brand" href="${homeHref}" aria-label="${u.backToSite}">
            <img src="${base}/assets/brand/muify-icon.svg" width="28" height="28" alt="">
            ${lang === "fa" ? "" : "<span>Muify</span>"}
          </a>
          <nav class="wp__nav" aria-label="${u.viewsLabel}">
            <button class="wp__navbtn is-active" type="button" data-view="home" aria-current="page">${icon("home", "icon icon--20")}<span>${u.home}</span></button>
            <button class="wp__navbtn" type="button" data-view="search">${icon("search", "icon icon--20")}<span>${u.search}</span></button>
            <button class="wp__navbtn" type="button" data-view="library">${icon("library", "icon icon--20")}<span>${u.library}</span></button>
          </nav>
          <div class="wp__lib">
            <p class="wp__libhead">${u.playlistsLabel}</p>
            <ul class="wp__sidelist">
            ${sidePlaylists}
            </ul>
          </div>
          <div class="wp__sidefoot">
            <a class="wp__back" href="${homeHref}">${icon(lang === "fa" ? "chevron-right" : "chevron-left", "icon icon--20")}<span class="wp__back-text">${u.backToSite}</span></a>
            <a class="wp__lang" href="${altHref}" hreflang="${altLang}" lang="${altLang}" title="${altTitle}" aria-label="${altTitle}">${altLabel}</a>
          </div>
        </aside>

        <div class="wp__main">
          <div class="wp__top">
            <div class="wp__hist">
              <button class="wp__round" type="button" id="wp-back" aria-label="${u.back}" disabled>${icon("chevron-left", "icon icon--20")}</button>
              <button class="wp__round" type="button" id="wp-forward" aria-label="${u.forward}" disabled>${icon("chevron-right", "icon icon--20")}</button>
            </div>
            <label class="wp__searchbox">
              ${icon("search", "icon icon--20")}
              <input id="wp-q" type="search" placeholder="${u.searchPlaceholder}" aria-label="${u.searchPlaceholder}" autocomplete="off" spellcheck="false">
            </label>
            <button class="wp__round wp__fs" type="button" id="wp-fullscreen" aria-pressed="false" aria-label="${u.fullscreen}" title="${u.fullscreen}">${icon("fullscreen", "icon icon--20 wp__fs-on")}${icon("fullscreen-exit", "icon icon--20 wp__fs-off")}</button>
          </div>

          <div class="wp__scroll" id="wp-scroll">
            <section class="wp-view" data-view="home" aria-label="${u.home}">
              <div class="wp-home__head">
                <p class="wp-home__greet" id="wp-greet">${u.greetingAfternoon}</p>
                <p class="wp-home__sub">${u.greetingSub}</p>
              </div>
              <div class="wp-quick">
                ${quick}
              </div>
            </section>

            <section class="wp-view" data-view="search" aria-label="${u.search}" hidden>
              <p class="wp-view__title">${u.searchHeading}</p>
              <section class="wp-searchsection" aria-labelledby="wp-search-starter-title">
                <h3 class="wp-searchsection__title" id="wp-search-starter-title">${u.searchStarterHeading}</h3>
                <ul class="wp-tracks" id="wp-search-results"></ul>
              </section>
              <section class="wp-searchsection" aria-labelledby="wp-search-archive-title">
                <div class="wp-searchsection__head">
                  <h3 class="wp-searchsection__title" id="wp-search-archive-title">${u.searchArchiveHeading}</h3>
                  <p class="wp-searchsection__note">${u.searchArchiveNote}</p>
                </div>
                <p class="wp-searchstatus" id="wp-search-status" role="status" aria-live="polite"></p>
                <div class="wp-archive" id="wp-archive-results" hidden>
                  <div class="wp-archive__group" id="wp-archive-artists-group" hidden>
                    <h4 class="wp-archlabel">${u.searchArtists}</h4>
                    <ul class="wp-archgrid" id="wp-archive-artists"></ul>
                  </div>
                  <div class="wp-archive__group" id="wp-archive-albums-group" hidden>
                    <h4 class="wp-archlabel">${u.searchAlbums}</h4>
                    <ul class="wp-archgrid" id="wp-archive-albums"></ul>
                  </div>
                  <div class="wp-archive__group" id="wp-archive-tracks-group" hidden>
                    <h4 class="wp-archlabel">${u.searchTracks}</h4>
                    <ul class="wp-tracks wp-archtracks" id="wp-archive-tracks"></ul>
                  </div>
                  <p class="wp-searchsection__note wp-searchsection__note--app">${u.searchArchiveAppNote}</p>
                </div>
              </section>
            </section>

            <section class="wp-view" data-view="library" aria-label="${u.library}" hidden>
              <p class="wp-view__title">${u.libraryHeading}</p>
              <div class="wp-cards" id="wp-library-cards"></div>
              <ul class="wp-tracks" id="wp-library-tracks">
                ${renderTracksList(tracks)}
              </ul>
            </section>

            <section class="wp-view" data-view="playlist" aria-label="${u.playlist}" hidden>
              <div class="wp-plhead">
                <span class="wp-plhead__art" id="wp-pl-art"></span>
                <div class="wp-plhead__meta">
                  <p class="wp-plhead__kind" id="wp-pl-kind">${u.playlist}</p>
                  <p class="wp-plhead__name" id="wp-pl-name"></p>
                  <p class="wp-plhead__desc" id="wp-pl-desc"></p>
                  <p class="wp-plhead__count" id="wp-pl-count"></p>
                  <button class="wp-plplay" type="button" id="wp-pl-play" aria-label="${u.play}">${icon("play", "icon icon--24 wp-plplay__play")}${icon("pause", "icon icon--24 wp-plplay__pause")}</button>
                </div>
              </div>
              <ul class="wp-tracks" id="wp-pl-tracks"></ul>
            </section>
          </div>
        </div>

        <aside class="wp__now" aria-label="${u.nowPlaying}">
          <div class="wp__nowhead">
            <p class="wp__nowlabel">${u.nowPlaying}</p>
            <button class="wp__icon wp__nowclose" type="button" id="wp-now-close" aria-label="${u.nowToggleHide}">${icon("chevron-right", "icon icon--20")}</button>
          </div>
          <div class="wp__nowbody">
            <img class="wp__nowcover" id="wp-now-cover" src="${first.cover}" width="300" height="300" alt="">
            <div class="wp__nowrow">
              <div class="wp__nowmeta">
                <p class="wp__nowtitle" id="wp-now-title">${first.title}</p>
                <p class="wp__nowartist" id="wp-now-artist">${first.artist}</p>
                <p class="wp__nowalbum" id="wp-now-album">${first.album}, ${first.year}</p>
              </div>
              <button class="wp__icon wp__nowlike${liked ? " is-active" : ""}" type="button" id="wp-now-like" aria-pressed="${liked}" aria-label="${liked ? u.unlike : u.like}">${icon("heart", "icon icon--20")}</button>
            </div>
            <div class="wp__nowtabs" role="tablist" aria-label="${u.nowPlaying}">
              <button class="wp__tab is-active" type="button" role="tab" id="wp-tab-queue" aria-selected="true" aria-controls="wp-panel-queue" data-tab="queue">${u.queueTab} <span class="wp__tabcount num" id="wp-queue-count">${queueNext.length}</span></button>
              <button class="wp__tab" type="button" role="tab" id="wp-tab-info" aria-selected="false" aria-controls="wp-panel-info" data-tab="info" tabindex="-1">${u.infoTab}</button>
            </div>
            <div class="wp__tabpanel" role="tabpanel" id="wp-panel-queue" aria-labelledby="wp-tab-queue">
              <p class="wp__minilabel">${u.nextUp}</p>
              <ul class="wp__queue" id="wp-queue">${queueRows}</ul>
            </div>
            <div class="wp__tabpanel" role="tabpanel" id="wp-panel-info" aria-labelledby="wp-tab-info" hidden>
              <p class="wp__infotext">${u.infoBody}</p>
              <p class="wp__infotext"><a class="wp__infolink" id="wp-info-source" href="${first.source}" rel="noopener">${u.infoSource}</a></p>
            </div>
          </div>
        </aside>
      </div>

      <div class="wp__bar">
        <div class="wp__barleft">
          <img class="wp__barcover" id="wp-bar-cover" src="${first.cover}" width="56" height="56" alt="">
          <div class="wp__barmeta">
            <span class="wp__bartitle" id="wp-bar-title">${first.title}</span>
            <span class="wp__barartist" id="wp-bar-artist">${first.artist}</span>
          </div>
          <button class="wp__icon wp__barlike${liked ? " is-active" : ""}" type="button" id="wp-bar-like" aria-pressed="${liked}" aria-label="${liked ? u.unlike : u.like}">${icon("heart", "icon icon--20")}</button>
        </div>
        <div class="wp__barcenter">
          <div class="wp__controls">
            <button class="wp-ctl" type="button" id="wp-shuffle" aria-pressed="false" aria-label="${u.shuffle}">${icon("shuffle", "icon icon--20")}</button>
            <button class="wp-ctl" type="button" id="wp-prev" aria-label="${u.prev}">${icon("prev", "icon icon--24")}</button>
            <button class="wp-play" type="button" id="wp-play" aria-label="${u.play}">${icon("play", "icon icon--24 wp-play__play")}${icon("pause", "icon icon--24 wp-play__pause")}</button>
            <button class="wp-ctl" type="button" id="wp-next" aria-label="${u.next}">${icon("next", "icon icon--24")}</button>
            <button class="wp-ctl" type="button" id="wp-repeat" aria-pressed="false" aria-label="${u.repeatOff}">${icon("repeat", "icon icon--20 wp-ctl__repeat")}${icon("repeat-1", "icon icon--20 wp-ctl__repeat1")}</button>
          </div>
          <div class="wp__seekrow">
            <span class="wp__time num" id="wp-cur">0:00</span>
            <input class="wp-range" id="wp-seek" type="range" min="0" max="1000" value="0" step="1" aria-label="${u.seek}">
            <span class="wp__time num" id="wp-dur">${fmtTime(first.duration)}</span>
          </div>
        </div>
        <div class="wp__barright">
          <button class="wp__icon wp__queuetoggle is-active" type="button" id="wp-now-toggle" aria-pressed="true" aria-label="${u.nowToggleHide}">${icon("queue", "icon icon--20")}</button>
          <div class="wp__vol">
            <button class="wp__icon" type="button" id="wp-mute" aria-label="${u.mute}">${icon("volume", "icon icon--20 wp__vol-on")}${icon("volume-x", "icon icon--20 wp__vol-off")}</button>
            <input class="wp-range wp-range--vol" id="wp-volume" type="range" min="0" max="100" value="100" step="1" aria-label="${u.volume}">
          </div>
        </div>
      </div>

      <audio id="wp-audio" preload="none"></audio>
      <p class="visually-hidden" id="wp-status" role="status" aria-live="polite"></p>
      <script type="application/json" id="wp-data">${webPlayerData(lang, base, searchUrl)}</script>
</div>`;
}

const FONTS = {
  fa: "vazirmatn-arabic-wght-normal.woff2",
  en: "figtree-latin-wght-normal.woff2",
};

export function renderPlayerPage(lang, opts = {}) {
  const u = UI[lang];
  const base = normalizeBase(opts.base);
  const playerHref = opts.playerHref || "/";
  const homeHref = opts.homeHref || "/";
  const otherLang = lang === "fa" ? "en" : "fa";
  const altHref = opts.altHref || playerHref;
  const searchUrl = opts.searchUrl || "/v1/search";
  const dir = DIR[lang] || "ltr";
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${u.playerTitle}</title>
  <script>(function(){try{var p=window.localStorage.getItem("muify-lang");if(p==="${otherLang}"&&window.location.pathname!==${JSON.stringify(altHref)}){window.location.replace(${JSON.stringify(altHref)});}}catch(e){}})();</script>
  <meta name="description" content="${u.playerDescription}">
  <meta name="theme-color" content="#1ed760">
  <meta name="color-scheme" content="dark">
  <link rel="manifest" href="${playerHref}manifest.webmanifest">
  <link rel="icon" href="${base}/assets/brand/favicon-32.png" sizes="32x32" type="image/png">
  <link rel="icon" href="${base}/assets/brand/favicon-16.png" sizes="16x16" type="image/png">
  <link rel="apple-touch-icon" href="${base}/assets/brand/muify-icon-192.png">
  <link rel="preload" href="${base}/assets/fonts/${FONTS[lang] || FONTS.en}" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${base}/styles/player.css">
</head>
<body class="player-page">
  ${SPRITE}
  <main class="player-root">
${renderPlayerApp(lang, { base, homeHref, altHref, searchUrl })}
  </main>
  <script src="${base}/scripts/player.js" defer></script>
</body>
</html>
`;
}

export { SPRITE };
