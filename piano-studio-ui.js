(function (root) {
  "use strict";

  var Engine = root.PianoStudioEngine;
  var AudioEngine = root.PianoAudio;
  var MidiEngine = root.PianoMidi;
  var MidiParser = root.MidiFileParser;
  var RendererFactory = root.Piano3DRenderer;

  var TRACKS_URL = "data/tracks.json";
  var LAYOUT_URL = "data/score-layout.json";
  var REPERTOIRE_IDS = {
    "river-flows-in-you": true,
    "comptine-d-un-autre-ete": true,
    "nuvole-bianche": true,
    "the-entertainer": true
  };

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
    onOpenPieceTab: null,
    hasPiece: null,
    getLineImageUrl: null,
    renderer: null,
    rendererReady: false,
    resizeObserver: null,
    rafId: 0,
    lastFrameMs: 0,

    // View, audio & keyboard options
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
    midiConnected: false,
    volume: 0.85,
    muted: false,
    showLiveStaff: false,

    // UI overlays
    settingsOpen: false,
    fullscreen: false,
    nativeFullscreen: false,
    customTrackIds: [],
    customSeq: 0,

    // Track & transport
    trackId: "river-flows-in-you",
    timeline: null,

    // Live pressed keys per source
    userPressed: {},   // midi -> { touch, qwerty, midi, vel }
    trackPressed: {},  // midi -> { hand, count, vel }
    qwertyDown: {},    // code -> midi
    lastSheetBar: -1,
    lastSheetTrack: ""
  };

  var dom = {};

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function makeIcon(paths, size) {
    var ns = "http://www.w3.org/2000/svg";
    var s = size || 18;
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(s));
    svg.setAttribute("height", String(s));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = paths;
    return svg;
  }

  var ICONS = {
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    expand: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
    compress: '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    play: '<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    volume: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    muted: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>'
  };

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
        map["free-play"] = Engine.normalizeTrack({
          id: "free-play",
          title: "Free Play Studio",
          category: "free",
          coverage: "Open keyboard",
          notes: []
        });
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
    for (i = 0; i < state.customTrackIds.length; i++) {
      var cid = state.customTrackIds[i];
      if (catalog[cid] && !seen[cid]) {
        list.push(catalog[cid]);
        seen[cid] = true;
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

  function syncAudioUI() {
    if (AudioEngine) {
      AudioEngine.setVolume(state.volume);
      AudioEngine.setMuted(state.muted);
    }
    if (dom.volumeSlider) {
      dom.volumeSlider.value = String(Math.round(state.volume * 100));
    }
    if (dom.volumeVal) {
      dom.volumeVal.textContent = state.muted ? "Muted" : Math.round(state.volume * 100) + "%";
    }
    if (dom.muteBtn) {
      dom.muteBtn.setAttribute("aria-pressed", state.muted ? "true" : "false");
      dom.muteBtn.setAttribute("aria-label", state.muted ? "Unmute piano audio" : "Mute piano audio");
      dom.muteBtn.classList.toggle("is-active", state.muted);
      dom.muteBtn.innerHTML = "";
      dom.muteBtn.appendChild(makeIcon(state.muted ? ICONS.muted : ICONS.volume, 18));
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
    // Hide completely when idle so the 3D stage stays calm and unobstructed
    if (!active.length) {
      dom.chordBadge.hidden = true;
      dom.chordBadge.innerHTML = "";
      return;
    }
    var info = Engine.detectChord(active, state.preferFlats, state.tonic);
    dom.chordBadge.hidden = false;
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
    dom.waitPill.textContent = "Play " + names.join(" + ");
    dom.waitPill.hidden = false;
  }

  function setPlaying(shouldPlay) {
    if (!state.timeline) return;
    if (shouldPlay) {
      if (AudioEngine) AudioEngine.unlock();
      if (state.timeline.track.totalBeats > 0 && state.timeline.beat >= state.timeline.track.totalBeats - 0.05) {
        Engine.seekTimeline(
          state.timeline,
          state.timeline.loop.enabled
            ? (state.timeline.loop.startBar - 1) * state.timeline.track.beatsPerBar
            : 0
        );
      }
      state.timeline.playing = true;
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

  function toggleWaitMode() {
    if (!state.timeline || state.timeline.track.totalBeats <= 0) return;
    state.timeline.waitMode = !state.timeline.waitMode;
    if (!state.timeline.waitMode) {
      state.timeline.waitPending = null;
      updateWaitUI([]);
    }
    syncTransportUI();
  }

  function showMidiError(msg) {
    if (!dom.midiError || !dom.midiErrorText) return;
    if (!msg) {
      dom.midiError.hidden = true;
      dom.midiErrorText.textContent = "";
      return;
    }
    dom.midiErrorText.textContent = String(msg);
    dom.midiError.hidden = false;
  }

  function readFileArrayBuffer(file) {
    if (file && typeof file.arrayBuffer === "function") {
      return file.arrayBuffer();
    }
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error("Could not read file.")); };
      reader.readAsArrayBuffer(file);
    });
  }

  function handleMidiFile(file) {
    if (!file) return;
    if (!MidiParser || typeof MidiParser.midiToTrack !== "function") {
      showMidiError("MIDI file parser is unavailable.");
      return;
    }
    var name = String(file.name || "Untitled.mid");
    if (file.size && file.size > 8 * 1024 * 1024) {
      showMidiError("MIDI file is too large (max 8 MB).");
      return;
    }
    readFileArrayBuffer(file).then(function (buf) {
      var rawTrack = MidiParser.midiToTrack(buf, { filename: name });
      var norm = Engine.normalizeTrack(rawTrack);
      if (!norm.notes || !norm.notes.length) {
        throw new Error("No playable piano notes found in \"" + name + "\".");
      }
      state.customSeq += 1;
      var baseName = name.replace(/\.(mid|midi)$/i, "").trim() || "Track " + state.customSeq;
      var id = "custom-midi-" + state.customSeq + "-" + baseName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
      norm.id = id;
      norm.category = "custom";
      norm.source = "custom-midi";
      norm.title = "MIDI: " + baseName;
      norm.composer = "";
      norm.coverage = "Custom MIDI \u00b7 " + norm.totalBars + (norm.totalBars === 1 ? " bar" : " bars") + " \u00b7 " + norm.notes.length.toLocaleString() + " notes";

      if (!catalog) catalog = {};
      catalog[id] = norm;
      state.customTrackIds.push(id);
      showMidiError("");
      populateTrackSelect();
      applyTrack(id, false);
      setSettingsOpen(false);
    }).catch(function (err) {
      var msg = (err && err.message) ? err.message : "Could not parse MIDI file.";
      showMidiError("Could not load \"" + name + "\": " + msg);
    });
  }

  function applyTrack(trackId, autoPlay) {
    var track = (catalog && catalog[trackId]) || (catalog && catalog["river-flows-in-you"]) || Engine.normalizeTrack({ id: "free-play", title: "Free Play Studio", category: "free", notes: [] });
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

    state.tonic = track.key || "C";
    state.preferFlats = !!track.preferFlats;
    if (dom.tonicSelect) dom.tonicSelect.value = state.tonic;
    if (state.renderer) state.renderer.setTonic(state.tonic, state.preferFlats);

    if (dom.trackSelect && dom.trackSelect.value !== track.id) {
      dom.trackSelect.value = track.id;
    }

    Engine.seekTimeline(state.timeline, 0);
    if (autoPlay) setPlaying(true);

    updateWaitUI([]);
    syncCoverageUI();
    syncSectionsUI();
    syncLoopUI();
    syncPieceLinksUI();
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
  // Settings Drawer & Full-Screen Controllers
  // =========================================================================
  function setSettingsOpen(open) {
    var next = !!open;
    if (state.settingsOpen === next) return;
    state.settingsOpen = next;
    if (dom.settingsBackdrop) dom.settingsBackdrop.hidden = !next;
    if (dom.settingsDrawer) {
      dom.settingsDrawer.hidden = !next;
      dom.settingsDrawer.setAttribute("aria-hidden", next ? "false" : "true");
    }
    if (dom.settingsBtn) {
      dom.settingsBtn.setAttribute("aria-expanded", next ? "true" : "false");
      dom.settingsBtn.classList.toggle("is-active", next);
    }
    document.documentElement.classList.toggle("studio-drawer-open", next);
    if (next && dom.settingsCloseBtn) {
      try { dom.settingsCloseBtn.focus({ preventScroll: true }); } catch (e) {}
    } else if (!next && dom.settingsBtn && state.mounted) {
      try { dom.settingsBtn.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function scheduleStageResize() {
    if (!state.renderer || !state.mounted) return;
    root.requestAnimationFrame(function () {
      if (state.renderer && state.mounted) {
        state.renderer.resize();
        pushFallingNotesToRenderer();
        state.renderer.render(0.016);
      }
    });
    setTimeout(function () {
      if (state.renderer && state.mounted) {
        state.renderer.resize();
        pushFallingNotesToRenderer();
        state.renderer.render(0.016);
      }
    }, 120);
  }

  function getNativeFullscreenEl() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function enterFullscreen() {
    if (!dom.stageWrap || state.fullscreen) return;
    setSettingsOpen(false);
    state.fullscreen = true;
    dom.stageWrap.classList.add("is-fullscreen");
    document.documentElement.classList.add("studio-fs-active");
    if (dom.fsPill) dom.fsPill.hidden = false;
    if (dom.fullscreenBtn) {
      dom.fullscreenBtn.setAttribute("aria-pressed", "true");
    }

    // Attempt native browser Fullscreen API; fixed-position viewport overlay works seamlessly as fallback on iOS/Android
    var req = dom.stageWrap.requestFullscreen || dom.stageWrap.webkitRequestFullscreen;
    if (typeof req === "function") {
      try {
        var res = req.call(dom.stageWrap);
        if (res && typeof res.then === "function") {
          res.then(function () {
            state.nativeFullscreen = true;
            scheduleStageResize();
          }).catch(function () {
            state.nativeFullscreen = false;
          });
        }
      } catch (e) {
        state.nativeFullscreen = false;
      }
    }

    syncTransportUI();
    scheduleStageResize();
  }

  function exitFullscreen() {
    if (!state.fullscreen) return;
    state.fullscreen = false;
    var wasNative = state.nativeFullscreen || (getNativeFullscreenEl() === dom.stageWrap);
    state.nativeFullscreen = false;

    if (dom.stageWrap) dom.stageWrap.classList.remove("is-fullscreen");
    document.documentElement.classList.remove("studio-fs-active");
    if (dom.fsPill) dom.fsPill.hidden = true;
    if (dom.fullscreenBtn) {
      dom.fullscreenBtn.setAttribute("aria-pressed", "false");
    }

    if (wasNative && getNativeFullscreenEl()) {
      var exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      if (typeof exitFn === "function") {
        try {
          var res = exitFn.call(document);
          if (res && typeof res.catch === "function") {
            res.catch(function () {});
          }
        } catch (e) {}
      }
    }

    syncTransportUI();
    scheduleStageResize();
  }

  function toggleFullscreen() {
    if (state.fullscreen) exitFullscreen();
    else enterFullscreen();
  }

  // =========================================================================
  // Synced Current-Bar Sheet Strip (SVG Grand Staff + Optional GitHub Score PNG)
  // =========================================================================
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

    var stepPx = 3.0;
    var trebleBaseStep = 30;
    var trebleBaseY = 40;
    var bassBaseStep = 18;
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

    addLine(leftPad, 16, leftPad, 90, "staff-barline");
    if (nextBar) addLine(leftPad + barW, 16, leftPad + barW, 90, "staff-barline");
    addLine(W - rightPad, 16, W - rightPad, 90, "staff-barline");

    function renderBarNotes(bNum, xStart, widthPx) {
      var lbl = document.createElementNS(ns, "text");
      lbl.setAttribute("x", xStart + 6);
      lbl.setAttribute("y", 11);
      lbl.setAttribute("class", "staff-barnum");
      lbl.textContent = "Bar " + bNum;
      svg.appendChild(lbl);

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

        if (st === 28) addLine(nx - 6, ny, nx + 6, ny, "staff-ledger");

        var pc = ((n.midi % 12) + 12) % 12;
        if (SHARP_PC[pc]) {
          var acc = document.createElementNS(ns, "text");
          acc.setAttribute("x", nx - 8);
          acc.setAttribute("y", ny + 3);
          acc.setAttribute("class", "staff-acc");
          acc.textContent = preferFlats ? "\u266d" : "\u266f";
          svg.appendChild(acc);
        }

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
    if (nextBar) renderBarNotes(nextBar, leftPad + barW, barW);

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
      var m = String(ln.bars).match(/(\d+)\s*[-\u2013]\s*(\d+)/);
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
    if (!state.showLiveStaff || !track.totalBars) {
      dom.sheetStrip.hidden = true;
      return;
    }
    dom.sheetStrip.hidden = false;

    var bb = Engine.barBeatAt(state.timeline.beat, track.beatsPerBar);
    var barNum = Math.min(track.totalBars, bb.bar);
    var beatFracInBar = (state.timeline.beat - (barNum - 1) * track.beatsPerBar) / track.beatsPerBar;

    if (dom.sheetLabel) {
      var lineInfo = findLineForBar(state.piece, barNum);
      var prefix = lineInfo ? "Line " + lineInfo.line.n + " (Bars " + lineInfo.line.bars + ") \u00b7 " : "";
      dom.sheetLabel.textContent = prefix + "Bar " + barNum + " of " + track.totalBars + " \u00b7 Beat " + bb.beatInBar;
    }

    if (forceRebuild || state.lastSheetBar !== barNum || state.lastSheetTrack !== track.id) {
      state.lastSheetBar = barNum;
      state.lastSheetTrack = track.id;
      if (dom.sheetBody) {
        dom.sheetBody.innerHTML = "";
        var lineInfo2 = findLineForBar(state.piece, barNum);
        var imgUrl = (lineInfo2 && typeof state.getLineImageUrl === "function")
          ? state.getLineImageUrl(lineInfo2.line.image)
          : "";
        var layoutPiece = scoreLayout && state.piece ? scoreLayout[state.piece.id] : null;
        var layoutLine = layoutPiece && lineInfo2 && layoutPiece.lines ? layoutPiece.lines[lineInfo2.index] : null;

        if (imgUrl && layoutLine && Array.isArray(layoutLine.barlines)) {
          var wrap = el("div", "studio-score-img-wrap");
          var img = document.createElement("img");
          img.className = "studio-score-img";
          img.src = imgUrl;
          img.alt = "Line " + lineInfo2.line.n + " bars " + lineInfo2.line.bars;
          wrap.appendChild(img);
          var barIdxInLine = barNum - lineInfo2.startBar;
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
    var customGroup = document.createElement("optgroup");
    customGroup.label = "Custom MIDI";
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
      else if (t.category === "custom") customGroup.appendChild(opt);
      else drillsGroup.appendChild(opt);
    }
    dom.trackSelect.appendChild(piecesGroup);
    if (customGroup.children.length) dom.trackSelect.appendChild(customGroup);
    dom.trackSelect.appendChild(drillsGroup);
    dom.trackSelect.value = state.trackId;
  }

  function syncCoverageUI() {
    if (!dom.coverageChip || !state.timeline) return;
    var track = state.timeline.track;
    var cov = track.coverage || (track.totalBars ? ("Bars 1\u2013" + track.totalBars) : "Free Play");
    var metaParts = [cov];
    if (track.bpm) metaParts.push(Math.round(track.bpm) + " BPM");
    if (track.key) metaParts.push("Key " + track.key);
    dom.coverageChip.textContent = metaParts.join(" \u00b7 ");
  }

  function syncPieceLinksUI() {
    if (!dom.pieceLinks) return;
    var hasPieceMatch = typeof state.hasPiece === "function"
      ? state.hasPiece(state.trackId)
      : !!REPERTOIRE_IDS[state.trackId];
    var isHomeRepertoire = state.context === "home" && hasPieceMatch && typeof state.onOpenPieceTab === "function";
    dom.pieceLinks.hidden = !isHomeRepertoire;
  }

  function syncSettingsIndicator() {
    if (!dom.settingsDot || !state.timeline) return;
    var tl = state.timeline;
    var customized = !!(
      tl.loop.enabled ||
      tl.metronome ||
      tl.handFilter !== "both" ||
      Math.abs(tl.speed - 1) > 0.01 ||
      state.showLiveStaff ||
      state.midiConnected ||
      state.muted
    );
    dom.settingsDot.hidden = !customized;
  }

  function syncCameraUI() {
    if (dom.camBtns) {
      var i;
      for (i = 0; i < dom.camBtns.length; i++) {
        var b = dom.camBtns[i];
        var active = b.getAttribute("data-cam") === state.cameraMode;
        b.setAttribute("aria-pressed", active ? "true" : "false");
        b.classList.toggle("is-active", active);
      }
    }
    if (dom.freeCamHint) {
      dom.freeCamHint.hidden = state.cameraMode !== "side";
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

  function syncStaffToggleUI() {
    if (!dom.staffToggleBtn) return;
    dom.staffToggleBtn.setAttribute("aria-pressed", state.showLiveStaff ? "true" : "false");
    dom.staffToggleBtn.classList.toggle("is-active", state.showLiveStaff);
    dom.staffToggleBtn.textContent = state.showLiveStaff ? "Live Grand Staff: On" : "Live Grand Staff: Off";
    syncSettingsIndicator();
  }

  function syncSectionsUI() {
    if (!dom.sectionsWrap || !dom.sectionsRow || !state.timeline) return;
    dom.sectionsRow.innerHTML = "";
    var secs = state.timeline.track.sections || [];
    if (!secs.length) {
      dom.sectionsWrap.hidden = true;
      return;
    }
    dom.sectionsWrap.hidden = false;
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
    syncSettingsIndicator();
  }

  function renderPlayButtonContent(btn, isPlaying) {
    if (!btn) return;
    btn.setAttribute("aria-pressed", isPlaying ? "true" : "false");
    btn.innerHTML = "";
    btn.appendChild(makeIcon(isPlaying ? ICONS.pause : ICONS.play, 16));
    btn.appendChild(el("span", "", isPlaying ? "Pause" : "Play"));
  }

  function syncTransportUI() {
    if (!state.timeline) return;
    var tl = state.timeline;
    var track = tl.track;
    var hasNotes = track.totalBeats > 0;

    renderPlayButtonContent(dom.playBtn, tl.playing);
    renderPlayButtonContent(dom.fsPlayBtn, tl.playing);

    if (dom.scrubber) {
      dom.scrubber.max = String(Math.max(1, track.totalBeats));
      dom.scrubber.value = String(Math.min(track.totalBeats, tl.beat));
      dom.scrubber.disabled = !hasNotes;
    }

    var bb = Engine.barBeatAt(tl.beat, track.beatsPerBar);
    var liveBpm = typeof Engine.bpmAtBeat === "function" ? Engine.bpmAtBeat(track, tl.beat) : track.bpm;
    var effBpm = Math.round(liveBpm * tl.speed);
    var curSec = Engine.beatToSeconds(tl.beat, track.bpm, track.tempoMap, tl.speed);
    var totSec = Engine.beatToSeconds(track.totalBeats, track.bpm, track.tempoMap, tl.speed);

    if (dom.timeReadout) {
      if (!hasNotes) {
        dom.timeReadout.textContent = "Free Play";
      } else {
        var barTxt = "Bar " + Math.min(track.totalBars, bb.bar) + "/" + track.totalBars;
        var loopTxt = tl.loop.enabled ? " \u00b7 Loop " + tl.loop.startBar + "\u2013" + tl.loop.endBar : "";
        dom.timeReadout.textContent = barTxt + " \u00b7 " + formatClock(curSec) + " / " + formatClock(totSec) + loopTxt;
      }
    }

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
    if (dom.fsWaitBtn) {
      dom.fsWaitBtn.setAttribute("aria-pressed", tl.waitMode ? "true" : "false");
      dom.fsWaitBtn.classList.toggle("is-active", tl.waitMode);
      dom.fsWaitBtn.disabled = !hasNotes;
    }

    if (dom.metroBtn) {
      dom.metroBtn.setAttribute("aria-pressed", tl.metronome ? "true" : "false");
      dom.metroBtn.classList.toggle("is-active", tl.metronome);
      dom.metroBtn.textContent = "Metronome \u00b7 " + effBpm + " BPM";
    }

    syncSettingsIndicator();
  }

  // =========================================================================
  // Build Settings Drawer (Mounted Once on document.body)
  // =========================================================================
  function buildSettingsDrawer() {
    if (dom.settingsDrawer) return;

    var backdrop = el("div", "studio-drawer-backdrop");
    backdrop.id = "studio-settings-backdrop";
    backdrop.hidden = true;
    backdrop.addEventListener("click", function () {
      setSettingsOpen(false);
    });
    dom.settingsBackdrop = backdrop;

    var drawer = el("div", "studio-drawer");
    drawer.id = "studio-settings-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-label", "Studio settings");
    drawer.setAttribute("aria-hidden", "true");
    drawer.hidden = true;

    // Grab handle (visible on mobile bottom-sheet)
    drawer.appendChild(el("div", "studio-drawer-handle"));

    // Drawer header
    var head = el("div", "studio-drawer-head");
    var titleWrap = el("div", "studio-drawer-title-wrap");
    titleWrap.appendChild(el("h3", "studio-drawer-title", "Studio Settings"));
    var covChip = el("p", "studio-coverage-chip tabular", "Bars 1\u201357 \u00b7 Note-for-note");
    covChip.id = "studio-coverage-chip";
    dom.coverageChip = covChip;
    titleWrap.appendChild(covChip);
    head.appendChild(titleWrap);

    var closeBtn = el("button", "studio-icon-btn studio-drawer-close");
    closeBtn.id = "studio-settings-close";
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close settings");
    closeBtn.appendChild(makeIcon(ICONS.close, 18));
    closeBtn.addEventListener("click", function () {
      setSettingsOpen(false);
    });
    dom.settingsCloseBtn = closeBtn;
    head.appendChild(closeBtn);
    drawer.appendChild(head);

    var body = el("div", "studio-drawer-body");

    function addSection(title) {
      var sec = el("div", "studio-setting-group");
      sec.appendChild(el("h4", "studio-setting-heading", title));
      body.appendChild(sec);
      return sec;
    }

    function addRow(parent, labelText) {
      var row = el("div", "studio-setting-row");
      if (labelText) row.appendChild(el("span", "studio-setting-label", labelText));
      parent.appendChild(row);
      return row;
    }

    // ---- Section 1: Practice & Playback ----
    var secPlay = addSection("Practice & Playback");

    // Speed 0.5x - 1.5x
    var speedRow = addRow(secPlay, "Speed");
    var speedGroup = el("div", "studio-seg-group studio-seg-full");
    speedGroup.setAttribute("role", "group");
    speedGroup.setAttribute("aria-label", "Playback speed");
    dom.speedBtns = [];
    var spds = [
      { v: 0.5, label: "0.5\u00d7" },
      { v: 0.75, label: "0.75\u00d7" },
      { v: 1, label: "1\u00d7" },
      { v: 1.25, label: "1.25\u00d7" },
      { v: 1.5, label: "1.5\u00d7" }
    ];
    var i;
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
    speedRow.appendChild(speedGroup);

    // Hand filter: Both / RH / LH
    var handRow = addRow(secPlay, "Hands");
    var handGroup = el("div", "studio-seg-group studio-seg-full");
    handGroup.setAttribute("role", "group");
    handGroup.setAttribute("aria-label", "Hand filter");
    dom.handBtns = [];
    var hands = [
      { id: "both", label: "Both" },
      { id: "right", label: "RH" },
      { id: "left", label: "LH" }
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
    handRow.appendChild(handGroup);

    // Metronome + Restart
    var metroRow = addRow(secPlay, "Timing");
    var metroActions = el("div", "studio-inline-actions");
    var metroBtn = el("button", "ui-chip studio-toggle-chip tabular", "Metronome \u00b7 66 BPM");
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
    metroActions.appendChild(metroBtn);

    var restartBtn = el("button", "ui-chip studio-toggle-chip", "\u21ba Restart");
    restartBtn.id = "studio-restart-btn";
    restartBtn.type = "button";
    restartBtn.setAttribute("aria-label", "Restart track from beginning");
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
    dom.restartBtn = restartBtn;
    metroActions.appendChild(restartBtn);
    metroRow.appendChild(metroActions);

    // A-B Bar Loop + steppers
    var loopRow = addRow(secPlay, "A\u2013B Loop");
    var loopWrap = el("div", "studio-loop-stack");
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
    loopWrap.appendChild(loopBtn);

    var loopControls = el("div", "studio-loop-steppers");
    loopControls.id = "studio-loop-controls";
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
      syncTransportUI();
    });
    var stB = makeStepper("Loop end", function (d) {
      if (!state.timeline) return;
      Engine.setLoopRange(state.timeline, true, state.timeline.loop.startBar, state.timeline.loop.endBar + d);
      syncLoopUI();
      syncTransportUI();
    });
    dom.loopStartVal = stA.val;
    dom.loopEndVal = stB.val;
    loopControls.appendChild(el("span", "studio-loop-tag", "A"));
    loopControls.appendChild(stA.wrap);
    loopControls.appendChild(el("span", "studio-loop-tag", "B"));
    loopControls.appendChild(stB.wrap);
    dom.loopControls = loopControls;
    loopWrap.appendChild(loopControls);
    loopRow.appendChild(loopWrap);

    // Quick section jump chips
    var secJumpRow = addRow(secPlay, "Sections");
    secJumpRow.hidden = true;
    var sectionsRow = el("div", "studio-sections-row");
    secJumpRow.appendChild(sectionsRow);
    dom.sectionsWrap = secJumpRow;
    dom.sectionsRow = sectionsRow;

    // ---- Section 2: View & Keyboard ----
    var secView = addSection("View & Keyboard");

    // Camera POV: Close-up / Overhead / Free
    var camRow = addRow(secView, "Camera POV");
    var camGroup = el("div", "studio-seg-group studio-seg-full");
    camGroup.setAttribute("role", "group");
    camGroup.setAttribute("aria-label", "Camera POV");
    var cams = [
      { id: "player", label: "Close-up" },
      { id: "overhead", label: "Overhead" },
      { id: "side", label: "Free" }
    ];
    dom.camBtns = [];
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
    camRow.appendChild(camGroup);
    var freeCamHint = el("p", "studio-setting-hint muted", "Drag above the keys to orbit freely.");
    freeCamHint.hidden = true;
    dom.freeCamHint = freeCamHint;
    camRow.appendChild(freeCamHint);

    // Key Labels: C-B / Do-Si / Off + Tonic selector
    var lblRow = addRow(secView, "Key Labels");
    var lblStack = el("div", "studio-inline-actions");
    var labelGroup = el("div", "studio-seg-group studio-seg-full");
    labelGroup.setAttribute("role", "group");
    labelGroup.setAttribute("aria-label", "Key labels");
    var lblModes = [
      { id: "ag", label: "C\u2013B" },
      { id: "solfege", label: "Do\u2013Si" },
      { id: "off", label: "Off" }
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
    lblStack.appendChild(labelGroup);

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
    lblStack.appendChild(tonicWrap);
    lblRow.appendChild(lblStack);

    // Octave zoom & range
    var octRow = addRow(secView, "Octave & Range");
    var octStack = el("div", "studio-oct-stack");
    var octShiftBar = el("div", "studio-oct-shift");
    var octDown = el("button", "ui-chip studio-icon-chip", "\u2039");
    octDown.id = "studio-oct-down";
    octDown.type = "button";
    octDown.setAttribute("aria-label", "Shift keyboard down one octave");
    octDown.addEventListener("click", function () { shiftWindow(-1); });
    dom.octDownBtn = octDown;

    var rangeLabel = el("span", "studio-range-label tabular", "C3\u2013C5");
    dom.rangeLabel = rangeLabel;

    var octUp = el("button", "ui-chip studio-icon-chip", "\u203a");
    octUp.id = "studio-oct-up";
    octUp.type = "button";
    octUp.setAttribute("aria-label", "Shift keyboard up one octave");
    octUp.addEventListener("click", function () { shiftWindow(1); });
    dom.octUpBtn = octUp;

    octShiftBar.appendChild(octDown);
    octShiftBar.appendChild(rangeLabel);
    octShiftBar.appendChild(octUp);
    octStack.appendChild(octShiftBar);

    var rangeGroup = el("div", "studio-seg-group studio-seg-full");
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
    octStack.appendChild(rangeGroup);
    octRow.appendChild(octStack);

    // Optional synced Live Grand Staff strip toggle
    var staffRow = addRow(secView, "Sheet Strip");
    var staffToggleBtn = el("button", "ui-chip studio-toggle-chip", "Live Grand Staff: Off");
    staffToggleBtn.id = "studio-staff-toggle-btn";
    staffToggleBtn.type = "button";
    staffToggleBtn.setAttribute("aria-pressed", "false");
    staffToggleBtn.addEventListener("click", function () {
      state.showLiveStaff = !state.showLiveStaff;
      syncStaffToggleUI();
      renderSheetStrip(true);
    });
    dom.staffToggleBtn = staffToggleBtn;
    staffRow.appendChild(staffToggleBtn);

    // ---- Section 3: Audio & MIDI ----
    var secAudio = addSection("Audio & MIDI");

    // Sound / Volume + Mute
    var volRow = addRow(secAudio, "Volume");
    var volWrap = el("div", "studio-volume-wrap");
    var muteBtn = el("button", "studio-icon-btn studio-mute-btn");
    muteBtn.id = "studio-mute-btn";
    muteBtn.type = "button";
    muteBtn.setAttribute("aria-label", "Mute piano audio");
    muteBtn.setAttribute("aria-pressed", "false");
    muteBtn.appendChild(makeIcon(ICONS.volume, 18));
    muteBtn.addEventListener("click", function () {
      if (AudioEngine) AudioEngine.unlock();
      state.muted = !state.muted;
      syncAudioUI();
      syncSettingsIndicator();
    });
    dom.muteBtn = muteBtn;

    var volSlider = document.createElement("input");
    volSlider.id = "studio-volume-slider";
    volSlider.className = "studio-volume-slider";
    volSlider.type = "range";
    volSlider.min = "0";
    volSlider.max = "100";
    volSlider.step = "1";
    volSlider.value = String(Math.round(state.volume * 100));
    volSlider.setAttribute("aria-label", "Piano volume");
    volSlider.addEventListener("input", function () {
      if (AudioEngine) AudioEngine.unlock();
      var v = Number(volSlider.value) / 100;
      state.volume = Math.max(0, Math.min(1, v));
      if (state.volume > 0 && state.muted) state.muted = false;
      syncAudioUI();
      syncSettingsIndicator();
    });
    dom.volumeSlider = volSlider;

    var volVal = el("span", "studio-volume-val tabular", Math.round(state.volume * 100) + "%");
    dom.volumeVal = volVal;

    volWrap.appendChild(muteBtn);
    volWrap.appendChild(volSlider);
    volWrap.appendChild(volVal);
    volRow.appendChild(volWrap);

    // Load MIDI & Web MIDI hardware controls
    var midiRow = addRow(secAudio, "MIDI");
    var midiActions = el("div", "studio-inline-actions");

    var drawerLoadMidiBtn = el("button", "ui-chip studio-toggle-chip");
    drawerLoadMidiBtn.id = "studio-settings-load-midi";
    drawerLoadMidiBtn.type = "button";
    drawerLoadMidiBtn.appendChild(makeIcon(ICONS.upload, 15));
    drawerLoadMidiBtn.appendChild(el("span", "", "Load .mid File"));
    drawerLoadMidiBtn.addEventListener("click", function () {
      if (dom.midiFileInput) dom.midiFileInput.click();
    });
    midiActions.appendChild(drawerLoadMidiBtn);

    if (MidiEngine && MidiEngine.isSupported()) {
      var midiBtn = el("button", "ui-chip studio-midi-chip", "Connect Web MIDI");
      midiBtn.id = "studio-midi-btn";
      midiBtn.type = "button";
      midiBtn.addEventListener("click", function () {
        MidiEngine.connect();
      });
      midiActions.appendChild(midiBtn);
      dom.midiBtn = midiBtn;

      var midiSoundBtn = el("button", "ui-chip studio-midi-sound", "Synth On");
      midiSoundBtn.id = "studio-midi-sound-btn";
      midiSoundBtn.type = "button";
      midiSoundBtn.hidden = true;
      midiSoundBtn.setAttribute("aria-pressed", "true");
      midiSoundBtn.addEventListener("click", function () {
        state.midiLocalAudio = !state.midiLocalAudio;
        midiSoundBtn.textContent = state.midiLocalAudio ? "Synth On" : "Synth Muted";
        midiSoundBtn.setAttribute("aria-pressed", state.midiLocalAudio ? "true" : "false");
      });
      midiActions.appendChild(midiSoundBtn);
      dom.midiSoundBtn = midiSoundBtn;
    }

    midiRow.appendChild(midiActions);

    var kbdHint = el("p", "studio-kbd-hint muted", "Keyboard: Z\u2013M (lower) \u00b7 Q\u2013P (upper) \u00b7 [ / ] octave \u00b7 Space sustain \u00b7 Esc exit");
    body.appendChild(kbdHint);

    drawer.appendChild(body);
    dom.settingsDrawer = drawer;

    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);
  }

  // =========================================================================
  // Build Minimal Studio DOM Once
  // =========================================================================
  function buildDom() {
    if (dom.root) return dom.root;

    buildSettingsDrawer();

    var container = el("div", "studio-container");
    var shell = el("section", "ui-card studio-shell");
    shell.setAttribute("aria-label", "3D Studio Piano");

    // 1. Compact Single-Row Studio Bar: Song Selector + Load MIDI + Full-Screen + Settings
    var header = el("div", "studio-header");

    var trackSelect = document.createElement("select");
    trackSelect.id = "studio-track-select";
    trackSelect.className = "studio-track-select";
    trackSelect.setAttribute("aria-label", "Select piece or drill");
    trackSelect.addEventListener("change", function () {
      showMidiError("");
      applyTrack(trackSelect.value, false);
    });
    dom.trackSelect = trackSelect;
    header.appendChild(trackSelect);

    // Hidden file input for client-side .mid / .midi loading
    var fileInput = document.createElement("input");
    fileInput.id = "studio-midi-file";
    fileInput.type = "file";
    fileInput.accept = ".mid,.midi,audio/midi,audio/x-midi";
    fileInput.hidden = true;
    fileInput.addEventListener("change", function () {
      var f = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (f) handleMidiFile(f);
    });
    dom.midiFileInput = fileInput;
    header.appendChild(fileInput);

    var headerActions = el("div", "studio-header-actions");

    var loadMidiBtn = el("button", "studio-bar-btn studio-load-midi-btn");
    loadMidiBtn.id = "studio-load-midi-btn";
    loadMidiBtn.type = "button";
    loadMidiBtn.setAttribute("aria-label", "Load MIDI file (.mid)");
    loadMidiBtn.title = "Load MIDI (.mid / .midi)";
    loadMidiBtn.appendChild(makeIcon(ICONS.upload, 16));
    var midiLabelShort = el("span", "studio-midi-lbl-short", "MIDI");
    var midiLabelLong = el("span", "studio-midi-lbl-long", "Load MIDI");
    loadMidiBtn.appendChild(midiLabelShort);
    loadMidiBtn.appendChild(midiLabelLong);
    loadMidiBtn.addEventListener("click", function () {
      fileInput.click();
    });
    dom.loadMidiBtn = loadMidiBtn;
    headerActions.appendChild(loadMidiBtn);

    var fsBtn = el("button", "studio-icon-btn studio-fs-btn");
    fsBtn.id = "studio-fullscreen-btn";
    fsBtn.type = "button";
    fsBtn.setAttribute("aria-label", "Full screen 3D piano");
    fsBtn.setAttribute("aria-pressed", "false");
    fsBtn.title = "Full screen";
    fsBtn.appendChild(makeIcon(ICONS.expand, 18));
    fsBtn.addEventListener("click", function () {
      toggleFullscreen();
    });
    dom.fullscreenBtn = fsBtn;
    headerActions.appendChild(fsBtn);

    var settingsBtn = el("button", "studio-icon-btn studio-settings-btn");
    settingsBtn.id = "studio-settings-btn";
    settingsBtn.type = "button";
    settingsBtn.setAttribute("aria-label", "Studio settings");
    settingsBtn.setAttribute("aria-expanded", "false");
    settingsBtn.setAttribute("aria-controls", "studio-settings-drawer");
    settingsBtn.title = "Settings";
    settingsBtn.appendChild(makeIcon(ICONS.settings, 18));
    var settingsDot = el("span", "studio-settings-dot");
    settingsDot.hidden = true;
    settingsDot.setAttribute("aria-hidden", "true");
    settingsBtn.appendChild(settingsDot);
    settingsBtn.addEventListener("click", function () {
      setSettingsOpen(!state.settingsOpen);
    });
    dom.settingsBtn = settingsBtn;
    dom.settingsDot = settingsDot;
    headerActions.appendChild(settingsBtn);

    header.appendChild(headerActions);
    shell.appendChild(header);

    // Inline error toast for invalid/corrupted MIDI files
    var midiError = el("div", "studio-error-toast");
    midiError.id = "studio-midi-error";
    midiError.setAttribute("role", "alert");
    midiError.hidden = true;
    var midiErrorText = el("span", "studio-error-text");
    dom.midiErrorText = midiErrorText;
    var midiErrorClose = el("button", "studio-error-close");
    midiErrorClose.type = "button";
    midiErrorClose.setAttribute("aria-label", "Dismiss error");
    midiErrorClose.appendChild(makeIcon(ICONS.close, 16));
    midiErrorClose.addEventListener("click", function () { showMidiError(""); });
    midiError.appendChild(midiErrorText);
    midiError.appendChild(midiErrorClose);
    dom.midiError = midiError;
    shell.appendChild(midiError);

    // 2. Unobstructed 3D Piano + Falling Notes Stage
    var stageWrap = el("div", "studio-stage-wrap");
    stageWrap.id = "studio-stage-wrap";
    var stage = el("div", "studio-stage");
    stage.id = "studio-stage";
    stageWrap.appendChild(stage);
    dom.stageWrap = stageWrap;
    dom.stage = stage;

    // Live Chord Pill (hidden when idle; appears subtly only while notes are pressed)
    var chordBadge = el("div", "studio-chord-badge");
    chordBadge.id = "studio-chord-badge";
    chordBadge.setAttribute("aria-live", "polite");
    chordBadge.hidden = true;
    dom.chordBadge = chordBadge;
    stageWrap.appendChild(chordBadge);

    // Wait Mode prompt (hidden unless actively paused waiting for target notes)
    var waitPill = el("div", "studio-wait-pill");
    waitPill.id = "studio-wait-pill";
    waitPill.hidden = true;
    dom.waitPill = waitPill;
    stageWrap.appendChild(waitPill);

    // Desktop drag-and-drop overlay for .mid/.midi files
    var dropOverlay = el("div", "studio-drop-overlay");
    dropOverlay.setAttribute("aria-hidden", "true");
    dropOverlay.appendChild(el("span", "studio-drop-label", "Drop .mid file to load"));
    stageWrap.appendChild(dropOverlay);

    // Tiny semi-transparent floating pill ONLY visible inside Full-Screen mode
    var fsPill = el("div", "studio-fs-pill");
    fsPill.id = "studio-fs-pill";
    fsPill.setAttribute("role", "toolbar");
    fsPill.setAttribute("aria-label", "Full-screen piano controls");
    fsPill.hidden = true;

    var fsPlayBtn = el("button", "studio-fs-action studio-fs-play");
    fsPlayBtn.id = "studio-fs-play-btn";
    fsPlayBtn.type = "button";
    fsPlayBtn.addEventListener("click", function () {
      setPlaying(!(state.timeline && state.timeline.playing));
    });
    renderPlayButtonContent(fsPlayBtn, false);
    dom.fsPlayBtn = fsPlayBtn;

    var fsWaitBtn = el("button", "studio-fs-action studio-fs-wait", "Wait");
    fsWaitBtn.id = "studio-fs-wait-btn";
    fsWaitBtn.type = "button";
    fsWaitBtn.setAttribute("aria-pressed", "false");
    fsWaitBtn.addEventListener("click", toggleWaitMode);
    dom.fsWaitBtn = fsWaitBtn;

    var fsExitBtn = el("button", "studio-fs-action studio-fs-exit");
    fsExitBtn.id = "studio-fs-exit-btn";
    fsExitBtn.type = "button";
    fsExitBtn.setAttribute("aria-label", "Exit full screen");
    fsExitBtn.appendChild(makeIcon(ICONS.compress, 16));
    fsExitBtn.appendChild(el("span", "", "Exit"));
    fsExitBtn.addEventListener("click", function () {
      exitFullscreen();
    });
    dom.fsExitBtn = fsExitBtn;

    fsPill.appendChild(fsPlayBtn);
    fsPill.appendChild(fsWaitBtn);
    fsPill.appendChild(fsExitBtn);
    dom.fsPill = fsPill;
    stageWrap.appendChild(fsPill);

    // Drag-and-drop listeners on 3D stage
    var dragDepth = 0;
    stageWrap.addEventListener("dragenter", function (ev) {
      if (!ev.dataTransfer || !ev.dataTransfer.types) return;
      ev.preventDefault();
      dragDepth += 1;
      stageWrap.classList.add("is-dragover");
    });
    stageWrap.addEventListener("dragover", function (ev) {
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
    });
    stageWrap.addEventListener("dragleave", function () {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) stageWrap.classList.remove("is-dragover");
    });
    stageWrap.addEventListener("drop", function (ev) {
      ev.preventDefault();
      dragDepth = 0;
      stageWrap.classList.remove("is-dragover");
      var f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (f) handleMidiFile(f);
    });

    shell.appendChild(stageWrap);

    // 3. Minimal Bottom Playback Bar: Slim Scrubber + ONLY Play/Pause, Wait Mode, Sustain
    var transport = el("div", "studio-transport");

    var scrubRow = el("div", "studio-scrub-row");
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

    var timeReadout = el("span", "studio-time-readout tabular", "Bar 1/57 \u00b7 0:00 / 2:54");
    dom.timeReadout = timeReadout;
    scrubRow.appendChild(scrubber);
    scrubRow.appendChild(timeReadout);
    transport.appendChild(scrubRow);

    var primaryRow = el("div", "studio-primary-bar");

    var playBtn = el("button", "ui-btn studio-play-btn");
    playBtn.id = "studio-play-btn";
    playBtn.type = "button";
    playBtn.addEventListener("click", function () {
      setPlaying(!(state.timeline && state.timeline.playing));
    });
    renderPlayButtonContent(playBtn, false);
    dom.playBtn = playBtn;

    var waitBtn = el("button", "ui-chip studio-primary-chip", "Wait Mode");
    waitBtn.id = "studio-wait-btn";
    waitBtn.type = "button";
    waitBtn.setAttribute("aria-pressed", "false");
    waitBtn.addEventListener("click", toggleWaitMode);
    dom.waitBtn = waitBtn;

    var sustainBtn = el("button", "ui-chip studio-primary-chip", "Sustain");
    sustainBtn.id = "studio-sustain-btn";
    sustainBtn.type = "button";
    sustainBtn.setAttribute("aria-pressed", "false");
    sustainBtn.addEventListener("click", function () {
      if (AudioEngine) AudioEngine.unlock();
      state.sustainButton = !state.sustainButton;
      syncSustain();
    });
    dom.sustainBtn = sustainBtn;

    primaryRow.appendChild(playBtn);
    primaryRow.appendChild(waitBtn);
    primaryRow.appendChild(sustainBtn);
    transport.appendChild(primaryRow);

    shell.appendChild(transport);

    // 4. Optional Synced Current-Bar Live Staff Strip (off by default, toggled via Settings)
    var sheetStrip = el("div", "studio-sheet-strip");
    sheetStrip.id = "studio-sheet-strip";
    sheetStrip.hidden = true;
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

    container.appendChild(shell);

    // 5. Subtle secondary mode links on Home view for active repertoire piece (Sheet + Video / Audio Take)
    var pieceLinks = el("div", "studio-piece-links");
    pieceLinks.id = "studio-piece-links";
    pieceLinks.setAttribute("aria-label", "More views for selected piece");
    pieceLinks.hidden = true;

    var linkSheet = el("button", "studio-piece-link", "Sheet + Video");
    linkSheet.type = "button";
    linkSheet.addEventListener("click", function () {
      if (typeof state.onOpenPieceTab === "function" && REPERTOIRE_IDS[state.trackId]) {
        state.onOpenPieceTab(state.trackId, "sheet");
      }
    });

    var linkAudio = el("button", "studio-piece-link", "Audio Take");
    linkAudio.type = "button";
    linkAudio.addEventListener("click", function () {
      if (typeof state.onOpenPieceTab === "function" && REPERTOIRE_IDS[state.trackId]) {
        state.onOpenPieceTab(state.trackId, "audio");
      }
    });

    pieceLinks.appendChild(linkSheet);
    pieceLinks.appendChild(linkAudio);
    dom.pieceLinks = pieceLinks;
    container.appendChild(pieceLinks);

    // Observe stageWrap size changes (viewport resize, orientation change, full-screen toggle)
    if (typeof ResizeObserver === "function") {
      state.resizeObserver = new ResizeObserver(function () {
        if (state.renderer && state.mounted) {
          state.renderer.resize();
          pushFallingNotesToRenderer();
          state.renderer.render(0.016);
        }
      });
      state.resizeObserver.observe(stageWrap);
    }

    dom.shell = shell;
    dom.root = container;
    return container;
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
      if (step.metronome && AudioEngine) {
        AudioEngine.playMetronomeClick(step.metronome.isDownbeat);
      }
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
      if (state.showLiveStaff) renderSheetStrip(false);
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
  // Global Listeners: Theme Sync, Fullscreen, Resize, QWERTY, Web MIDI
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

    if (typeof MutationObserver === "function") {
      var mo = new MutationObserver(syncTheme);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    }

    function onFsChange() {
      var fsEl = getNativeFullscreenEl();
      if (fsEl === dom.stageWrap) {
        state.nativeFullscreen = true;
        scheduleStageResize();
      } else if (!fsEl && state.nativeFullscreen && state.fullscreen) {
        state.nativeFullscreen = false;
        exitFullscreen();
      }
    }
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);

    var resizeTimer = 0;
    root.addEventListener("resize", function () {
      if (!state.mounted) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (state.renderer) state.renderer.resize();
      }, 60);
    });

    root.addEventListener("orientationchange", function () {
      if (!state.mounted) return;
      scheduleStageResize();
    });

    function isTypingTarget(target) {
      if (!target || !target.tagName) return false;
      var tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    }

    root.addEventListener("keydown", function (ev) {
      if (!state.mounted) return;

      if (ev.key === "Escape") {
        if (state.settingsOpen) {
          ev.preventDefault();
          setSettingsOpen(false);
          return;
        }
        if (state.fullscreen) {
          ev.preventDefault();
          exitFullscreen();
          return;
        }
      }

      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (isTypingTarget(ev.target)) return;

      if (ev.code === "Space") {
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
          state.midiConnected = info.state === "connected" || info.state === "ready";
          syncSettingsIndicator();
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
            dom.midiBtn.textContent = "Connect Web MIDI";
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

    var container = buildDom();
    if (!state.windowRange) {
      var defRange = Engine.defaultRangeForWidth(root.innerWidth || 1024);
      state.windowRange = Engine.createOctaveWindow(defRange);
    }

    state.context = o.context === "piece" ? "piece" : "home";
    state.piece = o.piece || null;
    state.onOpenSheetVideo = typeof o.onOpenSheetVideo === "function" ? o.onOpenSheetVideo : null;
    state.onOpenPieceTab = typeof o.onOpenPieceTab === "function" ? o.onOpenPieceTab : null;
    state.hasPiece = typeof o.hasPiece === "function" ? o.hasPiece : null;
    state.getLineImageUrl = typeof o.getLineImageUrl === "function" ? o.getLineImageUrl : null;

    if (container.parentNode !== slotEl) {
      while (slotEl.firstChild) slotEl.removeChild(slotEl.firstChild);
      slotEl.appendChild(container);
    }
    state.slot = slotEl;
    state.mounted = true;

    syncCameraUI();
    syncWindowUI();
    syncLabelUI();
    syncSustain();
    syncAudioUI();
    syncStaffToggleUI();
    syncPieceLinksUI();
    updateLiveChordBadge();

    loadCatalog().then(function (map) {
      if (!state.mounted) return;
      if (state.context === "piece" && state.piece && map[state.piece.id]) {
        if (state.trackId !== state.piece.id || !state.timeline) {
          applyTrack(state.piece.id, false);
        } else {
          syncPieceLinksUI();
          renderSheetStrip(true);
        }
      } else if (!state.timeline) {
        applyTrack(state.trackId, false);
      } else {
        syncPieceLinksUI();
        renderSheetStrip(true);
        pushFallingNotesToRenderer();
      }
    });

    ensureRenderer();
    if (state.renderer) {
      state.renderer.setTheme(isDark() ? "dark" : "light");
      scheduleStageResize();
    }
    startLoop();
  }

  function unmount() {
    if (!state.mounted) return;
    setSettingsOpen(false);
    exitFullscreen();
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
    enterFullscreen: enterFullscreen,
    exitFullscreen: exitFullscreen,
    setSettingsOpen: setSettingsOpen,
    loadMidiFile: handleMidiFile,
    getState: function () {
      return {
        mounted: state.mounted,
        rendererMode: state.renderer ? state.renderer.mode : "loading",
        trackId: state.trackId,
        coverage: state.timeline && state.timeline.track ? state.timeline.track.coverage : "",
        cameraMode: state.cameraMode,
        labelMode: state.labelMode,
        tonic: state.tonic,
        window: state.windowRange,
        playing: !!(state.timeline && state.timeline.playing),
        waitMode: !!(state.timeline && state.timeline.waitMode),
        sustain: effectiveSustain(),
        fullscreen: state.fullscreen,
        settingsOpen: state.settingsOpen,
        showLiveStaff: state.showLiveStaff,
        volume: state.volume,
        muted: state.muted,
        speed: state.timeline ? state.timeline.speed : 1,
        handFilter: state.timeline ? state.timeline.handFilter : "both",
        metronome: !!(state.timeline && state.timeline.metronome),
        loop: state.timeline ? state.timeline.loop : null,
        beat: state.timeline ? state.timeline.beat : 0
      };
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
