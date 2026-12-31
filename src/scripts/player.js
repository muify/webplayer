/* Muify web player: four-zone shell driven by the bundled starter library.
 * Only the seven starter tracks embedded in #wp-data can be played.
 * Search combines the starter library with the Muify Cloud Archive search API
 * (debounced, abortable, cached) for metadata results.
 * User preferences (likes, volume, shuffle, repeat, language) live in localStorage. */
(function () {
  "use strict";

  var root = document.documentElement;

  /* Preferences survive reloads and site updates through localStorage. */
  function readPref(key) { try { return window.localStorage.getItem(key); } catch (err) { return null; } }
  function writePref(key, value) { try { window.localStorage.setItem(key, value); } catch (err) { /* storage may be unavailable */ } }

  var dataEl = document.getElementById("wp-data");
  var wp = document.getElementById("demo-player");
  if (!dataEl || !wp) return;

  var data;
  try { data = JSON.parse(dataEl.textContent); } catch (err) { return; }
  var ui = data.ui;
  var tracks = data.tracks;
  var byId = {};
  tracks.forEach(function (t) { byId[t.id] = t; });
  var allIds = tracks.map(function (t) { return t.id; });
  var playlistById = {};
  data.playlists.forEach(function (p) { playlistById[p.id] = p; });
  function normalizeSearchKey(value) {
    return String(value || "")
      .replace(/[\u064a\u0649\u0626]/g, "\u06cc")
      .replace(/\u0643/g, "\u06a9")
      .replace(/\u0629/g, "\u0647")
      .replace(/[\u0622\u0623\u0625]/g, "\u0627")
      .replace(/\u0624/g, "\u0648")
      .replace(/\u200c/g, " ")
      .replace(/[\u0640\u200d\u200e\u200f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  var searchText = {};
  tracks.forEach(function (t) {
    searchText[t.id] = normalizeSearchKey(t.title + " " + t.artist + " " + t.album);
  });

  var searchUrl = typeof data.searchUrl === "string" ? data.searchUrl : "";
  var SEARCH_LIMIT = 6;
  var SEARCH_MIN_CHARS = 2;
  var SEARCH_MAX_CHARS = 80;
  var SEARCH_DEBOUNCE_MS = 260;
  var SEARCH_TIMEOUT_MS = 12000;
  var SEARCH_RETRY_DELAY_MS = 450;
  var SEARCH_CACHE_MAX = 40;
  var searchState = {
    timer: 0,
    retryTimer: 0,
    controller: null,
    pendingKey: "",
    cache: Object.create(null),
    cacheOrder: [],
  };

  function $(sel) { return wp.querySelector(sel); }
  function $$(sel) { return Array.prototype.slice.call(wp.querySelectorAll(sel)); }
  var audio = $("#wp-audio");
  var statusEl = $("#wp-status");
  var seek = $("#wp-seek");
  var volume = $("#wp-volume");
  var playBtn = $("#wp-play");
  var shuffleBtn = $("#wp-shuffle");
  var repeatBtn = $("#wp-repeat");
  var likeBtns = [$("#wp-bar-like"), $("#wp-now-like")].filter(Boolean);

  var LS_KEY = "muify-web-liked";
  var initialLiked = data.liked.slice();
  var storedLiked = null;
  try {
    var raw = window.localStorage.getItem(LS_KEY);
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) storedLiked = parsed.filter(function (id) { return !!byId[id]; });
    }
  } catch (err) { /* storage may be unavailable */ }

  var state = {
    trackId: byId["sample-kai-engel-harbor"] ? "sample-kai-engel-harbor" : allIds[0],
    context: allIds.slice(),
    contextKey: "all",
    playing: false,
    shuffle: readPref("muify-web-shuffle") === "1",
    repeat: (function () { var v = readPref("muify-web-repeat"); return v === "all" || v === "one" ? v : "off"; })(),
    liked: new Set(storedLiked || initialLiked),
    shuffleOrder: allIds.slice(),
    seekDragging: false,
    view: "home",
    playlistId: null,
    searchIds: allIds.slice(),
    history: [{ view: "home", playlistId: null }],
    hIndex: 0,
    raf: 0,
  };

  function persistLiked() {
    try { window.localStorage.setItem(LS_KEY, JSON.stringify(Array.from(state.liked))); } catch (err) { /* ignore */ }
  }

  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  function fill(tpl, t) {
    return tpl.replace("{title}", t.title).replace("{artist}", t.artist);
  }

  function playlistIds(id) {
    if (id === "liked") return Array.from(state.liked);
    if (id === "all") return allIds.slice();
    var p = playlistById[id];
    return p ? p.trackIds.filter(function (id2) { return !!byId[id2]; }) : [];
  }

  function playlistName(id) {
    if (id === "liked") return ui.liked;
    if (id === "all") return ui.starter;
    return playlistById[id] ? playlistById[id].name : "";
  }

  function resolveContext(el) {
    var holder = el.closest("[data-context]");
    if (!holder) return { ids: state.context.slice(), key: state.contextKey };
    var key = holder.getAttribute("data-context");
    if (key === "all") return { ids: allIds.slice(), key: "all" };
    if (key === "search") return { ids: state.searchIds.slice(), key: "search" };
    return { ids: playlistIds(key), key: key };
  }

  /* ---------- cover art helpers ---------- */
  function coverHTML(playlist) {
    if (playlist.id === "liked") {
      return '<span class="wp-cover wp-cover--liked" aria-hidden="true"><svg class="icon" width="24" height="24" aria-hidden="true"><use href="#i-heart"></use></svg></span>';
    }
    var covers = [];
    playlist.trackIds.forEach(function (id) {
      var t = byId[id];
      if (t && covers.indexOf(t.cover) === -1) covers.push(t.cover);
    });
    if (!covers.length) return '<span class="wp-cover" aria-hidden="true"></span>';
    if (covers.length === 1) return '<span class="wp-cover" aria-hidden="true"><img src="' + covers[0] + '" width="300" height="300" alt="" loading="lazy"></span>';
    var html = '<span class="wp-cover wp-cover--mosaic" aria-hidden="true">';
    for (var i = 0; i < 4; i++) {
      html += '<img src="' + covers[i % covers.length] + '" width="150" height="150" alt="" loading="lazy">';
    }
    return html + "</span>";
  }

  function rowHTML(t, index, likedNow) {
    return (
      '<li class="wp-row" data-track="' + t.id + '">' +
      '<button class="wp-row__main" type="button" data-play="' + t.id + '">' +
      '<span class="wp-row__idx" aria-hidden="true"><span class="wp-row__index num">' + (index + 1) + "</span>" +
      '<span class="wp-row__eq"><i></i><i></i><i></i></span></span>' +
      '<img class="wp-row__cover" src="' + t.cover + '" width="44" height="44" alt="">' +
      '<span class="wp-row__title">' + esc(t.title) + "</span>" +
      '<span class="wp-row__artist">' + esc(t.artist) + "</span>" +
      '<span class="wp-row__album">' + esc(t.album) + "</span>" +
      '<span class="wp-row__heart' + (likedNow ? " is-liked" : "") + '" aria-hidden="true">' +
      '<svg class="icon icon--16" width="16" height="16" aria-hidden="true"><use href="#i-heart"></use></svg></span>' +
      '<span class="wp-row__dur num" aria-hidden="true">' + fmt(t.duration) + "</span>" +
      "</button></li>"
    );
  }

  function queueRowHTML(t, index) {
    return (
      '<li class="wp-qitem' + (t.id === state.trackId ? " is-current" : "") + '" data-track="' + t.id + '">' +
      '<button class="wp-qitem__btn" type="button" data-play="' + t.id + '">' +
      '<span class="wp-qitem__n num" aria-hidden="true">' + (index + 1) + "</span>" +
      '<img src="' + t.cover + '" width="36" height="36" alt="">' +
      '<span class="wp-qitem__meta"><span class="wp-qitem__title">' + esc(t.title) + '</span><span class="wp-qitem__artist">' + esc(t.artist) + "</span></span>" +
      "</button></li>"
    );
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function renderRows(container, ids) {
    if (!container) return;
    var html = "";
    ids.forEach(function (id, i) {
      var t = byId[id];
      if (t) html += rowHTML(t, i, state.liked.has(id));
    });
    if (!html) {
      container.innerHTML = '<li class="wp-empty">' + esc(ui.searchEmpty) + "</li>";
    } else {
      container.innerHTML = html;
    }
    syncRows(container);
  }

  /* ---------- rendering ---------- */
  function currentTrack() { return byId[state.trackId]; }

  function syncRows(scope) {
    var rows = (scope || wp).querySelectorAll(".wp-row");
    Array.prototype.forEach.call(rows, function (row) {
      var id = row.getAttribute("data-track");
      var btn = row.querySelector(".wp-row__main");
      row.classList.toggle("is-current", id === state.trackId);
      row.classList.toggle("is-playing", id === state.trackId && state.playing);
      var heart = row.querySelector(".wp-row__heart");
      if (heart) heart.classList.toggle("is-liked", state.liked.has(id));
      if (btn) {
        var t = byId[id];
        if (t) btn.setAttribute("aria-label", fill(id === state.trackId ? ui.currentTrack : ui.playTrack, t));
      }
    });
  }

  function syncNowPlaying() {
    var t = currentTrack();
    if (!t) return;
    $("#wp-now-cover").src = t.cover;
    $("#wp-now-title").textContent = t.title;
    $("#wp-now-artist").textContent = t.artist;
    $("#wp-now-album").textContent = t.album + ", " + t.year;
    $("#wp-bar-cover").src = t.cover;
    $("#wp-bar-title").textContent = t.title;
    $("#wp-bar-artist").textContent = t.artist;
    $("#wp-dur").textContent = fmt(t.duration);
    var info = $("#wp-info-source");
    if (info) info.href = t.source;
    var liked = state.liked.has(t.id);
   likeBtns.forEach(function (btn) {
      btn.setAttribute("aria-pressed", liked ? "true" : "false");
      btn.classList.toggle("is-active", liked);
      btn.setAttribute("aria-label", liked ? ui.unlike : ui.like);
    });
    syncRows();
    syncPlayState();
  }

  function syncPlayState() {
    wp.setAttribute("data-playing", state.playing ? "true" : "false");
    playBtn.setAttribute("aria-label", state.playing ? ui.pause : ui.play);
    var plPlay = $("#wp-pl-play");
    if (plPlay) {
      var onPl = state.contextKey === state.playlistId && state.playing;
      plPlay.setAttribute("data-playing", onPl ? "true" : "false");
      plPlay.setAttribute("aria-label", onPl ? ui.pause : ui.play);
    }
    syncRows();
    updateQueue();
  }

  function upcoming() {
    var ids = state.context.slice();
    if (!ids.length) return [];
    if (state.shuffle) {
      var order = state.shuffleOrder.filter(function (id) { return ids.indexOf(id) !== -1; });
      if (!order.length) return [];
      var pos = order.indexOf(state.trackId);
      var after = order.slice(pos + 1);
      if (state.repeat === "off") return after;
      var before = order.slice(0, Math.max(0, pos)).filter(function (id) { return id !== state.trackId; });
      return after.concat(before);
    }
    var cur = ids.indexOf(state.trackId);
    if (cur === -1) return ids.slice();
    var afterIds = ids.slice(cur + 1);
    if (state.repeat === "off") return afterIds;
    return afterIds.concat(ids.slice(0, cur));
  }

  function updateQueue() {
    var q = $("#wp-queue");
    var next = upcoming();
    $("#wp-queue-count").textContent = String(Math.max(0, state.context.length - 1));
    if (!q) return;
    var html = "";
    next.slice(0, 1).forEach(function (id, i) {
      var t = byId[id];
      if (t) html += queueRowHTML(t, i);
    });
    q.innerHTML = html || '<li class="wp-empty">' + esc(ui.nextUp) + "</li>";
  }

  /* ---------- playlist + library + search views ---------- */
  function renderPlaylist(id) {
    var ids = playlistIds(id);
    var p = id === "liked"
      ? { id: "liked", name: ui.liked, description: "", trackIds: ids }
      : id === "all"
        ? { id: "all", name: ui.starter, description: "", trackIds: ids }
        : playlistById[id];
    if (!p) return;
    $("#wp-pl-art").innerHTML = coverHTML(p);
    $("#wp-pl-kind").textContent = ui.playlist;
    $("#wp-pl-name").textContent = p.name;
    $("#wp-pl-desc").textContent = p.description || "";
    $("#wp-pl-count").textContent = ui.playlistMeta.replace("{n}", String(ids.length));
    var list = $("#wp-pl-tracks");
    list.setAttribute("data-context", id);
    renderRows(list, ids);
    syncPlayState();
  }

  function renderLibrary() {
    var cards = $("#wp-library-cards");
    if (cards) {
      var html = "";
      ["liked"].concat(data.playlists.filter(function (p) { return p.id !== "liked"; }).map(function (p) { return p.id; })).forEach(function (id) {
        var p = id === "liked" ? { id: "liked", trackIds: Array.from(state.liked) } : playlistById[id];
        if (!p) return;
        html +=
          '<button class="wp-cardx" type="button" data-open-playlist="' + id + '">' +
          coverHTML(p) +
          '<span class="wp-cardx__name">' + esc(playlistName(id)) + "</span>" +
          '<span class="wp-cardx__kind">' + esc(ui.playlist) + "</span></button>";
      });
      cards.innerHTML = html;
    }
    var list = $("#wp-library-tracks");
    if (list) {
      list.setAttribute("data-context", "all");
      renderRows(list, allIds);
    }
  }

  function searchValue(key, values) {
    var out = key;
    Object.keys(values).forEach(function (name) {
      out = out.split("{" + name + "}").join(String(values[name]));
    });
    return out;
  }

  function initialChar(value) {
    var text = String(value || "").trim();
    return text ? text.charAt(0).toUpperCase() : "?";
  }

  function archiveResult(raw) {
    var out = { artists: [], albums: [], tracks: [] };
    if (!raw || typeof raw !== "object") return out;
    var str = function (v) { return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : ""; };
    var count = function (v) { var n = Number(v); return isFinite(n) && n > 0 ? Math.floor(n) : 0; };
    if (Array.isArray(raw.artists)) {
      var seenArtists = Object.create(null);
      raw.artists.forEach(function (item) {
        if (!item || typeof item !== "object" || out.artists.length >= SEARCH_LIMIT) return;
        var name = str(item.name);
        if (!name) return;
        var key = normalizeSearchKey(name);
        if (seenArtists[key]) return;
        seenArtists[key] = true;
        out.artists.push({ name: name, albums: count(item.albumCount), tracks: count(item.trackCount) });
      });
    }
    if (Array.isArray(raw.albums)) {
      var seenAlbums = Object.create(null);
      raw.albums.forEach(function (item) {
        if (!item || typeof item !== "object" || out.albums.length >= SEARCH_LIMIT) return;
        var title = str(item.title);
        if (!title) return;
        var artist = str(item.artistName);
        var key = normalizeSearchKey(title + "|" + artist);
        if (seenAlbums[key]) return;
        seenAlbums[key] = true;
        out.albums.push({ title: title, artist: artist, year: count(item.year) });
      });
    }
    if (Array.isArray(raw.tracks)) {
      var seenTracks = Object.create(null);
      raw.tracks.forEach(function (item) {
        if (!item || typeof item !== "object" || out.tracks.length >= SEARCH_LIMIT) return;
        var title = str(item.title);
        if (!title) return;
        var artists = Array.isArray(item.artists) ? item.artists.map(str).filter(Boolean) : [];
        var album = str(item.albumTitle);
        var audio = item.audio && typeof item.audio === "object" ? item.audio : {};
        var key = normalizeSearchKey(title + "|" + artists.join(",") + "|" + album);
        if (seenTracks[key]) return;
        seenTracks[key] = true;
        out.tracks.push({
          title: title,
          artists: artists,
          album: album,
          duration: count(item.durationMs) / 1000,
          playable: audio.available === true || audio.status === "available",
        });
      });
    }
    return out;
  }

  function archiveHTML(result) {
    var artists = result.artists.map(function (a) {
      var meta = searchValue(ui.searchArtistMeta, { albums: a.albums, tracks: a.tracks });
      return '<li class="wp-archcard"><span class="wp-archart wp-archart--round" aria-hidden="true">' + esc(initialChar(a.name)) + '</span>' +
        '<span class="wp-archmeta"><span class="wp-archname">' + esc(a.name) + '</span><span class="wp-archsub">' + esc(meta) + "</span></span></li>";
    }).join("");
    var albums = result.albums.map(function (a) {
      var sub = [a.artist, a.year > 0 ? String(a.year) : ""].filter(Boolean).join(", ");
      return '<li class="wp-archcard"><span class="wp-archart" aria-hidden="true">' + esc(initialChar(a.title)) + '</span>' +
        '<span class="wp-archmeta"><span class="wp-archname">' + esc(a.title) + '</span><span class="wp-archsub">' + esc(sub) + "</span></span></li>";
    }).join("");
    var tracks = result.tracks.map(function (t) {
      var badge = '<span class="wp-arow__badge' + (t.playable ? " is-playable" : "") + '">' + esc(t.playable ? ui.searchPlayable : ui.searchInArchive) + "</span>";
      var dur = t.duration > 0 ? '<span class="wp-arow__dur num">' + esc(fmt(t.duration)) + "</span>" : '<span class="wp-arow__dur num"></span>';
      return '<li class="wp-arow"><span class="wp-arow__art" aria-hidden="true">' + esc(initialChar(t.title)) + "</span>" +
        '<span class="wp-arow__main"><span class="wp-arow__title">' + esc(t.title) + '</span><span class="wp-arow__artist">' + esc(t.artists.join(", ")) + "</span></span>" +
        '<span class="wp-arow__album">' + esc(t.album) + "</span>" + badge + dur + "</li>";
    }).join("");
    return { artists: artists, albums: albums, tracks: tracks };
  }

  function setSearchStatus(message) {
    var status = $("#wp-search-status");
    if (status) status.textContent = message || "";
    var results = $("#wp-archive-results");
    if (results && message) results.hidden = true;
  }

  function renderArchiveResult(result) {
    var results = $("#wp-archive-results");
    if (!results) return;
    var hasAny = result.artists.length + result.albums.length + result.tracks.length > 0;
    if (!hasAny) {
      setSearchStatus(ui.searchArchiveEmpty);
      return;
    }
    var html = archiveHTML(result);
    var artistsEl = $("#wp-archive-artists");
    var albumsEl = $("#wp-archive-albums");
    var tracksEl = $("#wp-archive-tracks");
    artistsEl.innerHTML = html.artists;
    albumsEl.innerHTML = html.albums;
    tracksEl.innerHTML = html.tracks;
    $("#wp-archive-artists-group").hidden = result.artists.length === 0;
    $("#wp-archive-albums-group").hidden = result.albums.length === 0;
    $("#wp-archive-tracks-group").hidden = result.tracks.length === 0;
    setSearchStatus("");
    results.hidden = false;
  }

  function storeArchiveResult(key, result) {
    if (!searchState.cache[key]) searchState.cacheOrder.push(key);
    searchState.cache[key] = result;
    while (searchState.cacheOrder.length > SEARCH_CACHE_MAX) {
      delete searchState.cache[searchState.cacheOrder.shift()];
    }
  }

  function cancelArchivePending() {
    if (searchState.timer) {
      window.clearTimeout(searchState.timer);
      searchState.timer = 0;
    }
    if (searchState.retryTimer) {
      window.clearTimeout(searchState.retryTimer);
      searchState.retryTimer = 0;
    }
    if (searchState.controller) {
      try { searchState.controller.abort(); } catch (err) { /* ignore */ }
      searchState.controller = null;
    }
    searchState.pendingKey = "";
  }

  function requestArchive(key, query, attempt) {
    if (!searchUrl) {
      setSearchStatus(ui.searchArchiveError);
      return;
    }
    var tries = typeof attempt === "number" ? attempt : 0;
    searchState.pendingKey = key;
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    searchState.controller = controller;
    var timedOut = false;
    var timeout = window.setTimeout(function () {
      timedOut = true;
      if (controller) { try { controller.abort(); } catch (err) { /* ignore */ } }
    }, SEARCH_TIMEOUT_MS);
    var sep = searchUrl.indexOf("?") === -1 ? "?" : "&";
    var url = searchUrl + sep + "q=" + encodeURIComponent(query) + "&type=all&limit=" + SEARCH_LIMIT;
    fetch(url, {
      headers: { Accept: "application/json" },
      credentials: "omit",
      signal: controller ? controller.signal : undefined,
    })
      .then(function (response) {
        if (!response.ok) {
          var failure = new Error("search failed");
          failure.status = response.status;
          throw failure;
        }
        return response.json().catch(function () {
          var bad = new Error("invalid json");
          bad.status = response.status;
          throw bad;
        });
      })
      .then(function (json) {
        window.clearTimeout(timeout);
        if (searchState.pendingKey !== key) return;
        searchState.controller = null;
        searchState.pendingKey = "";
        var result = archiveResult(json);
        storeArchiveResult(key, result);
        renderArchiveResult(result);
      })
      .catch(function (error) {
        window.clearTimeout(timeout);
        if (error && error.name === "AbortError" && !timedOut) return;
        if (searchState.pendingKey !== key) return;
        searchState.controller = null;
        var status = error && typeof error.status === "number" ? error.status : 0;
        var retryable = tries < 1 && (status === 0 || status >= 500 || timedOut);
        if (retryable) {
          searchState.retryTimer = window.setTimeout(function () {
            searchState.retryTimer = 0;
            if (searchState.pendingKey !== key) return;
            requestArchive(key, query, tries + 1);
          }, SEARCH_RETRY_DELAY_MS);
          return;
        }
        searchState.pendingKey = "";
        setSearchStatus(status === 429 ? ui.searchArchiveBusy : ui.searchArchiveError);
      });
  }

  function scheduleArchiveSearch(raw) {
    var query = String(raw || "").replace(/\s+/g, " ").trim().slice(0, SEARCH_MAX_CHARS);
    cancelArchivePending();
    var results = $("#wp-archive-results");
    if (!query) {
      setSearchStatus("");
      if (results) results.hidden = true;
      return;
    }
    if (query.length < SEARCH_MIN_CHARS) {
      setSearchStatus(ui.searchArchiveHint);
      return;
    }
    var key = normalizeSearchKey(query);
    if (Object.prototype.hasOwnProperty.call(searchState.cache, key)) {
      setSearchStatus("");
      renderArchiveResult(searchState.cache[key]);
      return;
    }
    setSearchStatus(ui.searchArchiveLoading);
    searchState.timer = window.setTimeout(function () {
      searchState.timer = 0;
      requestArchive(key, query, 0);
    }, SEARCH_DEBOUNCE_MS);
  }

  function renderSearch() {
    var raw = $("#wp-q").value || "";
    var q = normalizeSearchKey(raw);
    var ids = allIds.filter(function (id) {
      if (!q) return true;
      return (searchText[id] || "").indexOf(q) !== -1;
    });
    state.searchIds = ids;
    var list = $("#wp-search-results");
    if (list) {
      list.setAttribute("data-context", "search");
      renderRows(list, ids);
    }
    scheduleArchiveSearch(raw);
  }

  function setActiveNav(view) {
    $$(".wp__navbtn").forEach(function (b) {
      var active = b.getAttribute("data-view") === view;
      b.classList.toggle("is-active", active);
      if (active) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  }

  function setActiveSidebar(playlistId) {
    $$(".wp__sideitem").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-open-playlist") === playlistId && !!playlistId);
    });
  }

  function paintView() {
    $$(".wp-view").forEach(function (v) {
      v.hidden = v.getAttribute("data-view") !== state.view;
    });
    if (state.view !== "search") cancelArchivePending();
    if (state.view === "playlist") renderPlaylist(state.playlistId);
    if (state.view === "library") renderLibrary();
    if (state.view === "search") renderSearch();
    setActiveNav(state.view === "playlist" ? "library" : state.view);
    setActiveSidebar(state.view === "playlist" ? state.playlistId : null);
    var scroll = $("#wp-scroll");
    if (scroll) scroll.scrollTop = 0;
    $("#wp-back").disabled = state.hIndex <= 0;
    $("#wp-forward").disabled = state.hIndex >= state.history.length - 1;
    syncRows();
    syncPlayState();
  }

  function go(entry, push) {
    if (push !== false) {
      var cur = state.history[state.hIndex];
      if (cur && cur.view === entry.view && cur.playlistId === entry.playlistId) return;
      state.history = state.history.slice(0, state.hIndex + 1);
      state.history.push(entry);
      state.hIndex = state.history.length - 1;
    }
    state.view = entry.view;
    state.playlistId = entry.playlistId || null;
    paintView();
  }

  /* ---------- playback ---------- */
  function loadTrack(id, contextIds, contextKey) {
    if (!byId[id]) return;
    var changed = id !== state.trackId;
    state.trackId = id;
    if (contextIds && contextIds.length) {
      state.context = contextIds.slice();
      state.contextKey = contextKey || "all";
      state.shuffleOrder = shuffled(state.context.slice());
    }
    if (changed || !audio.getAttribute("src")) {
      audio.src = byId[id].src;
    }
    if (changed) audio.currentTime = 0;
    syncNowPlaying();
    setMediaSession();
    paintProgress();
  }

  function play() {
    var p = audio.play();
    if (p && typeof p.then === "function") {
      p.then(function () {
        state.playing = true;
        syncPlayState();
      }, function () {
        state.playing = false;
        statusEl.textContent = ui.playError;
        syncPlayState();
      });
    }
  }

  function pause() {
    audio.pause();
    state.playing = false;
    syncPlayState();
  }

  function toggle() {
    if (audio.paused) play(); else pause();
  }

  function shuffled(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    }
    return list;
  }

  function nextTrack(fromEnded) {
    var next = upcoming();
    if (!next.length) {
      if (fromEnded) { pause(); }
      return;
    }
    loadTrack(next[0], null, null);
    play();
  }

  function prevTrack() {
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      paintProgress();
      return;
    }
    var ids = state.context;
    var cur = ids.indexOf(state.trackId);
    var prevId;
    if (state.shuffle) {
      var order = state.shuffleOrder.filter(function (id) { return ids.indexOf(id) !== -1; });
      var pos = order.indexOf(state.trackId);
      prevId = order[(pos - 1 + order.length) % order.length];
    } else {
      prevId = ids[(cur - 1 + ids.length) % ids.length];
    }
    if (prevId && prevId !== state.trackId) {
      loadTrack(prevId, null, null);
      play();
    } else {
      audio.currentTime = 0;
    }
  }

  function paintProgress() {
    var t = currentTrack();
    var dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : (t ? t.duration : 0);
    var cur = audio.currentTime || 0;
    var p = dur > 0 ? Math.min(1, cur / dur) : 0;
    if (!state.seekDragging) {
      seek.value = String(Math.round(p * 1000));
    }
    seek.style.setProperty("--p", String(state.seekDragging ? Number(seek.value) / 1000 : p));
    $("#wp-cur").textContent = fmt(cur);
    $("#wp-dur").textContent = fmt(dur);
  }

  function tick() {
    if (state.playing) {
      paintProgress();
      state.raf = window.requestAnimationFrame(tick);
    }
  }
  function startTick() {
    window.cancelAnimationFrame(state.raf);
    state.raf = window.requestAnimationFrame(tick);
  }

  function setMediaSession() {
    if (!("mediaSession" in navigator) || typeof window.MediaMetadata !== "function") return;
    var t = currentTrack();
    if (!t) return;
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: t.title,
        artist: t.artist,
        album: t.album,
        artwork: [{ src: new URL(t.cover, window.location.href).href, sizes: "640x640", type: "image/webp" }],
      });
    } catch (err) { /* metadata is best-effort */ }
  }

  /* ---------- likes ---------- */
  function toggleLike() {
    var id = state.trackId;
    if (state.liked.has(id)) state.liked.delete(id); else state.liked.add(id);
    persistLiked();
    syncNowPlaying();
    if (state.view === "playlist" && (state.playlistId === "liked" || state.playlistId === "sample-sunday-slowdown")) {
      paintView();
    } else if (state.view === "home" || state.view === "library") {
      refreshLikedArt();
    }
  }

  function refreshLikedArt() {
    var p = { id: "liked", trackIds: Array.from(state.liked) };
    $$("[data-open-playlist='liked'] .wp-cover").forEach(function (cover) {
      if (cover.classList.contains("wp-cover--liked")) return;
      cover.outerHTML = coverHTML(p);
    });
  }

  /* ---------- controls wiring ---------- */
  playBtn.addEventListener("click", toggle);
  $("#wp-next").addEventListener("click", function () { nextTrack(false); });
  $("#wp-prev").addEventListener("click", prevTrack);

  shuffleBtn.addEventListener("click", function () {
    state.shuffle = !state.shuffle;
    shuffleBtn.setAttribute("aria-pressed", state.shuffle ? "true" : "false");
    shuffleBtn.setAttribute("aria-label", state.shuffle ? ui.shuffleOn : ui.shuffle);
    writePref("muify-web-shuffle", state.shuffle ? "1" : "0");
    state.shuffleOrder = shuffled(state.context.slice());
    updateQueue();
  });

  var REPEAT_ORDER = ["off", "all", "one"];
  var REPEAT_LABEL = { off: "repeatOff", all: "repeatAll", one: "repeatOne" };
  function paintRepeat() {
    repeatBtn.setAttribute("aria-pressed", state.repeat === "off" ? "false" : "true");
    repeatBtn.classList.toggle("is-one", state.repeat === "one");
    repeatBtn.setAttribute("aria-label", ui[REPEAT_LABEL[state.repeat]]);
  }
  repeatBtn.addEventListener("click", function () {
    state.repeat = REPEAT_ORDER[(REPEAT_ORDER.indexOf(state.repeat) + 1) % REPEAT_ORDER.length];
    writePref("muify-web-repeat", state.repeat);
    paintRepeat();
    updateQueue();
  });
  paintRepeat();

  likeBtns.forEach(function (btn) { btn.addEventListener("click", toggleLike); });

  seek.addEventListener("input", function () {
    state.seekDragging = true;
    var t = currentTrack();
    var dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : (t ? t.duration : 0);
    var v = Number(seek.value) / 1000;
    seek.style.setProperty("--p", String(v));
    $("#wp-cur").textContent = fmt(v * dur);
  });
  seek.addEventListener("change", function () {
    var t = currentTrack();
    var dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : (t ? t.duration : 0);
    var v = Number(seek.value) / 1000;
    if (audio.readyState >= 1) audio.currentTime = v * dur;
    state.seekDragging = false;
    paintProgress();
  });

  volume.addEventListener("input", function () {
    var v = Number(volume.value) / 100;
    audio.volume = v;
    audio.muted = v === 0;
    writePref("muify-web-volume", String(volume.value));
    writePref("muify-web-muted", v === 0 ? "1" : "0");
    volume.style.setProperty("--p", String(v));
    paintVolume();
  });
  function paintVolume() {
    var muted = audio.muted || audio.volume === 0;
    wp.classList.toggle("is-muted", muted);
    var btn = $("#wp-mute");
    btn.setAttribute("aria-label", muted ? ui.unmute : ui.mute);
    volume.style.setProperty("--p", String(muted ? 0 : audio.volume));
  }
  $("#wp-mute").addEventListener("click", function () {
    audio.muted = !audio.muted;
    if (!audio.muted && audio.volume === 0) {
      audio.volume = 0.6;
      volume.value = "60";
    }
    writePref("muify-web-volume", String(volume.value));
    writePref("muify-web-muted", audio.muted ? "1" : "0");
    paintVolume();
  });

  var nowToggle = $("#wp-now-toggle");
  function setNowOpen(open) {
    wp.classList.toggle("is-now-closed", !open);
    nowToggle.setAttribute("aria-pressed", open ? "true" : "false");
    nowToggle.setAttribute("aria-label", open ? ui.nowToggleHide : ui.nowToggleShow);
  }
  nowToggle.addEventListener("click", function () {
    setNowOpen(wp.classList.contains("is-now-closed"));
  });
  $("#wp-now-close").addEventListener("click", function () { setNowOpen(false); });

  /* tabs */
  var tabs = $$(".wp__tab");
  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      var name = tab.getAttribute("data-tab");
      tabs.forEach(function (t) {
        var on = t === tab;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
      });
      $("#wp-panel-queue").hidden = name !== "queue";
      $("#wp-panel-info").hidden = name !== "info";
    });
    tab.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      var i = tabs.indexOf(tab);
      var next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
      next.focus();
      next.click();
    });
  });

  /* fullscreen toggle (standalone player page) */
  var fsBtn = $("#wp-fullscreen");
  if (fsBtn) {
    if (!root.requestFullscreen) {
      fsBtn.hidden = true;
    } else {
      var syncFs = function () {
        var on = Boolean(document.fullscreenElement);
        fsBtn.setAttribute("aria-pressed", on ? "true" : "false");
        fsBtn.setAttribute("aria-label", on ? ui.exitFullscreen : ui.fullscreen);
        fsBtn.title = on ? ui.exitFullscreen : ui.fullscreen;
      };
      fsBtn.addEventListener("click", function () {
        if (document.fullscreenElement) {
          if (document.exitFullscreen) document.exitFullscreen();
        } else {
          var p = root.requestFullscreen();
          if (p && typeof p.catch === "function") p.catch(function () {});
        }
      });
      document.addEventListener("fullscreenchange", syncFs);
      syncFs();
    }
  }

  /* views + playlists via delegation */
  wp.addEventListener("click", function (e) {
    var playEl = e.target.closest("[data-play]");
    if (playEl) {
      var id = playEl.getAttribute("data-play");
      var ctx = resolveContext(playEl);
      if (id === state.trackId && audio.getAttribute("src")) {
        if (audio.paused) play(); else pause();
      } else {
        loadTrack(id, ctx.ids, ctx.key);
        play();
      }
      return;
    }
    var plEl = e.target.closest("[data-open-playlist]");
    if (plEl) {
      go({ view: "playlist", playlistId: plEl.getAttribute("data-open-playlist") });
      return;
    }
    var navEl = e.target.closest(".wp__navbtn[data-view]");
    if (navEl) {
      var view = navEl.getAttribute("data-view");
      if (view === "library") renderLibrary();
      go({ view: view, playlistId: null });
    }
  });

  $("#wp-pl-play").addEventListener("click", function () {
    var ids = playlistIds(state.playlistId);
    if (!ids.length) return;
    if (state.contextKey === state.playlistId && ids.indexOf(state.trackId) !== -1) {
      toggle();
    } else {
      loadTrack(ids[0], ids, state.playlistId);
      play();
    }
  });

  $("#wp-q").addEventListener("input", function () {
    if (state.view !== "search") {
      go({ view: "search", playlistId: null });
    } else {
      renderSearch();
    }
  });
  $("#wp-q").addEventListener("focus", function () {
    if (state.view !== "search" && $("#wp-q").value.trim() !== "") {
      go({ view: "search", playlistId: null });
    }
  });

  $("#wp-back").addEventListener("click", function () {
    if (state.hIndex > 0) {
      state.hIndex -= 1;
      go(state.history[state.hIndex], false);
    }
  });
  $("#wp-forward").addEventListener("click", function () {
    if (state.hIndex < state.history.length - 1) {
      state.hIndex += 1;
      go(state.history[state.hIndex], false);
    }
  });

  /* audio events */
  audio.addEventListener("play", function () {
    state.playing = true;
    syncPlayState();
    startTick();
  });
  audio.addEventListener("pause", function () {
    state.playing = false;
    syncPlayState();
    paintProgress();
  });
  audio.addEventListener("ended", function () {
    if (state.repeat === "one") {
      audio.currentTime = 0;
      play();
      return;
    }
    var next = upcoming();
    if (next.length) {
      loadTrack(next[0], null, null);
      play();
    } else {
      state.playing = false;
      syncPlayState();
    }
  });
  audio.addEventListener("timeupdate", function () {
    if (!state.playing) paintProgress();
  });
  audio.addEventListener("error", function () {
    state.playing = false;
    statusEl.textContent = ui.playError;
    syncPlayState();
  });
  audio.addEventListener("loadedmetadata", paintProgress);

  /* space toggles playback outside fields and controls */
  document.addEventListener("keydown", function (e) {
    if (e.code !== "Space" && e.key !== " ") return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    var target = e.target;
    if (target && target.closest && target.closest("input, textarea, select, button, a, summary, [contenteditable='true'], [role='slider']")) return;
    if (!wp.contains(document.activeElement) && document.activeElement !== document.body) return;
    e.preventDefault();
    toggle();
  });

  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.setActionHandler("play", play);
      navigator.mediaSession.setActionHandler("pause", pause);
      navigator.mediaSession.setActionHandler("nexttrack", function () { nextTrack(false); });
      navigator.mediaSession.setActionHandler("previoustrack", prevTrack);
    } catch (err) { /* action handlers are best-effort */ }
  }

  /* the language switch remembers the target before the page changes */
  var langLink = $(".wp__lang");
  if (langLink) {
    langLink.addEventListener("click", function () { writePref("muify-lang", langLink.getAttribute("hreflang")); });
  }

  /* ---------- init ---------- */
  writePref("muify-lang", data.lang);
  var hour = new Date().getHours();
  var greet = hour < 12 ? ui.greetingMorning : hour < 18 ? ui.greetingAfternoon : ui.greetingEvening;
  var greetEl = $("#wp-greet");
  if (greetEl) greetEl.textContent = greet;
  var savedVolume = readPref("muify-web-volume");
  var savedLevel = savedVolume === null ? 100 : Number(savedVolume);
  if (!isFinite(savedLevel) || savedLevel < 0 || savedLevel > 100) savedLevel = 100;
  audio.volume = savedLevel / 100;
  volume.value = String(Math.round(savedLevel));
  if (readPref("muify-web-muted") === "1" && savedLevel > 0) audio.muted = true;
  volume.style.setProperty("--p", String(savedLevel / 100));
  shuffleBtn.setAttribute("aria-pressed", state.shuffle ? "true" : "false");
  shuffleBtn.setAttribute("aria-label", state.shuffle ? ui.shuffleOn : ui.shuffle);
  paintVolume();
  var initialCtx = { ids: allIds.slice(), key: "all" };
  state.context = initialCtx.ids;
  state.contextKey = initialCtx.key;
  state.shuffleOrder = allIds.slice();
  loadTrack(state.trackId, initialCtx.ids, initialCtx.key);
  paintView();
})();
