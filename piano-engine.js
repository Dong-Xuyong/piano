(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PianoStudioEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var MIN_MIDI = 21; // A0
  var MAX_MIDI = 108; // C8
  var MIDDLE_C = 60; // C4

  var BLACK_PCS = { 1: true, 3: true, 6: true, 8: true, 10: true };

  // Realistic subtle horizontal offset for black keys relative to the seam between adjacent white keys
  var BLACK_OFFSET = {
    1: -0.06,  // C# slightly left
    3: 0.06,   // D# slightly right
    6: -0.08,  // F# slightly left
    8: 0.0,    // G# centered
    10: 0.08   // A# slightly right
  };

  var SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  var FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

  // Movable Do-Si chromatic syllables (degree 11 is "Si" per Dong's ear-training convention)
  var SOLFEGE_SHARP = ["Do", "Di", "Re", "Ri", "Mi", "Fa", "Fi", "Sol", "Si\u266f", "La", "Li", "Si"];
  var SOLFEGE_CLEAN = ["Do", "Di", "Re", "Me", "Mi", "Fa", "Fi", "Sol", "Le", "La", "Te", "Si"];

  var TONIC_MAP = {
    "C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4,
    "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9,
    "A#": 10, "Bb": 10, "B": 11
  };

  var TONIC_OPTIONS = [
    { label: "C", pc: 0, preferFlats: false },
    { label: "G", pc: 7, preferFlats: false },
    { label: "D", pc: 2, preferFlats: false },
    { label: "A", pc: 9, preferFlats: false },
    { label: "E", pc: 4, preferFlats: false },
    { label: "F", pc: 5, preferFlats: true },
    { label: "Bb", pc: 10, preferFlats: true },
    { label: "Eb", pc: 3, preferFlats: true },
    { label: "Ab", pc: 8, preferFlats: true },
    { label: "Db", pc: 1, preferFlats: true },
    { label: "F#", pc: 6, preferFlats: false },
    { label: "B", pc: 11, preferFlats: false }
  ];

  // Range presets (semitone spans centered around Middle C by default)
  var RANGE_PRESETS = {
    "2oct": { id: "2oct", label: "2 oct", defaultStart: 48, defaultEnd: 72 }, // C3..C5 (mid C4)
    "3oct": { id: "3oct", label: "3 oct", defaultStart: 48, defaultEnd: 84 }, // C3..C6
    "4oct": { id: "4oct", label: "4 oct", defaultStart: 36, defaultEnd: 84 }, // C2..C6 (mid C4)
    "88":   { id: "88",   label: "88 keys", defaultStart: MIN_MIDI, defaultEnd: MAX_MIDI }
  };

  // 2-row QWERTY piano layout:
  // Lower row Z..M + S,D,G,H,J = baseOctave (default C3 = 48)
  // Upper row Q..P + 2,3,5,6,7,9,0 = baseOctave + 1 (default C4 = 60)
  var QWERTY_OFFSETS = {
    // Lower octave (offset 0..12)
    KeyZ: 0,
    KeyS: 1,
    KeyX: 2,
    KeyD: 3,
    KeyC: 4,
    KeyV: 5,
    KeyG: 6,
    KeyB: 7,
    KeyH: 8,
    KeyN: 9,
    KeyJ: 10,
    KeyM: 11,
    Comma: 12,
    // Upper octave (offset 12..28)
    KeyQ: 12,
    Digit2: 13,
    KeyW: 14,
    Digit3: 15,
    KeyE: 16,
    KeyR: 17,
    Digit5: 18,
    KeyT: 19,
    Digit6: 20,
    KeyY: 21,
    Digit7: 22,
    KeyU: 23,
    KeyI: 24,
    Digit9: 25,
    KeyO: 26,
    Digit0: 27,
    KeyP: 28
  };

  var QWERTY_KEY_LABELS = {
    0: "Z", 1: "S", 2: "X", 3: "D", 4: "C", 5: "V", 6: "G", 7: "B",
    8: "H", 9: "N", 10: "J", 11: "M",
    12: "Q", 13: "2", 14: "W", 15: "3", 16: "E", 17: "R", 18: "5",
    19: "T", 20: "6", 21: "Y", 22: "7", 23: "U", 24: "I", 25: "9",
    26: "O", 27: "0", 28: "P"
  };

  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5];
  var HAND_FILTERS = ["both", "right", "left"];
  var CAMERA_MODES = ["player", "overhead", "side"];
  var LABEL_MODES = ["off", "ag", "solfege"];

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function isBlackKey(midi) {
    var pc = ((midi % 12) + 12) % 12;
    return !!BLACK_PCS[pc];
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function parseTonic(tonic) {
    if (typeof tonic === "number" && isFinite(tonic)) {
      return ((Math.round(tonic) % 12) + 12) % 12;
    }
    if (typeof tonic === "string" && Object.prototype.hasOwnProperty.call(TONIC_MAP, tonic)) {
      return TONIC_MAP[tonic];
    }
    return 0;
  }

  function formatNoteName(midi, preferFlats, includeOctave) {
    var pc = ((midi % 12) + 12) % 12;
    var octave = Math.floor(midi / 12) - 1;
    var names = preferFlats ? FLAT_NAMES : SHARP_NAMES;
    if (includeOctave === false) return names[pc];
    return names[pc] + String(octave);
  }

  function solfegeForMidi(midi, tonic) {
    var tonicPc = parseTonic(tonic);
    var pc = ((midi % 12) + 12) % 12;
    var degree = ((pc - tonicPc) % 12 + 12) % 12;
    return SOLFEGE_CLEAN[degree];
  }

  function labelForKey(midi, labelMode, tonic, preferFlats) {
    if (labelMode === "off" || !labelMode) return "";
    if (labelMode === "solfege") {
      return solfegeForMidi(midi, tonic);
    }
    // "ag": show octave on C keys (C3, C4, C5), clean note name on others
    var pc = ((midi % 12) + 12) % 12;
    return formatNoteName(midi, !!preferFlats, pc === 0);
  }

  function buildKeyboardLayout() {
    var keys = [];
    var byMidi = {};
    var whiteCount = 0;
    var m;

    // First pass: count white keys & assign white indices
    var whiteIndexForMidi = {};
    for (m = MIN_MIDI; m <= MAX_MIDI; m++) {
      if (!isBlackKey(m)) {
        whiteIndexForMidi[m] = whiteCount;
        whiteCount += 1;
      }
    }

    var totalWhiteWidth = whiteCount; // 52 white keys at 1.0 unit pitch
    var centerOffset = totalWhiteWidth / 2;

    for (m = MIN_MIDI; m <= MAX_MIDI; m++) {
      var black = isBlackKey(m);
      var pc = ((m % 12) + 12) % 12;
      var octave = Math.floor(m / 12) - 1;
      var x;
      var width;
      var whiteIdx;

      if (!black) {
        whiteIdx = whiteIndexForMidi[m];
        x = (whiteIdx + 0.5) - centerOffset;
        width = 0.93;
      } else {
        // Place between preceding white key and following white key with realistic piano offset
        var prevWhiteIdx = whiteIndexForMidi[m - 1];
        whiteIdx = prevWhiteIdx;
        var seamX = (prevWhiteIdx + 1) - centerOffset;
        x = seamX + (BLACK_OFFSET[pc] || 0);
        width = 0.56;
      }

      var desc = {
        midi: m,
        pc: pc,
        octave: octave,
        isBlack: black,
        whiteIndex: whiteIdx,
        x: x,
        width: width,
        noteSharp: SHARP_NAMES[pc] + octave,
        noteFlat: FLAT_NAMES[pc] + octave
      };
      keys.push(desc);
      byMidi[m] = desc;
    }

    return {
      keys: keys,
      byMidi: byMidi,
      whiteCount: whiteCount,
      minX: -centerOffset,
      maxX: centerOffset
    };
  }

  function defaultRangeForWidth(viewportWidth) {
    if (typeof viewportWidth === "number" && viewportWidth < 768) {
      return "2oct";
    }
    return "4oct";
  }

  function createOctaveWindow(rangeId, startMidi) {
    var preset = RANGE_PRESETS[rangeId] || RANGE_PRESETS["4oct"];
    if (preset.id === "88") {
      return {
        rangeId: "88",
        startMidi: MIN_MIDI,
        endMidi: MAX_MIDI,
        canShiftDown: false,
        canShiftUp: false,
        label: "A0\u2013C8"
      };
    }
    var span = preset.defaultEnd - preset.defaultStart;
    var start = typeof startMidi === "number" && isFinite(startMidi) ? Math.round(startMidi) : preset.defaultStart;
    start = clamp(start, MIN_MIDI, MAX_MIDI - span);
    var end = start + span;
    return {
      rangeId: preset.id,
      startMidi: start,
      endMidi: end,
      canShiftDown: start > MIN_MIDI,
      canShiftUp: end < MAX_MIDI,
      label: formatNoteName(start, false, true) + "\u2013" + formatNoteName(end, false, true)
    };
  }

  function shiftOctaveWindow(win, deltaOctaves) {
    if (!win || win.rangeId === "88") {
      return createOctaveWindow("88");
    }
    var delta = Math.round(deltaOctaves || 0) * 12;
    return createOctaveWindow(win.rangeId, win.startMidi + delta);
  }

  function windowBoundsX(layout, win) {
    var startKey = layout.byMidi[win.startMidi] || layout.keys[0];
    var endKey = layout.byMidi[win.endMidi] || layout.keys[layout.keys.length - 1];
    var left = startKey.x - 0.52;
    var right = endKey.x + 0.52;
    return {
      left: left,
      right: right,
      center: (left + right) / 2,
      span: right - left
    };
  }

  // QWERTY helpers
  function qwertyCodeToMidi(code, baseOctave) {
    if (!code || !Object.prototype.hasOwnProperty.call(QWERTY_OFFSETS, code)) {
      return null;
    }
    var oct = typeof baseOctave === "number" && isFinite(baseOctave) ? clamp(Math.round(baseOctave), 1, 6) : 3;
    var baseC = (oct + 1) * 12; // oct=3 -> C3=48
    var midi = baseC + QWERTY_OFFSETS[code];
    if (midi < MIN_MIDI || midi > MAX_MIDI) return null;
    return midi;
  }

  function qwertyLabelForMidi(midi, baseOctave) {
    var oct = typeof baseOctave === "number" && isFinite(baseOctave) ? clamp(Math.round(baseOctave), 1, 6) : 3;
    var baseC = (oct + 1) * 12;
    var offset = midi - baseC;
    if (Object.prototype.hasOwnProperty.call(QWERTY_KEY_LABELS, offset)) {
      return QWERTY_KEY_LABELS[offset];
    }
    return "";
  }

  // Web MIDI message parser
  function parseMidiMessage(data) {
    if (!data || data.length < 2) return null;
    var status = data[0] & 0xf0;
    var channel = data[0] & 0x0f;
    var d1 = data[1] & 0x7f;
    var d2 = data.length > 2 ? (data[2] & 0x7f) : 0;

    if (status === 0x90) {
      if (d2 > 0) {
        if (d1 < MIN_MIDI || d1 > MAX_MIDI) return null;
        return { type: "noteon", midi: d1, velocity: clamp(d2 / 127, 0.08, 1), channel: channel };
      }
      if (d1 < MIN_MIDI || d1 > MAX_MIDI) return null;
      return { type: "noteoff", midi: d1, channel: channel };
    }
    if (status === 0x80) {
      if (d1 < MIN_MIDI || d1 > MAX_MIDI) return null;
      return { type: "noteoff", midi: d1, channel: channel };
    }
    if (status === 0xb0 && d1 === 64) {
      return { type: "sustain", active: d2 >= 64, value: d2, channel: channel };
    }
    return null;
  }

  // Chord & live note detection
  var CHORD_TEMPLATES = [
    { name: "maj",  intervals: [0, 4, 7] },
    { name: "m",    intervals: [0, 3, 7] },
    { name: "dim",  intervals: [0, 3, 6] },
    { name: "aug",  intervals: [0, 4, 8] },
    { name: "sus2", intervals: [0, 2, 7] },
    { name: "sus4", intervals: [0, 5, 7] },
    { name: "maj7", intervals: [0, 4, 7, 11] },
    { name: "m7",   intervals: [0, 3, 7, 10] },
    { name: "7",    intervals: [0, 4, 7, 10] },
    { name: "dim7", intervals: [0, 3, 6, 9] },
    { name: "m7b5", intervals: [0, 3, 6, 10] },
    { name: "6",    intervals: [0, 4, 7, 9] },
    { name: "m6",   intervals: [0, 3, 7, 9] },
    { name: "add9", intervals: [0, 2, 4, 7] },
    { name: "m(add9)", intervals: [0, 2, 3, 7] },
    { name: "5",    intervals: [0, 7] }
  ];

  function detectChord(midis, preferFlats, tonic) {
    if (!midis || !midis.length) {
      return { chord: "", notes: "", solfege: "", count: 0 };
    }
    var sorted = midis.slice().sort(function (a, b) { return a - b; });
    var uniqueMidis = [];
    var i;
    for (i = 0; i < sorted.length; i++) {
      if (!uniqueMidis.length || uniqueMidis[uniqueMidis.length - 1] !== sorted[i]) {
        uniqueMidis.push(sorted[i]);
      }
    }

    var names = preferFlats ? FLAT_NAMES : SHARP_NAMES;
    var noteLabels = [];
    var solfegeLabels = [];
    for (i = 0; i < uniqueMidis.length; i++) {
      noteLabels.push(formatNoteName(uniqueMidis[i], preferFlats, true));
      solfegeLabels.push(solfegeForMidi(uniqueMidis[i], tonic));
    }

    var pcs = [];
    var pcSet = {};
    for (i = 0; i < uniqueMidis.length; i++) {
      var pc = ((uniqueMidis[i] % 12) + 12) % 12;
      if (!pcSet[pc]) {
        pcSet[pc] = true;
        pcs.push(pc);
      }
    }

    var bassPc = ((uniqueMidis[0] % 12) + 12) % 12;
    var detected = "";

    if (pcs.length === 1) {
      detected = formatNoteName(uniqueMidis[0], preferFlats, true);
    } else if (pcs.length >= 2) {
      // Check templates with each pitch class as candidate root; prefer root == bassPc
      var best = null;
      var rIdx, tIdx;
      for (rIdx = 0; rIdx < pcs.length; rIdx++) {
        var rootPc = pcs[rIdx];
        var rel = [];
        for (i = 0; i < pcs.length; i++) {
          rel.push(((pcs[i] - rootPc) % 12 + 12) % 12);
        }
        rel.sort(function (a, b) { return a - b; });
        var key = rel.join(",");
        for (tIdx = 0; tIdx < CHORD_TEMPLATES.length; tIdx++) {
          var tpl = CHORD_TEMPLATES[tIdx];
          if (tpl.intervals.join(",") === key) {
            var score = (rootPc === bassPc ? 10 : 0) + (tpl.intervals.length === 3 ? 3 : tpl.intervals.length === 4 ? 4 : 1);
            if (!best || score > best.score) {
              var suffix = tpl.name === "maj" ? " maj" : tpl.name;
              var label = names[rootPc] + suffix;
              if (rootPc !== bassPc && tpl.intervals.length >= 3) {
                label += "/" + names[bassPc];
              }
              best = { label: label, score: score };
            }
          }
        }
      }
      detected = best ? best.label : noteLabels.slice(0, 3).join(" \u00b7 ");
    }

    return {
      chord: detected,
      notes: noteLabels.slice(0, 6).join(" \u00b7 "),
      solfege: solfegeLabels.slice(0, 6).join(" \u00b7 "),
      count: uniqueMidis.length
    };
  }

  // Track normalization & falling-notes timeline
  function normalizeTrack(raw) {
    var src = raw && typeof raw === "object" ? raw : {};
    var bpm = typeof src.bpm === "number" && src.bpm > 20 ? src.bpm : 80;
    var beatsPerBar = typeof src.beatsPerBar === "number" && src.beatsPerBar >= 2 ? src.beatsPerBar : 4;
    var rawNotes = Array.isArray(src.notes) ? src.notes : [];
    var notes = [];
    var maxBeat = 0;
    var i;

    for (i = 0; i < rawNotes.length; i++) {
      var item = rawNotes[i];
      var midi, beat, dur, hand, vel, timeSec, durSec, bar;
      if (Array.isArray(item)) {
        midi = item[0];
        beat = item[1];
        dur = item[2];
        hand = item[3] === "L" ? "L" : "R";
        vel = typeof item[4] === "number" ? item[4] : 0.78;
      } else if (item && typeof item === "object") {
        midi = item.midi;
        beat = item.beat;
        dur = item.dur;
        hand = item.hand === "L" ? "L" : "R";
        vel = typeof item.vel === "number" ? item.vel : 0.78;
        if (typeof item.timeSec === "number" && isFinite(item.timeSec)) timeSec = item.timeSec;
        if (typeof item.durSec === "number" && isFinite(item.durSec)) durSec = item.durSec;
        if (typeof item.bar === "number" && isFinite(item.bar)) bar = item.bar;
      } else {
        continue;
      }
      if (typeof midi !== "number" || midi < MIN_MIDI || midi > MAX_MIDI) continue;
      if (typeof beat !== "number" || !isFinite(beat) || beat < 0) continue;
      if (typeof dur !== "number" || !isFinite(dur) || dur <= 0) dur = 0.5;
      var endBeat = beat + dur;
      if (endBeat > maxBeat) maxBeat = endBeat;
      var normNote = {
        id: i,
        midi: Math.round(midi),
        beat: beat,
        dur: dur,
        endBeat: endBeat,
        hand: hand,
        vel: clamp(vel, 0.15, 1)
      };
      if (timeSec !== undefined) normNote.timeSec = timeSec;
      if (durSec !== undefined) normNote.durSec = durSec;
      if (bar !== undefined) normNote.bar = bar;
      notes.push(normNote);
    }

    notes.sort(function (a, b) {
      if (a.beat !== b.beat) return a.beat - b.beat;
      return a.midi - b.midi;
    });

    var computedBars = maxBeat > 0 ? Math.ceil(maxBeat / beatsPerBar) : 0;
    var totalBars = typeof src.totalBars === "number" && src.totalBars >= computedBars ? src.totalBars : computedBars;
    var totalBeats = totalBars * beatsPerBar;
    var tempoMap = Array.isArray(src.tempoMap) && src.tempoMap.length ? src.tempoMap : null;

    return {
      id: typeof src.id === "string" ? src.id : "free-play",
      title: typeof src.title === "string" ? src.title : "Free Play",
      composer: typeof src.composer === "string" ? src.composer : "",
      category: typeof src.category === "string" ? src.category : "piece",
      source: typeof src.source === "string" ? src.source : "curated",
      coverage: typeof src.coverage === "string" ? src.coverage : "",
      key: typeof src.key === "string" ? src.key : "C",
      mode: typeof src.mode === "string" ? src.mode : "major",
      preferFlats: !!src.preferFlats,
      bpm: bpm,
      timeSignature: typeof src.timeSignature === "string" ? src.timeSignature : (beatsPerBar + "/4"),
      beatsPerBar: beatsPerBar,
      totalBars: totalBars,
      totalBeats: totalBeats,
      tempoMap: tempoMap,
      timeSignatures: Array.isArray(src.timeSignatures) ? src.timeSignatures : null,
      sustainEvents: Array.isArray(src.sustainEvents) ? src.sustainEvents : null,
      sections: Array.isArray(src.sections) ? src.sections : [],
      notes: notes
    };
  }

  function handMatchesFilter(hand, filter) {
    if (!filter || filter === "both") return true;
    if (filter === "right") return hand === "R";
    if (filter === "left") return hand === "L";
    return true;
  }

  function barBeatAt(beat, beatsPerBar) {
    var bpb = beatsPerBar >= 2 ? beatsPerBar : 4;
    var safe = beat < 0 ? 0 : beat;
    var bar = Math.floor(safe / bpb) + 1;
    var inBar = safe - (bar - 1) * bpb;
    var beatInBar = Math.floor(inBar) + 1;
    var frac = inBar - Math.floor(inBar);
    return {
      bar: bar,
      beatInBar: beatInBar,
      beatFrac: frac,
      beatsPerBar: bpb
    };
  }

  function bpmAtBeat(track, beat) {
    if (!track) return 80;
    var map = track.tempoMap;
    if (Array.isArray(map) && map.length) {
      var cur = map[0].bpm;
      var i;
      for (i = 1; i < map.length; i++) {
        if (map[i].beat <= beat + 1e-6) cur = map[i].bpm;
        else break;
      }
      return cur > 0 ? cur : (track.bpm > 0 ? track.bpm : 80);
    }
    return track.bpm > 0 ? track.bpm : 80;
  }

  function beatToSeconds(beat, bpm, tempoMap, speed) {
    var spd = typeof speed === "number" && speed > 0 ? speed : 1;
    if (Array.isArray(tempoMap) && tempoMap.length) {
      var seg = tempoMap[0];
      var i;
      for (i = 1; i < tempoMap.length; i++) {
        if (tempoMap[i].beat <= beat) seg = tempoMap[i];
        else break;
      }
      var segBpm = seg.bpm > 0 ? seg.bpm : (bpm > 0 ? bpm : 80);
      var baseSec = typeof seg.timeSec === "number" ? seg.timeSec : 0;
      var extraSec = ((beat - seg.beat) / segBpm) * 60;
      return (baseSec + extraSec) / spd;
    }
    return (beat / (bpm > 0 ? bpm : 80)) * 60 / spd;
  }

  function createTimelineState(track, opts) {
    var norm = track && Array.isArray(track.notes) && typeof track.totalBeats === "number"
      ? track
      : normalizeTrack(track);
    var o = opts && typeof opts === "object" ? opts : {};
    var maxBar = Math.max(1, norm.totalBars || 1);
    return {
      track: norm,
      beat: 0,
      playing: false,
      speed: SPEEDS.indexOf(o.speed) >= 0 ? o.speed : 1,
      handFilter: HAND_FILTERS.indexOf(o.handFilter) >= 0 ? o.handFilter : "both",
      metronome: !!o.metronome,
      waitMode: !!o.waitMode,
      loop: {
        enabled: false,
        startBar: 1,
        endBar: Math.min(4, maxBar)
      },
      // Internal tracking
      firedIds: {},
      activeIds: {},
      waitPending: null, // { beat, requiredMidis: [...], satisfied: { midi: true }, noteIds: [...] }
      lastMetroBeat: -1
    };
  }

  function setLoopRange(state, enabled, startBar, endBar) {
    var maxBar = Math.max(1, state.track.totalBars || 1);
    var a = clamp(Math.round(startBar || state.loop.startBar || 1), 1, maxBar);
    var b = clamp(Math.round(endBar || state.loop.endBar || maxBar), 1, maxBar);
    if (b < a) {
      var tmp = a;
      a = b;
      b = tmp;
    }
    state.loop = {
      enabled: !!enabled,
      startBar: a,
      endBar: b
    };
    if (state.loop.enabled) {
      var startBeat = (a - 1) * state.track.beatsPerBar;
      var endBeat = b * state.track.beatsPerBar;
      if (state.beat < startBeat || state.beat >= endBeat) {
        seekTimeline(state, startBeat);
      }
    }
    return state.loop;
  }

  function seekTimeline(state, targetBeat) {
    var maxBeat = state.track.totalBeats || 0;
    var beat = clamp(typeof targetBeat === "number" && isFinite(targetBeat) ? targetBeat : 0, 0, maxBeat);
    state.beat = beat;
    state.firedIds = {};
    state.activeIds = {};
    state.waitPending = null;
    state.lastMetroBeat = Math.floor(beat) - 1;
    // Mark all notes strictly before targetBeat as already fired so seeking forward doesn't burst old notes
    var notes = state.track.notes;
    var i;
    for (i = 0; i < notes.length; i++) {
      if (notes[i].beat < beat - 0.001) {
        state.firedIds[notes[i].id] = true;
      }
    }
    return state.beat;
  }

  function findWaitCluster(state, fromBeat, toBeat) {
    var notes = state.track.notes;
    var earliest = null;
    var i;
    for (i = 0; i < notes.length; i++) {
      var n = notes[i];
      if (state.firedIds[n.id]) continue;
      if (!handMatchesFilter(n.hand, state.handFilter)) continue;
      if (n.beat >= fromBeat - 0.02 && n.beat <= toBeat + 0.0001) {
        earliest = n;
        break;
      }
      if (n.beat > toBeat + 0.0001) break;
    }
    if (!earliest) return null;

    var clusterBeat = earliest.beat;
    var reqMap = {};
    var requiredMidis = [];
    var noteIds = [];
    for (i = 0; i < notes.length; i++) {
      var item = notes[i];
      if (state.firedIds[item.id]) continue;
      if (!handMatchesFilter(item.hand, state.handFilter)) continue;
      if (item.beat >= clusterBeat - 0.001 && item.beat <= clusterBeat + 0.08) {
        noteIds.push(item.id);
        if (!reqMap[item.midi]) {
          reqMap[item.midi] = true;
          requiredMidis.push(item.midi);
        }
      }
    }
    requiredMidis.sort(function (a, b) { return a - b; });
    return {
      beat: clusterBeat,
      requiredMidis: requiredMidis,
      satisfied: {},
      noteIds: noteIds
    };
  }

  function applyUserNoteToWait(state, midi) {
    if (!state || !state.waitMode || !state.waitPending) {
      return { matched: false, completed: false, remaining: [] };
    }
    var wp = state.waitPending;
    var matched = false;
    var i;
    for (i = 0; i < wp.requiredMidis.length; i++) {
      if (wp.requiredMidis[i] === midi) {
        wp.satisfied[midi] = true;
        matched = true;
        break;
      }
    }
    var remaining = [];
    for (i = 0; i < wp.requiredMidis.length; i++) {
      var m = wp.requiredMidis[i];
      if (!wp.satisfied[m]) remaining.push(m);
    }
    if (remaining.length === 0) {
      for (i = 0; i < wp.noteIds.length; i++) {
        state.firedIds[wp.noteIds[i]] = true;
      }
      state.beat = wp.beat + 0.005;
      state.waitPending = null;
      return { matched: matched, completed: true, remaining: [] };
    }
    return { matched: matched, completed: false, remaining: remaining };
  }

  function stepTimeline(state, dtSeconds) {
    var result = {
      noteOns: [],
      noteOffs: [],
      metronome: null,
      waitingFor: state.waitPending ? state.waitPending.requiredMidis.filter(function (m) { return !state.waitPending.satisfied[m]; }) : [],
      looped: false,
      ended: false
    };

    if (!state || !state.playing) return result;
    if (!state.track.totalBeats) {
      // Free-play metronome tick even when track has 0 notes
      var freeDelta = (clamp(dtSeconds, 0, 0.1) * state.track.bpm * state.speed) / 60;
      state.beat += freeDelta;
      var freeWhole = Math.floor(state.beat);
      if (freeWhole > state.lastMetroBeat) {
        state.lastMetroBeat = freeWhole;
        if (state.metronome) {
          var fb = barBeatAt(freeWhole, state.track.beatsPerBar);
          result.metronome = { bar: fb.bar, beatInBar: fb.beatInBar, isDownbeat: fb.beatInBar === 1 };
        }
      }
      return result;
    }

    // If Wait Mode is currently paused waiting for user input, stay frozen at waitPending.beat
    if (state.waitMode && state.waitPending) {
      return result;
    }

    var safeDt = clamp(dtSeconds, 0, 0.1);
    var activeBpm = bpmAtBeat(state.track, state.beat);
    var deltaBeats = (safeDt * activeBpm * state.speed) / 60;
    var prevBeat = state.beat;
    var nextBeat = prevBeat + deltaBeats;

    // Check Wait Mode before advancing past any unplayed due notes
    if (state.waitMode) {
      var cluster = findWaitCluster(state, prevBeat, nextBeat);
      if (cluster) {
        state.beat = cluster.beat;
        state.waitPending = cluster;
        result.waitingFor = cluster.requiredMidis.slice();
        return result;
      }
    }

    // Check A-B bar loop wrap
    var loopStartBeat = state.loop.enabled ? (state.loop.startBar - 1) * state.track.beatsPerBar : 0;
    var loopEndBeat = state.loop.enabled ? state.loop.endBar * state.track.beatsPerBar : state.track.totalBeats;

    if (state.loop.enabled && nextBeat >= loopEndBeat) {
      // Release any active notes before wrapping
      var activeKey;
      for (activeKey in state.activeIds) {
        if (Object.prototype.hasOwnProperty.call(state.activeIds, activeKey)) {
          result.noteOffs.push(state.activeIds[activeKey]);
        }
      }
      seekTimeline(state, loopStartBeat);
      result.looped = true;
      prevBeat = loopStartBeat;
      nextBeat = loopStartBeat + Math.min(deltaBeats, 0.02);
    }

    // End of track (when not looping)
    if (!state.loop.enabled && nextBeat >= state.track.totalBeats) {
      nextBeat = state.track.totalBeats;
      state.beat = nextBeat;
      state.playing = false;
      var k;
      for (k in state.activeIds) {
        if (Object.prototype.hasOwnProperty.call(state.activeIds, k)) {
          result.noteOffs.push(state.activeIds[k]);
        }
      }
      state.activeIds = {};
      result.ended = true;
      return result;
    }

    state.beat = nextBeat;

    // Metronome beat boundary crossing
    var wholeBeat = Math.floor(nextBeat);
    if (wholeBeat > state.lastMetroBeat) {
      state.lastMetroBeat = wholeBeat;
      if (state.metronome) {
        var bb = barBeatAt(wholeBeat, state.track.beatsPerBar);
        result.metronome = {
          bar: bb.bar,
          beatInBar: bb.beatInBar,
          isDownbeat: bb.beatInBar === 1
        };
      }
    }

    // Trigger noteOns & noteOffs for matching hand filter
    var notes = state.track.notes;
    var i;
    for (i = 0; i < notes.length; i++) {
      var note = notes[i];
      if (!handMatchesFilter(note.hand, state.handFilter)) continue;

      if (!state.firedIds[note.id] && note.beat <= nextBeat && note.endBeat > prevBeat) {
        state.firedIds[note.id] = true;
        state.activeIds[note.id] = note;
        result.noteOns.push(note);
      }

      if (state.activeIds[note.id] && note.endBeat <= nextBeat) {
        delete state.activeIds[note.id];
        result.noteOffs.push(note);
      }
    }

    return result;
  }

  function getVisibleNotes(state, lookaheadBeats, pastBeats) {
    if (!state || !state.track) return [];
    var now = state.beat;
    var ahead = typeof lookaheadBeats === "number" && lookaheadBeats > 0 ? lookaheadBeats : 8;
    var past = typeof pastBeats === "number" && pastBeats >= 0 ? pastBeats : 0.2;
    var notes = state.track.notes;
    var out = [];
    var i;
    for (i = 0; i < notes.length; i++) {
      var n = notes[i];
      if (!handMatchesFilter(n.hand, state.handFilter)) continue;
      if (n.endBeat < now - past) continue;
      if (n.beat > now + ahead) break;
      out.push({
        id: n.id,
        midi: n.midi,
        hand: n.hand,
        vel: n.vel,
        startOffset: n.beat - now,
        endOffset: n.endBeat - now,
        dur: n.dur,
        isActive: n.beat <= now && n.endBeat > now,
        isWaiting: !!(state.waitPending && state.waitPending.noteIds.indexOf(n.id) >= 0 && !state.waitPending.satisfied[n.midi])
      });
    }
    return out;
  }

  function getNotesInBar(track, barNumber) {
    if (!track || !Array.isArray(track.notes)) return [];
    var bpb = track.beatsPerBar || 4;
    var start = (barNumber - 1) * bpb;
    var end = barNumber * bpb;
    var out = [];
    var i;
    for (i = 0; i < track.notes.length; i++) {
      var n = track.notes[i];
      if (n.beat >= start - 0.001 && n.beat < end - 0.001) {
        out.push(n);
      }
    }
    return out;
  }

  return {
    MIN_MIDI: MIN_MIDI,
    MAX_MIDI: MAX_MIDI,
    MIDDLE_C: MIDDLE_C,
    TONIC_OPTIONS: TONIC_OPTIONS,
    RANGE_PRESETS: RANGE_PRESETS,
    QWERTY_OFFSETS: QWERTY_OFFSETS,
    SPEEDS: SPEEDS,
    HAND_FILTERS: HAND_FILTERS,
    CAMERA_MODES: CAMERA_MODES,
    LABEL_MODES: LABEL_MODES,
    isBlackKey: isBlackKey,
    midiToFreq: midiToFreq,
    parseTonic: parseTonic,
    formatNoteName: formatNoteName,
    solfegeForMidi: solfegeForMidi,
    labelForKey: labelForKey,
    buildKeyboardLayout: buildKeyboardLayout,
    defaultRangeForWidth: defaultRangeForWidth,
    createOctaveWindow: createOctaveWindow,
    shiftOctaveWindow: shiftOctaveWindow,
    windowBoundsX: windowBoundsX,
    qwertyCodeToMidi: qwertyCodeToMidi,
    qwertyLabelForMidi: qwertyLabelForMidi,
    parseMidiMessage: parseMidiMessage,
    detectChord: detectChord,
    normalizeTrack: normalizeTrack,
    handMatchesFilter: handMatchesFilter,
    barBeatAt: barBeatAt,
    bpmAtBeat: bpmAtBeat,
    beatToSeconds: beatToSeconds,
    createTimelineState: createTimelineState,
    setLoopRange: setLoopRange,
    seekTimeline: seekTimeline,
    applyUserNoteToWait: applyUserNoteToWait,
    stepTimeline: stepTimeline,
    getVisibleNotes: getVisibleNotes,
    getNotesInBar: getNotesInBar
  };
});
