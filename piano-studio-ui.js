(function (root) {
  "use strict";

  var Engine = root.PianoStudioEngine;
  var AudioEngine = root.PianoAudio;
  var MidiEngine = root.PianoMidi;
  var RendererFactory = root.Piano3DRenderer;

  var TRACKS_URL = "data/tracks.json";
  var LAYOUT_URL = "data/score-layout.json";

  var catalog = null;
  var scoreLayout = null;
  var catalogPromise = null;

  // Shared single-instance studio controller state
  var state = {
    mounted: false,
    slot: null,
    context: "home", // "home" | "piece"
    piece: null,
    onOpenSheetVideo: null,
    getLineImageUrl: null,
    renderer: null,
    rendererReady: false,
    rafId: 0,
    lastFrameMs: 0,

    // View & keyboard options
    cameraMode: "player",
    windowRange: null,
    labelMode: "ag",
    tonic: "C",
    preferFlats: false,
    qwertyOctave: 3,
    sustainButton: false,
    sustainSpace: false,
    sustainMidi: false,
    midiLocalAudio: true,

    // Track & transport
    trackId: "river-flows-in-you",
    timeline: null,

    // Live pressed keys per source
    userPressed: {},   // midi -> { touch, qwerty, midi }
    trackPressed: {},  // midi -> { hand, count }
    qwertyDown: {},    // code -> midi
    lastSheetBar: -1,
    lastSheetTrack: "",
    beatPulseAt: 0
  };

  var dom = {};

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function isDark() {
    return document.documentElement.classList.contains("dark");
  }

  function formatClock(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(s / 60);
    var rem = s % 60;
    return m + ":" + (rem < 10 ? "0" + rem : String(rem));
  }

  function loadCatalog() {
    if (catalog) return Promise.resolve(catalog);
    if (catalogPromise) return catalogPromise;
    var pTracks = fetch(TRACKS_URL)
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
    var pLayout = fetch(LAYOUT_URL)
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });

    catalogPromise = Promise.all([pTracks, pLayout]).then(function (res) {
      var raw = res[0];
      scoreLayout = res[1] && res[1].pieces ? res[1].pieces : {};
      var map = {};
      if (raw && raw.tracks) {
        var id;
        for (id in raw.tracks) {
          if (Object.prototype.hasOwnProperty.call(raw.tracks, id)) {
            map[id] = Engine.normalizeTrack(raw.tracks[id]);
          }
        }
      }
      if (!map["free-play"]) {
        map["free-play"] = Engine.normalizeTrack({ id: "free-play", title: "Free Play Studio", category: "free", notes: [] });
      }
      catalog = map;
      populateTrackSelect();
      applyTrack(state.trackId, false);
      return catalog;
    });
    return catalogPromise;
  }

  function trackOrder() {
    if (!catalog) return [];
    var order = [
      "river-flows-in-you",
      "comptine-d-un-autre-ete",
      "nuvole-bianche",
      "the-entertainer",
      "drill-timing-pulse",
      "drill-solfege-cadence",
      "free-play"
    ];
    var list = [];
    var seen = {};
    var i;
    for (i = 0; i < order.length; i++) {
      if (catalog[order[i]]) {
        list.push(catalog[order[i]]);
        seen[order[i]] = true;
      }
    }
    var k;
    for (k in catalog) {
      if (Object.prototype.hasOwnProperty.call(catalog, k) && !seen[k]) {
        list.push(catalog[k]);
      }
    }
    return list;
  }

  function effectiveSustain() {
    return !!(state.sustainButton || state.sustainSpace || state.sustainMidi);
  }

  function syncSustain() {
    var active = effectiveSustain();
    if (AudioEngine) AudioEngine.setSustain(active);
    if (dom.sustainBtn) {
      dom.sustainBtn.setAttribute("aria-pressed", active ? "true" : "false");
      dom.sustainBtn.classList.toggle("is-active", active);
    }
  }

  function updateKeyVisual(midi) {
    if (!state.renderer) return;
    var u = state.userPressed[midi];
    var userDown = !!(u && (u.touch || u.qwerty || u.midi));
    var t = state.trackPressed[midi];
    var trackDown = !!(t && t.count > 0);
    if (userDown) {
      state.renderer.setKeyVisual(midi, true, u.vel || 0.85, "user");
    } else if (trackDown) {
      state.renderer.setKeyVisual(midi, true, t.vel || 0.78, t.hand || "R");
    } else {
      state.renderer.setKeyVisual(midi, false, 0, null);
    }
  }

  function updateLiveChordBadge() {
    if (!dom.chordBadge) return;
    var active = [];
    var m;
    for (m in state.userPressed) {
      var u = state.userPressed[m];
      if (u && (u.touch || u.qwerty || u.midi)) active.push(Number(m));
    }
    if (!active.length) {
      for (m in state.trackPressed) {
        if (state.trackPressed[m] && state.trackPressed[m].count > 0) active.push(Number(m));
      }
    }
    if (!active.length) {
      dom.chordBadge.innerHTML = "";
      dom.chordBadge.appendChild(el("span", "studio-chord-idle", "Touch keys, QWERTY, or MIDI"));
      return;
    }
    var info = Engine.detectChord(active, state.preferFlats, state.tonic);
    dom.chordBadge.innerHTML = "";
    dom.chordBadge.appendChild(el("span", "studio-chord-name", info.chord));
    if (info.count > 1 && info.notes !== info.chord) {
      dom.chordBadge.appendChild(el("span", "studio-chord-notes", info.notes));
    }
    if (state.labelMode === "solfege" && info.solfege) {
      dom.chordBadge.appendChild(el("span", "studio-chord-solf", info.solfege));
    }
  }

  function handleUserNoteOn(midi, velocity, source) {
    if (midi < Engine.MIN_MIDI || midi > Engine.MAX_MIDI) return;
    if (AudioEngine) {
      AudioEngine.unlock();
      if (source !== "midi" || state.midiLocalAudio) {
        AudioEngine.noteOn(midi, velocity || 0.84, "user");
      }
    }
    if (!state.userPressed[midi]) state.userPressed[midi] = { touch: false, qwerty: false, midi: false, vel: 0.84 };
    state.userPressed[midi][source] = true;
    state.userPressed[midi].vel = velocity || 0.84;
    updateKeyVisual(midi);
    updateLiveChordBadge();

    // Feed Wait Mode immediately when playing in Wait Mode!
    if (state.timeline && state.timeline.waitMode && state.timeline.waitPending) {
      var res = Engine.applyUserNoteToWait(state.timeline, midi);
      if (res.matched) {
        updateWaitUI(res.remaining);
      }
    }
  }

  function handleUserNoteOff(midi, source) {
    var u = state.userPressed[midi];
    if (!u) return;
    u[source] = false;
    var stillDown = !!(u.touch || u.qwerty || u.midi);
    if (!stillDown) {
      delete state.userPressed[midi];
      if (AudioEngine) AudioEngine.noteOff(midi, "user");
    }
    updateKeyVisual(midi);
    updateLiveChordBadge();
  }

  function clearTrackPressed() {
    var m;
    for (m in state.trackPressed) {
      if (Object.prototype.hasOwnProperty.call(state.trackPressed, m)) {
        delete state.trackPressed[m];
        updateKeyVisual(Number(m));
      }
    }
    if (AudioEngine) AudioEngine.stopAll("track");
  }

  function updateWaitUI(waitingMidis) {
    var list = Array.isArray(waitingMidis) ? waitingMidis : [];
    if (state.renderer) state.renderer.setWaitKeys(list);
    if (!dom.waitPill) return;
    if (!list.length) {
      dom.waitPill.hidden = true;
      dom.waitPill.textContent = "";
      return;
    }
    var names = list.map(function (m) {
      return state.labelMode === "solfege"
        ? Engine.solfegeForMidi(m, state.tonic) + " (" + Engine.formatNoteName(m, state.preferFlats, true) + ")"
        : Engine.formatNoteName(m, state.preferFlats, true);
    });
    dom.waitPill.textContent = "Wait Mode \u00b7 Play " + names.join(" + ");
    dom.waitPill.hidden = false;
  }

  function setPlaying(shouldPlay) {
    if (!state.timeline) return;
    if (shouldPlay) {
      if (AudioEngine) AudioEngine.unlock();
      if (state.timeline.track.totalBeats > 0 && state.timeline.beat >= state.timeline.track.totalBeats - 0.05) {
        Engine.seekTimeline(state.timeline, state.timeline.loop.enabled ? (state.timeline.loop.startBar - 1) * state.timeline.track.beatsPerBar : 0);
      }
      state.timeline.playing = true;
      // Pause YouTube player if playing so audio doesn't overlap
      if (root.PianoVideoUi && typeof root.PianoVideoUi.pause === "function") {
        root.PianoVideoUi.pause();
      }
    } else {
      state.timeline.playing = false;
      clearTrackPressed();
      updateWaitUI([]);
    }
    syncTransportUI();
  }

  function applyTrack(trackId, autoPlay) {
    var track = (catalog && catalog[trackId]) || (catalog && catalog["river-flows-in-you"]) || Engine.normalizeTrack({ id: "free-play", title: "Free Play Studio", notes: [] });
    state.trackId = track.id;
    clearTrackPressed();

    var prevSpeed = state.timeline ? state.timeline.speed : 1;
    var prevHand = state.timeline ? state.timeline.handFilter : "both";
    var prevMetro = state.timeline ? state.timeline.metronome : false;
    var prevWait = state.timeline ? state.timeline.waitMode : false;

    state.timeline = Engine.createTimelineState(track, {
      speed: prevSpeed,
      handFilter: prevHand,
      metronome: prevMetro,
      waitMode: prevWait
    });

    // Adopt track tonic & flat preference for accurate A-G and Movable Do-Si labels
    state.tonic = track.key || "C";
    state.preferFlats = !!track.preferFlats;
    if (dom.tonicSelect) dom.tonicSelect.value = state.tonic;
    if (state.renderer) state.renderer.setTonic(state.tonic, state.preferFlats);

    if (dom.trackSelect && dom.trackSelect.value !== track.id) {
      dom.trackSelect.value = track.id;
    }

    // Position the preview subtly at beat 0 so falling notes are immediately visible in the 3D highway!
    Engine.seekTimeline(state.timeline, 0);
    if (autoPlay) setPlaying(true);

    updateWaitUI([]);
    syncSectionsUI();
    syncLoopUI();
    syncTransportUI();
    renderSheetStrip(true);
    pushFallingNotesToRenderer();
  }

  function pushFallingNotesToRenderer() {
    if (!state.renderer || !state.timeline) return;
    var vis = Engine.getVisibleNotes(state.timeline, 8.0, 0.15);
    state.renderer.setFallingNotes(vis, state.timeline.beat, state.timeline.track.beatsPerBar);
  }

  function setWindowRange(rangeId, startMidi) {
    state.windowRange = Engine.createOctaveWindow(rangeId, startMidi);
    if (state.renderer) state.renderer.setWindow(state.windowRange);
    syncWindowUI();
  }

  function shiftWindow(delta) {
    if (!state.windowRange) return;
    state.windowRange = Engine.shiftOctaveWindow(state.windowRange, delta);
    if (state.renderer) state.renderer.setWindow(state.windowRange);
    syncWindowUI();
  }

  function setCameraMode(mode) {
    if (Engine.CAMERA_MODES.indexOf(mode) < 0) return;
    state.cameraMode = mode;
    if (state.renderer) state.renderer.setCameraMode(mode);
    syncCameraUI();
  }

  function setLabelMode(mode) {
    if (Engine.LABEL_MODES.indexOf(mode) < 0) return;
    state.labelMode = mode;
    if (state.renderer) state.renderer.setLabelMode(mode);
    syncLabelUI();
    updateLiveChordBadge();
  }

  // =========================================================================
  // Synced Current-Bar Sheet Strip (SVG Grand Staff + Optional GitHub Score PNG)
  // =========================================================================
  // Map MIDI pitch to treble/bass staff diatonic step (C4 = 28)
  var DIATONIC_PC = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
  var SHARP_PC = { 1: true, 3: true, 6: true, 8: true, 10: true };
  var FLAT_DIATONIC_PC = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];

  function diatonicStep(midi, preferFlats) {
    var oct = Math.floor(midi / 12) - 1;
    var pc = ((midi % 12) + 12) % 12;
    return oct * 7 + (preferFlats ? FLAT_DIATONIC_PC[pc] : DIATONIC_PC[pc]);
  }

  function buildGrandStaffSvg(track, barNum, beatFracInBar, preferFlats) {
    var ns = "http://www.w3.org/2000/svg";
    var bpb = track.beatsPerBar || 4;
    var nextBar = barNum < track.totalBars ? barNum + 1 : null;
    var W = 560;
    var H = 104;
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("class", "studio-staff-svg");
    svg.setAttribute("aria-hidden", "true");

    var leftPad = 34;
    var rightPad = 14;
    var usableW = W - leftPad - rightPad;
    var barW = nextBar ? usableW / 2 : usableW;

    // Treble staff lines (E4=30, G4=32, B4=34, D5=36, F5=38) -> y = 40 down to 16 (step = 3px)
    // Bass staff lines (G2=18, B2=20, D3=22, F3=24, A3=26) -> y = 90 down to 66 (step = 3px)
    var stepPx = 3.0;
    var trebleBaseStep = 30; // E4
    var trebleBaseY = 40;
    var bassBaseStep = 18; // G2
    var bassBaseY = 90;

    function addLine(x1, y1, x2, y2, cls) {
      var l = document.createElementNS(ns, "line");
      l.setAttribute("x1", x1);
      l.setAttribute("y1", y1);
      l.setAttribute("x2", x2);
      l.setAttribute("y2", y2);
      l.setAttribute("class", cls);
      svg.appendChild(l);
    }

    var i;
    for (i = 0; i < 5; i++) {
      addLine(leftPad - 6, trebleBaseY - i * 6, W - rightPad, trebleBaseY - i * 6, "staff-line");
      addLine(leftPad - 6, bassBaseY - i * 6, W - rightPad, bassBaseY - i * 6, "staff-line");
    }

    // Clef labels (clean typographic G / F marks)
    var gClef = document.createElementNS(ns, "text");
    gClef.setAttribute("x", 10);
    gClef.setAttribute("y", 35);
    gClef.setAttribute("class", "staff-clef");
    gClef.textContent = "RH";
    svg.appendChild(gClef);

    var fClef = document.createElementNS(ns, "text");
    fClef.setAttribute("x", 10);
    fClef.setAttribute("y", 84);
    fClef.setAttribute("class", "staff-clef");
    fClef.textContent = "LH";
    svg.appendChild(fClef);

    // Barlines & bar numbers
    addLine(leftPad, 16, leftPad, 90, "staff-barline");
    if (nextBar) {
      addLine(leftPad + barW, 16, leftPad + barW, 90, "staff-barline");
    }
    addLine(W - rightPad, 16, W - rightPad, 90, "staff-barline");

    function renderBarNotes(bNum, xStart, widthPx) {
      var lbl = document.createElementNS(ns, "text");
      lbl.setAttribute("x", xStart + 6);
      lbl.setAttribute("y", 11);
      lbl.setAttribute("class", "staff-barnum");
      lbl.textContent = "Bar " + bNum;
      svg.appendChild(lbl);

      // Subtle beat ticks
      var bt;
      for (bt = 1; bt < bpb; bt++) {
        var bx = xStart + (bt / bpb) * widthPx;
        addLine(bx, 16, bx, 90, "staff-beatline");
      }

      var barStartBeat = (bNum - 1) * bpb;
      var notes = Engine.getNotesInBar(track, bNum);
      var j;
      for (j = 0; j < notes.length; j++) {
        var n = notes[j];
        var rel = (n.beat - barStartBeat) / bpb;
        var nx = xStart + 10 + rel * (widthPx - 20);
        var st = diatonicStep(n.midi, preferFlats);
        var isRH = n.hand === "R";
        var ny = isRH
          ? trebleBaseY - (st - trebleBaseStep) * stepPx
          : bassBaseY - (st - bassBaseStep) * stepPx;
        ny = Math.max(8, Math.min(H - 6, ny));

        // Ledger line for Middle C (step 28)
        if (st === 28) {
          addLine(nx - 6, ny, nx + 6, ny, "staff-ledger");
        }

        // Accidental glyph
        var pc = ((n.midi % 12) + 12) % 12;
        if (SHARP_PC[pc]) {
          var acc = document.createElementNS(ns, "text");
          acc.setAttribute("x", nx - 8);
          acc.setAttribute("y", ny + 3);
          acc.setAttribute("class", "staff-acc");
          acc.textContent = preferFlats ? "\u266d" : "\u266f";
          svg.appendChild(acc);
        }

        // Notehead ellipse
        var head = document.createElementNS(ns, "ellipse");
        head.setAttribute("cx", nx);
        head.setAttribute("cy", ny);
        head.setAttribute("rx", 4.1);
        head.setAttribute("ry", 2.9);
        head.setAttribute("class", isRH ? "staff-note-rh" : "staff-note-lh");
        svg.appendChild(head);
      }
    }

    renderBarNotes(barNum, leftPad, barW);
    if (nextBar) {
      renderBarNotes(nextBar, leftPad + barW, barW);
    }

    // Smooth moving playhead cursor inside the active bar
    var playX = leftPad + 8 + Math.max(0, Math.min(1, beatFracInBar)) * (barW - 16);
    var cursor = document.createElementNS(ns, "line");
    cursor.setAttribute("id", "studio-staff-cursor");
    cursor.setAttribute("x1", playX);
    cursor.setAttribute("y1", 12);
    cursor.setAttribute("x2", playX);
    cursor.setAttribute("y2", 94);
    cursor.setAttribute("class", "staff-cursor");
    svg.appendChild(cursor);

    return { svg: svg, leftPad: leftPad, barW: barW };
  }

  function findLineForBar(piece, barNum) {
    if (!piece || !Array.isArray(piece.lines)) return null;
    var i;
    for (i = 0; i < piece.lines.length; i++) {
      var ln = piece.lines[i];
      if (!ln || !ln.bars) continue;
      var m = String(ln.bars).match(/(\d+)\s*[-–]\s*(\d+)/);
      if (m) {
        var a = Number(m[1]);
        var b = Number(m[2]);
        if (barNum >= a && barNum <= b) return { line: ln, index: i, startBar: a, endBar: b };
      }
    }
    return null;
  }

  var staffMeta = null;
  function renderSheetStrip(forceRebuild) {
    if (!dom.sheetStrip || !state.timeline) return;
    var track = state.timeline.track;
    if (!track.totalBars) {
      dom.sheetStrip.hidden = true;
      return;
    }
    dom.sheetStrip.hidden = false;

    var bb = Engine.barBeatAt(state.timeline.beat, track.beatsPerBar);
    var barNum = Math.min(track.totalBars, bb.bar);
    var beatFracInBar = (state.timeline.beat - (barNum - 1) * track.beatsPerBar) / track.beatsPerBar;

    // Update meta header text
    if (dom.sheetLabel) {
      var lineInfo = findLineForBar(state.piece, barNum);
      var prefix = lineInfo ? "Line " + lineInfo.line.n + " (Bars " + lineInfo.line.bars + ") \u00b7 " : "";
      dom.sheetLabel.textContent = prefix + "Bar " + barNum + " of " + track.totalBars + " \u00b7 Beat " + bb.beatInBar;
    }

    // Rebuild SVG only when bar or track changes; otherwise just slide cursor smoothly at 60fps
    if (forceRebuild || state.lastSheetBar !== barNum || state.lastSheetTrack !== track.id) {
      state.lastSheetBar = barNum;
      state.lastSheetTrack = track.id;
      if (dom.sheetBody) {
        dom.sheetBody.innerHTML = "";
        // If synced score PNG is available for this piece/line, render it with moving bar highlight
        var lineInfo = findLineForBar(state.piece, barNum);
        var imgUrl = (lineInfo && typeof state.getLineImageUrl === "function")
          ? state.getLineImageUrl(lineInfo.line.image)
          : "";
        var layoutPiece = scoreLayout && state.piece ? scoreLayout[state.piece.id] : null;
        var layoutLine = layoutPiece && lineInfo && layoutPiece.lines ? layoutPiece.lines[lineInfo.index] : null;

        if (imgUrl && layoutLine && Array.isArray(layoutLine.barlines)) {
          var wrap = el("div", "studio-score-img-wrap");
          var img = document.createElement("img");
          img.className = "studio-score-img";
          img.src = imgUrl;
          img.alt = "Line " + lineInfo.line.n + " bars " + lineInfo.line.bars;
          wrap.appendChild(img);
          var barIdxInLine = barNum - lineInfo.startBar;
          var x0 = layoutLine.barlines[barIdxInLine];
          var x1 = layoutLine.barlines[barIdxInLine + 1];
          if (typeof x0 === "number" && typeof x1 === "number") {
            var hl = el("div", "studio-score-hl");
            hl.style.left = (x0 * 100) + "%";
            hl.style.width = ((x1 - x0) * 100) + "%";
            wrap.appendChild(hl);
          }
          dom.sheetBody.appendChild(wrap);
        }

        staffMeta = buildGrandStaffSvg(track, barNum, beatFracInBar, state.preferFlats);
        dom.sheetBody.appendChild(staffMeta.svg);
      }
    } else if (staffMeta) {
      var cursor = dom.sheetBody ? dom.sheetBody.querySelector("#studio-staff-cursor") : null;
      if (cursor) {
        var x = staffMeta.leftPad + 8 + Math.max(0, Math.min(1, beatFracInBar)) * (staffMeta.barW - 16);
        cursor.setAttribute("x1", x);
        cursor.setAttribute("x2", x);
      }
    }

    if (dom.openSheetBtn) {
      dom.openSheetBtn.hidden = !(state.context === "piece" && typeof state.onOpenSheetVideo === "function");
    }
  }

  // =========================================================================
  // UI Sync Helpers
  // =========================================================================
  function populateTrackSelect() {
    if (!dom.trackSelect || !catalog) return;
    dom.trackSelect.innerHTML = "";
    var piecesGroup = document.createElement("optgroup");
    piecesGroup.label = "Pieces";
    var drillsGroup = document.createElement("optgroup");
    drillsGroup.label = "Drills & Free Play";

    var list = trackOrder();
    var i;
    for (i = 0; i < list.length; i++) {
      var t = list[i];
      var opt = document.createElement("option");
      opt.value = t.id;
      opt.textContent = t.composer ? t.title + " \u2014 " + t.composer : t.title;
      if (t.category === "piece") piecesGroup.appendChild(opt);
      else drillsGroup.appendChild(opt);
    }
    dom.trackSelect.appendChild(piecesGroup);
    dom.trackSelect.appendChild(drillsGroup);
    dom.trackSelect.value = state.trackId;
  }

  function syncCameraUI() {
    if (!dom.camBtns) return;
    var i;
    for (i = 0; i < dom.camBtns.length; i++) {
      var b = dom.camBtns[i];
      var active = b.getAttribute("data-cam") === state.cameraMode;
      b.setAttribute("aria-pressed", active ? "true" : "false");
      b.classList.toggle("is-active", active);
    }
  }

  function syncWindowUI() {
    if (!state.windowRange) return;
    if (dom.rangeLabel) dom.rangeLabel.textContent = state.windowRange.label;
    if (dom.octDownBtn) dom.octDownBtn.disabled = !state.windowRange.canShiftDown;
    if (dom.octUpBtn) dom.octUpBtn.disabled = !state.windowRange.canShiftUp;
    if (dom.rangeBtns) {
      var i;
      for (i = 0; i < dom.rangeBtns.length; i++) {
        var b = dom.rangeBtns[i];
        var active = b.getAttribute("data-range") === state.windowRange.rangeId;
        b.setAttribute("aria-pressed", active ? "true" : "false");
        b.classList.toggle("is-active", active);
      }
    }
  }

  function syncLabelUI() {
    if (dom.labelBtns) {
      var i;
      for (i = 0; i < dom.labelBtns.length; i++) {
        var b = dom.labelBtns[i];
        var active = b.getAttribute("data-label") === state.labelMode;
        b.setAttribute("aria-pressed", active ? "true" : "false");
        b.classList.toggle("is-active", active);
      }
    }
    if (dom.tonicWrap) {
      dom.tonicWrap.hidden = state.labelMode !== "solfege";
    }
  }

  function syncSectionsUI() {
    if (!dom.sectionsRow || !state.timeline) return;
    dom.sectionsRow.innerHTML = "";
    var secs = state.timeline.track.sections || [];
    if (!secs.length) {
      dom.sectionsRow.hidden = true;
      return;
    }
    dom.sectionsRow.hidden = false;
    var i;
    for (i = 0; i < secs.length; i++) {
      (function (sec) {
        var btn = el("button", "ui-chip studio-sec-chip", sec.label);
        btn.type = "button";
        btn.addEventListener("click", function () {
          if (!state.timeline) return;
          clearTrackPressed();
          var startBeat = (sec.startBar - 1) * state.timeline.track.beatsPerBar;
          Engine.seekTimeline(state.timeline, startBeat);
          if (state.timeline.loop.enabled) {
            Engine.setLoopRange(state.timeline, true, sec.startBar, sec.endBar);
            syncLoopUI();
          }
          syncTransportUI();
          renderSheetStrip(true);
          pushFallingNotesToRenderer();
        });
        dom.sectionsRow.appendChild(btn);
      })(secs[i]);
    }
  }

  function syncLoopUI() {
    if (!state.timeline) return;
    var loop = state.timeline.loop;
    var hasBars = state.timeline.track.totalBars > 0;
    if (dom.loopBtn) {
      dom.loopBtn.disabled = !hasBars;
      dom.loopBtn.setAttribute("aria-pressed", loop.enabled ? "true" : "false");
      dom.loopBtn.classList.toggle("is-active", loop.enabled);
      dom.loopBtn.textContent = loop.enabled ? "Loop " + loop.startBar + "\u2013" + loop.endBar : "A\u2013B Loop";
    }
    if (dom.loopControls) {
      dom.loopControls.hidden = !(hasBars && loop.enabled);
    }
    if (dom.loopStartVal) dom.loopStartVal.textContent = "Bar " + loop.startBar;
    if (dom.loopEndVal) dom.loopEndVal.textContent = "Bar " + loop.endBar;
  }

  function syncTransportUI() {
    if (!state.timeline) return;
    var tl = state.timeline;
    var track = tl.track;
    var hasNotes = track.totalBeats > 0;

    if (dom.playBtn) {
      dom.playBtn.textContent = tl.playing ? "Pause" : "Play";
      dom.playBtn.setAttribute("aria-pressed", tl.playing ? "true" : "false");
    }
    if (dom.scrubber) {
      dom.scrubber.max = String(Math.max(1, track.totalBeats));
      dom.scrubber.value = String(Math.min(track.totalBeats, tl.beat));
      dom.scrubber.disabled = !hasNotes;
    }

    var bb = Engine.barBeatAt(tl.beat, track.beatsPerBar);
    var curSec = Engine.beatToSeconds(tl.beat, track.bpm * tl.speed);
    var totSec = Engine.beatToSeconds(track.totalBeats, track.bpm * tl.speed);
    if (dom.timeReadout) {
      dom.timeReadout.textContent = hasNotes
        ? "Bar " + Math.min(track.totalBars, bb.bar) + "/" + track.totalBars + " \u00b7 " + formatClock(curSec) + " / " + formatClock(totSec)
        : "Free Play \u00b7 " + Math.round(track.bpm * tl.speed) + " BPM";
    }

    if (dom.hudBarBadge) {
      dom.hudBarBadge.textContent = hasNotes
        ? "Bar " + Math.min(track.totalBars, bb.bar) + "/" + track.totalBars
        : "Free Play";
    }

    // Update visual beat pulse dots in HUD
    if (dom.beatDots) {
      var bpb = track.beatsPerBar || 4;
      while (dom.beatDots.children.length !== bpb) {
        dom.beatDots.innerHTML = "";
        var d;
        for (d = 1; d <= bpb; d++) {
          dom.beatDots.appendChild(el("span", "studio-beat-dot"));
        }
      }
      var idx;
      for (idx = 0; idx < dom.beatDots.children.length; idx++) {
        var active = tl.playing && (idx + 1) === bb.beatInBar;
        var downbeat = active && idx === 0;
        dom.beatDots.children[idx].classList.toggle("is-active", active);
        dom.beatDots.children[idx].classList.toggle("is-downbeat", downbeat);
      }
    }

    // Speed pills
    if (dom.speedBtns) {
      var i;
      for (i = 0; i < dom.speedBtns.length; i++) {
        var sb = dom.speedBtns[i];
        var sVal = Number(sb.getAttribute("data-speed"));
        var sAct = Math.abs(sVal - tl.speed) < 0.01;
        sb.setAttribute("aria-pressed", sAct ? "true" : "false");
        sb.classList.toggle("is-active", sAct);
      }
    }

    // Hand pills
    if (dom.handBtns) {
      var h;
      for (h = 0; h < dom.handBtns.length; h++) {
        var hb = dom.handBtns[h];
        var hAct = hb.getAttribute("data-hand") === tl.handFilter;
        hb.setAttribute("aria-pressed", hAct ? "true" : "false");
        hb.classList.toggle("is-active", hAct);
      }
    }

    if (dom.waitBtn) {
      dom.waitBtn.setAttribute("aria-pressed", tl.waitMode ? "true" : "false");
      dom.waitBtn.classList.toggle("is-active", tl.waitMode);
      dom.waitBtn.disabled = !hasNotes;
    }

    if (dom.metroBtn) {
      var effBpm = Math.round(track.bpm * tl.speed);
      dom.metroBtn.setAttribute("aria-pressed", tl.metronome ? "true" : "false");
      dom.metroBtn.classList.toggle("is-active", tl.metronome);
      dom.metroBtn.textContent = "Metro \u00b7 " + effBpm;
    }
  }

  // =========================================================================
  // Build Studio DOM Once
  // =========================================================================
  function buildDom() {
    if (dom.root) return dom.root;

    var shell = el("section", "ui-card studio-shell");
    shell.setAttribute("aria-label", "3D Studio Piano");

    // 1. Top Studio Header Bar: Track Picker + Camera POV + MIDI Chip
    var header = el("div", "studio-header");
    var leftGroup = el("div", "studio-header-left");
    var trackSelect = document.createElement("select");
    trackSelect.id = "studio-track-select";
    trackSelect.className = "studio-track-select";
    trackSelect.setAttribute("aria-label", "Select piece or drill");
    trackSelect.addEventListener("change", function () {
      applyTrack(trackSelect.value, false);
    });
    leftGroup.appendChild(trackSelect);
    dom.trackSelect = trackSelect;
    header.appendChild(leftGroup);

    var rightGroup = el("div", "studio-header-right");

    // MIDI Status / Connect Chip (hidden if Web MIDI unsupported)
    if (MidiEngine && MidiEngine.isSupported()) {
      var midiBtn = el("button", "ui-chip studio-midi-chip", "Connect MIDI");
      midiBtn.id = "studio-midi-btn";
      midiBtn.type = "button";
      midiBtn.addEventListener("click", function () {
        MidiEngine.connect();
      });
      rightGroup.appendChild(midiBtn);
      dom.midiBtn = midiBtn;

      var midiSoundBtn = el("button", "ui-chip studio-midi-sound", "Synth On");
      midiSoundBtn.type = "button";
      midiSoundBtn.hidden = true;
      midiSoundBtn.setAttribute("aria-pressed", "true");
      midiSoundBtn.addEventListener("click", function () {
        state.midiLocalAudio = !state.midiLocalAudio;
        midiSoundBtn.textContent = state.midiLocalAudio ? "Synth On" : "Synth Muted";
        midiSoundBtn.setAttribute("aria-pressed", state.midiLocalAudio ? "true" : "false");
      });
      rightGroup.appendChild(midiSoundBtn);
      dom.midiSoundBtn = midiSoundBtn;
    }

    // Camera POV segmented pills
    var camGroup = el("div", "studio-seg-group");
    camGroup.setAttribute("role", "group");
    camGroup.setAttribute("aria-label", "Camera POV");
    var cams = [
      { id: "player", label: "Player" },
      { id: "overhead", label: "Overhead" },
      { id: "side", label: "Side" }
    ];
    dom.camBtns = [];
    var i;
    for (i = 0; i < cams.length; i++) {
      (function (c) {
        var b = el("button", "studio-seg-btn", c.label);
        b.type = "button";
        b.setAttribute("data-cam", c.id);
        b.addEventListener("click", function () { setCameraMode(c.id); });
        camGroup.appendChild(b);
        dom.camBtns.push(b);
      })(cams[i]);
    }
    rightGroup.appendChild(camGroup);
    header.appendChild(rightGroup);
    shell.appendChild(header);

    // 2. 3D Piano Stage Container + HUD Badges
    var stageWrap = el("div", "studio-stage-wrap");
    var stage = el("div", "studio-stage");
    stage.id = "studio-stage";
    stageWrap.appendChild(stage);
    dom.stage = stage;

    // Top HUD overlay row inside stage (pointer-events: none)
    var hudTop = el("div", "studio-hud-top");
    var hudLeft = el("div", "studio-hud-left");
    var hudBar = el("span", "studio-hud-pill tabular", "Bar 1/12");
    dom.hudBarBadge = hudBar;
    var beatDots = el("span", "studio-beat-dots");
    beatDots.setAttribute("aria-hidden", "true");
    dom.beatDots = beatDots;
    var legend = el("span", "studio-hand-legend");
    legend.innerHTML = '<span class="hand-dot is-rh"></span>RH <span class="hand-dot is-lh"></span>LH';
    hudLeft.appendChild(hudBar);
    hudLeft.appendChild(beatDots);
    hudLeft.appendChild(legend);
    hudTop.appendChild(hudLeft);

    var chordBadge = el("div", "studio-chord-badge");
    chordBadge.id = "studio-chord-badge";
    chordBadge.setAttribute("aria-live", "polite");
    dom.chordBadge = chordBadge;
    hudTop.appendChild(chordBadge);
    stageWrap.appendChild(hudTop);

    var waitPill = el("div", "studio-wait-pill");
    waitPill.id = "studio-wait-pill";
    waitPill.hidden = true;
    dom.waitPill = waitPill;
    stageWrap.appendChild(waitPill);

    shell.appendChild(stageWrap);

    // 3. Keyboard Utility Strip (Octave Shift, Range, Key Labels + Tonic, Sustain)
    var keyBar = el("div", "studio-keybar");

    // Octave shift & range
    var octCluster = el("div", "studio-cluster");
    var octDown = el("button", "ui-chip studio-icon-chip", "\u2039");
    octDown.id = "studio-oct-down";
    octDown.type = "button";
    octDown.setAttribute("aria-label", "Shift keyboard down one octave");
    octDown.addEventListener("click", function () { shiftWindow(-1); });
    dom.octDownBtn = octDown;

    var rangeLabel = el("span", "studio-range-label tabular", "C2\u2013C6");
    dom.rangeLabel = rangeLabel;

    var octUp = el("button", "ui-chip studio-icon-chip", "\u203a");
    octUp.id = "studio-oct-up";
    octUp.type = "button";
    octUp.setAttribute("aria-label", "Shift keyboard up one octave");
    octUp.addEventListener("click", function () { shiftWindow(1); });
    dom.octUpBtn = octUp;

    octCluster.appendChild(octDown);
    octCluster.appendChild(rangeLabel);
    octCluster.appendChild(octUp);

    var rangeGroup = el("div", "studio-seg-group");
    rangeGroup.setAttribute("role", "group");
    rangeGroup.setAttribute("aria-label", "Octave range");
    var ranges = [
      { id: "2oct", label: "2 oct" },
      { id: "3oct", label: "3 oct" },
      { id: "4oct", label: "4 oct" },
      { id: "88", label: "88" }
    ];
    dom.rangeBtns = [];
    for (i = 0; i < ranges.length; i++) {
      (function (rg) {
        var b = el("button", "studio-seg-btn", rg.label);
        b.type = "button";
        b.setAttribute("data-range", rg.id);
        b.addEventListener("click", function () { setWindowRange(rg.id); });
        rangeGroup.appendChild(b);
        dom.rangeBtns.push(b);
      })(ranges[i]);
    }
    octCluster.appendChild(rangeGroup);
    keyBar.appendChild(octCluster);

    // Key Labels + Tonic + Sustain
    var rightKeyCluster = el("div", "studio-cluster");
    var labelGroup = el("div", "studio-seg-group");
    labelGroup.setAttribute("role", "group");
    labelGroup.setAttribute("aria-label", "Key labels");
    var lblModes = [
      { id: "off", label: "Off" },
      { id: "ag", label: "A\u2013G" },
      { id: "solfege", label: "Do\u2013Si" }
    ];
    dom.labelBtns = [];
    for (i = 0; i < lblModes.length; i++) {
      (function (lm) {
        var b = el("button", "studio-seg-btn", lm.label);
        b.type = "button";
        b.setAttribute("data-label", lm.id);
        b.addEventListener("click", function () { setLabelMode(lm.id); });
        labelGroup.appendChild(b);
        dom.labelBtns.push(b);
      })(lblModes[i]);
    }
    rightKeyCluster.appendChild(labelGroup);

    var tonicWrap = el("label", "studio-tonic-wrap");
    tonicWrap.hidden = true;
    tonicWrap.appendChild(el("span", "studio-tonic-lbl", "Do ="));
    var tonicSelect = document.createElement("select");
    tonicSelect.id = "studio-tonic-select";
    tonicSelect.className = "studio-tonic-select";
    tonicSelect.setAttribute("aria-label", "Movable Do tonic key");
    for (i = 0; i < Engine.TONIC_OPTIONS.length; i++) {
      var to = Engine.TONIC_OPTIONS[i];
      var opt = document.createElement("option");
      opt.value = to.label;
      opt.textContent = to.label;
      tonicSelect.appendChild(opt);
    }
    tonicSelect.addEventListener("change", function () {
      state.tonic = tonicSelect.value;
      var found = Engine.TONIC_OPTIONS.filter(function (o) { return o.label === state.tonic; })[0];
      state.preferFlats = found ? !!found.preferFlats : false;
      if (state.renderer) state.renderer.setTonic(state.tonic, state.preferFlats);
      updateLiveChordBadge();
      renderSheetStrip(true);
    });
    tonicWrap.appendChild(tonicSelect);
    dom.tonicWrap = tonicWrap;
    dom.tonicSelect = tonicSelect;
    rightKeyCluster.appendChild(tonicWrap);

    var sustainBtn = el("button", "ui-chip studio-sustain-btn", "Sustain");
    sustainBtn.id = "studio-sustain-btn";
    sustainBtn.type = "button";
    sustainBtn.setAttribute("aria-pressed", "false");
    sustainBtn.addEventListener("click", function () {
      if (AudioEngine) AudioEngine.unlock();
      state.sustainButton = !state.sustainButton;
      syncSustain();
    });
    dom.sustainBtn = sustainBtn;
    rightKeyCluster.appendChild(sustainBtn);

    keyBar.appendChild(rightKeyCluster);
    shell.appendChild(keyBar);

    // 4. Falling Notes Transport & Timing Practice Controls
    var dock = el("div", "studio-dock");

    var row1 = el("div", "studio-dock-row");
    var playBtn = el("button", "ui-btn studio-play-btn", "Play");
    playBtn.id = "studio-play-btn";
    playBtn.type = "button";
    playBtn.addEventListener("click", function () {
      setPlaying(!(state.timeline && state.timeline.playing));
    });
    dom.playBtn = playBtn;

    var restartBtn = el("button", "ui-btn ui-btn-ghost studio-restart-btn", "\u21ba");
    restartBtn.id = "studio-restart-btn";
    restartBtn.type = "button";
    restartBtn.setAttribute("aria-label", "Restart track");
    restartBtn.addEventListener("click", function () {
      if (!state.timeline) return;
      clearTrackPressed();
      var startBeat = state.timeline.loop.enabled
        ? (state.timeline.loop.startBar - 1) * state.timeline.track.beatsPerBar
        : 0;
      Engine.seekTimeline(state.timeline, startBeat);
      updateWaitUI([]);
      syncTransportUI();
      renderSheetStrip(true);
      pushFallingNotesToRenderer();
    });

    var seekWrap = el("div", "studio-seek-wrap");
    var scrubber = document.createElement("input");
    scrubber.id = "studio-scrubber";
    scrubber.className = "studio-scrubber";
    scrubber.type = "range";
    scrubber.min = "0";
    scrubber.max = "48";
    scrubber.step = "0.25";
    scrubber.value = "0";
    scrubber.setAttribute("aria-label", "Seek song position");
    scrubber.addEventListener("input", function () {
      if (!state.timeline) return;
      clearTrackPressed();
      Engine.seekTimeline(state.timeline, Number(scrubber.value));
      updateWaitUI([]);
      syncTransportUI();
      renderSheetStrip(false);
      pushFallingNotesToRenderer();
    });
    dom.scrubber = scrubber;

    var timeReadout = el("span", "studio-time-readout tabular", "Bar 1/12 \u00b7 0:00 / 0:43");
    dom.timeReadout = timeReadout;
    seekWrap.appendChild(scrubber);
    seekWrap.appendChild(timeReadout);

    var speedGroup = el("div", "studio-seg-group");
    speedGroup.setAttribute("role", "group");
    speedGroup.setAttribute("aria-label", "Playback speed");
    dom.speedBtns = [];
    var spds = [
      { v: 0.5, label: "0.5\u00d7" },
      { v: 0.75, label: "0.75\u00d7" },
      { v: 1, label: "1\u00d7" }
    ];
    for (i = 0; i < spds.length; i++) {
      (function (sp) {
        var b = el("button", "studio-seg-btn tabular", sp.label);
        b.type = "button";
        b.setAttribute("data-speed", String(sp.v));
        b.addEventListener("click", function () {
          if (!state.timeline) return;
          state.timeline.speed = sp.v;
          syncTransportUI();
        });
        speedGroup.appendChild(b);
        dom.speedBtns.push(b);
      })(spds[i]);
    }

    row1.appendChild(playBtn);
    row1.appendChild(restartBtn);
    row1.appendChild(seekWrap);
    row1.appendChild(speedGroup);
    dock.appendChild(row1);

    // Row 2: Hand Filter, Wait Mode, Metronome, A-B Bar Loop
    var row2 = el("div", "studio-dock-row studio-tools-row");

    var handGroup = el("div", "studio-seg-group");
    handGroup.setAttribute("role", "group");
    handGroup.setAttribute("aria-label", "Hand filter");
    dom.handBtns = [];
    var hands = [
      { id: "both", label: "Both" },
      { id: "right", label: "Right" },
      { id: "left", label: "Left" }
    ];
    for (i = 0; i < hands.length; i++) {
      (function (hd) {
        var b = el("button", "studio-seg-btn", hd.label);
        b.type = "button";
        b.setAttribute("data-hand", hd.id);
        b.addEventListener("click", function () {
          if (!state.timeline) return;
          clearTrackPressed();
          state.timeline.handFilter = hd.id;
          state.timeline.waitPending = null;
          updateWaitUI([]);
          syncTransportUI();
          pushFallingNotesToRenderer();
        });
        handGroup.appendChild(b);
        dom.handBtns.push(b);
      })(hands[i]);
    }
    row2.appendChild(handGroup);

    var waitBtn = el("button", "ui-chip studio-toggle-chip", "Wait Mode");
    waitBtn.id = "studio-wait-btn";
    waitBtn.type = "button";
    waitBtn.setAttribute("aria-pressed", "false");
    waitBtn.addEventListener("click", function () {
      if (!state.timeline) return;
      state.timeline.waitMode = !state.timeline.waitMode;
      if (!state.timeline.waitMode) {
        state.timeline.waitPending = null;
        updateWaitUI([]);
      }
      syncTransportUI();
    });
    dom.waitBtn = waitBtn;
    row2.appendChild(waitBtn);

    var metroBtn = el("button", "ui-chip studio-toggle-chip tabular", "Metro \u00b7 66");
    metroBtn.id = "studio-metro-btn";
    metroBtn.type = "button";
    metroBtn.setAttribute("aria-pressed", "false");
    metroBtn.addEventListener("click", function () {
      if (!state.timeline) return;
      if (AudioEngine) AudioEngine.unlock();
      state.timeline.metronome = !state.timeline.metronome;
      syncTransportUI();
    });
    dom.metroBtn = metroBtn;
    row2.appendChild(metroBtn);

    var loopBtn = el("button", "ui-chip studio-toggle-chip tabular", "A\u2013B Loop");
    loopBtn.id = "studio-loop-btn";
    loopBtn.type = "button";
    loopBtn.setAttribute("aria-pressed", "false");
    loopBtn.addEventListener("click", function () {
      if (!state.timeline) return;
      var curBar = Engine.barBeatAt(state.timeline.beat, state.timeline.track.beatsPerBar).bar;
      var nextEnabled = !state.timeline.loop.enabled;
      var maxB = Math.max(1, state.timeline.track.totalBars || 1);
      var startB = nextEnabled ? Math.min(curBar, maxB) : state.timeline.loop.startBar;
      var endB = nextEnabled ? Math.min(startB + 3, maxB) : state.timeline.loop.endBar;
      Engine.setLoopRange(state.timeline, nextEnabled, startB, endB);
      syncLoopUI();
      syncTransportUI();
    });
    dom.loopBtn = loopBtn;
    row2.appendChild(loopBtn);

    // Compact A-B bar steppers (visible when A-B loop is active)
    var loopControls = el("div", "studio-loop-steppers");
    loopControls.hidden = true;
    function makeStepper(prefix, onDelta) {
      var wrap = el("div", "studio-stepper");
      var minus = el("button", "studio-step-btn", "\u2212");
      minus.type = "button";
      minus.setAttribute("aria-label", prefix + " minus one bar");
      minus.addEventListener("click", function () { onDelta(-1); });
      var val = el("span", "studio-step-val tabular", "Bar 1");
      var plus = el("button", "studio-step-btn", "+");
      plus.type = "button";
      plus.setAttribute("aria-label", prefix + " plus one bar");
      plus.addEventListener("click", function () { onDelta(1); });
      wrap.appendChild(minus);
      wrap.appendChild(val);
      wrap.appendChild(plus);
      return { wrap: wrap, val: val };
    }
    var stA = makeStepper("Loop start", function (d) {
      if (!state.timeline) return;
      Engine.setLoopRange(state.timeline, true, state.timeline.loop.startBar + d, state.timeline.loop.endBar);
      syncLoopUI();
    });
    var stB = makeStepper("Loop end", function (d) {
      if (!state.timeline) return;
      Engine.setLoopRange(state.timeline, true, state.timeline.loop.startBar, state.timeline.loop.endBar + d);
      syncLoopUI();
    });
    dom.loopStartVal = stA.val;
    dom.loopEndVal = stB.val;
    loopControls.appendChild(el("span", "studio-loop-tag", "A"));
    loopControls.appendChild(stA.wrap);
    loopControls.appendChild(el("span", "studio-loop-tag", "B"));
    loopControls.appendChild(stB.wrap);
    dom.loopControls = loopControls;
    row2.appendChild(loopControls);

    dock.appendChild(row2);

    // Quick section jump strip
    var sectionsRow = el("div", "studio-sections-row");
    sectionsRow.hidden = true;
    dom.sectionsRow = sectionsRow;
    dock.appendChild(sectionsRow);

    shell.appendChild(dock);

    // 5. Synced Current-Bar Sheet Strip
    var sheetStrip = el("div", "studio-sheet-strip");
    sheetStrip.id = "studio-sheet-strip";
    var sheetHead = el("div", "studio-sheet-head");
    var sheetLabel = el("p", "studio-sheet-label tabular", "Bar 1");
    dom.sheetLabel = sheetLabel;
    var openSheetBtn = el("button", "ui-chip studio-sheet-jump", "Sheet + Video");
    openSheetBtn.type = "button";
    openSheetBtn.hidden = true;
    openSheetBtn.addEventListener("click", function () {
      if (typeof state.onOpenSheetVideo === "function") state.onOpenSheetVideo();
    });
    dom.openSheetBtn = openSheetBtn;
    sheetHead.appendChild(sheetLabel);
    sheetHead.appendChild(openSheetBtn);
    sheetStrip.appendChild(sheetHead);

    var sheetBody = el("div", "studio-sheet-body");
    dom.sheetBody = sheetBody;
    sheetStrip.appendChild(sheetBody);
    dom.sheetStrip = sheetStrip;
    shell.appendChild(sheetStrip);

    // Subtle desktop keyboard hint line
    var kbdHint = el("p", "studio-kbd-hint muted", "Keyboard: Z\u2013M (lower) \u00b7 Q\u2013P (upper) \u00b7 [ / ] octave \u00b7 Space sustain");
    shell.appendChild(kbdHint);

    dom.root = shell;
    return shell;
  }

  // =========================================================================
  // Main Animation & Transport Loop
  // =========================================================================
  function tick(nowMs) {
    if (!state.mounted) {
      state.rafId = 0;
      return;
    }
    state.rafId = root.requestAnimationFrame(tick);

    var dt = state.lastFrameMs ? (nowMs - state.lastFrameMs) / 1000 : 0.016;
    state.lastFrameMs = nowMs;
    if (dt > 0.1) dt = 0.1;

    if (state.timeline && state.timeline.playing) {
      var step = Engine.stepTimeline(state.timeline, dt);
      var i;
      // Play metronome click on beat crossings
      if (step.metronome && AudioEngine) {
        AudioEngine.playMetronomeClick(step.metronome.isDownbeat);
      }
      // Note offs
      for (i = 0; i < step.noteOffs.length; i++) {
        var noff = step.noteOffs[i];
        var entry = state.trackPressed[noff.midi];
        if (entry) {
          entry.count -= 1;
          if (entry.count <= 0) {
            delete state.trackPressed[noff.midi];
            if (AudioEngine) AudioEngine.noteOff(noff.midi, "track");
          }
          updateKeyVisual(noff.midi);
        }
      }
      // Note ons (only play audio automatically when not waiting)
      for (i = 0; i < step.noteOns.length; i++) {
        var non = step.noteOns[i];
        if (!state.trackPressed[non.midi]) {
          state.trackPressed[non.midi] = { count: 0, hand: non.hand, vel: non.vel };
        }
        state.trackPressed[non.midi].count += 1;
        state.trackPressed[non.midi].hand = non.hand;
        state.trackPressed[non.midi].vel = non.vel;
        if (AudioEngine) AudioEngine.noteOn(non.midi, non.vel, "track");
        updateKeyVisual(non.midi);
      }

      if (step.waitingFor && step.waitingFor.length) {
        updateWaitUI(step.waitingFor);
      }
      if (step.ended) {
        clearTrackPressed();
      }

      pushFallingNotesToRenderer();
      syncTransportUI();
      renderSheetStrip(false);
      if (step.noteOns.length || step.noteOffs.length) updateLiveChordBadge();
    }

    if (state.renderer) {
      state.renderer.render(dt);
    }
  }

  function startLoop() {
    if (state.rafId) return;
    state.lastFrameMs = 0;
    state.rafId = root.requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (state.rafId) {
      root.cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
  }

  // =========================================================================
  // Global Listeners: Theme Sync, Resize, QWERTY Keyboard, Web MIDI
  // =========================================================================
  var globalBound = false;
  function bindGlobalListeners() {
    if (globalBound) return;
    globalBound = true;

    function syncTheme() {
      if (state.renderer) {
        state.renderer.setTheme(isDark() ? "dark" : "light");
      }
    }

    document.addEventListener("dong-ui-themechange", syncTheme);

    // Also watch html class directly so manual/test html.dark toggles update 3D lighting immediately
    if (typeof MutationObserver === "function") {
      var mo = new MutationObserver(syncTheme);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    }

    // Resize observer
    var resizeTimer = 0;
    root.addEventListener("resize", function () {
      if (!state.mounted) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (state.renderer) state.renderer.resize();
      }, 60);
    });

    // QWERTY 2-row piano input
    function isTypingTarget(target) {
      if (!target || !target.tagName) return false;
      var tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    }

    root.addEventListener("keydown", function (ev) {
      if (!state.mounted) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (isTypingTarget(ev.target)) return;

      if (ev.code === "Space") {
        // Don't hijack Space when focused on a button
        if (ev.target && ev.target.tagName === "BUTTON") return;
        ev.preventDefault();
        if (!state.sustainSpace) {
          state.sustainSpace = true;
          syncSustain();
        }
        return;
      }

      if (ev.code === "BracketLeft") {
        ev.preventDefault();
        state.qwertyOctave = Math.max(1, state.qwertyOctave - 1);
        if (state.renderer) state.renderer.setQwertyOctave(state.qwertyOctave);
        shiftWindow(-1);
        return;
      }
      if (ev.code === "BracketRight") {
        ev.preventDefault();
        state.qwertyOctave = Math.min(6, state.qwertyOctave + 1);
        if (state.renderer) state.renderer.setQwertyOctave(state.qwertyOctave);
        shiftWindow(1);
        return;
      }

      if (ev.repeat) return;
      var midi = Engine.qwertyCodeToMidi(ev.code, state.qwertyOctave);
      if (midi !== null) {
        ev.preventDefault();
        state.qwertyDown[ev.code] = midi;
        handleUserNoteOn(midi, 0.84, "qwerty");
      }
    });

    root.addEventListener("keyup", function (ev) {
      if (ev.code === "Space" && state.sustainSpace) {
        state.sustainSpace = false;
        syncSustain();
        return;
      }
      if (Object.prototype.hasOwnProperty.call(state.qwertyDown, ev.code)) {
        var midi = state.qwertyDown[ev.code];
        delete state.qwertyDown[ev.code];
        handleUserNoteOff(midi, "qwerty");
      }
    });

    root.addEventListener("blur", function () {
      var code;
      for (code in state.qwertyDown) {
        if (Object.prototype.hasOwnProperty.call(state.qwertyDown, code)) {
          handleUserNoteOff(state.qwertyDown[code], "qwerty");
          delete state.qwertyDown[code];
        }
      }
      if (state.sustainSpace) {
        state.sustainSpace = false;
        syncSustain();
      }
    });

    // Configure Web MIDI callbacks
    if (MidiEngine) {
      MidiEngine.configure({
        onNoteOn: function (midi, vel) {
          if (!state.mounted) return;
          handleUserNoteOn(midi, vel, "midi");
        },
        onNoteOff: function (midi) {
          if (!state.mounted) return;
          handleUserNoteOff(midi, "midi");
        },
        onSustain: function (active) {
          if (!state.mounted) return;
          state.sustainMidi = !!active;
          syncSustain();
        },
        onStatus: function (info) {
          if (!dom.midiBtn) return;
          if (info.state === "connected") {
            dom.midiBtn.textContent = "MIDI \u00b7 " + (info.devices[0] || "Connected");
            dom.midiBtn.classList.add("is-connected");
            if (dom.midiSoundBtn) dom.midiSoundBtn.hidden = false;
          } else if (info.state === "ready") {
            dom.midiBtn.textContent = "MIDI Ready";
            dom.midiBtn.classList.add("is-connected");
            if (dom.midiSoundBtn) dom.midiSoundBtn.hidden = false;
          } else if (info.state === "connecting") {
            dom.midiBtn.textContent = "Connecting\u2026";
          } else {
            dom.midiBtn.textContent = "Connect MIDI";
            dom.midiBtn.classList.remove("is-connected");
            if (dom.midiSoundBtn) dom.midiSoundBtn.hidden = true;
          }
        }
      });
    }
  }

  function ensureRenderer() {
    if (state.renderer || state.rendererReady) return;
    state.rendererReady = true;
    RendererFactory.create(dom.stage, {
      onKeyDown: function (midi, vel, src) { handleUserNoteOn(midi, vel, src || "touch"); },
      onKeyUp: function (midi, src) { handleUserNoteOff(midi, src || "touch"); }
    }).then(function (inst) {
      state.renderer = inst;
      if (!inst) return;
      inst.setTheme(isDark() ? "dark" : "light");
      inst.setCameraMode(state.cameraMode);
      inst.setWindow(state.windowRange);
      inst.setLabelMode(state.labelMode);
      inst.setTonic(state.tonic, state.preferFlats);
      inst.resize();
      pushFallingNotesToRenderer();
      inst.render(0.016);
    });
  }

  // =========================================================================
  // Public Mount / Unmount / Pause API
  // =========================================================================
  function mount(slotEl, opts) {
    if (!slotEl || !Engine) return;
    bindGlobalListeners();
    var o = opts && typeof opts === "object" ? opts : {};

    var shell = buildDom();
    if (!state.windowRange) {
      var defRange = Engine.defaultRangeForWidth(root.innerWidth || 1024);
      state.windowRange = Engine.createOctaveWindow(defRange);
    }

    state.context = o.context === "piece" ? "piece" : "home";
    state.piece = o.piece || null;
    state.onOpenSheetVideo = typeof o.onOpenSheetVideo === "function" ? o.onOpenSheetVideo : null;
    state.getLineImageUrl = typeof o.getLineImageUrl === "function" ? o.getLineImageUrl : null;

    if (shell.parentNode !== slotEl) {
      while (slotEl.firstChild) slotEl.removeChild(slotEl.firstChild);
      slotEl.appendChild(shell);
    }
    state.slot = slotEl;
    state.mounted = true;

    syncCameraUI();
    syncWindowUI();
    syncLabelUI();
    syncSustain();
    updateLiveChordBadge();

    loadCatalog().then(function (map) {
      if (!state.mounted) return;
      if (state.context === "piece" && state.piece && map[state.piece.id]) {
        if (state.trackId !== state.piece.id || !state.timeline) {
          applyTrack(state.piece.id, false);
        } else {
          renderSheetStrip(true);
        }
      } else if (!state.timeline) {
        applyTrack(state.trackId, false);
      } else {
        renderSheetStrip(true);
        pushFallingNotesToRenderer();
      }
    });

    ensureRenderer();
    if (state.renderer) {
      state.renderer.setTheme(isDark() ? "dark" : "light");
      // Defer resize slightly so layout measurements reflect the new container
      root.requestAnimationFrame(function () {
        if (state.renderer && state.mounted) {
          state.renderer.resize();
          pushFallingNotesToRenderer();
          state.renderer.render(0.016);
        }
      });
    }
    startLoop();
  }

  function unmount() {
    if (!state.mounted) return;
    setPlaying(false);
    state.mounted = false;
    stopLoop();
  }

  function pause() {
    setPlaying(false);
  }

  function hasTrack(pieceId) {
    return !!(catalog && catalog[pieceId]);
  }

  function resize() {
    if (state.renderer && state.mounted) {
      state.renderer.resize();
      state.renderer.render(0.016);
    }
  }

  root.PianoStudioUi = {
    mount: mount,
    unmount: unmount,
    pause: pause,
    resize: resize,
    hasTrack: hasTrack,
    loadCatalog: loadCatalog,
    // Expose clean test/debug introspection hooks
    getState: function () {
      return {
        mounted: state.mounted,
        rendererMode: state.renderer ? state.renderer.mode : "loading",
        trackId: state.trackId,
        cameraMode: state.cameraMode,
        labelMode: state.labelMode,
        tonic: state.tonic,
        window: state.windowRange,
        playing: !!(state.timeline && state.timeline.playing),
        waitMode: !!(state.timeline && state.timeline.waitMode),
        beat: state.timeline ? state.timeline.beat : 0
      };
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
