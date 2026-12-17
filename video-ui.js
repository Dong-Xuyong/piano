/**
 * Slide-up tutorial player. #yt-player is created once and never moved.
 * Piece re-renders only update the cards.
 */
(function () {
  "use strict";

  var catalog = {};
  var currentPiece = null;
  var openPieceId = "";
  var expanded = false;
  var engaged = false;
  var loopOn = false;
  var playing = false;
  var dragging = false;
  var time = 0;
  var dur = 0;
  var rateNow = 1;
  var rates = [1];
  var loadedId = "";
  var player = null;
  var ready = false;
  var creating = false;
  var readyWaiters = [];
  var timer = null;
  var onCatalog = null;
  var bound = false;
  var fillWanted = false;
  var showVideo = false;
  var images = {};
  var scoreLayout = null;
  var scoreKey = "";
  var revealLine = "";

  function $(id) { return document.getElementById(id); }

  function svgEl(paths, text) {
    var ns = "http://www.w3.org/2000/svg";
    var el = document.createElementNS(ns, "svg");
    el.setAttribute("viewBox", "0 0 24 24");
    el.setAttribute("aria-hidden", "true");
    var i;
    for (i = 0; i < paths.length; i++) {
      var p = document.createElementNS(ns, "path");
      p.setAttribute("d", paths[i]);
      p.setAttribute("fill", "currentColor");
      el.appendChild(p);
    }
    if (text) {
      var t = document.createElementNS(ns, "text");
      t.setAttribute("x", "12");
      t.setAttribute("y", "15.5");
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("font-size", "7");
      t.setAttribute("font-weight", "700");
      t.setAttribute("fill", "currentColor");
      t.textContent = text;
      el.appendChild(t);
    }
    return el;
  }

  function icon(name) {
    if (name === "play") return svgEl(["M8 5.14v13.72L19 12 8 5.14z"]);
    if (name === "pause") return svgEl(["M6 5h4v14H6V5zm8 0h4v14h-4V5z"]);
    if (name === "back") {
      return svgEl(["M12 5V2L7 6.5 12 11V8a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"], "5");
    }
    if (name === "fwd") {
      return svgEl(["M12 5V2l5 4.5L12 11V8a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z"], "5");
    }
    if (name === "loop") {
      return svgEl(["M7 7h8V4l4 4-4 4V9H7a3 3 0 0 0-3 3H2a5 5 0 0 1 5-5zm10 10H9v3l-4-4 4-4v3h8a3 3 0 0 0 3-3h2a5 5 0 0 1-5 5z"]);
    }
    if (name === "full") {
      return svgEl(["M4 4h6v2H6v4H4V4zm10 0h6v6h-2V6h-4V4zM4 14h2v4h4v2H4v-6zm14 4v-4h2v6h-6v-2h4z"]);
    }
    if (name === "close") {
      return svgEl(["M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"]);
    }
    return svgEl(["M7.4 14.6 12 10l4.6 4.6L18 13.2l-6-6-6 6z"]);
  }

  function setHidden(node, hide) {
    if (!node) return;
    if (hide) node.setAttribute("hidden", "");
    else node.removeAttribute("hidden");
  }

  function entry() {
    if (!currentPiece || !window.PianoVideo) return null;
    return PianoVideo.entryFor(catalog, currentPiece.id);
  }

  function cues() {
    if (!currentPiece || !window.PianoVideo) return [];
    return PianoVideo.mapLines(currentPiece.lines, entry()).cues;
  }

  function cuesFor(piece) {
    if (!piece || !window.PianoVideo) return [];
    var mapped = PianoVideo.mapLines(piece.lines, PianoVideo.entryFor(catalog, piece.id));
    var out = [];
    var i;
    for (i = 0; i < mapped.byLine.length; i++) out.push(PianoVideo.cueOnLine(mapped, i));
    return out;
  }

  function show(on) {
    var root = $("vp");
    if (!root) return;
    root.hidden = !on;
    document.body.classList.remove("vp-open", "vp-mini");
    if (on) document.body.classList.add(expanded ? "vp-open" : "vp-mini");
  }

  function paintTransport() {
    var play = $("vp-play");
    if (!play) return;
    setHidden(play.querySelector(".icon-play"), !!playing);
    setHidden(play.querySelector(".icon-pause"), !playing);
    play.setAttribute("aria-label", playing ? "Pause" : "Play");
    var toggle = $("vp-toggle");
    if (toggle) {
      toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
      toggle.setAttribute("aria-label", expanded ? "Collapse player" : "Expand player");
    }
    var titleBtn = $("vp-title-btn");
    if (titleBtn) titleBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
  }

  function paintBar() {
    var bar = $("vp-bar");
    var fill = $("vp-fill");
    var knob = $("vp-knob");
    if (!bar || !fill || !knob || !window.PianoVideo) return;
    var r = dur > 0 ? time / dur : 0;
    if (r < 0) r = 0;
    if (r > 1) r = 1;
    fill.style.width = (r * 100) + "%";
    knob.style.left = (r * 100) + "%";
    var now = Math.round(time || 0);
    var total = Math.round(dur || 0);
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(total));
    bar.setAttribute("aria-valuenow", String(now));
    bar.setAttribute("aria-valuetext", PianoVideo.formatClock(time) + " of " + PianoVideo.formatClock(dur));
    var nowEl = $("vp-now");
    var durEl = $("vp-dur");
    if (nowEl) nowEl.textContent = PianoVideo.formatClock(time);
    if (durEl) durEl.textContent = PianoVideo.formatClock(dur);
  }

  function renderRates() {
    var box = $("vp-rates");
    if (!box) return;
    var key = rates.join(",");
    if (box.getAttribute("data-rates") !== key) {
      box.setAttribute("data-rates", key);
      while (box.firstChild) box.removeChild(box.firstChild);
      var i;
      for (i = 0; i < rates.length; i++) {
        (function (rate) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "vp-rate";
          b.setAttribute("data-rate", String(rate));
          b.textContent = String(rate) + "\u00d7";
          b.setAttribute("aria-label", String(rate) + " times speed");
          b.addEventListener("click", function () {
            rateNow = rate;
            if (player && player.setPlaybackRate) {
              try { player.setPlaybackRate(rate); } catch (err) {}
            }
            markRates();
          });
          box.appendChild(b);
        })(rates[i]);
      }
    }
    markRates();
  }

  function markRates() {
    var buttons = document.querySelectorAll("#vp-rates .vp-rate");
    var i;
    for (i = 0; i < buttons.length; i++) {
      var n = Number(buttons[i].getAttribute("data-rate"));
      buttons[i].setAttribute("aria-pressed", Math.abs(n - rateNow) < 0.001 ? "true" : "false");
    }
  }

  function readRates() {
    var available = [];
    try {
      if (player && player.getAvailablePlaybackRates) available = player.getAvailablePlaybackRates() || [];
    } catch (err) {}
    rates = window.PianoVideo ? PianoVideo.supportedRates(available) : [1];
    var current = rateNow;
    try {
      if (player && player.getPlaybackRate) current = Number(player.getPlaybackRate());
    } catch (err) {}
    var keep = false;
    var i;
    for (i = 0; i < rates.length; i++) {
      if (Math.abs(rates[i] - current) < 0.001) keep = true;
    }
    rateNow = keep ? current : rates[0];
    renderRates();
  }

  function renderChrome() {
    var root = $("vp");
    if (!root) return;
    var video = entry();
    root.classList.toggle("is-open", !!expanded);
    root.classList.toggle("is-mini", !expanded);
    root.classList.toggle("is-empty", !video);
    var title = $("vp-title");
    var channel = $("vp-channel");
    if (title) title.textContent = video ? (video.title || "Tutorial") : "No video yet";
    if (channel) channel.textContent = video ? (video.channel || "") : "";
    var note = $("vp-note");
    if (note) {
      var text = "";
      if (video && expanded) {
        if (video.timingNote) text = video.timingNote;
        else if (video.provisional) text = "Provisional times. A lead still needs to confirm them.";
      }
      if (text) {
        note.hidden = false;
        note.textContent = text;
        note.title = text;
      } else {
        note.hidden = true;
        note.textContent = "";
        note.removeAttribute("title");
      }
    }
    var empty = $("vp-empty");
    if (empty) empty.hidden = !!video || !expanded;
    show(!root.hidden && !!currentPiece);
    paintTransport();
    paintBar();
    if (video) renderRates();
    paintFillButtons();
    paintScore();
  }

  function applyCardState() {
    var list = cues();
    var idx = engaged && window.PianoVideo ? PianoVideo.indexAtTime(list, time) : -1;
    var cards = document.querySelectorAll(".line-card[data-cue-index]");
    var i;
    for (i = 0; i < cards.length; i++) {
      var card = cards[i];
      var on = Number(card.getAttribute("data-cue-index")) === idx;
      card.classList.toggle("is-playing", on);
      var loop = card.querySelector(".line-loop");
      if (loop) loop.setAttribute("aria-pressed", on && loopOn ? "true" : "false");
    }
    var loopBtn = $("vp-loop");
    if (loopBtn) loopBtn.setAttribute("aria-pressed", loopOn ? "true" : "false");
  }

  function pause() {
    playing = false;
    if (player && ready && player.pauseVideo) {
      try { player.pauseVideo(); } catch (err) {}
    }
    paintTransport();
  }

  function ensurePlayer(cb) {
    if (ready && player) {
      cb(player);
      return;
    }
    readyWaiters.push(cb);
    if (creating) return;
    creating = true;
    if (window.YT && window.YT.Player) {
      createPlayer();
      return;
    }
    var prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      if (typeof prev === "function") prev();
      createPlayer();
    };
    if (document.getElementById("yt-iframe-api")) return;
    var script = document.createElement("script");
    script.id = "yt-iframe-api";
    script.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(script);
  }

  function createPlayer() {
    if (player || !window.YT || !YT.Player || !$("yt-player")) return;
    var vars = {
      rel: 0,
      modestbranding: 1,
      playsinline: 1,
      controls: 0,
      disablekb: 1,
      fs: 0,
      iv_load_policy: 3
    };
    if (location.protocol === "http:" || location.protocol === "https:") vars.origin = location.origin;
    player = new YT.Player("yt-player", {
      width: "100%",
      height: "100%",
      playerVars: vars,
      events: {
        onReady: function (ev) {
          player = (ev && ev.target) || player;
          ready = true;
          var waiters = readyWaiters.splice(0, readyWaiters.length);
          var i;
          for (i = 0; i < waiters.length; i++) waiters[i](player);
          readRates();
          if (!timer) timer = setInterval(tick, 100);
        },
        onStateChange: function (ev) {
          var state = ev && typeof ev.data === "number" ? ev.data : -1;
          playing = state === 1 || state === 3;
          if (state === 0 && loopOn && engaged) {
            var idx = window.PianoVideo ? PianoVideo.indexAtTime(cues(), time) : -1;
            if (idx < 0) idx = 0;
            var bounds = window.PianoVideo ? PianoVideo.loopBounds(cues(), idx, dur) : null;
            if (bounds && player) {
              try { player.seekTo(bounds.start, true); } catch (err) {}
              try { player.playVideo(); } catch (err) {}
              time = bounds.start;
            }
          }
          readRates();
          paintTransport();
        }
      }
    });
  }

  function tick() {
    if (!player || !ready || !currentPiece) return;
    if (!dragging) {
      try { time = Number(player.getCurrentTime()) || 0; } catch (err) {}
    }
    try { dur = Number(player.getDuration()) || 0; } catch (err) {}
    if (playing && loopOn && engaged && window.PianoVideo) {
      var bounds = PianoVideo.loopCatch(cues(), time, dur);
      if (bounds) {
        try { player.seekTo(bounds.start, true); } catch (err) {}
        time = bounds.start;
      }
    }
    paintBar();
    applyCardState();
    paintScore();
  }

  function seekAbs(t, andPlay) {
    var video = entry();
    if (!video || !window.PianoVideo) return;
    var id = video.videoId;
    time = PianoVideo.clampTime(t, dur);
    engaged = true;
    ensurePlayer(function (p) {
      var now = entry();
      if (!now || now.videoId !== id) return;
      if (loadedId !== id) {
        loadedId = id;
        p.loadVideoById({ videoId: id, startSeconds: time });
      } else {
        p.seekTo(time, true);
        if (andPlay) p.playVideo();
      }
      readRates();
    });
    renderChrome();
    applyCardState();
  }

  function nudge(delta) {
    if (!entry() || !window.PianoVideo) return;
    seekAbs(PianoVideo.clampTime(time + delta, dur), playing);
  }

  function togglePlay() {
    var video = entry();
    if (!video) return;
    if (playing) {
      pause();
      return;
    }
    engaged = true;
    ensurePlayer(function (p) {
      var now = entry();
      if (!now) return;
      if (loadedId !== now.videoId) {
        loadedId = now.videoId;
        p.loadVideoById({ videoId: now.videoId, startSeconds: time || 0 });
      } else {
        p.playVideo();
      }
    });
  }

  function arm(video) {
    if (!video) return;
    ensurePlayer(function (p) {
      var now = entry();
      if (!now || now.videoId !== video.videoId) return;
      if (loadedId === video.videoId) return;
      loadedId = video.videoId;
      if (p.cueVideoById) p.cueVideoById({ videoId: video.videoId });
      else p.loadVideoById({ videoId: video.videoId, startSeconds: 0 });
      readRates();
    });
  }

  function ratioOf(ev) {
    var bar = $("vp-bar");
    if (!bar) return 0;
    var rect = bar.getBoundingClientRect();
    if (!rect.width) return 0;
    var r = (ev.clientX - rect.left) / rect.width;
    if (r < 0) r = 0;
    if (r > 1) r = 1;
    return r;
  }

  function preview(r) {
    if (!window.PianoVideo) return;
    time = PianoVideo.clampTime(r * (dur || 0), dur);
    paintBar();
    paintScore();
  }

  function nativeFill() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function paintFillButtons() {
    var root = $("vp");
    var on = !!(root && root.classList.contains("is-fill"));
    setHidden($("vp-loop"), !on);
    setHidden($("vp-video"), !on);
    setHidden($("vp-exit"), !on);
    setHidden($("vp-full"), on || !expanded || !entry());
    var videoBtn = $("vp-video");
    if (videoBtn) {
      videoBtn.setAttribute("aria-pressed", showVideo ? "true" : "false");
      videoBtn.setAttribute("aria-label", showVideo ? "Hide video" : "Show video");
    }
    var loopBtn = $("vp-loop");
    if (loopBtn) loopBtn.setAttribute("aria-pressed", loopOn ? "true" : "false");
  }

  function applyFill() {
    var root = $("vp");
    if (!root) return;
    var native = nativeFill();
    var on = !!(fillWanted || native === root);
    if (!on) {
      fillWanted = false;
      showVideo = false;
    }
    root.classList.toggle("is-fill", on);
    root.classList.toggle("is-show-video", !!(on && showVideo));
    document.body.classList.toggle("vp-fill", on);
    paintFillButtons();
    paintScore();
  }

  function enterFill() {
    if (!entry()) return;
    expanded = true;
    fillWanted = true;
    showVideo = false;
    renderChrome();
    var root = $("vp");
    var req = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!req) {
      applyFill();
      return;
    }
    try {
      var pending = req.call(root);
      if (pending && typeof pending.then === "function") {
        pending.then(function () { applyFill(); }, function () { applyFill(); });
      } else {
        applyFill();
      }
    } catch (err) {
      applyFill();
    }
  }

  function exitFill() {
    fillWanted = false;
    showVideo = false;
    var native = nativeFill();
    var exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (native && exit) {
      try {
        var pending = exit.call(document);
        if (pending && typeof pending.catch === "function") pending.catch(function () {});
      } catch (err) {}
    }
    applyFill();
  }

  function onFullChange() {
    if (!nativeFill()) fillWanted = false;
    applyFill();
  }

  function noteImage(path, url) {
    if (!path || !url) return;
    images[path] = url;
    var nodes = document.querySelectorAll(".vp-system-img");
    var i;
    for (i = 0; i < nodes.length; i++) {
      if (nodes[i].getAttribute("data-path") === path) {
        nodes[i].src = url;
        setHidden(nodes[i], false);
      }
    }
  }

  function pieceLayout() {
    if (!scoreLayout || !currentPiece || !scoreLayout.pieces) return null;
    return scoreLayout.pieces[currentPiece.id] || null;
  }

  function buildSystem(line, map, layout) {
    var system = document.createElement("div");
    system.className = "vp-system";
    system.setAttribute("data-n", line && line.n != null ? String(line.n) : "");
    var img = document.createElement("img");
    img.className = "vp-system-img";
    img.alt = line && line.bars ? "Bars " + line.bars : "Sheet";
    var path = line && line.image ? line.image : "";
    img.setAttribute("data-path", path);
    if (path && images[path]) img.src = images[path];
    else img.hidden = true;
    system.appendChild(img);
    var cols = document.createElement("div");
    cols.className = "vp-cols";
    var drawn = null;
    if (layout && line && Array.isArray(layout.lines)) {
      var li;
      for (li = 0; li < layout.lines.length; li++) {
        if (layout.lines[li].n === line.n) { drawn = layout.lines[li]; break; }
      }
    }
    var list = line && window.PianoVideo ? PianoVideo.columnsForLine(line, map, drawn) : [];
    var i;
    for (i = 0; i < list.length; i++) {
      var col = document.createElement("div");
      col.className = "vp-col";
      col.setAttribute("data-bar", String(list[i].bar));
      col.setAttribute("data-placed", list[i].placed);
      col.style.left = (list[i].x * 100) + "%";
      col.style.top = (list[i].y * 100) + "%";
      col.style.width = (list[i].w * 100) + "%";
      col.style.height = (list[i].h * 100) + "%";
      var num = document.createElement("span");
      num.textContent = String(list[i].bar);
      col.appendChild(num);
      cols.appendChild(col);
    }
    system.appendChild(cols);
    var cursor = document.createElement("div");
    cursor.className = "vp-cursor";
    cursor.hidden = true;
    system.appendChild(cursor);
    var playhead = document.createElement("div");
    playhead.className = "vp-playhead";
    playhead.hidden = true;
    system.appendChild(playhead);
    return system;
  }

  function moveCursor(system, note) {
    var cursor = system.querySelector(".vp-cursor");
    var playhead = system.querySelector(".vp-playhead");
    if (!cursor || !playhead) return;
    if (!note) {
      cursor.hidden = true;
      playhead.hidden = true;
      return;
    }
    var img = system.querySelector(".vp-system-img");
    var widthPx = img && img.clientWidth > 40 ? img.clientWidth : system.clientWidth;
    var minFrac = widthPx > 0 ? 18 / widthPx : 0.03;
    var w = Math.max((note.head || 0.012) * 2.6, minFrac);
    var x = note.x - w / 2;
    if (x < note.x0) x = note.x0;
    if (x + w > note.x1) x = Math.max(note.x0, note.x1 - w);
    var top = note.staffTop;
    var height = Math.max(0.05, note.staffBottom - note.staffTop);
    cursor.hidden = false;
    cursor.style.left = (x * 100) + "%";
    cursor.style.width = (w * 100) + "%";
    cursor.style.top = (top * 100) + "%";
    cursor.style.height = (height * 100) + "%";
    playhead.hidden = false;
    playhead.style.left = (note.playhead * 100) + "%";
    playhead.style.top = (top * 100) + "%";
    playhead.style.height = (height * 100) + "%";
  }

  function revealSystem(system, note) {
    var scroller = $("vp-score-scroll");
    if (!system || !scroller) return;
    var sr = scroller.getBoundingClientRect();
    var br = system.getBoundingClientRect();
    var id = system.getAttribute("data-n") || "";
    var next = id + ":" + (note ? note.index : "-");
    var outside = br.top < sr.top + 8 || br.bottom > sr.bottom + 8 || br.top > sr.bottom;
    if (next === revealLine && !outside) return;
    var lineChanged = revealLine.indexOf(id + ":") !== 0;
    revealLine = next;
    var top = scroller.scrollTop + (br.top - sr.top) - Math.max(8, (sr.height - br.height) / 3);
    if (top < 0) top = 0;
    var left = scroller.scrollLeft;
    if (note && system.offsetWidth > sr.width + 24) {
      var cursor = system.querySelector(".vp-cursor");
      if (cursor) {
        var cr = cursor.getBoundingClientRect();
        left = scroller.scrollLeft + (cr.left - sr.left) - sr.width * 0.38;
        if (left < 0) left = 0;
      }
    }
    var distance = Math.abs(br.top - (sr.top + Math.max(8, (sr.height - br.height) / 3)));
    var behavior = lineChanged && distance < sr.height ? "smooth" : "auto";
    var opts = { top: top, left: left, behavior: behavior };
    try { scroller.scrollTo(opts); } catch (err) { scroller.scrollTop = opts.top; scroller.scrollLeft = opts.left; }
  }

  function paintScore() {
    var root = $("vp");
    var box = $("vp-score");
    if (!root || !box || !window.PianoVideo) return;
    var video = entry();
    var map = video && video.bars;
    var filled = root.classList.contains("is-fill");
    var showScore = !!(map && currentPiece && (expanded || filled));
    setHidden(box, !showScore);
    if (!showScore) return;
    var lines = currentPiece.lines || [];
    var layout = pieceLayout();
    var spot = PianoVideo.followAt(lines, map, time, layout);
    var line = spot.lineIndex >= 0 ? lines[spot.lineIndex] : null;
    if (!line && lines.length) line = lines[spot.bar ? lines.length - 1 : 0];
    var text = spot.bar ? "Bar " + spot.bar : "Before bar 1";
    if (spot.note && spot.note.count) text += " \u00b7 note " + (spot.note.index + 1);
    if (line && line.bars) text += " \u00b7 Bars " + line.bars;
    var label = $("vp-bar-label");
    if (label) label.textContent = text;
    var stage = $("vp-score-stage");
    if (stage) stage.setAttribute("aria-label", text);
    var shown = filled ? lines : (line ? [line] : []);
    var key = (currentPiece.id || "") + ":" + (filled ? "all" : (line && line.n != null ? line.n : "-")) + ":" + (layout ? "layout" : "even");
    if (stage && key !== scoreKey) {
      scoreKey = key;
      revealLine = "";
      var stale = stage.querySelectorAll(".vp-system");
      var s;
      for (s = stale.length - 1; s >= 0; s--) stage.removeChild(stale[s]);
      var legacy = $("vp-score-img");
      if (legacy) legacy.hidden = true;
      var legacyCols = $("vp-cols");
      if (legacyCols) legacyCols.hidden = true;
      var n;
      for (n = 0; n < shown.length; n++) stage.appendChild(buildSystem(shown[n], map, layout));
    }
    var systems = stage ? stage.querySelectorAll(".vp-system") : [];
    var activeN = line && line.n != null ? String(line.n) : "";
    var k;
    var active = null;
    for (k = 0; k < systems.length; k++) {
      var on = systems[k].getAttribute("data-n") === activeN;
      systems[k].classList.toggle("is-active", on);
      if (on) active = systems[k];
      var cols = systems[k].querySelectorAll(".vp-col");
      var j;
      for (j = 0; j < cols.length; j++) {
        cols[j].classList.toggle("is-current", on && Number(cols[j].getAttribute("data-bar")) === spot.bar);
      }
      moveCursor(systems[k], on ? spot.note : null);
    }
    revealSystem(active, spot.note);
  }

  function bind() {
    if (bound) return;
    var root = $("vp");
    if (!root) return;
    bound = true;
    var play = $("vp-play");
    play.appendChild(icon("play"));
    var pauseIcon = icon("pause");
    pauseIcon.classList.add("icon-pause");
    play.querySelector("svg").classList.add("icon-play");
    pauseIcon.setAttribute("hidden", "");
    play.appendChild(pauseIcon);
    $("vp-back").appendChild(icon("back"));
    $("vp-fwd").appendChild(icon("fwd"));
    $("vp-toggle").appendChild(icon("chevron"));
    $("vp-full").appendChild(icon("full"));
    $("vp-exit").appendChild(icon("close"));
    $("vp-loop").appendChild(icon("loop"));

    $("vp-title-btn").addEventListener("click", function () {
      expanded = !expanded;
      renderChrome();
    });
    $("vp-toggle").addEventListener("click", function () {
      expanded = !expanded;
      renderChrome();
    });
    play.addEventListener("click", togglePlay);
    $("vp-back").addEventListener("click", function () { nudge(-5); });
    $("vp-fwd").addEventListener("click", function () { nudge(5); });
    $("vp-full").addEventListener("click", enterFill);
    $("vp-exit").addEventListener("click", exitFill);
    $("vp-loop").addEventListener("click", function () { toggleLoop(); });
    $("vp-video").addEventListener("click", function () {
      if (!root.classList.contains("is-fill")) return;
      showVideo = !showVideo;
      applyFill();
    });
    document.addEventListener("fullscreenchange", onFullChange);
    document.addEventListener("webkitfullscreenchange", onFullChange);
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape" || !root.classList.contains("is-fill")) return;
      if (nativeFill()) return;
      exitFill();
    });

    var bar = $("vp-bar");
    bar.addEventListener("pointerdown", function (ev) {
      if (!entry() || !dur) return;
      dragging = true;
      try { bar.setPointerCapture(ev.pointerId); } catch (err) {}
      preview(ratioOf(ev));
      ev.preventDefault();
    }, { passive: false });
    bar.addEventListener("pointermove", function (ev) {
      if (!dragging) return;
      preview(ratioOf(ev));
    });
    function endDrag(ev) {
      if (!dragging) return;
      dragging = false;
      var t = window.PianoVideo ? PianoVideo.clampTime(ratioOf(ev) * (dur || 0), dur) : 0;
      seekAbs(t, playing);
    }
    bar.addEventListener("pointerup", endDrag);
    bar.addEventListener("pointercancel", endDrag);
    bar.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowRight") { nudge(5); ev.preventDefault(); }
      else if (ev.key === "ArrowLeft") { nudge(-5); ev.preventDefault(); }
      else if (ev.key === "Home") { seekAbs(0, playing); ev.preventDefault(); }
      else if (ev.key === "End" && dur) { seekAbs(dur, playing); ev.preventDefault(); }
    });
  }

  function sync(piece) {
    bind();
    var root = $("vp");
    if (!root) return;
    if (!piece) {
      currentPiece = null;
      scoreKey = "";
      revealLine = "";
      exitFill();
      root.hidden = true;
      document.body.classList.remove("vp-open", "vp-mini");
      pause();
      return;
    }
    var changed = !currentPiece || currentPiece.id !== piece.id;
    currentPiece = piece;
    if (changed) {
      openPieceId = piece.id;
      expanded = false;
      engaged = false;
      loopOn = false;
      time = 0;
      playing = false;
      scoreKey = "";
      revealLine = "";
      if (fillWanted || root.classList.contains("is-fill")) exitFill();
    }
    root.hidden = false;
    renderChrome();
    var video = entry();
    if (!video) {
      pause();
      return;
    }
    arm(video);
  }

  function playLine(lineIndex) {
    if (!currentPiece || !window.PianoVideo) return;
    var cue = PianoVideo.cueOnLine(PianoVideo.mapLines(currentPiece.lines, entry()), lineIndex);
    if (!cue) return;
    expanded = true;
    seekAbs(cue.start, true);
  }

  function toggleLoop() {
    loopOn = !loopOn;
    if (!engaged && currentPiece) engaged = true;
    applyCardState();
  }

  function install(opts) {
    onCatalog = opts && opts.onCatalog;
    bind();
    var videos = fetch("data/videos.json?v=6", { cache: "no-store" }).then(function (res) {
      if (!res.ok) return {};
      return res.json();
    }, function () { return {}; });
    var layout = fetch("data/score-layout.json?v=1", { cache: "no-store" }).then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }, function () { return null; });
    Promise.all([videos, layout]).then(function (both) {
      catalog = window.PianoVideo ? PianoVideo.parseCatalog(both[0]) : {};
      scoreLayout = both[1] && both[1].pieces ? both[1] : null;
      scoreKey = "";
      if (currentPiece) renderChrome();
      if (typeof onCatalog === "function") onCatalog();
    });
  }

  window.PianoVideoUi = {
    install: install,
    sync: sync,
    cuesFor: cuesFor,
    playLine: playLine,
    toggleLoop: toggleLoop,
    applyCardState: applyCardState,
    noteImage: noteImage,
    icon: icon
  };
})();
