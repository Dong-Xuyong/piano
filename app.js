/**
 * Piano dashboard plus a practice log.
 * The dashboard renders PianoCore.derive(). #/log writes practice entries
 * through GhSync (piano.json): sessions[date].entries, that day's minutes
 * and updatedAt, and the top-level updatedAt, schemaVersion, and owner.
 * Minutes stay the sum of the live entries. The piece screen also writes
 * line status, tempo logs, an edited target, and audio-take summaries.
 * Every other field is merged from the remote file.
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
    images: {}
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

  function addText(parent, text) {
    var span = document.createElement("span");
    span.textContent = text;
    parent.appendChild(span);
    return span;
  }

  function bar(percent) {
    var wrap = el("div", "bar");
    var span = document.createElement("span");
    var width = percent;
    if (width < 0) width = 0;
    if (width > 100) width = 100;
    span.style.width = width + "%";
    wrap.appendChild(span);
    return wrap;
  }

  function heading(text) {
    var h = document.createElement("h2");
    h.textContent = text;
    return h;
  }

  function muted(text) {
    var p = el("p", "muted");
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
    if (days >= 2) return days + " days ago";
    return "None";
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
    poly.setAttribute("stroke-width", "1.5");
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
    var pad = 2;
    var inner = 40 - pad * 2;
    if (max === min) return 20;
    var t = (value - min) / (max - min);
    return pad + (1 - t) * inner;
  }

  function yAccuracy(value) {
    var pad = 2;
    var inner = 40 - pad * 2;
    var c = value;
    if (c < 0) c = 0;
    if (c > 1) c = 1;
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

  function renderConsistency(consistency) {
    var root = mount("consistency");
    if (!root) return;
    var data = consistency && typeof consistency === "object" ? consistency : {};
    var streak = isNum(data.streak) ? data.streak : 0;
    var weekMinutes = isNum(data.weekMinutes) ? data.weekMinutes : 0;
    var weekGoal = data.weekGoal;
    var stats = el("div", "stats");

    var streakStat = el("div", "stat");
    streakStat.appendChild(el("div", "muted")).textContent = "Streak";
    addText(streakStat, streak === 1 ? "1 day" : streak + " days");
    stats.appendChild(streakStat);

    var lastStat = el("div", "stat");
    lastStat.appendChild(el("div", "muted")).textContent = "Last";
    addText(lastStat, lastPracticeLabel(data.daysSinceLast));
    stats.appendChild(lastStat);

    var weekStat = el("div", "stat");
    weekStat.appendChild(el("div", "muted")).textContent = "This week";
    addText(weekStat, weekMinutes + " min");
    if (isNum(weekGoal) && weekGoal > 0) {
      weekStat.appendChild(bar((weekMinutes / weekGoal) * 100));
      weekStat.appendChild(muted("of " + weekGoal));
    }
    stats.appendChild(weekStat);

    root.appendChild(stats);
  }

  function renderPlan(plan) {
    var root = mount("plan");
    if (!root) return;
    var data = plan && typeof plan === "object" ? plan : {};
    var next = asArray(data.next);
    var note = typeof data.coachNote === "string" ? data.coachNote : "";
    var h = heading("Next session");
    h.className = "h2";
    root.appendChild(h);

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
    if (note !== "") root.appendChild(muted(note));
  }

  function renderHeatmap(days) {
    var root = mount("heatmap");
    if (!root) return;
    root.appendChild(heading("Practice"));
    var card = el("div", "card");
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
        mark.style.opacity = String(Math.max(0.2, Math.min(1, minutes / 45)));
      }
      heat.appendChild(mark);
    }
    card.appendChild(heat);
    root.appendChild(card);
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

  // Contents API JSON stops at 1 MB. Raw covers the PDF sizes we store; a 403
  // falls through to the git blob endpoint, which serves the same bytes.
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

  function sheetMusicButton(piece) {
    var path = piece && typeof piece.scorePath === "string" ? piece.scorePath : "";
    if (!path) return null;
    var button = document.createElement("button");
    button.type = "button";
    button.className = "score-link";
    button.textContent = "Sheet music";
    button.setAttribute("data-score-path", path);
    var title = piece && typeof piece.title === "string" ? piece.title : "";
    button.setAttribute("aria-label", title ? "Sheet music for " + title : "Sheet music");
    button.addEventListener("click", function () {
      openScore(path);
    });
    if (!hasToken()) {
      button.disabled = true;
      button.title = "Connect GitHub to open sheet music";
    }
    return button;
  }

  var STATUS_MARK = {
    not_started: "\u2B1C Not started",
    in_progress: "\uD83D\uDFE1 In progress",
    done: "\u2705 Done"
  };

  function pieceIdFromHash() {
    var hash = location.hash || "";
    var prefix = "#/piece/";
    if (hash.indexOf(prefix) !== 0) return "";
    var id = "";
    try {
      id = decodeURIComponent(hash.slice(prefix.length));
    } catch (err) {
      return "";
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/.test(id)) return "";
    return id;
  }

  function openPiece(id) {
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
      return view.latest + " \u2192 " + view.target + " BPM, " + view.percent + "%";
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

  function renderPiece(pieces) {
    var root = document.getElementById("piece-body");
    var heading = document.getElementById("piece-heading");
    var count = document.getElementById("piece-count");
    if (!root) return;
    while (root.firstChild) root.removeChild(root.firstChild);
    var id = pieceIdFromHash();
    if (!id) {
      if (window.AudioUi && AudioUi.sync) AudioUi.sync(null);
      if (window.PianoVideoUi && PianoVideoUi.sync) PianoVideoUi.sync(null);
      if (heading) heading.textContent = "Piece";
      if (count) count.textContent = "";
      return;
    }
    var piece = findDerivedPiece(pieces, id);
    if (!piece) {
      if (window.AudioUi && AudioUi.sync) AudioUi.sync(null);
      if (window.PianoVideoUi && PianoVideoUi.sync) PianoVideoUi.sync(null);
      if (heading) heading.textContent = "Piece";
      if (count) count.textContent = "";
      root.appendChild(muted("That piece is not in the log."));
      return;
    }
    if (window.AudioUi && AudioUi.sync) AudioUi.sync(piece);
    if (heading) heading.textContent = piece.title || id;
    var counts = PianoCore.lineCounts(piece.lines);
    if (count) count.textContent = counts.total ? counts.done + "/" + counts.total : "";
    root.appendChild(renderTempo(piece));
    var sheet = sheetMusicButton(piece);
    if (sheet) root.appendChild(sheet);
    if (window.AudioUi && typeof AudioUi.launchCard === "function") {
      root.appendChild(AudioUi.launchCard(piece));
    }
    if (window.PianoVideoUi && PianoVideoUi.sync) PianoVideoUi.sync(piece);
    var cues = window.PianoVideoUi && PianoVideoUi.cuesFor ? PianoVideoUi.cuesFor(piece) : [];
    var lines = asArray(piece.lines);
    if (!lines.length) {
      root.appendChild(muted("No lines for this piece."));
      return;
    }
    var i;
    for (i = 0; i < lines.length; i++) root.appendChild(renderLine(piece, lines[i], cues[i] || null));
    if (window.PianoVideoUi && PianoVideoUi.applyCardState) PianoVideoUi.applyCardState();
  }

  function renderTempo(piece) {
    var view = PianoCore.tempoView(piece);
    var card = el("div", "card tempo-box");
    var readout = el("p", "tempo-readout");
    readout.textContent = tempoSentence(view) || "No target BPM";
    card.appendChild(readout);
    if (isNum(piece.scoreBpm)) card.appendChild(muted("Printed " + piece.scoreBpm));
    var hint = tempoHint(view);
    if (hint) card.appendChild(muted(hint)).className = "muted tempo-hint";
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
    save.className = "tempo-save";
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
      addText(row, logs[s].date + " \u00b7 " + logs[s].bpm + " BPM");
      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "tempo-delete";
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
    return card;
  }

  function renderLine(piece, line, cue) {
    var card = el("div", "card line-card");
    var label = "Bars " + (line.bars || String(line.n));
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
    var bars = el("p", "line-bars");
    bars.textContent = label;
    head.appendChild(bars);
    if (cue && window.PianoVideo && PianoVideo.formatClock) {
      var stamp = el("span", "line-time");
      stamp.textContent = PianoVideo.formatClock(cue.start);
      head.appendChild(stamp);
    }
    if (cue) {
      var loop = document.createElement("button");
      loop.type = "button";
      loop.className = "line-loop";
      loop.appendChild(window.PianoVideoUi && PianoVideoUi.icon ? PianoVideoUi.icon("loop") : document.createTextNode("\uD83D\uDD01"));
      loop.setAttribute("aria-label", "Loop " + label);
      loop.setAttribute("aria-pressed", "false");
      loop.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (window.PianoVideoUi) PianoVideoUi.toggleLoop();
      });
      head.appendChild(loop);
    }
    card.appendChild(head);
    if (window.AudioUi && typeof AudioUi.markForLine === "function") {
      var mark = AudioUi.markForLine(piece, line);
      if (mark) card.appendChild(mark);
    }
    var image = lineImage(line.image, label);
    if (cue) {
      var sheet = document.createElement("details");
      sheet.className = "line-sheet";
      var summary = document.createElement("summary");
      summary.textContent = "Sheet";
      sheet.appendChild(summary);
      sheet.appendChild(image);
      card.appendChild(sheet);
    } else {
      card.appendChild(image);
    }
    var button = document.createElement("button");
    button.type = "button";
    button.className = "line-status";
    button.textContent = STATUS_MARK[line.status] || STATUS_MARK.not_started;
    button.disabled = !!state.readOnly;
    button.addEventListener("click", function (ev) {
      ev.stopPropagation();
      cycleLine(piece.id, line.n, line.status);
    });
    card.appendChild(button);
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
    root.appendChild(heading("Pieces"));
    var list = asArray(pieces);
    if (!list.length) {
      root.appendChild(muted("No pieces yet."));
      return;
    }

    var i;
    for (i = 0; i < list.length; i++) {
      var piece = list[i];
      if (!piece || typeof piece !== "object") continue;
      var card = el("div", "card");
      var row = el("div", "row");
      var open = document.createElement("button");
      open.type = "button";
      open.className = "piece-open";
      open.textContent = typeof piece.title === "string" ? piece.title : "";
      open.setAttribute("data-piece-id", piece.id);
      open.addEventListener("click", function (ev) {
        openPiece(ev.currentTarget.getAttribute("data-piece-id"));
      });
      row.appendChild(open);
      var badge = el("span", "badge");
      badge.textContent = typeof piece.status === "string" ? piece.status : "";
      row.appendChild(badge);
      card.appendChild(row);
      var counts = typeof PianoCore.lineCounts === "function" ? PianoCore.lineCounts(piece.lines) : { done: 0, total: 0 };
      var tempo = typeof PianoCore.tempoView === "function" ? PianoCore.tempoView(piece) : null;
      var meta = [];
      if (counts.total) meta.push(counts.done + "/" + counts.total + " lines");
      var sentence = tempoSentence(tempo);
      if (sentence) meta.push(sentence);
      if (meta.length) card.appendChild(muted(meta.join(" \u00b7 "))).className = "muted piece-meta";

      if (typeof piece.composer === "string" && piece.composer !== "") {
        card.appendChild(muted(piece.composer));
      }
      if (isNum(piece.targetBpm)) {
        card.appendChild(muted("Target " + piece.targetBpm + " BPM"));
      }

      var sheet = sheetMusicButton(piece);
      if (sheet) card.appendChild(sheet);

      var sections = asArray(piece.sections);
      var s;
      for (s = 0; s < sections.length; s++) {
        var section = sections[s];
        if (!section || typeof section !== "object") continue;
        var latest = section.latest && typeof section.latest === "object" ? section.latest : null;
        var secRow = el("div", "row");
        addText(secRow, sectionLabel(section));
        if (latest) {
          var short = handsShort(latest.hands);
          if (short) {
            var handsBadge = el("span", "badge");
            handsBadge.textContent = short;
            secRow.appendChild(handsBadge);
          }
        }
        if (latest && isNum(latest.cleanBpm)) {
          addText(secRow, latest.cleanBpm + " BPM");
        } else {
          addText(secRow, "No tempo yet");
        }
        card.appendChild(secRow);

        if (latest && isNum(section.targetBpm) && section.targetBpm > 0 && isNum(latest.cleanBpm)) {
          card.appendChild(bar((latest.cleanBpm / section.targetBpm) * 100));
        }

        var chart = bpmChart(asArray(section.history));
        if (chart) card.appendChild(chart);
      }
      root.appendChild(card);
    }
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
      var card = el("div", "card");
      var name = document.createElement("div");
      name.textContent = typeof drill.drill === "string" ? drill.drill : "";
      card.appendChild(name);

      var points = asArray(drill.points);
      var chart = accuracyChart(points);
      if (chart) card.appendChild(chart);

      var last = points.length ? points[points.length - 1] : null;
      if (last && typeof last === "object" && isNum(last.accuracy)) {
        card.appendChild(muted(Math.round(last.accuracy * 100) + "% last"));
      }
      root.appendChild(card);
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

    var card = el("div", "card");
    var chart = accuracyChart(list);
    if (chart) card.appendChild(chart);

    var last = list[list.length - 1];
    if (last && typeof last === "object" && isNum(last.accuracy)) {
      var level = last.level;
      var levelText = level === undefined || level === null ? "" : String(level);
      card.appendChild(muted("Level " + levelText + " \u00b7 " + Math.round(last.accuracy * 100) + "%"));
    }
    root.appendChild(card);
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

    var card = el("div", "card");
    var i;
    for (i = 0; i < list.length; i++) {
      var item = list[i] && typeof list[i] === "object" ? list[i] : {};
      var row = el("div", "row");
      addText(row, typeof item.date === "string" ? item.date : "");
      addText(row, typeof item.pieceTitle === "string" ? item.pieceTitle : "");
      if (typeof item.sectionLabel === "string" && item.sectionLabel !== "") {
        addText(row, item.sectionLabel);
      }
      if (isNum(item.bpm)) addText(row, item.bpm + " BPM");
      if (isHttpUrl(item.url)) {
        var link = document.createElement("a");
        link.setAttribute("href", item.url);
        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener noreferrer");
        link.textContent = "Listen";
        row.appendChild(link);
      }
      if (typeof item.note === "string" && item.note !== "") {
        var note = el("span", "muted");
        note.textContent = item.note;
        row.appendChild(note);
      }
      card.appendChild(row);
    }
    root.appendChild(card);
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
    var card = el("div", "card");
    for (i = 0; i < texts.length; i++) {
      var p = el("p", "insight");
      p.textContent = texts[i];
      card.appendChild(p);
    }
    root.appendChild(card);
  }

  function render(view) {
    var data = view && typeof view === "object" ? view : {};
    renderConsistency(data.consistency);
    renderPlan(data.plan);
    renderHeatmap(data.heatmap);
    renderPieces(data.pieces);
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
    var el = document.activeElement;
    if (!el || !el.tagName) return false;
    var tag = el.tagName;
    if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") return false;
    var log = document.getElementById("log");
    var piece = document.getElementById("piece");
    if (log && log.contains && log.contains(el)) return true;
    return !!(piece && piece.contains && piece.contains(el));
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

  function isLogRoute() {
    var hash = location.hash || "";
    return hash === "#/log" || hash.indexOf("#/log?") === 0;
  }

  function route() {
    var log = isLogRoute();
    var piece = !!pieceIdFromHash();
    var ids = ["consistency", "plan", "heatmap", "pieces", "ear", "sight", "recordings", "insights"];
    var i;
    for (i = 0; i < ids.length; i++) {
      var node = document.getElementById(ids[i]);
      if (node) node.hidden = log || piece;
    }
    var section = document.getElementById("log");
    if (section) section.hidden = !log;
    var pieceSection = document.getElementById("piece");
    if (pieceSection) pieceSection.hidden = !piece || log;
    if (piece && !log) window.scrollTo(0, 0);
    var link = document.querySelector("a.log-link");
    if (link) link.hidden = log || piece;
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
      saveEl.textContent = editing ? "Update" : "Save";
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
    fillPieces("");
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
    var card = el("div", "card");
    if (goal !== null) {
      var line = el("p", "log-total");
      line.textContent = total + " of " + goal + " min";
      card.appendChild(line);
      if (goal > 0) card.appendChild(bar((total / goal) * 100));
    } else if (total > 0) {
      var plain = el("p", "log-total");
      plain.textContent = total + " min";
      card.appendChild(plain);
    }
    var pieces = PianoCore.minutesByPiece(doc, PianoCore.weekDates(day));
    if (!pieces.length) {
      card.appendChild(muted(total > 0 ? "No minutes by piece yet." : "No practice logged this week."));
    } else {
      for (var i = 0; i < pieces.length; i++) {
        var row = el("div", "row");
        addText(row, pieces[i].pieceTitle);
        addText(row, pieces[i].minutes + " min");
        card.appendChild(row);
      }
    }
    root.appendChild(card);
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

  function appendEntryRows(card, rows) {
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
        var tag = el("span", "badge");
        tag.textContent = "Legacy";
        text.appendChild(document.createTextNode(" "));
        text.appendChild(tag);
      }
      row.appendChild(text);
      if (!state.readOnly) {
        var actions = el("div", "log-row-actions");
        var edit = document.createElement("button");
        edit.type = "button";
        edit.textContent = "Edit";
        edit.setAttribute("data-edit-date", item.date);
        edit.setAttribute("data-edit-id", entry.id || "");
        var remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Delete";
        remove.setAttribute("data-delete-date", item.date);
        remove.setAttribute("data-delete-id", entry.id || "");
        actions.appendChild(edit);
        actions.appendChild(remove);
        row.appendChild(actions);
      }
      card.appendChild(row);
    }
  }

  function renderGroup(root, title, rows, emptyText) {
    root.appendChild(heading(title));
    var card = el("div", "card");
    if (!rows.length) card.appendChild(muted(emptyText));
    else appendEntryRows(card, rows);
    root.appendChild(card);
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
      if (!state.editing) fillPieces();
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
        setSync("⚠️ Not saved, reload");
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
          if (pieceIdFromHash() && state.doc) paint();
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
