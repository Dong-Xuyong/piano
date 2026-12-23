/**
 * Practice-first Piano companion.
 * Preserves 100% compatibility with PianoCore (core.js), GhSync (piano.json),
 * AudioUi, and PianoVideoUi.
 */
(function () {
  "use strict";

  var APP_ID = "piano";
  var SAVE_DELAY = 2500;
  var pulling = false;
  var state = {
    doc: null,
    demo: false,
    readOnly: false,
    dirty: false,
    generation: 0,
    savePending: false,
    saveTimer: null,
    stopped: false,
    editing: null,
    images: {},
    lineFilter: "all",
    pieceTab: "studio",
    pendingLaunch: null
  };

  function messageOf(err) {
    if (err && typeof err.message === "string" && err.message) return err.message;
    if (typeof err === "string" && err) return err;
    return "Sync failed";
  }

  function setSync(text) {
    var node = document.getElementById("sync");
    if (node) node.textContent = text;
  }

  function formatTime(date) {
    var h = date.getHours();
    var m = date.getMinutes();
    return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
  }

  function isNum(n) {
    return typeof n === "number" && isFinite(n);
  }

  function asArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function isHttpUrl(url) {
    return (
      typeof url === "string" &&
      (url.indexOf("https://") === 0 || url.indexOf("http://") === 0)
    );
  }

  function el(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function mount(id) {
    var node = document.getElementById(id);
    if (!node) return null;
    while (node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function addText(parent, text, className) {
    var span = document.createElement("span");
    if (className) span.className = className;
    span.textContent = text;
    parent.appendChild(span);
    return span;
  }

  function bar(percent, secondaryPercent) {
    var wrap = el("div", "bar");
    var main = Math.max(0, Math.min(100, isNum(percent) ? percent : 0));
    var span = document.createElement("span");
    span.className = "bar-fill";
    span.style.width = main + "%";
    wrap.appendChild(span);
    if (isNum(secondaryPercent) && secondaryPercent > 0) {
      var extra = Math.max(0, Math.min(100 - main, secondaryPercent));
      if (extra > 0) {
        var mid = document.createElement("span");
        mid.className = "bar-progress";
        mid.style.width = extra + "%";
        wrap.appendChild(mid);
      }
    }
    return wrap;
  }

  function heading(text) {
    var h = document.createElement("h2");
    h.textContent = text;
    return h;
  }

  function muted(text, className) {
    var p = el("p", className ? "muted " + className : "muted");
    p.textContent = text;
    return p;
  }

  function handsShort(hands) {
    if (hands === "left") return "LH";
    if (hands === "right") return "RH";
    if (hands === "together") return "HT";
    return "";
  }

  function lastPracticeLabel(days) {
    if (!isNum(days)) return "None";
    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days >= 2) return days + "d ago";
    return "None";
  }

  function prettyStatus(status) {
    if (status === "learning") return "Learning";
    if (status === "maintaining") return "Maintaining";
    if (status === "polished") return "Polished";
    if (status === "planned") return "Planned";
    return status || "";
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function sparkline(values, yAt) {
    var nums = [];
    var i;
    for (i = 0; i < values.length; i++) {
      if (isNum(values[i])) nums.push(values[i]);
    }
    if (nums.length < 2) return null;

    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "chart");
    svg.setAttribute("viewBox", "0 0 100 40");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");

    var poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    poly.setAttribute("fill", "none");
    poly.setAttribute("stroke", "currentColor");
    poly.setAttribute("stroke-width", "1.75");
    poly.setAttribute("vector-effect", "non-scaling-stroke");

    var parts = [];
    var n = nums.length;
    for (i = 0; i < n; i++) {
      var x = (i / (n - 1)) * 100;
      var y = yAt(nums[i]);
      if (!isNum(y)) continue;
      parts.push(round1(x) + "," + round1(y));
    }
    if (parts.length < 2) return null;
    poly.setAttribute("points", parts.join(" "));
    svg.appendChild(poly);
    return svg;
  }

  function yInRange(value, min, max) {
    var pad = 3;
    var inner = 40 - pad * 2;
    if (max === min) return 20;
    var t = (value - min) / (max - min);
    return pad + (1 - t) * inner;
  }

  function yAccuracy(value) {
    var pad = 3;
    var inner = 40 - pad * 2;
    var c = Math.max(0, Math.min(1, value));
    return pad + (1 - c) * inner;
  }

  function bpmSeries(history) {
    var values = [];
    var i;
    for (i = 0; i < history.length; i++) {
      var point = history[i];
      if (point && typeof point === "object" && isNum(point.cleanBpm)) {
        values.push(point.cleanBpm);
      }
    }
    return values;
  }

  function bpmChart(history) {
    var values = bpmSeries(history);
    if (values.length < 2) return null;
    var min = values[0];
    var max = values[0];
    var i;
    for (i = 1; i < values.length; i++) {
      if (values[i] < min) min = values[i];
      if (values[i] > max) max = values[i];
    }
    return sparkline(values, function (v) {
      return yInRange(v, min, max);
    });
  }

  function accuracySeries(points) {
    var values = [];
    var i;
    for (i = 0; i < points.length; i++) {
      var point = points[i];
      if (point && typeof point === "object" && isNum(point.accuracy)) {
        values.push(point.accuracy);
      }
    }
    return values;
  }

  function accuracyChart(points) {
    var values = accuracySeries(points);
    if (values.length < 2) return null;
    return sparkline(values, yAccuracy);
  }

  function renderPracticePulse(consistency) {
    var root = mount("practice-pulse");
    if (!root) return;
    var data = consistency && typeof consistency === "object" ? consistency : {};
    var streak = isNum(data.streak) ? data.streak : 0;
    var weekMinutes = isNum(data.weekMinutes) ? data.weekMinutes : 0;
    var weekGoal = data.weekGoal;

    var pills = el("div", "pulse-pills");
    var sPill = el("span", "ui-chip pulse-chip");
    sPill.textContent = (streak === 1 ? "1-day" : streak + "-day") + " streak";
    pills.appendChild(sPill);

    var wPill = el("span", "ui-chip pulse-chip");
    wPill.textContent = isNum(weekGoal) && weekGoal > 0
      ? weekMinutes + " / " + weekGoal + " min wk"
      : weekMinutes + " min this wk";
    pills.appendChild(wPill);

    root.appendChild(pills);

    var logBtn = document.createElement("a");
    logBtn.className = "ui-chip pulse-log-btn";
    logBtn.href = "#/log";
    logBtn.textContent = "+ Log";
    root.appendChild(logBtn);
  }

  function renderFocus(pieces, plan) {
    var root = mount("focus");
    if (!root) return;
    var catalog = window.PianoVideoUi && PianoVideoUi.getCatalog ? PianoVideoUi.getCatalog() : {};
    var focus = window.PianoPractice ? PianoPractice.pickFocus(pieces, catalog) : null;
    if (!focus || !focus.piece) {
      root.hidden = true;
      return;
    }
    root.hidden = false;
    var piece = focus.piece;
    var progress = focus.progress;

    var head = el("div", "focus-head");
    var eyebrow = el("span", "focus-eyebrow");
    eyebrow.textContent = "Today\u2019s focus";
    head.appendChild(eyebrow);
    var reason = el("span", "ui-chip focus-reason");
    reason.textContent = focus.reason;
    head.appendChild(reason);
    root.appendChild(head);

    var title = el("h2", "focus-title");
    title.textContent = piece.title || piece.id;
    root.appendChild(title);

    var subParts = [];
    if (piece.composer) subParts.push(piece.composer);
    if (progress.total) subParts.push(progress.done + "/" + progress.total + " lines (" + progress.percent + "%)");
    var tempo = typeof PianoCore.tempoView === "function" ? PianoCore.tempoView(piece) : null;
    var tSentence = tempoSentence(tempo);
    if (tSentence) subParts.push(tSentence);
    if (subParts.length) root.appendChild(muted(subParts.join(" \u00b7 "), "focus-sub"));

    if (progress.total) {
      var inProgPct = Math.round((progress.inProgress / progress.total) * 100);
      root.appendChild(bar(progress.percent, inProgPct));
    }

    if (focus.line) {
      var lineBox = el("div", "focus-target");
      var lineLabel = el("span", "focus-target-label");
      lineLabel.textContent = "Line " + focus.line.n + (focus.line.bars ? " \u00b7 Bars " + focus.line.bars : "");
      lineBox.appendChild(lineLabel);
      var statusChip = el("span", "ui-chip status-chip is-" + (focus.line.status || "not_started"));
      statusChip.textContent = STATUS_TEXT[focus.line.status] || STATUS_TEXT.not_started;
      lineBox.appendChild(statusChip);
      root.appendChild(lineBox);
    } else if (focus.section) {
      var secBox = el("div", "focus-target");
      var secLabel = el("span", "focus-target-label");
      secLabel.textContent = "Weakest section: " + sectionLabel(focus.section);
      secBox.appendChild(secLabel);
      root.appendChild(secBox);
    }

    var actions = el("div", "focus-actions");
    var startBtn = document.createElement("button");
    startBtn.type = "button";
    startBtn.className = "ui-btn focus-primary";
    startBtn.textContent = focus.line ? "Practice Line " + focus.line.n : "Practice piece";
    startBtn.addEventListener("click", function () {
      if (focus.line && focus.hasVideo) {
        state.pendingLaunch = { pieceId: piece.id, lineIndex: focus.lineIndex, mode: "play" };
      }
      openPiece(piece.id);
    });
    actions.appendChild(startBtn);

    if (focus.hasVideo) {
      var sheetBtn = document.createElement("button");
      sheetBtn.type = "button";
      sheetBtn.className = "ui-btn ui-btn-ghost focus-secondary";
      sheetBtn.textContent = "Full-screen sheet";
      sheetBtn.addEventListener("click", function () {
        state.pendingLaunch = { pieceId: piece.id, lineIndex: focus.lineIndex, mode: "fullscreen" };
        openPiece(piece.id);
      });
      actions.appendChild(sheetBtn);
    }
    root.appendChild(actions);

    var planObj = plan && typeof plan === "object" ? plan : {};
    var coachHint = "";
    if (Array.isArray(planObj.next) && typeof planObj.next[0] === "string" && planObj.next[0]) {
      coachHint = planObj.next[0];
    } else if (typeof planObj.coachNote === "string" && planObj.coachNote) {
      coachHint = planObj.coachNote;
    }
    if (coachHint) {
      var note = el("p", "focus-coach");
      note.textContent = "Coach: " + coachHint;
      root.appendChild(note);
    }
  }

  function renderConsistency(consistency) {
    var root = mount("consistency");
    if (!root) return;
    var data = consistency && typeof consistency === "object" ? consistency : {};
    var streak = isNum(data.streak) ? data.streak : 0;
    var weekMinutes = isNum(data.weekMinutes) ? data.weekMinutes : 0;
    var weekGoal = data.weekGoal;

    var stats = el("div", "stats");

    var streakStat = el("div", "stat");
    streakStat.appendChild(el("div", "stat-label")).textContent = "Streak";
    streakStat.appendChild(el("div", "stat-value")).textContent = streak === 1 ? "1 day" : streak + " days";
    stats.appendChild(streakStat);

    var lastStat = el("div", "stat");
    lastStat.appendChild(el("div", "stat-label")).textContent = "Last";
    lastStat.appendChild(el("div", "stat-value")).textContent = lastPracticeLabel(data.daysSinceLast);
    stats.appendChild(lastStat);

    var weekStat = el("div", "stat");
    weekStat.appendChild(el("div", "stat-label")).textContent = "This week";
    weekStat.appendChild(el("div", "stat-value")).textContent = weekMinutes + " min";
    if (isNum(weekGoal) && weekGoal > 0) {
      weekStat.appendChild(el("div", "stat-sub")).textContent = "of " + weekGoal + " min";
    }
    stats.appendChild(weekStat);

    root.appendChild(stats);
    if (isNum(weekGoal) && weekGoal > 0) {
      var goalBar = bar((weekMinutes / weekGoal) * 100);
      goalBar.classList.add("stat-bar");
      root.appendChild(goalBar);
    }
  }

  function renderPlan(plan) {
    var root = mount("plan");
    if (!root) return;
    var data = plan && typeof plan === "object" ? plan : {};
    var next = asArray(data.next);
    var note = typeof data.coachNote === "string" ? data.coachNote : "";
    root.appendChild(heading("Next session"));

    var strings = [];
    var i;
    for (i = 0; i < next.length && strings.length < 3; i++) {
      if (typeof next[i] === "string") strings.push(next[i]);
    }

    if (!strings.length && note === "") {
      root.appendChild(muted("No plan yet."));
      return;
    }

    if (strings.length) {
      var list = el("ol", "tasks");
      for (i = 0; i < strings.length; i++) {
        var li = document.createElement("li");
        li.textContent = strings[i];
        list.appendChild(li);
      }
      root.appendChild(list);
    }
    if (note !== "") root.appendChild(muted(note, "plan-note"));
  }

  function renderHeatmap(days) {
    var root = mount("heatmap");
    if (!root) return;
    root.appendChild(heading("Practice activity"));
    var heat = el("div", "heat");
    var list = asArray(days);
    var i;
    for (i = 0; i < list.length; i++) {
      var day = list[i] && typeof list[i] === "object" ? list[i] : {};
      var date = typeof day.date === "string" ? day.date : "";
      var minutes = isNum(day.minutes) ? day.minutes : 0;
      var mark = document.createElement("i");
      mark.setAttribute("title", date + " \u00b7 " + minutes + " min");
      if (minutes === 0 || day.future === true) {
        mark.className = "off";
      } else {
        mark.style.opacity = String(Math.max(0.25, Math.min(1, minutes / 45)));
      }
      heat.appendChild(mark);
    }
    root.appendChild(heat);
  }

  function sectionLabel(section) {
    if (typeof section.label === "string" && section.label !== "") return section.label;
    if (typeof section.id === "string" && section.id !== "") return section.id;
    if (isNum(section.id)) return String(section.id);
    return "";
  }

  var DEFAULT_REPO = "Dong-Xuyong/progress-sync";

  function syncConfig() {
    try {
      var raw = localStorage.getItem("dong-gh-sync");
      if (!raw) return null;
      var cfg = JSON.parse(raw);
      if (!cfg || typeof cfg.token !== "string" || !cfg.token) return null;
      var repo = DEFAULT_REPO;
      if (typeof cfg.repo === "string" && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cfg.repo)) {
        repo = cfg.repo;
      }
      return { token: cfg.token, repo: repo };
    } catch (err) {
      return null;
    }
  }

  function githubHeaders(cfg, accept) {
    return {
      Authorization: "Bearer " + cfg.token,
      Accept: accept
    };
  }

  function bufferToBlob(res, mime, emptyMessage) {
    if (res.status === 401) {
      try { localStorage.removeItem("dong-gh-sync"); } catch (err) {}
      throw new Error("GitHub token rejected; you will be asked for a new one");
    }
    if (!res.ok) throw new Error("GitHub error " + res.status);
    return res.arrayBuffer().then(function (buf) {
      if (!buf || !buf.byteLength) throw new Error(emptyMessage);
      return new Blob([buf], { type: mime });
    });
  }

  function bufferToPdf(res) {
    return bufferToBlob(res, "application/pdf", "Sheet music file was empty");
  }

  function fetchScoreViaBlob(cfg, contentsUrl) {
    return fetch(contentsUrl, {
      method: "GET",
      cache: "no-store",
      headers: githubHeaders(cfg, "application/vnd.github+json")
    }).then(function (res) {
      if (res.status === 401) {
        try { localStorage.removeItem("dong-gh-sync"); } catch (err) {}
        throw new Error("GitHub token rejected; you will be asked for a new one");
      }
      if (!res.ok) throw new Error("GitHub error " + res.status);
      return res.json();
    }).then(function (meta) {
      var sha = meta && typeof meta.sha === "string" ? meta.sha : "";
      if (!/^[0-9a-f]{40}$/i.test(sha) && !/^[0-9a-f]{64}$/i.test(sha)) {
        throw new Error("GitHub error 403");
      }
      return fetch("https://api.github.com/repos/" + cfg.repo + "/git/blobs/" + sha, {
        method: "GET",
        cache: "no-store",
        headers: githubHeaders(cfg, "application/vnd.github.raw")
      });
    }).then(bufferToPdf);
  }

  function fetchPrivateBlob(url, mime, emptyMessage) {
    var cfg = syncConfig();
    if (!cfg) return Promise.reject(new Error("Connect GitHub to open sheet music"));
    if (!url) return Promise.reject(new Error("No sheet music for this piece"));
    return fetch(url, {
      method: "GET",
      cache: "no-store",
      headers: githubHeaders(cfg, "application/vnd.github.raw")
    }).then(function (res) {
      if (res.status === 403) {
        return fetchScoreViaBlob(cfg, url).then(function (blob) {
          if (mime === "application/pdf") return blob;
          return new Blob([blob], { type: mime });
        });
      }
      return bufferToBlob(res, mime, emptyMessage);
    }, function () {
      return Promise.reject(new Error("Could not reach GitHub"));
    });
  }

  function fetchScoreBlob(scorePath) {
    var cfg = syncConfig();
    if (!cfg) return Promise.reject(new Error("Connect GitHub to open sheet music"));
    var url;
    try {
      url = PianoCore.scoreContentsUrl(cfg.repo, scorePath);
    } catch (err) {
      return Promise.reject(err);
    }
    return fetchPrivateBlob(url, "application/pdf", "Sheet music file was empty");
  }

  function fetchImageBlob(imagePath) {
    var cfg = syncConfig();
    if (!cfg) return Promise.reject(new Error("Connect GitHub to open sheet music"));
    var url;
    try {
      url = PianoCore.imageContentsUrl(cfg.repo, imagePath);
    } catch (err) {
      return Promise.reject(err);
    }
    return fetchPrivateBlob(url, "image/png", "Line image was empty");
  }

  function openScore(scorePath) {
    if (!hasToken()) {
      setSync("Connect GitHub to open sheet music");
      return;
    }
    var tab = window.open("", "_blank");
    if (!tab) {
      setSync("Allow popups to open sheet music");
      return;
    }
    try {
      tab.document.title = "Sheet music";
      if (tab.document.body) tab.document.body.textContent = "Loading sheet music\u2026";
    } catch (err) {}
    try {
      tab.opener = null;
    } catch (err) {}
    var pending;
    try {
      pending = fetchScoreBlob(scorePath);
    } catch (err) {
      try { tab.close(); } catch (closeErr) {}
      setSync(messageOf(err));
      return;
    }
    pending.then(function (blob) {
      if (!tab || tab.closed) return;
      tab.location.replace(URL.createObjectURL(blob));
    }, function (err) {
      try { if (tab && !tab.closed) tab.close(); } catch (closeErr) {}
      setSync(messageOf(err));
    });
  }

  function sheetMusicButton(piece, compact) {
    var path = piece && typeof piece.scorePath === "string" ? piece.scorePath : "";
    if (!path) return null;
    var button = document.createElement("button");
    button.type = "button";
    button.className = compact ? "ui-btn ui-btn-ghost score-link is-compact" : "ui-btn ui-btn-ghost score-link";
    button.textContent = compact ? "PDF" : "Sheet PDF";
    button.setAttribute("data-score-path", path);
    var title = piece && typeof piece.title === "string" ? piece.title : "";
    button.setAttribute("aria-label", title ? "Sheet music PDF for " + title : "Sheet music PDF");
    button.addEventListener("click", function (ev) {
      ev.stopPropagation();
      openScore(path);
    });
    if (!hasToken()) {
      button.disabled = true;
      button.title = "Connect GitHub to open sheet music";
    }
    return button;
  }

  var STATUS_TEXT = {
    not_started: "Not started",
    in_progress: "In progress",
    done: "Done"
  };

  function pieceIdFromHash() {
    var hash = location.hash || "";
    var prefix = "#/piece/";
    if (hash.indexOf(prefix) !== 0) return "";
    var raw = hash.slice(prefix.length).split("?")[0];
    var id = "";
    try {
      id = decodeURIComponent(raw);
    } catch (err) {
      return "";
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/.test(id)) return "";
    return id;
  }

  function isLogRoute() {
    var hash = location.hash || "";
    return hash === "#/log" || hash.indexOf("#/log?") === 0;
  }

  function isProgressRoute() {
    var hash = location.hash || "";
    return hash === "#/progress" || hash.indexOf("#/progress?") === 0;
  }

  function logPieceQuery() {
    var hash = location.hash || "";
    var q = hash.indexOf("?");
    if (q < 0) return "";
    var params = new URLSearchParams(hash.slice(q + 1));
    return params.get("piece") || "";
  }

  function openPiece(id) {
    state.lineFilter = "all";
    if (!state.pendingLaunch) state.pieceTab = "studio";
    location.hash = "#/piece/" + encodeURIComponent(id);
  }

  function closePiece() {
    location.hash = "#/";
  }

  function findDerivedPiece(pieces, id) {
    var list = asArray(pieces);
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function tempoSentence(view) {
    if (!view) return "";
    if (view.latest !== null && view.target !== null) {
      return view.latest + " \u2192 " + view.target + " BPM (" + view.percent + "%)";
    }
    if (view.target !== null) return "Target " + view.target + " BPM";
    return "";
  }

  function tempoHint(view) {
    if (!view) return "";
    if (view.next !== null && view.latest !== null && view.next !== view.latest) {
      return "Try " + view.next + " BPM";
    }
    if (view.latest !== null && view.target !== null && view.latest >= view.target) return "At target";
    if (view.start !== null) return "Start around " + view.start + " BPM";
    return "";
  }

  function tempoChart(points) {
    var values = [];
    var i;
    for (i = 0; i < points.length; i++) {
      if (points[i] && isNum(points[i].bpm)) values.push(points[i].bpm);
    }
    if (values.length < 2) return null;
    var min = values[0];
    var max = values[0];
    for (i = 1; i < values.length; i++) {
      if (values[i] < min) min = values[i];
      if (values[i] > max) max = values[i];
    }
    return sparkline(values, function (v) {
      return yInRange(v, min, max);
    });
  }

  function lineImage(path, alt) {
    var img = document.createElement("img");
    img.className = "line-image";
    img.alt = alt;
    if (!path) return img;
    if (state.images[path]) {
      img.src = state.images[path];
      if (window.PianoVideoUi && PianoVideoUi.noteImage) PianoVideoUi.noteImage(path, state.images[path]);
      return img;
    }
    if (!hasToken() || typeof PianoCore.imageContentsUrl !== "function") {
      img.alt = alt + ". Connect GitHub to load this line.";
      return img;
    }
    var pending;
    try {
      pending = fetchImageBlob(path);
    } catch (err) {
      img.alt = alt + ". " + messageOf(err);
      return img;
    }
    pending.then(function (blob) {
      var url = URL.createObjectURL(blob);
      state.images[path] = url;
      img.src = url;
      if (window.PianoVideoUi && PianoVideoUi.noteImage) PianoVideoUi.noteImage(path, url);
    }, function (err) {
      img.alt = alt + ". " + messageOf(err);
    });
    return img;
  }

  function bindPiece() {
    var back = document.getElementById("piece-back");
    if (!back || back.getAttribute("data-bound") === "1") return;
    back.setAttribute("data-bound", "1");
    back.addEventListener("click", closePiece);
  }

  function renderPieceSwitcher(pieces, activeId) {
    var root = mount("piece-switcher");
    if (!root) return;
    var list = asArray(pieces);
    if (list.length <= 1) {
      root.hidden = true;
      return;
    }
    root.hidden = false;
    var i;
    for (i = 0; i < list.length; i++) {
      (function (p) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ui-chip switcher-pill" + (p.id === activeId ? " is-active" : "");
        btn.setAttribute("aria-current", p.id === activeId ? "page" : "false");
        btn.setAttribute("data-piece-id", p.id);
        var counts = PianoCore.lineCounts(p.lines);
        var label = p.title || p.id;
        btn.textContent = counts.total ? label + " (" + counts.done + "/" + counts.total + ")" : label;
        btn.addEventListener("click", function () {
          if (p.id !== activeId) openPiece(p.id);
        });
        root.appendChild(btn);
      })(list[i]);
    }
  }

  function renderPieceHero(piece, cues) {
    var card = el("div", "ui-card piece-hero");
    var progress = window.PianoPractice ? PianoPractice.pieceProgress(piece) : { done: 0, inProgress: 0, notStarted: 0, total: 0, percent: 0 };
    var focus = window.PianoPractice ? PianoPractice.nextFocusLine(piece) : { line: null, lineIndex: -1, reason: "" };
    var hasVid = !!(window.PianoVideoUi && PianoVideoUi.hasVideo && PianoVideoUi.hasVideo(piece.id));
    var catalog = window.PianoVideoUi && PianoVideoUi.getCatalog ? PianoVideoUi.getCatalog() : {};
    var videoEntry = catalog && catalog[piece.id];

    if (progress.total) {
      var statsRow = el("div", "piece-hero-stats");
      addText(statsRow, progress.done + " done \u00b7 " + progress.inProgress + " practicing \u00b7 " + progress.notStarted + " left", "muted piece-hero-counts");
      addText(statsRow, progress.percent + "%", "piece-hero-pct");
      card.appendChild(statsRow);
      var inProgPct = Math.round((progress.inProgress / progress.total) * 100);
      card.appendChild(bar(progress.percent, inProgPct));
    }

    if (focus.line) {
      var nextRow = el("div", "piece-next-row");
      var nextInfo = el("div", "piece-next-info");
      addText(nextInfo, focus.reason, "piece-next-eyebrow");
      addText(nextInfo, "Line " + focus.line.n + (focus.line.bars ? " \u00b7 Bars " + focus.line.bars : ""), "piece-next-title");
      nextRow.appendChild(nextInfo);

      var nextActions = el("div", "piece-next-actions");
      var focusCue = cues[focus.lineIndex] || null;
      if (focusCue) {
        var playBtn = document.createElement("button");
        playBtn.type = "button";
        playBtn.className = "ui-btn piece-next-btn";
        playBtn.textContent = "Play";
        playBtn.addEventListener("click", function () {
          if (window.PianoVideoUi) PianoVideoUi.playLine(focusCue.lineIndex);
        });
        nextActions.appendChild(playBtn);

        var loopBtn = document.createElement("button");
        loopBtn.type = "button";
        loopBtn.className = "ui-btn ui-btn-ghost piece-next-btn";
        loopBtn.textContent = "Loop";
        loopBtn.addEventListener("click", function () {
          if (window.PianoVideoUi) PianoVideoUi.playLine(focusCue.lineIndex, { loop: true });
        });
        nextActions.appendChild(loopBtn);
      }
      nextRow.appendChild(nextActions);
      card.appendChild(nextRow);
    }

    var toolRow = el("div", "piece-quick-tools");
    if (hasVid) {
      var fsBtn = document.createElement("button");
      fsBtn.type = "button";
      fsBtn.className = "ui-btn piece-fs-btn";
      fsBtn.textContent = "Full-screen sheet";
      fsBtn.addEventListener("click", function () {
        if (window.PianoVideoUi && PianoVideoUi.openFullScreen) {
          PianoVideoUi.openFullScreen(focus.lineIndex >= 0 ? focus.lineIndex : 0);
        }
      });
      toolRow.appendChild(fsBtn);
    }
    var sheet = sheetMusicButton(piece, false);
    if (sheet) toolRow.appendChild(sheet);

    var quickLog = document.createElement("a");
    quickLog.className = "ui-btn ui-btn-ghost piece-log-btn";
    quickLog.href = "#/log?piece=" + encodeURIComponent(piece.id);
    quickLog.textContent = "+ Log session";
    toolRow.appendChild(quickLog);
    card.appendChild(toolRow);

    if (videoEntry && videoEntry.timingNote) {
      var timing = el("p", "piece-timing-note");
      timing.textContent = videoEntry.timingNote;
      card.appendChild(timing);
    }

    return card;
  }

  function renderPieceModeTabs(piece) {
    var nav = el("div", "piece-mode-tabs");
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-label", "Practice mode");
    var tabs = [
      { id: "studio", label: "3D Studio" },
      { id: "sheet", label: "Sheet + Video" },
      { id: "audio", label: "Audio Take" }
    ];
    var i;
    for (i = 0; i < tabs.length; i++) {
      (function (t) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "piece-mode-tab" + (state.pieceTab === t.id ? " is-active" : "");
        btn.setAttribute("role", "tab");
        btn.setAttribute("data-piece-tab", t.id);
        btn.setAttribute("aria-selected", state.pieceTab === t.id ? "true" : "false");
        btn.textContent = t.label;
        btn.addEventListener("click", function () {
          if (state.pieceTab === t.id) return;
          state.pieceTab = t.id;
          paint();
        });
        nav.appendChild(btn);
      })(tabs[i]);
    }
    return nav;
  }

  function renderPieceStudioSummary(piece) {
    var card = el("div", "ui-card piece-studio-summary");
    var progress = window.PianoPractice ? PianoPractice.pieceProgress(piece) : { done: 0, inProgress: 0, notStarted: 0, total: 0, percent: 0 };
    if (progress.total) {
      var statsRow = el("div", "piece-hero-stats");
      addText(statsRow, progress.done + " done \u00b7 " + progress.inProgress + " practicing \u00b7 " + progress.notStarted + " left", "muted piece-hero-counts");
      addText(statsRow, progress.percent + "%", "piece-hero-pct");
      card.appendChild(statsRow);
      var inProgPct = Math.round((progress.inProgress / progress.total) * 100);
      card.appendChild(bar(progress.percent, inProgPct));
    }
    var actions = el("div", "piece-quick-tools");
    var sheet = sheetMusicButton(piece, false);
    if (sheet) actions.appendChild(sheet);
    var quickLog = document.createElement("a");
    quickLog.className = "ui-btn ui-btn-ghost piece-log-btn";
    quickLog.href = "#/log?piece=" + encodeURIComponent(piece.id);
    quickLog.textContent = "+ Log session";
    actions.appendChild(quickLog);
    card.appendChild(actions);
    return card;
  }

  function renderPiece(pieces) {
    var root = document.getElementById("piece-body");
    var titleEl = document.getElementById("piece-heading");
    var subEl = document.getElementById("piece-sub");
    var countEl = document.getElementById("piece-count");
    if (!root) return;
    while (root.firstChild) root.removeChild(root.firstChild);
    var id = pieceIdFromHash();
    if (!id) {
      if (window.AudioUi && AudioUi.sync) AudioUi.sync(null);
      if (window.PianoVideoUi && PianoVideoUi.sync) PianoVideoUi.sync(null);
      if (titleEl) titleEl.textContent = "Piece";
      if (subEl) subEl.textContent = "";
      if (countEl) countEl.textContent = "";
      renderPieceSwitcher([], "");
      return;
    }
    renderPieceSwitcher(pieces, id);
    var piece = findDerivedPiece(pieces, id);
    if (!piece) {
      if (window.AudioUi && AudioUi.sync) AudioUi.sync(null);
      if (window.PianoVideoUi && PianoVideoUi.sync) PianoVideoUi.sync(null);
      if (titleEl) titleEl.textContent = "Piece";
      if (subEl) subEl.textContent = "";
      if (countEl) countEl.textContent = "";
      root.appendChild(muted("That piece is not in the log."));
      return;
    }

    if (state.pendingLaunch && state.pendingLaunch.pieceId === piece.id) {
      state.pieceTab = "sheet";
    }

    if (window.AudioUi && AudioUi.sync) AudioUi.sync(piece);
    if (titleEl) titleEl.textContent = piece.title || id;
    var tempo = PianoCore.tempoView(piece);
    var subParts = [];
    if (piece.composer) subParts.push(piece.composer);
    var ts = tempoSentence(tempo);
    if (ts) subParts.push(ts);
    if (subEl) subEl.textContent = subParts.join(" \u00b7 ");
    var counts = PianoCore.lineCounts(piece.lines);
    if (countEl) {
      countEl.textContent = counts.total ? counts.done + "/" + counts.total : prettyStatus(piece.status);
      countEl.hidden = !countEl.textContent;
    }

    // Keep single #yt-player synced and mounted; show panel only on Sheet + Video tab
    if (window.PianoVideoUi && PianoVideoUi.sync) PianoVideoUi.sync(piece);
    if (window.PianoVideoUi && PianoVideoUi.setPanelVisible) {
      PianoVideoUi.setPanelVisible(state.pieceTab === "sheet");
    }

    root.appendChild(renderPieceModeTabs(piece));

    if (state.pieceTab === "studio") {
      var slot = el("div", "studio-slot");
      slot.id = "studio-piece-slot";
      root.appendChild(slot);
      root.appendChild(renderPieceStudioSummary(piece));
      if (window.PianoStudioUi && typeof PianoStudioUi.mount === "function") {
        PianoStudioUi.mount(slot, {
          context: "piece",
          piece: piece,
          getLineImageUrl: function (path) { return path && state.images[path] ? state.images[path] : ""; },
          onOpenSheetVideo: function () {
            state.pieceTab = "sheet";
            paint();
          }
        });
      }
      return;
    }

    if (window.PianoStudioUi && typeof PianoStudioUi.unmount === "function") {
      PianoStudioUi.unmount();
    }

    if (state.pieceTab === "audio") {
      if (window.AudioUi && typeof AudioUi.launchCard === "function") {
        root.appendChild(AudioUi.launchCard(piece));
      }
      root.appendChild(renderTempo(piece, true));
      return;
    }

    // Sheet + Video tab (preserves 100% of existing sheet + YouTube sync & line cards)
    var cues = window.PianoVideoUi && PianoVideoUi.cuesFor ? PianoVideoUi.cuesFor(piece) : [];

    root.appendChild(renderPieceHero(piece, cues));

    var lines = asArray(piece.lines);
    var linesSection = el("div", "lines-section");
    if (!lines.length) {
      linesSection.appendChild(muted("No score lines for this piece yet."));
    } else {
      var progress = window.PianoPractice ? PianoPractice.pieceProgress(piece) : { done: 0, inProgress: 0, notStarted: lines.length, total: lines.length };
      var filterRow = el("div", "line-filters");
      filterRow.setAttribute("role", "group");
      filterRow.setAttribute("aria-label", "Filter lines");
      var filters = [
        { key: "all", label: "All (" + progress.total + ")" },
        { key: "todo", label: "To learn (" + (progress.total - progress.done) + ")" },
        { key: "in_progress", label: "Practicing (" + progress.inProgress + ")" },
        { key: "done", label: "Done (" + progress.done + ")" }
      ];
      var f;
      for (f = 0; f < filters.length; f++) {
        (function (item) {
          var chip = document.createElement("button");
          chip.type = "button";
          chip.className = "ui-chip filter-chip";
          chip.textContent = item.label;
          chip.setAttribute("aria-pressed", state.lineFilter === item.key ? "true" : "false");
          chip.addEventListener("click", function () {
            state.lineFilter = item.key;
            paint();
          });
          filterRow.appendChild(chip);
        })(filters[f]);
      }
      linesSection.appendChild(filterRow);

      var filtered = window.PianoPractice
        ? PianoPractice.filterLines(lines, state.lineFilter)
        : lines.map(function (l, idx) { return { line: l, index: idx }; });
      if (!filtered.length) {
        linesSection.appendChild(muted("No lines match this filter."));
      } else {
        var i;
        for (i = 0; i < filtered.length; i++) {
          var item = filtered[i];
          linesSection.appendChild(renderLine(piece, item.line, item.index, cues[item.index] || null));
        }
      }
    }
    root.appendChild(linesSection);

    if (window.PianoVideoUi && PianoVideoUi.applyCardState) PianoVideoUi.applyCardState();

    if (state.pendingLaunch && state.pendingLaunch.pieceId === piece.id) {
      var launch = state.pendingLaunch;
      state.pendingLaunch = null;
      if (window.PianoVideoUi) {
        if (launch.mode === "fullscreen" && PianoVideoUi.openFullScreen) {
          PianoVideoUi.openFullScreen(launch.lineIndex);
        } else if (launch.mode === "play" && launch.lineIndex >= 0 && PianoVideoUi.playLine) {
          PianoVideoUi.playLine(launch.lineIndex);
        }
      }
    }
  }

  function renderTempo(piece, defaultOpen) {
    var view = PianoCore.tempoView(piece);
    var drawer = document.createElement("details");
    drawer.className = "ui-card tempo-drawer";
    if (defaultOpen) drawer.open = true;
    var summary = document.createElement("summary");
    summary.className = "tempo-drawer-summary";
    var sumLeft = el("div", "tempo-sum-left");
    addText(sumLeft, "Tempo & BPM log", "tempo-sum-title");
    var subText = tempoSentence(view) || "No target BPM";
    var hint = tempoHint(view);
    if (hint) subText += " \u00b7 " + hint;
    addText(sumLeft, subText, "muted tempo-sum-sub");
    summary.appendChild(sumLeft);
    addText(summary, "Log BPM", "ui-chip tempo-sum-pill");
    drawer.appendChild(summary);

    var card = el("div", "tempo-box");
    var readout = el("p", "tempo-readout");
    readout.textContent = tempoSentence(view) || "No target BPM";
    card.appendChild(readout);
    if (isNum(piece.scoreBpm)) card.appendChild(muted("Printed mark: " + piece.scoreBpm + " BPM"));
    if (hint) card.appendChild(muted(hint, "tempo-hint"));
    var chart = tempoChart(view.points);
    if (chart) card.appendChild(chart);
    else if (!view.points.length) card.appendChild(muted("No tempos logged yet."));

    var targetRow = el("div", "target-row");
    var targetLabel = document.createElement("label");
    targetLabel.textContent = "Target BPM";
    var targetInput = document.createElement("input");
    targetInput.type = "text";
    targetInput.inputMode = "numeric";
    targetInput.setAttribute("aria-label", "Target BPM");
    targetInput.value = view.target !== null ? String(view.target) : "";
    targetInput.disabled = !!state.readOnly;
    targetLabel.appendChild(targetInput);
    var targetBtn = document.createElement("button");
    targetBtn.type = "button";
    targetBtn.className = "ui-btn";
    targetBtn.textContent = "Set";
    targetBtn.disabled = !!state.readOnly;
    targetBtn.addEventListener("click", function () {
      saveTarget(piece.id, targetInput.value);
    });
    targetRow.appendChild(targetLabel);
    targetRow.appendChild(targetBtn);
    card.appendChild(targetRow);

    var form = el("div", "tempo-form");
    var bpmLabel = document.createElement("label");
    bpmLabel.textContent = "BPM this session";
    var bpmInput = document.createElement("input");
    bpmInput.type = "text";
    bpmInput.inputMode = "numeric";
    bpmInput.setAttribute("aria-label", "BPM this session");
    bpmInput.disabled = !!state.readOnly;
    bpmLabel.appendChild(bpmInput);
    var dateLabel = document.createElement("label");
    dateLabel.textContent = "Date";
    var dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.value = today();
    dateInput.disabled = !!state.readOnly;
    dateLabel.appendChild(dateInput);
    var tagLabel = document.createElement("label");
    tagLabel.textContent = "Tag";
    var tag = document.createElement("select");
    tag.disabled = !!state.readOnly;
    function option(value, text) {
      var node = document.createElement("option");
      node.value = value;
      node.textContent = text;
      tag.appendChild(node);
    }
    option("", "Whole piece");
    var lines = asArray(piece.lines);
    var s;
    for (s = 0; s < lines.length; s++) {
      option("line:" + lines[s].n, "Line " + lines[s].n + " \u00b7 bars " + lines[s].bars);
    }
    var sections = asArray(piece.sections);
    for (s = 0; s < sections.length; s++) {
      var label = sectionLabel(sections[s]);
      option("section:" + sections[s].id, (label || sections[s].id) + (sections[s].bars ? " \u00b7 bars " + sections[s].bars : ""));
    }
    tagLabel.appendChild(tag);
    var actions = el("div", "tempo-actions");
    var save = document.createElement("button");
    save.type = "button";
    save.className = "ui-btn tempo-save";
    save.textContent = "Log BPM";
    save.disabled = !!state.readOnly;
    save.addEventListener("click", function () {
      saveTempo(piece.id, bpmInput.value, dateInput.value, tag.value);
    });
    actions.appendChild(save);
    form.appendChild(bpmLabel);
    form.appendChild(dateLabel);
    form.appendChild(tagLabel);
    form.appendChild(actions);
    card.appendChild(form);

    var logs = view.points.slice().reverse();
    var shown = 0;
    for (s = 0; s < logs.length && shown < 8; s++) {
      shown += 1;
      var row = el("div", "tempo-log");
      addText(row, logs[s].date + " \u00b7 " + logs[s].bpm + " BPM", "tempo-log-text");
      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "ui-btn ui-btn-ghost tempo-delete";
      remove.textContent = "Delete";
      remove.disabled = !!state.readOnly;
      remove.setAttribute("data-tempo-id", logs[s].id);
      remove.addEventListener("click", function (ev) {
        var tempoId = ev.currentTarget.getAttribute("data-tempo-id");
        removeTempo(piece.id, tempoId);
      });
      row.appendChild(remove);
      card.appendChild(row);
    }
    drawer.appendChild(card);
    return drawer;
  }

  function renderLine(piece, line, lineIndex, cue) {
    var status = line.status || "not_started";
    var card = el("div", "ui-card line-card is-status-" + status);
    var label = "Bars " + (line.bars || String(line.n));
    card.setAttribute("data-line-index", String(lineIndex));
    if (cue) {
      card.classList.add("has-cue");
      card.setAttribute("data-cue-index", String(cue.playIndex));
      card.setAttribute("data-start", String(cue.start));
    }
    var head = el("div", "line-head");
    if (cue) {
      var play = document.createElement("button");
      play.type = "button";
      play.className = "line-play";
      play.setAttribute("aria-label", "Play " + label);
      play.appendChild(window.PianoVideoUi && PianoVideoUi.icon ? PianoVideoUi.icon("play") : document.createTextNode("\u25B6"));
      play.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (window.PianoVideoUi) PianoVideoUi.playLine(cue.lineIndex);
      });
      head.appendChild(play);
    }
    var info = el("div", "line-info");
    var titleRow = el("div", "line-title-row");
    var bars = el("p", "line-bars");
    bars.textContent = "Line " + line.n + " \u00b7 " + label;
    titleRow.appendChild(bars);
    if (cue && window.PianoVideo && PianoVideo.formatClock) {
      var stamp = el("span", "line-time");
      stamp.textContent = PianoVideo.formatClock(cue.start);
      titleRow.appendChild(stamp);
    }
    info.appendChild(titleRow);
    if (window.AudioUi && typeof AudioUi.markForLine === "function") {
      var mark = AudioUi.markForLine(piece, line);
      if (mark) info.appendChild(mark);
    }
    head.appendChild(info);

    var controls = el("div", "line-right-actions");
    if (cue) {
      var loop = document.createElement("button");
      loop.type = "button";
      loop.className = "line-loop";
      loop.appendChild(window.PianoVideoUi && PianoVideoUi.icon ? PianoVideoUi.icon("loop") : document.createTextNode("\u21bb"));
      loop.setAttribute("aria-label", "Loop " + label);
      loop.setAttribute("aria-pressed", "false");
      loop.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (window.PianoVideoUi) PianoVideoUi.toggleLoop(cue.lineIndex);
      });
      controls.appendChild(loop);
    }

    var button = document.createElement("button");
    button.type = "button";
    button.className = "ui-chip line-status is-" + status;
    button.setAttribute("aria-label", label + " status: " + (STATUS_TEXT[status] || STATUS_TEXT.not_started) + ". Tap to change.");
    var dot = el("span", "status-dot");
    dot.setAttribute("aria-hidden", "true");
    button.appendChild(dot);
    addText(button, STATUS_TEXT[status] || STATUS_TEXT.not_started);
    button.disabled = !!state.readOnly;
    button.addEventListener("click", function (ev) {
      ev.stopPropagation();
      cycleLine(piece.id, line.n, line.status);
    });
    controls.appendChild(button);
    head.appendChild(controls);
    card.appendChild(head);

    var image = lineImage(line.image, label);
    if (cue) {
      var sheet = document.createElement("details");
      sheet.className = "line-sheet";
      var summary = document.createElement("summary");
      summary.textContent = "Preview sheet";
      sheet.appendChild(summary);
      sheet.appendChild(image);
      card.appendChild(sheet);
    } else {
      card.appendChild(image);
    }

    if (cue) {
      card.addEventListener("click", function (ev) {
        var target = ev.target;
        if (target && target.closest && target.closest(".line-status, .line-sheet, .line-loop, .line-play")) return;
        if (window.PianoVideoUi) PianoVideoUi.playLine(cue.lineIndex);
      });
    }
    return card;
  }

  function cycleLine(pieceId, n, status) {
    if (state.readOnly || !state.doc) return;
    state.doc = PianoCore.setLineStatus(state.doc, pieceId, n, PianoCore.nextLineStatus(status), new Date().toISOString());
    markDirty();
    paint();
    if (state.demo) setSync("Demo");
  }

  function saveTarget(pieceId, raw) {
    if (state.readOnly || !state.doc) return;
    var bpm = Number(String(raw).replace(/^\s+|\s+$/g, ""));
    try {
      state.doc = PianoCore.setTargetBpm(state.doc, pieceId, bpm, new Date().toISOString());
    } catch (err) {
      setSync(messageOf(err));
      return;
    }
    markDirty();
    paint();
    if (state.demo) setSync("Demo");
  }

  function saveTempo(pieceId, rawBpm, date, tag) {
    if (state.readOnly || !state.doc) return;
    var bpm = Number(String(rawBpm).replace(/^\s+|\s+$/g, ""));
    var entry = { date: date, bpm: bpm };
    if (tag && tag.indexOf("line:") === 0) entry.line = Number(tag.slice(5));
    else if (tag && tag.indexOf("section:") === 0) entry.sectionId = tag.slice(8);
    try {
      state.doc = PianoCore.addTempoLog(state.doc, pieceId, entry, new Date().toISOString());
    } catch (err) {
      setSync(messageOf(err));
      return;
    }
    markDirty();
    paint();
    if (state.demo) setSync("Demo");
  }

  function removeTempo(pieceId, id) {
    if (state.readOnly || !state.doc) return;
    if (!window.confirm("Delete this BPM log?")) return;
    state.doc = PianoCore.deleteTempoLog(state.doc, pieceId, id, new Date().toISOString());
    markDirty();
    paint();
    if (state.demo) setSync("Demo");
  }

  function renderPieces(pieces) {
    var root = mount("pieces");
    if (!root) return;
    var header = el("div", "section-head");
    header.appendChild(heading("Pieces"));
    var list = asArray(pieces);
    if (list.length) {
      addText(header, String(list.length), "ui-chip count-pill");
    }
    root.appendChild(header);
    if (!list.length) {
      var empty = el("div", "ui-card");
      empty.appendChild(muted("No pieces yet."));
      root.appendChild(empty);
      return;
    }

    var grid = el("div", "pieces-grid");
    var i;
    for (i = 0; i < list.length; i++) {
      (function (piece) {
        if (!piece || typeof piece !== "object") return;
        var card = el("article", "ui-card piece-card");
        var progress = window.PianoPractice ? PianoPractice.pieceProgress(piece) : { done: 0, inProgress: 0, notStarted: 0, total: 0, percent: 0 };
        var focus = window.PianoPractice ? PianoPractice.nextFocusLine(piece) : { line: null, lineIndex: -1 };
        var tempo = typeof PianoCore.tempoView === "function" ? PianoCore.tempoView(piece) : null;
        var hasVid = !!(window.PianoVideoUi && PianoVideoUi.hasVideo && PianoVideoUi.hasVideo(piece.id));

        var top = el("div", "piece-card-top");
        var open = document.createElement("button");
        open.type = "button";
        open.className = "piece-open";
        open.textContent = typeof piece.title === "string" && piece.title ? piece.title : piece.id;
        open.setAttribute("data-piece-id", piece.id);
        open.addEventListener("click", function () {
          openPiece(piece.id);
        });
        top.appendChild(open);

        if (typeof piece.status === "string" && piece.status) {
          var badge = el("span", "ui-chip piece-status-badge is-" + piece.status);
          badge.textContent = prettyStatus(piece.status);
          top.appendChild(badge);
        }
        card.appendChild(top);

        var metaParts = [];
        if (typeof piece.composer === "string" && piece.composer) metaParts.push(piece.composer);
        if (progress.total) metaParts.push(progress.done + "/" + progress.total + " lines");
        var sentence = tempoSentence(tempo);
        if (sentence) metaParts.push(sentence);
        if (metaParts.length) {
          card.appendChild(muted(metaParts.join(" \u00b7 "), "piece-meta"));
        }

        if (progress.total) {
          var inProgPct = Math.round((progress.inProgress / progress.total) * 100);
          card.appendChild(bar(progress.percent, inProgPct));
        }

        var foot = el("div", "piece-card-foot");
        var nextHint = el("span", "muted piece-next-hint");
        if (focus.line) {
          nextHint.textContent = "Next: Line " + focus.line.n + (focus.line.bars ? " (Bars " + focus.line.bars + ")" : "");
        } else if (hasVid) {
          nextHint.textContent = "Tutorial ready";
        }
        foot.appendChild(nextHint);

        var actions = el("div", "piece-card-actions");
        var sheet = sheetMusicButton(piece, true);
        if (sheet) actions.appendChild(sheet);

        var goBtn = document.createElement("button");
        goBtn.type = "button";
        goBtn.className = "ui-btn piece-go-btn";
        goBtn.textContent = "Practice";
        goBtn.setAttribute("aria-label", "Practice " + (piece.title || piece.id));
        goBtn.addEventListener("click", function (ev) {
          ev.stopPropagation();
          openPiece(piece.id);
        });
        actions.appendChild(goBtn);
        foot.appendChild(actions);
        card.appendChild(foot);

        card.addEventListener("click", function (ev) {
          if (ev.target && ev.target.closest && ev.target.closest("button, a")) return;
          openPiece(piece.id);
        });

        grid.appendChild(card);
      })(list[i]);
    }
    root.appendChild(grid);
  }

  function renderEar(drills) {
    var root = mount("ear");
    if (!root) return;
    root.appendChild(heading("Ear training"));
    var list = asArray(drills);
    if (!list.length) {
      root.appendChild(muted("No ear scores yet."));
      return;
    }

    var i;
    for (i = 0; i < list.length; i++) {
      var drill = list[i];
      if (!drill || typeof drill !== "object") continue;
      var block = el("div", "sub-block");
      var row = el("div", "row");
      addText(row, typeof drill.drill === "string" ? drill.drill : "", "sub-title");
      var points = asArray(drill.points);
      var last = points.length ? points[points.length - 1] : null;
      if (last && typeof last === "object" && isNum(last.accuracy)) {
        addText(row, Math.round(last.accuracy * 100) + "% last", "muted tabular");
      }
      block.appendChild(row);
      var chart = accuracyChart(points);
      if (chart) block.appendChild(chart);
      root.appendChild(block);
    }
  }

  function renderSight(scores) {
    var root = mount("sight");
    if (!root) return;
    root.appendChild(heading("Sight reading"));
    var list = asArray(scores);
    if (!list.length) {
      root.appendChild(muted("No sight-reading scores yet."));
      return;
    }

    var chart = accuracyChart(list);
    if (chart) root.appendChild(chart);

    var last = list[list.length - 1];
    if (last && typeof last === "object" && isNum(last.accuracy)) {
      var level = last.level;
      var levelText = level === undefined || level === null ? "" : String(level);
      root.appendChild(muted("Level " + levelText + " \u00b7 " + Math.round(last.accuracy * 100) + "%", "tabular"));
    }
  }

  function renderRecordings(items) {
    var root = mount("recordings");
    if (!root) return;
    root.appendChild(heading("Recordings"));
    var list = asArray(items);
    if (!list.length) {
      root.appendChild(muted("No recordings yet."));
      return;
    }

    var i;
    for (i = 0; i < list.length; i++) {
      var item = list[i] && typeof list[i] === "object" ? list[i] : {};
      var row = el("div", "row rec-row");
      var left = el("div", "rec-meta");
      addText(left, typeof item.pieceTitle === "string" ? item.pieceTitle : "", "sub-title");
      var bits = [];
      if (typeof item.date === "string" && item.date) bits.push(item.date);
      if (typeof item.sectionLabel === "string" && item.sectionLabel) bits.push(item.sectionLabel);
      if (isNum(item.bpm)) bits.push(item.bpm + " BPM");
      if (typeof item.note === "string" && item.note) bits.push(item.note);
      if (bits.length) left.appendChild(muted(bits.join(" \u00b7 ")));
      row.appendChild(left);
      if (isHttpUrl(item.url)) {
        var link = document.createElement("a");
        link.className = "ui-chip";
        link.setAttribute("href", item.url);
        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener noreferrer");
        link.textContent = "Listen";
        row.appendChild(link);
      }
      root.appendChild(row);
    }
  }

  function renderInsights(items) {
    var root = mount("insights");
    if (!root) return;
    root.appendChild(heading("Insights"));
    var list = asArray(items);
    var texts = [];
    var i;
    for (i = 0; i < list.length; i++) {
      var item = list[i];
      if (item && typeof item === "object" && typeof item.text === "string") {
        texts.push(item.text);
      }
    }
    if (!texts.length) {
      root.appendChild(muted("No insights yet."));
      return;
    }
    for (i = 0; i < texts.length; i++) {
      var p = el("p", "insight");
      p.textContent = texts[i];
      root.appendChild(p);
    }
  }

  function render(view) {
    var data = view && typeof view === "object" ? view : {};
    renderPracticePulse(data.consistency);
    renderFocus(data.pieces, data.plan);
    renderPieces(data.pieces);
    renderConsistency(data.consistency);
    renderPlan(data.plan);
    renderHeatmap(data.heatmap);
    renderPiece(data.pieces);
    renderEar(data.ear);
    renderSight(data.sight);
    renderRecordings(data.recordings);
    renderInsights(data.insights);
    renderLog();
  }

  function coreReady() {
    return (
      typeof GhSync !== "undefined" &&
      GhSync &&
      typeof GhSync.load === "function" &&
      typeof GhSync.save === "function" &&
      typeof PianoCore !== "undefined" &&
      PianoCore &&
      typeof PianoCore.blankStore === "function" &&
      typeof PianoCore.dayKey === "function" &&
      typeof PianoCore.derive === "function" &&
      typeof PianoCore.addEntry === "function" &&
      typeof PianoCore.mergeEntries === "function" &&
      typeof PianoCore.todayKey === "function"
    );
  }

  function today() {
    return PianoCore.todayKey(new Date());
  }

  function hasToken() {
    try {
      var raw = localStorage.getItem("dong-gh-sync");
      if (!raw) return false;
      var cfg = JSON.parse(raw);
      return !!(cfg && typeof cfg.token === "string" && cfg.token);
    } catch (err) {
      return false;
    }
  }

  function fieldFocused() {
    var elNode = document.activeElement;
    if (!elNode || !elNode.tagName) return false;
    var tag = elNode.tagName;
    if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") return false;
    var log = document.getElementById("log");
    var piece = document.getElementById("piece");
    if (log && log.contains && log.contains(elNode)) return true;
    return !!(piece && piece.contains && piece.contains(elNode));
  }

  function showError(text) {
    var node = document.getElementById("log-error");
    if (!node) return;
    if (text) {
      node.hidden = false;
      node.textContent = text;
    } else {
      node.hidden = true;
      node.textContent = "";
    }
  }

  function renderBanners() {
    var demo = document.getElementById("demo-banner");
    var format = document.getElementById("format-banner");
    if (demo) demo.hidden = !state.demo;
    if (format) format.hidden = !state.readOnly;
  }

  function route() {
    var log = isLogRoute();
    var progress = isProgressRoute();
    var piece = !!pieceIdFromHash();
    var practice = !log && !progress && !piece;

    var viewPractice = document.getElementById("view-practice");
    var viewProgress = document.getElementById("view-progress");
    var pieceSection = document.getElementById("piece");
    var logSection = document.getElementById("log");
    var nav = document.getElementById("app-nav");

    if (viewPractice) viewPractice.hidden = !practice;
    if (viewProgress) viewProgress.hidden = !progress;
    if (pieceSection) pieceSection.hidden = !piece;
    if (logSection) logSection.hidden = !log;
    if (nav) nav.hidden = piece;

    var tabs = document.querySelectorAll("#app-nav .nav-tab");
    var activeTab = log ? "log" : (progress ? "progress" : "practice");
    var i;
    for (i = 0; i < tabs.length; i++) {
      var key = tabs[i].getAttribute("data-nav");
      tabs[i].setAttribute("aria-current", key === activeTab ? "page" : "false");
    }

    if (piece) {
      window.scrollTo(0, 0);
      if (window.PianoStudioUi && typeof PianoStudioUi.resize === "function") {
        PianoStudioUi.resize();
      }
    } else if (practice) {
      var homeSlot = document.getElementById("studio-home-slot");
      if (homeSlot && window.PianoStudioUi && typeof PianoStudioUi.mount === "function") {
        PianoStudioUi.mount(homeSlot, {
          context: "home",
          hasPiece: function (id) {
            return !!(state.doc && state.doc.pieces && state.doc.pieces[id]);
          },
          onOpenPieceTab: function (pieceId, tab) {
            state.lineFilter = "all";
            state.pieceTab = tab === "audio" ? "audio" : "sheet";
            location.hash = "#/piece/" + encodeURIComponent(pieceId);
          }
        });
      }
    } else {
      if (window.PianoStudioUi && typeof PianoStudioUi.unmount === "function") {
        PianoStudioUi.unmount();
      }
    }
  }

  function toggleOther() {
    var select = document.getElementById("log-piece");
    var label = document.getElementById("log-piece-title-label");
    if (!select || !label) return;
    label.hidden = select.value !== "other";
  }

  function syncChips() {
    var input = document.getElementById("log-minutes");
    var value = input ? String(input.value) : "";
    var chips = document.querySelectorAll("#log-form [data-minutes]");
    var i;
    for (i = 0; i < chips.length; i++) {
      chips[i].setAttribute("aria-pressed", chips[i].getAttribute("data-minutes") === value ? "true" : "false");
    }
  }

  function syncFormMode() {
    var legacy = !!(state.editing && state.editing.legacy);
    var editing = !!state.editing;
    var lock = !!state.readOnly;
    var dateEl = document.getElementById("log-date");
    var minutesEl = document.getElementById("log-minutes");
    var noteEl = document.getElementById("log-note");
    var pieceEl = document.getElementById("log-piece");
    var titleEl = document.getElementById("log-piece-title");
    var saveEl = document.getElementById("log-save");
    var cancelEl = document.getElementById("log-cancel");
    if (dateEl) dateEl.disabled = lock || editing;
    if (minutesEl) minutesEl.disabled = lock || legacy;
    if (noteEl) noteEl.disabled = lock || legacy;
    if (pieceEl) pieceEl.disabled = lock;
    if (titleEl) titleEl.disabled = lock;
    if (saveEl) {
      saveEl.disabled = lock;
      saveEl.textContent = editing ? "Update entry" : "Save practice";
    }
    if (cancelEl) cancelEl.hidden = !editing;
    var chips = document.querySelectorAll("#log-form [data-minutes]");
    var i;
    for (i = 0; i < chips.length; i++) chips[i].disabled = lock || legacy;
    syncChips();
  }

  function fillPieces(selectedId) {
    var select = document.getElementById("log-piece");
    if (!select) return;
    var current = selectedId !== undefined ? selectedId : select.value;
    while (select.firstChild) select.removeChild(select.firstChild);
    function option(value, text) {
      var node = document.createElement("option");
      node.value = value;
      node.textContent = text;
      select.appendChild(node);
    }
    option("", "Unspecified");
    var choices = PianoCore.pieceChoices(state.doc || {}, current === "other" ? "" : current);
    var i;
    for (i = 0; i < choices.length; i++) option(choices[i].id, choices[i].title);
    option("other", "Other\u2026");
    var found = false;
    for (i = 0; i < select.options.length; i++) {
      if (select.options[i].value === current) found = true;
    }
    select.value = found ? current : "";
    toggleOther();
  }

  function ensureDate() {
    var input = document.getElementById("log-date");
    if (input && !input.value) input.value = today();
  }

  function clearForm() {
    var dateEl = document.getElementById("log-date");
    var minutesEl = document.getElementById("log-minutes");
    var noteEl = document.getElementById("log-note");
    var titleEl = document.getElementById("log-piece-title");
    if (dateEl) dateEl.value = today();
    if (minutesEl) minutesEl.value = "";
    if (noteEl) noteEl.value = "";
    if (titleEl) titleEl.value = "";
    fillPieces(logPieceQuery());
    showError("");
    syncFormMode();
  }

  function renderSummary(doc, day) {
    var root = document.getElementById("log-summary");
    if (!root) return;
    while (root.firstChild) root.removeChild(root.firstChild);
    root.appendChild(heading("This week"));
    var view = PianoCore.derive(doc, day);
    var total = view.consistency && isNum(view.consistency.weekMinutes) ? view.consistency.weekMinutes : 0;
    var goal = doc && doc.profile && typeof doc.profile.weeklyMinutesGoal === "number"
      ? doc.profile.weeklyMinutesGoal
      : null;
    if (goal !== null) {
      var line = el("p", "log-total");
      line.textContent = total + " of " + goal + " min";
      root.appendChild(line);
      if (goal > 0) root.appendChild(bar((total / goal) * 100));
    } else if (total > 0) {
      var plain = el("p", "log-total");
      plain.textContent = total + " min";
      root.appendChild(plain);
    }
    var pieces = PianoCore.minutesByPiece(doc, PianoCore.weekDates(day));
    if (!pieces.length) {
      root.appendChild(muted(total > 0 ? "No minutes by piece yet." : "No practice logged this week."));
    } else {
      for (var i = 0; i < pieces.length; i++) {
        var row = el("div", "row");
        addText(row, pieces[i].pieceTitle);
        addText(row, pieces[i].minutes + " min", "tabular");
        root.appendChild(row);
      }
    }
  }

  function findEntry(doc, date, id) {
    var sessions = doc && doc.sessions;
    var day = sessions && sessions[date];
    var entries = day && day.entries;
    if (!Array.isArray(entries)) return null;
    for (var i = 0; i < entries.length; i++) {
      if (entries[i] && entries[i].id === id) return entries[i];
    }
    return null;
  }

  function appendEntryRows(container, rows) {
    var i;
    for (i = 0; i < rows.length; i++) {
      var item = rows[i];
      var entry = item.entry || {};
      var row = el("div", "log-row");
      var text = el("div", "log-row-text");
      var label = PianoCore.entryLabel(state.doc, entry);
      var bits = [];
      bits.push((isNum(entry.minutes) ? entry.minutes : 0) + " min");
      bits.push(label);
      if (typeof entry.note === "string" && entry.note !== "") bits.push(entry.note);
      text.textContent = bits.join(" \u00b7 ");
      if (entry.id === "ps_legacy" || entry.source === "legacy") {
        var tag = el("span", "ui-chip legacy-tag");
        tag.textContent = "Legacy";
        text.appendChild(document.createTextNode(" "));
        text.appendChild(tag);
      }
      row.appendChild(text);
      if (!state.readOnly) {
        var actions = el("div", "log-row-actions");
        var edit = document.createElement("button");
        edit.type = "button";
        edit.className = "ui-btn ui-btn-ghost";
        edit.textContent = "Edit";
        edit.setAttribute("data-edit-date", item.date);
        edit.setAttribute("data-edit-id", entry.id || "");
        var remove = document.createElement("button");
        remove.type = "button";
        remove.className = "ui-btn ui-btn-ghost";
        remove.textContent = "Delete";
        remove.setAttribute("data-delete-date", item.date);
        remove.setAttribute("data-delete-id", entry.id || "");
        actions.appendChild(edit);
        actions.appendChild(remove);
        row.appendChild(actions);
      }
      container.appendChild(row);
    }
  }

  function renderGroup(root, title, rows, emptyText) {
    var group = el("div", "log-group");
    group.appendChild(heading(title));
    if (!rows.length) group.appendChild(muted(emptyText));
    else appendEntryRows(group, rows);
    root.appendChild(group);
  }

  function renderList(doc, day) {
    var root = document.getElementById("log-list");
    if (!root) return;
    while (root.firstChild) root.removeChild(root.firstChild);
    var rows = PianoCore.entriesForWeek(doc, day);
    var todayRows = [];
    var earlier = [];
    var i;
    for (i = 0; i < rows.length; i++) {
      if (rows[i].date === day) todayRows.push(rows[i]);
      else earlier.push(rows[i]);
    }
    renderGroup(root, "Today", todayRows, "No entries today.");
    renderGroup(root, "Earlier this week", earlier, "No other entries this week.");
  }

  function renderLog() {
    if (typeof PianoCore === "undefined" || !PianoCore || typeof PianoCore.derive !== "function") return;
    var day = today();
    var doc = state.doc || PianoCore.blankStore();
    renderSummary(doc, day);
    renderList(doc, day);
    if (!fieldFocused()) {
      ensureDate();
      if (!state.editing) {
        var preselect = logPieceQuery();
        fillPieces(preselect || undefined);
      }
    }
    syncFormMode();
    renderBanners();
    route();
  }

  function markDirty() {
    if (state.demo || state.readOnly || state.stopped) return;
    state.dirty = true;
    state.generation += 1;
    scheduleSave();
  }

  function scheduleSave() {
    if (state.demo || state.readOnly || state.stopped || !state.dirty) return;
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () {
      state.saveTimer = null;
      flushSave();
    }, SAVE_DELAY);
  }

  function flushSave() {
    if (state.saveTimer) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    if (state.demo || state.readOnly || state.stopped) return;
    if (!state.dirty || state.savePending) return;
    if (!hasToken() || typeof GhSync === "undefined" || !GhSync || typeof GhSync.save !== "function") return;
    var gen = state.generation;
    state.savePending = true;
    setSync("Saving\u2026");
    PianoCore.saveWithRetry(function () {
      return GhSync.save(APP_ID, function () {
        return state.doc;
      }, function (remote) {
        if (PianoCore.schemaVersionOf(remote) > PianoCore.SCHEMA_VERSION) {
          state.doc = remote;
          state.readOnly = true;
          state.dirty = false;
          throw new Error("Newer data format, update the app");
        }
        state.doc = PianoCore.mergeEntries(state.doc, remote);
      }, { quiet: true });
    }).then(function () {
      state.savePending = false;
      if (state.readOnly) {
        setSync("Newer data format, update the app");
        render(PianoCore.derive(state.doc, today()));
        return;
      }
      if (state.generation === gen) state.dirty = false;
      else scheduleSave();
      setSync("Synced " + formatTime(new Date()));
      render(PianoCore.derive(state.doc, today()));
    }, function (err) {
      state.savePending = false;
      if (PianoCore.isConflict(err)) {
        state.stopped = true;
        setSync("Not saved, reload");
        return;
      }
      setSync(messageOf(err));
    });
  }

  function paint() {
    render(PianoCore.derive(state.doc || PianoCore.blankStore(), today()));
  }

  function enterDemo() {
    state.demo = true;
    state.readOnly = false;
    state.dirty = false;
    state.doc = PianoCore.demoDoc();
    setSync("Demo");
    paint();
  }

  function startEdit(date, id) {
    var entry = findEntry(state.doc, date, id);
    if (!entry || state.readOnly) return;
    var legacy = entry.id === "ps_legacy" || entry.source === "legacy";
    state.editing = { date: date, id: id, legacy: legacy };
    var dateEl = document.getElementById("log-date");
    var minutesEl = document.getElementById("log-minutes");
    var noteEl = document.getElementById("log-note");
    var titleEl = document.getElementById("log-piece-title");
    if (dateEl) dateEl.value = date;
    if (minutesEl) minutesEl.value = isNum(entry.minutes) ? String(entry.minutes) : "";
    if (noteEl) noteEl.value = typeof entry.note === "string" ? entry.note : "";
    var pieceVal = "";
    if (typeof entry.pieceId === "string" && entry.pieceId) pieceVal = entry.pieceId;
    else if (typeof entry.pieceTitle === "string" && entry.pieceTitle) pieceVal = "other";
    fillPieces(pieceVal);
    if (titleEl) titleEl.value = pieceVal === "other" ? entry.pieceTitle : "";
    showError("");
    syncFormMode();
    var form = document.getElementById("log-form");
    if (form && form.scrollIntoView) form.scrollIntoView({ block: "nearest" });
  }

  function cancelEdit() {
    state.editing = null;
    clearForm();
  }

  function onSubmit(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    if (state.readOnly || !state.doc) return;
    var minutes = Number(document.getElementById("log-minutes").value);
    if (!isFinite(minutes) || minutes <= 0) {
      showError("Enter minutes greater than 0.");
      return;
    }
    var pieceVal = document.getElementById("log-piece").value;
    var pieceId = null;
    var pieceTitle = "";
    if (pieceVal === "other") {
      pieceTitle = document.getElementById("log-piece-title").value.replace(/^\s+|\s+$/g, "");
      if (!pieceTitle) {
        showError("Name the piece.");
        return;
      }
    } else if (pieceVal) {
      pieceId = pieceVal;
    }
    var note = document.getElementById("log-note").value;
    var now = new Date().toISOString();
    showError("");
    try {
      if (state.editing && state.editing.legacy) {
        state.doc = PianoCore.editEntry(state.doc, state.editing.date, state.editing.id, {
          pieceId: pieceId,
          pieceTitle: pieceTitle
        }, now);
      } else if (state.editing) {
        state.doc = PianoCore.editEntry(state.doc, state.editing.date, state.editing.id, {
          minutes: minutes,
          note: note,
          pieceId: pieceId,
          pieceTitle: pieceTitle
        }, now);
      } else {
        var date = document.getElementById("log-date").value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          showError("Enter a date.");
          return;
        }
        state.doc = PianoCore.addEntry(state.doc, date, {
          minutes: minutes,
          note: note,
          pieceId: pieceId,
          pieceTitle: pieceTitle,
          at: now
        }, now);
      }
    } catch (err) {
      showError(messageOf(err));
      return;
    }
    state.editing = null;
    clearForm();
    markDirty();
    paint();
    if (state.demo) setSync("Demo");
  }

  function onDelete(date, id) {
    if (state.readOnly || !state.doc) return;
    if (!window.confirm("Delete this practice block?")) return;
    state.doc = PianoCore.deleteEntry(state.doc, date, id, new Date().toISOString());
    if (state.editing && state.editing.date === date && state.editing.id === id) {
      state.editing = null;
      clearForm();
    }
    markDirty();
    paint();
    if (state.demo) setSync("Demo");
  }

  function bindLog() {
    var form = document.getElementById("log-form");
    if (!form || form.getAttribute("data-bound") === "1") return;
    form.setAttribute("data-bound", "1");
    form.addEventListener("submit", onSubmit);
    form.addEventListener("click", function (ev) {
      var target = ev.target;
      if (!target || !target.getAttribute) return;
      var minutes = target.getAttribute("data-minutes");
      if (!minutes) return;
      var input = document.getElementById("log-minutes");
      if (!input || input.disabled) return;
      input.value = minutes;
      syncChips();
    });
    form.addEventListener("input", function (ev) {
      var target = ev.target;
      if (target && target.id === "log-minutes") syncChips();
    });
    var select = document.getElementById("log-piece");
    if (select) select.addEventListener("change", toggleOther);
    var cancel = document.getElementById("log-cancel");
    if (cancel) cancel.addEventListener("click", cancelEdit);
    var list = document.getElementById("log-list");
    if (list) {
      list.addEventListener("click", function (ev) {
        var target = ev.target;
        if (!target || !target.getAttribute) return;
        var editDate = target.getAttribute("data-edit-date");
        var editId = target.getAttribute("data-edit-id");
        if (editDate && editId) {
          startEdit(editDate, editId);
          return;
        }
        var deleteDate = target.getAttribute("data-delete-date");
        var deleteId = target.getAttribute("data-delete-id");
        if (deleteDate && deleteId) onDelete(deleteDate, deleteId);
      });
    }
  }

  function applyRemote(remoteJson) {
    if (state.dirty || state.savePending) return;
    try {
      state.doc = remoteJson;
      state.demo = false;
      state.readOnly = PianoCore.schemaVersionOf(remoteJson) > PianoCore.SCHEMA_VERSION;
      render(PianoCore.derive(state.doc, today()));
    } catch (err) {
      setSync(messageOf(err));
      throw err;
    }
  }

  function shouldMarkSyncing(text) {
    if (text == null) return true;
    if (text === "Not synced" || text === "Syncing\u2026") return true;
    return String(text).replace(/^\s+|\s+$/g, "") === "";
  }

  function pull() {
    if (state.demo) return;
    if (!hasToken()) {
      enterDemo();
      return;
    }
    if (pulling || state.savePending || state.dirty || fieldFocused()) return;
    if (typeof GhSync === "undefined" || !GhSync || typeof GhSync.load !== "function") {
      setSync("Not synced");
      return;
    }
    pulling = true;
    var node = document.getElementById("sync");
    if (shouldMarkSyncing(node ? node.textContent : "")) setSync("Syncing\u2026");

    var pending;
    try {
      pending = GhSync.load(APP_ID, applyRemote);
    } catch (err) {
      setSync(messageOf(err));
      pulling = false;
      return;
    }
    if (!pending || typeof pending.then !== "function") {
      setSync("Sync failed");
      pulling = false;
      return;
    }

    pending.then(
      function (message) {
        pulling = false;
        if (state.readOnly) {
          setSync("Newer data format, update the app");
          return;
        }
        if (!state.dirty && !state.savePending && message === "Nothing saved on GitHub yet") {
          state.doc = PianoCore.seedDoc();
          state.demo = false;
          paint();
        }
        if (!state.savePending) setSync("Synced " + formatTime(new Date()));
      },
      function (err) {
        setSync(messageOf(err));
        pulling = false;
      }
    );
  }

  function boot() {
    bindLog();
    bindPiece();
    if (window.PianoVideoUi && typeof PianoVideoUi.install === "function") {
      PianoVideoUi.install({
        onCatalog: function () {
          if (state.doc) paint();
        }
      });
    }
    if (window.AudioUi && typeof AudioUi.install === "function") {
      AudioUi.install({
        getDoc: function () { return state.doc; },
        setDoc: function (doc) { state.doc = doc; },
        canSave: function () { return !state.demo && !state.readOnly && !!state.doc && hasToken(); },
        isDemo: function () { return !!state.demo; },
        markDirty: markDirty,
        paint: paint,
        today: today
      });
    }
    window.addEventListener("hashchange", function () {
      if (state.doc && typeof PianoCore !== "undefined" && PianoCore.derive) paint();
      else route();
    });
    if (window.__PIANO_PREVIEW_DOC && typeof window.__PIANO_PREVIEW_DOC === "object") {
      state.doc = window.__PIANO_PREVIEW_DOC;
      state.demo = true;
      state.readOnly = false;
      state.dirty = false;
      setSync("Demo");
      paint();
      return;
    }
    if (!coreReady()) {
      setSync("Not synced");
      route();
      return;
    }
    if (!hasToken()) {
      enterDemo();
    } else {
      try {
        state.doc = PianoCore.blankStore();
        paint();
      } catch (err) {
        setSync(messageOf(err));
      }
      pull();
    }
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") flushSave();
      else if (document.visibilityState === "visible") pull();
    });
    setInterval(pull, 60000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
