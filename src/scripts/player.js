/* Muify web player: four-zone shell driven by the bundled starter library.
 * Only the seven starter tracks embedded in #wp-data can be played.
 * User preferences (likes, volume, shuffle, repeat) are kept in localStorage. */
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

  function renderSearch() {
    var q = ($("#wp-q").value || "").trim().toLowerCase();
    var ids = allIds.filter(function (id) {
      if (!q) return true;
      var t = byId[id];
      var hay = (t.title + " " + t.artist + " " + t.album).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    state.searchIds = ids;
    var list = $("#wp-search-results");
    list.setAttribute("data-context", "search");
    renderRows(list, ids);
    var empty = $("#wp-search-empty");
    if (empty) empty.hidden = ids.length > 0;
    if (list) list.hidden = ids.length === 0;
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
