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
    fetch("data/videos.json?v=2", { cache: "no-store" }).then(function (res) {
      if (!res.ok) return {};
      return res.json();
    }).then(function (json) {
      catalog = window.PianoVideo ? PianoVideo.parseCatalog(json) : {};
      if (currentPiece) renderChrome();
      if (typeof onCatalog === "function") onCatalog();
    }, function () {
      catalog = {};
    });
  }

  window.PianoVideoUi = {
    install: install,
    sync: sync,
    cuesFor: cuesFor,
    playLine: playLine,
    toggleLoop: toggleLoop,
    applyCardState: applyCardState,
    icon: icon
  };
})();
