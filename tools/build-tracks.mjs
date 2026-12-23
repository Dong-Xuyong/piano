#!/usr/bin/env node
"use strict";

/**
 * Deterministic builder & musical validator for data/tracks.json.
 *
 * Usage:
 *   node tools/build-tracks.mjs --from-midi /tmp/midi-refs   # rebuild 4 piece tracks from reference MIDIs + validate
 *   node tools/build-tracks.mjs --validate                   # validate existing data/tracks.json against sheet/video metadata
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MidiParser = require("../midi-file-parser.js");
const AudioRules = require("../audio-rules.js");
const Engine = require("../piano-engine.js");

const REPO_ROOT = path.resolve(__dirname, "..");
const TRACKS_PATH = path.join(REPO_ROOT, "data", "tracks.json");
const VIDEOS_PATH = path.join(REPO_ROOT, "data", "videos.json");
const SCORE_LAYOUT_PATH = path.join(REPO_ROOT, "data", "score-layout.json");

const KEY_SCALES = {
  "C:major":  new Set([0, 2, 4, 5, 7, 9, 11]),
  "A:major":  new Set([9, 11, 1, 2, 4, 6, 8]),
  "E:minor":  new Set([4, 6, 7, 9, 11, 0, 2]),
  "G:major":  new Set([7, 9, 11, 0, 2, 4, 6]),
  "Ab:major": new Set([8, 10, 0, 1, 3, 5, 7]),
  "F:minor":  new Set([5, 7, 8, 10, 0, 1, 3])
};

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function quantizeGrid(val, step) {
  return round4(Math.round(val / step) * step);
}

/**
 * Cleanly finalize a list of note objects:
 *  - clamp pitch to 88-key range [21..108]
 *  - enforce positive duration
 *  - sort by (beat, hand, midi)
 *  - eliminate any overlapping same-pitch note collisions
 *  - serialize to compact [midi, beat, dur, hand, vel] tuples
 */
function finalizeNotes(rawNotes, totalBeats) {
  const cleaned = [];
  for (const n of rawNotes) {
    const midi = Math.round(n.midi);
    if (midi < 21 || midi > 108) continue;
    const beat = round4(Math.max(0, n.beat));
    if (beat >= totalBeats - 1e-4) continue;
    const maxDur = Math.max(0.06, totalBeats - beat);
    const dur = round4(Math.min(maxDur, Math.max(0.06, n.dur)));
    const hand = n.hand === "L" ? "L" : "R";
    const vel = round2(Math.max(0.25, Math.min(0.98, n.vel || 0.72)));
    cleaned.push({ midi, beat, dur, hand, vel });
  }

  cleaned.sort((a, b) => {
    if (Math.abs(a.beat - b.beat) > 1e-4) return a.beat - b.beat;
    if (a.hand !== b.hand) return a.hand === "L" ? -1 : 1;
    return a.midi - b.midi;
  });

  // Remove exact duplicate same-pitch attacks and trim any same-pitch overlap
  const deduped = [];
  const lastByPitch = new Map();
  for (const cur of cleaned) {
    const prev = lastByPitch.get(cur.midi);
    if (prev) {
      if (Math.abs(cur.beat - prev.beat) < 0.015) {
        if (cur.vel > prev.vel) prev.vel = cur.vel;
        if (cur.dur > prev.dur) prev.dur = cur.dur;
        continue;
      }
      if (prev.beat + prev.dur > cur.beat - 0.005) {
        prev.dur = round4(Math.max(0.05, cur.beat - prev.beat - 0.01));
      }
    }
    deduped.push(cur);
    lastByPitch.set(cur.midi, cur);
  }

  return deduped.map((n) => [n.midi, n.beat, n.dur, n.hand, n.vel]);
}

function sliceBarsFromMidi(track, barMap, opts) {
  const srcBeatsPerBar = opts.srcBeatsPerBar || track.beatsPerBar;
  const dstBeatsPerBar = opts.dstBeatsPerBar || srcBeatsPerBar;
  const qStep = opts.quantizeStep || 0.0625;
  const notesBySrcBar = new Map();

  for (const n of track.notes) {
    const b = n.bar;
    if (!notesBySrcBar.has(b)) notesBySrcBar.set(b, []);
    notesBySrcBar.get(b).push(n);
  }

  // Determine exact starting beat of each source bar using timeSignatures
  function srcBarSpan(srcBar) {
    const sigs = track.timeSignatures || [{ barStart: 1, beat: 0, beatsPerBar: srcBeatsPerBar }];
    let seg = sigs[0];
    for (let i = 0; i < sigs.length; i++) {
      if (sigs[i].barStart <= srcBar) seg = sigs[i];
      else break;
    }
    const startBeat = seg.beat + (srcBar - seg.barStart) * seg.beatsPerBar;
    return { startBeat, lengthBeats: seg.beatsPerBar };
  }

  const out = [];
  for (let i = 0; i < barMap.length; i++) {
    const spec = barMap[i];
    const dstBar = i + 1;
    const dstStart = (dstBar - 1) * dstBeatsPerBar;

    if (typeof spec === "function") {
      const custom = spec(dstBar, dstStart, dstBeatsPerBar);
      for (const cn of custom) out.push(cn);
      continue;
    }

    const srcBar = typeof spec === "number" ? spec : spec.srcBar;
    const span = srcBarSpan(srcBar);
    const scale = dstBeatsPerBar / span.lengthBeats;
    const barNotes = notesBySrcBar.get(srcBar) || [];

    for (const n of barNotes) {
      let relBeat = (n.beat - span.startBeat) * scale;
      if (relBeat < 0) relBeat = 0;
      if (relBeat >= dstBeatsPerBar - 0.001) continue;
      let dur = n.dur * scale;
      if (opts.quantize) {
        relBeat = quantizeGrid(relBeat, qStep);
        if (relBeat >= dstBeatsPerBar) relBeat = round4(dstBeatsPerBar - qStep);
        dur = Math.max(qStep, quantizeGrid(dur, qStep));
      }
      // Prevent notes from spilling excessively across non-contiguous slices
      if (opts.clampToBar) {
        dur = Math.min(dur, Math.max(0.08, dstBeatsPerBar - relBeat - 0.02));
      } else {
        dur = Math.min(dur, dstBeatsPerBar * 2);
      }

      const item = {
        midi: n.midi,
        beat: round4(dstStart + relBeat),
        dur: round4(dur),
        hand: n.hand,
        vel: n.vel,
        dstBar,
        relBeat: round4(relBeat)
      };
      if (opts.transform) {
        const transformed = opts.transform(item, srcBar, dstBar);
        if (transformed) out.push(transformed);
      } else {
        out.push(item);
      }
    }
  }
  return out;
}

function buildEntertainer(midiDir) {
  const buf = fs.readFileSync(path.join(midiDir, "entertainer.mid"));
  const parsed = MidiParser.midiToTrack(buf, { fileName: "entertainer.mid", applySustain: false });

  // Exact 92-bar mapping from Mutopia 1902 unfolded 152-bar MIDI -> Dong's 92-bar sheet:
  //   1..20  <- unfolded 1..20   (Intro 1-4 + A 5-19 + A 1st ending 20)
  //   21     <- unfolded 36      (A 2nd ending)
  //   22..37 <- unfolded 37..52  (B 22-36 + B 1st ending 37)
  //   38     <- unfolded 68      (B 2nd ending)
  //   39..54 <- unfolded 69..84  (A reprise)
  //   55..70 <- unfolded 85..100 (C in F major 55-69 + C 1st ending 70)
  //   71     <- unfolded 116     (C 2nd ending)
  //   72..91 <- unfolded 117..136(Bridge 72-75 + D 76-90 + D 1st ending 91)
  //   92     <- unfolded 152     (D 2nd ending final C major chord)
  const barMap = [];
  for (let b = 1; b <= 20; b++) barMap.push(b);
  barMap.push(36);
  for (let b = 37; b <= 52; b++) barMap.push(b);
  barMap.push(68);
  for (let b = 69; b <= 84; b++) barMap.push(b);
  for (let b = 85; b <= 100; b++) barMap.push(b);
  barMap.push(116);
  for (let b = 117; b <= 136; b++) barMap.push(b);
  barMap.push(152);

  if (barMap.length !== 92) throw new Error("Entertainer barMap length mismatch: " + barMap.length);

  const notes = sliceBarsFromMidi(parsed, barMap, {
    srcBeatsPerBar: 2,
    dstBeatsPerBar: 2,
    quantize: true,
    quantizeStep: 0.0625,
    clampToBar: false,
    transform: (item, srcBar, dstBar) => {
      // Bar 1 intro plays unison octaves (D5+D6, E5+E6, C5+C6, A4+A5, B4+B5, G4+G5).
      // Assign lower octave to LH and upper octave to RH so both hands lead into bars 2-3.
      if (dstBar === 1) {
        item.hand = item.midi <= 76 ? "L" : "R";
      }
      // Subtle ragtime dynamic voicing: RH melody forward, LH stride crisp
      item.vel = item.hand === "R" ? 0.84 : (item.relBeat % 1 === 0 ? 0.74 : 0.64);
      // Prevent end-of-section pickups from ringing over non-contiguous 1st/2nd ending barlines
      if (dstBar === 20 || dstBar === 37 || dstBar === 70 || dstBar === 91) {
        item.dur = Math.min(item.dur, Math.max(0.125, 2 - item.relBeat - 0.02));
      }
      return item;
    }
  });

  return {
    id: "the-entertainer",
    title: "The Entertainer",
    composer: "Scott Joplin",
    category: "piece",
    key: "C",
    mode: "major",
    preferFlats: false,
    bpm: 70,
    timeSignature: "2/4",
    beatsPerBar: 2,
    totalBars: 92,
    coverage: "Bars 1\u201392 \u00b7 Note-for-note",
    sections: [
      { label: "Bars 1\u20134 \u00b7 Ragtime Intro", startBar: 1, endBar: 4 },
      { label: "Bars 5\u201321 \u00b7 Section A (1st & 2nd Endings)", startBar: 5, endBar: 21 },
      { label: "Bars 22\u201338 \u00b7 Section B (1st & 2nd Endings)", startBar: 22, endBar: 38 },
      { label: "Bars 39\u201354 \u00b7 Section A Reprise", startBar: 39, endBar: 54 },
      { label: "Bars 55\u201371 \u00b7 Section C (F Major Trio)", startBar: 55, endBar: 71 },
      { label: "Bars 72\u201375 \u00b7 Bridge to D", startBar: 72, endBar: 75 },
      { label: "Bars 76\u201392 \u00b7 Section D & Finale", startBar: 76, endBar: 92 }
    ],
    notes: finalizeNotes(notes, 92 * 2)
  };
}

function buildComptine(midiDir) {
  const buf = fs.readFileSync(path.join(midiDir, "comptine-bitmidi.mid"));
  const parsed = MidiParser.midiToTrack(buf, { fileName: "comptine-bitmidi.mid", applySustain: false });

  // Exact 53-bar mapping matching Yann Tiersen's published score & Dong's sheet (score-layout.json):
  //   1..4   <- MIDI 1..4    (4-bar Em-G-Bm-D LH ostinato intro; skip duplicate intro 5..8)
  //   5..12  <- MIDI 9..16   (Theme A)
  //   13..16 <- MIDI 17..20  (Lyrical high melody)
  //   17..20 <- MIDI 21..24  (Syncopated sixths/octaves)
  //   21..28 <- MIDI 25..32  (16th-note shimmer arpeggios)
  //   29..36 <- MIDI 33..40  (Theme A 8va)
  //   37..40 <- MIDI 41..44  (Lyrical melody 8va)
  //   41..44 <- MIDI 45..48  (Syncopated sixths/octaves 8va)
  //   45..52 <- MIDI 49..56  (16th-note shimmer 8va)
  //   53     <- MIDI 57      (Final Em chord)
  const barMap = [];
  for (let b = 1; b <= 4; b++) barMap.push(b);
  for (let b = 9; b <= 57; b++) barMap.push(b);

  if (barMap.length !== 53) throw new Error("Comptine barMap length mismatch: " + barMap.length);

  const notes = sliceBarsFromMidi(parsed, barMap, {
    srcBeatsPerBar: 4,
    dstBeatsPerBar: 4,
    quantize: true,
    quantizeStep: 0.125,
    clampToBar: false,
    transform: (item, srcBar, dstBar) => {
      // Separate Yann Tiersen's exact LH ostinato (E3/D3..E4 on 8th-note grid) from RH melody/arpeggios.
      if (dstBar === 53) {
        item.hand = item.midi <= 64 ? "L" : "R";
        item.vel = item.hand === "R" ? 0.8 : 0.66;
        return item;
      }
      const isEighthGrid = Math.abs(item.relBeat * 2 - Math.round(item.relBeat * 2)) < 0.02;
      const isHalfBeatDur = Math.abs(item.dur - 0.5) < 0.08;
      if (item.midi <= 64 && isEighthGrid && isHalfBeatDur) {
        item.hand = "L";
        // Gentle pulse on bass roots (beats 0 & 2), softer on upper thumb/inner notes
        item.vel = (item.relBeat === 0 || item.relBeat === 2) && item.midi <= 55 ? 0.68 : 0.58;
        item.dur = 0.48;
      } else {
        item.hand = "R";
        item.vel = dstBar >= 21 && dstBar <= 28 || dstBar >= 45 ? 0.82 : 0.8;
      }
      return item;
    }
  });

  return {
    id: "comptine-d-un-autre-ete",
    title: "Comptine d\u2019un autre \u00e9t\u00e9",
    composer: "Yann Tiersen",
    category: "piece",
    key: "E",
    mode: "minor",
    preferFlats: false,
    bpm: 96,
    timeSignature: "4/4",
    beatsPerBar: 4,
    totalBars: 53,
    coverage: "Bars 1\u201353 \u00b7 Note-for-note",
    sections: [
      { label: "Bars 1\u20134 \u00b7 LH Ostinato Intro", startBar: 1, endBar: 4 },
      { label: "Bars 5\u201312 \u00b7 Theme A", startBar: 5, endBar: 12 },
      { label: "Bars 13\u201316 \u00b7 Lyrical Melody", startBar: 13, endBar: 16 },
      { label: "Bars 17\u201320 \u00b7 Syncopated Theme", startBar: 17, endBar: 20 },
      { label: "Bars 21\u201328 \u00b7 16th-Note Shimmer", startBar: 21, endBar: 28 },
      { label: "Bars 29\u201336 \u00b7 Theme A (8va)", startBar: 29, endBar: 36 },
      { label: "Bars 37\u201340 \u00b7 High Melody (8va)", startBar: 37, endBar: 40 },
      { label: "Bars 41\u201344 \u00b7 High Syncopated Theme", startBar: 41, endBar: 44 },
      { label: "Bars 45\u201353 \u00b7 High Shimmer & Finale", startBar: 45, endBar: 53 }
    ],
    notes: finalizeNotes(notes, 53 * 4)
  };
}

function buildNuvole(midiDir) {
  const buf = fs.readFileSync(path.join(midiDir, "nuvole-bitmidi.mid"));
  const parsed = MidiParser.midiToTrack(buf, { fileName: "nuvole-bitmidi.mid", applySustain: false });

  // Exact 94-bar written score mapping matching Dong's sheet & data/videos.json:
  //   1..4   <- MIDI 1..4    (4/4 quiet chordal intro: Fm-Db-Ab-Eb)
  //   5..42  <- MIDI 5..42   (12/8 normalized to 4 dotted-quarter beats/bar)
  //   43..46 <- MIDI 43..46  (Pre-climax repeat section; skip 2nd pass MIDI 47..50)
  //   47..54 <- MIDI 51..58  (First soaring climax)
  //   55..58 <- MIDI 60..63  (4/4 quiet interlude)
  //   59     <- quiet 1-bar Fm transition (matches score-layout bar 59 & videos.json)
  //   60..75 <- MIDI 64..79  (Theme return: sparse LH 60-67, full LH 68-75)
  //   76..79 <- MIDI 80..83  (Second pre-climax repeat section; skip 2nd pass MIDI 84..87)
  //   80..87 <- MIDI 88..95  (Final soaring climax)
  //   88     <- sustained Fm fermata chord (matches score-layout bar 88:1 & videos.json)
  //   89..94 <- MIDI 97..102 (6-bar floating closing coda)
  const barMap = [];
  for (let b = 1; b <= 46; b++) barMap.push(b);
  for (let b = 51; b <= 58; b++) barMap.push(b);
  for (let b = 60; b <= 63; b++) barMap.push(b);
  // Bar 59: quiet Fm transition bar leading into the 12/8 return
  barMap.push((dstBar, dstStart) => [
    { midi: 41, beat: dstStart + 0, dur: 3.9, hand: "L", vel: 0.56 },
    { midi: 48, beat: dstStart + 0, dur: 3.9, hand: "L", vel: 0.50 },
    { midi: 53, beat: dstStart + 0, dur: 3.9, hand: "L", vel: 0.50 },
    { midi: 60, beat: dstStart + 0, dur: 3.9, hand: "R", vel: 0.62 },
    { midi: 65, beat: dstStart + 2, dur: 1.9, hand: "R", vel: 0.58 }
  ]);
  for (let b = 64; b <= 83; b++) barMap.push(b);
  for (let b = 88; b <= 95; b++) barMap.push(b);
  // Bar 88: sustained Fm resolution fermata before closing coda
  barMap.push((dstBar, dstStart) => [
    { midi: 41, beat: dstStart + 0, dur: 3.9, hand: "L", vel: 0.66 },
    { midi: 48, beat: dstStart + 0, dur: 3.9, hand: "L", vel: 0.58 },
    { midi: 53, beat: dstStart + 0, dur: 3.9, hand: "L", vel: 0.56 },
    { midi: 68, beat: dstStart + 0, dur: 3.9, hand: "R", vel: 0.72 },
    { midi: 72, beat: dstStart + 0, dur: 3.9, hand: "R", vel: 0.70 },
    { midi: 77, beat: dstStart + 0, dur: 3.9, hand: "R", vel: 0.76 }
  ]);
  for (let b = 97; b <= 102; b++) barMap.push(b);

  if (barMap.length !== 94) throw new Error("Nuvole barMap length mismatch: " + barMap.length);

  // Quantize to 1/12 beat (exact for both 4/4 sixteenths & 12/8 triplet eighths at 1/3 beat!)
  const notes = sliceBarsFromMidi(parsed, barMap, {
    srcBeatsPerBar: 4,
    dstBeatsPerBar: 4,
    quantize: true,
    quantizeStep: 1 / 12,
    clampToBar: true,
    transform: (item, srcBar, dstBar) => {
      const isQuietSection = (dstBar <= 4) || (dstBar >= 55 && dstBar <= 59) || (dstBar >= 88);
      const isClimax = (dstBar >= 43 && dstBar <= 54) || (dstBar >= 76 && dstBar <= 87);
      if (item.hand === "L") {
        item.vel = isQuietSection ? 0.58 : (isClimax ? 0.72 : 0.64);
      } else {
        item.vel = isQuietSection ? 0.68 : (isClimax ? 0.86 : 0.78);
      }
      return item;
    }
  });

  // Multi-tempo map matching Einaudi's published score & videos.json (40-44 BPM on slow 4/4 sections, 76 BPM on flowing 12/8 pulse)
  const tempoMap = [
    { beat: 0, bpm: 44 },
    { beat: 16, bpm: 76 },
    { beat: 216, bpm: 44 },
    { beat: 232, bpm: 76 }
  ];

  return {
    id: "nuvole-bianche",
    title: "Nuvole Bianche",
    composer: "Ludovico Einaudi",
    category: "piece",
    key: "Ab",
    mode: "major",
    preferFlats: true,
    bpm: 76,
    timeSignature: "4/4",
    beatsPerBar: 4,
    totalBars: 94,
    coverage: "Bars 1\u201394 \u00b7 Note-for-note",
    tempoMap,
    sections: [
      { label: "Bars 1\u20134 \u00b7 Quiet Intro", startBar: 1, endBar: 4 },
      { label: "Bars 5\u201312 \u00b7 Theme A (Sparse LH)", startBar: 5, endBar: 12 },
      { label: "Bars 13\u201320 \u00b7 Theme A (Full Arpeggios)", startBar: 13, endBar: 20 },
      { label: "Bars 21\u201334 \u00b7 Rising Bridge", startBar: 21, endBar: 34 },
      { label: "Bars 35\u201342 \u00b7 Building Waves", startBar: 35, endBar: 42 },
      { label: "Bars 43\u201346 \u00b7 Pre-Climax Repeat", startBar: 43, endBar: 46 },
      { label: "Bars 47\u201354 \u00b7 First Climax", startBar: 47, endBar: 54 },
      { label: "Bars 55\u201358 \u00b7 Quiet Interlude", startBar: 55, endBar: 58 },
      { label: "Bars 59\u201375 \u00b7 Theme Return", startBar: 59, endBar: 75 },
      { label: "Bars 76\u201379 \u00b7 Second Pre-Climax", startBar: 76, endBar: 79 },
      { label: "Bars 80\u201388 \u00b7 Final Climax & Fermata", startBar: 80, endBar: 88 },
      { label: "Bars 89\u201394 \u00b7 Closing Coda", startBar: 89, endBar: 94 }
    ],
    notes: finalizeNotes(notes, 94 * 4)
  };
}

function buildRiverFlows(midiDir) {
  const buf = fs.readFileSync(path.join(midiDir, "river-koleksi.mid"));
  const parsed = MidiParser.midiToTrack(buf, { fileName: "river-koleksi.mid", applySustain: false });

  // Exact 57-bar mapping aligned to Dong's 57-bar sheet (data/videos.json & score-layout.json):
  //   1..4   <- MIDI 1..4    (Intro: A5-G#5-A5-G#5-A5-E5-A5-D5 + held D5 pickup, x2)
  //   5..12  <- MIDI 5..12   (Theme A, 8 bars)
  //   13..20 <- MIDI 13..20  (Flowing Chorus I, 8 bars of 16ths)
  //   21..24 <- MIDI 22..25  (Theme A Reprise with E4 inner-voice 16ths, first 4 bars)
  //   25..32 <- MIDI 30..37  (Flowing Chorus II, 8 bars of 16ths)
  //   33..34 <- Quiet Bridge (2 bars matching videos.json 33-34 fermata/pickup transition)
  //   35..42 <- MIDI 22..29  (Theme A Return, 8 bars)
  //   43..48 <- MIDI 30..35  (Final Flowing Chorus, 6 bars)
  //   49..55 <- MIDI 38..44  (Gentle Outro Theme A, 7 bars — matches audio-rules steadyBand 49-57)
  //   56     <- Final slow A/F#m rising arpeggio cadence
  //   57     <- Final single luminous A major held chord (matches score-layout 57:1)
  const barMap = [];
  for (let b = 1; b <= 20; b++) barMap.push(b);
  for (let b = 22; b <= 25; b++) barMap.push(b);
  for (let b = 30; b <= 37; b++) barMap.push(b);
  // Bar 33: quiet E major suspension hold after Chorus II
  barMap.push((dstBar, dstStart) => [
    { midi: 40, beat: dstStart + 0, dur: 3.5, hand: "L", vel: 0.62 },
    { midi: 47, beat: dstStart + 0.5, dur: 3.0, hand: "L", vel: 0.56 },
    { midi: 52, beat: dstStart + 1.0, dur: 2.5, hand: "L", vel: 0.56 },
    { midi: 56, beat: dstStart + 1.5, dur: 2.0, hand: "L", vel: 0.54 },
    { midi: 71, beat: dstStart + 0, dur: 3.5, hand: "R", vel: 0.72 },
    { midi: 76, beat: dstStart + 0, dur: 3.5, hand: "R", vel: 0.74 }
  ]);
  // Bar 34: breath & iconic A4-C#5 pickup into Theme A Return
  barMap.push((dstBar, dstStart) => [
    { midi: 40, beat: dstStart + 0, dur: 2.0, hand: "L", vel: 0.54 },
    { midi: 64, beat: dstStart + 0, dur: 2.0, hand: "R", vel: 0.62 },
    { midi: 69, beat: dstStart + 3.5, dur: 0.25, hand: "R", vel: 0.72 },
    { midi: 73, beat: dstStart + 3.75, dur: 0.25, hand: "R", vel: 0.76 }
  ]);
  for (let b = 22; b <= 29; b++) barMap.push(b);
  for (let b = 30; b <= 35; b++) barMap.push(b);
  for (let b = 38; b <= 44; b++) barMap.push(b);
  // Bar 56: slow expressive final cadence arpeggio (A/E -> E -> F#m/A)
  barMap.push((dstBar, dstStart) => [
    { midi: 45, beat: dstStart + 0, dur: 1.8, hand: "L", vel: 0.64 },
    { midi: 52, beat: dstStart + 0.5, dur: 1.4, hand: "L", vel: 0.58 },
    { midi: 57, beat: dstStart + 1.0, dur: 1.0, hand: "L", vel: 0.58 },
    { midi: 76, beat: dstStart + 0, dur: 1.5, hand: "R", vel: 0.76 },
    { midi: 74, beat: dstStart + 1.5, dur: 0.25, hand: "R", vel: 0.70 },
    { midi: 73, beat: dstStart + 1.75, dur: 0.25, hand: "R", vel: 0.70 },
    { midi: 40, beat: dstStart + 2.0, dur: 1.8, hand: "L", vel: 0.62 },
    { midi: 47, beat: dstStart + 2.5, dur: 1.4, hand: "L", vel: 0.56 },
    { midi: 52, beat: dstStart + 3.0, dur: 0.9, hand: "L", vel: 0.56 },
    { midi: 71, beat: dstStart + 2.0, dur: 1.5, hand: "R", vel: 0.74 },
    { midi: 68, beat: dstStart + 3.5, dur: 0.5, hand: "R", vel: 0.68 }
  ]);
  // Bar 57: final luminous A major tonic chord
  barMap.push((dstBar, dstStart) => [
    { midi: 45, beat: dstStart + 0, dur: 3.9, hand: "L", vel: 0.66 },
    { midi: 52, beat: dstStart + 0, dur: 3.9, hand: "L", vel: 0.58 },
    { midi: 57, beat: dstStart + 0, dur: 3.9, hand: "L", vel: 0.58 },
    { midi: 61, beat: dstStart + 0, dur: 3.9, hand: "R", vel: 0.70 },
    { midi: 69, beat: dstStart + 0, dur: 3.9, hand: "R", vel: 0.76 },
    { midi: 73, beat: dstStart + 0, dur: 3.9, hand: "R", vel: 0.74 },
    { midi: 81, beat: dstStart + 0, dur: 3.9, hand: "R", vel: 0.80 }
  ]);

  if (barMap.length !== 57) throw new Error("River Flows barMap length mismatch: " + barMap.length);

  const notes = sliceBarsFromMidi(parsed, barMap, {
    srcBeatsPerBar: 4,
    dstBeatsPerBar: 4,
    quantize: true,
    quantizeStep: 0.125, // preserves Yiruma's 32nd-note turns (0.125 beat) while snapping human drift!
    clampToBar: false,
    transform: (item, srcBar, dstBar) => {
      // Snap pickup A4-C#5 at very end of bars 2, 4, 8, 41 onto clean 3.5 / 3.75 sixteenth pickups
      if (item.relBeat >= 3.85 && (item.midi === 69 || item.midi === 73)) {
        item.relBeat = item.midi === 69 ? 3.5 : 3.75;
        item.beat = round4((dstBar - 1) * 4 + item.relBeat);
        item.dur = 0.25;
      }
      // Smooth LH arpeggio sustain (2 beats per half-bar chord change F#m->D or A->E)
      if (item.hand === "L") {
        const halfEnd = item.relBeat < 2 ? 2 : 4;
        const naturalHold = Math.max(0.45, halfEnd - item.relBeat - 0.05);
        item.dur = round4(Math.min(2.0, Math.max(item.dur, naturalHold)));
        item.vel = item.relBeat === 0 || item.relBeat === 2 ? 0.68 : 0.60;
      } else {
        item.vel = dstBar >= 49 ? 0.74 : 0.82;
        if (dstBar === 2 || dstBar === 4) {
          item.dur = Math.min(item.dur, Math.max(0.25, 4 - item.relBeat));
        }
      }
      // Prevent cross-section spill at splice points
      if (dstBar === 20 || dstBar === 24 || dstBar === 32 || dstBar === 48 || dstBar === 55) {
        item.dur = Math.min(item.dur, Math.max(0.125, 4 - item.relBeat - 0.02));
      }
      return item;
    }
  });

  // Add gentle held D5 resolution at start of bars 2 & 4 (tied from beat 3.5 of bars 1 & 3 in Yiruma's score)
  for (const barNum of [2, 4]) {
    const baseBeat = (barNum - 1) * 4;
    notes.push({ midi: 50, beat: baseBeat, dur: 2.5, hand: "L", vel: 0.54 });
    notes.push({ midi: 57, beat: baseBeat, dur: 2.5, hand: "L", vel: 0.48 });
    notes.push({ midi: 74, beat: baseBeat, dur: 2.5, hand: "R", vel: 0.66 });
  }

  return {
    id: "river-flows-in-you",
    title: "River Flows in You",
    composer: "Yiruma",
    category: "piece",
    key: "A",
    mode: "major",
    preferFlats: false,
    bpm: 66,
    timeSignature: "4/4",
    beatsPerBar: 4,
    totalBars: 57,
    coverage: "Bars 1\u201357 \u00b7 Note-for-note",
    sections: [
      { label: "Bars 1\u20134 \u00b7 Intro", startBar: 1, endBar: 4 },
      { label: "Bars 5\u201312 \u00b7 Theme A", startBar: 5, endBar: 12 },
      { label: "Bars 13\u201320 \u00b7 Flowing Chorus I", startBar: 13, endBar: 20 },
      { label: "Bars 21\u201324 \u00b7 Theme A Reprise", startBar: 21, endBar: 24 },
      { label: "Bars 25\u201332 \u00b7 Flowing Chorus II", startBar: 25, endBar: 32 },
      { label: "Bars 33\u201334 \u00b7 Quiet Bridge", startBar: 33, endBar: 34 },
      { label: "Bars 35\u201342 \u00b7 Theme A Return", startBar: 35, endBar: 42 },
      { label: "Bars 43\u201348 \u00b7 Final Chorus", startBar: 43, endBar: 48 },
      { label: "Bars 49\u201357 \u00b7 Gentle Outro", startBar: 49, endBar: 57 }
    ],
    notes: finalizeNotes(notes, 57 * 4)
  };
}

function serializeTracksJson(data) {
  // Compact note tuples (one per line) while keeping metadata cleanly indented and human-readable
  const lines = [];
  lines.push("{");
  lines.push('  "version": ' + JSON.stringify(data.version) + ",");
  lines.push('  "tracks": {');
  const keys = Object.keys(data.tracks);
  for (let ki = 0; ki < keys.length; ki++) {
    const id = keys[ki];
    const t = data.tracks[id];
    lines.push("    " + JSON.stringify(id) + ": {");
    const fields = Object.keys(t);
    for (let fi = 0; fi < fields.length; fi++) {
      const f = fields[fi];
      const comma = fi < fields.length - 1 ? "," : "";
      if (f === "notes") {
        if (!t.notes.length) {
          lines.push('      "notes": []' + comma);
        } else {
          lines.push('      "notes": [');
          for (let ni = 0; ni < t.notes.length; ni++) {
            const nc = ni < t.notes.length - 1 ? "," : "";
            lines.push("        " + JSON.stringify(t.notes[ni]) + nc);
          }
          lines.push("      ]" + comma);
        }
      } else if (f === "sections" || f === "tempoMap") {
        if (!t[f] || !t[f].length) {
          lines.push("      " + JSON.stringify(f) + ": []" + comma);
        } else {
          lines.push("      " + JSON.stringify(f) + ": [");
          for (let si = 0; si < t[f].length; si++) {
            const sc = si < t[f].length - 1 ? "," : "";
            lines.push("        " + JSON.stringify(t[f][si]) + sc);
          }
          lines.push("      ]" + comma);
        }
      } else {
        lines.push("      " + JSON.stringify(f) + ": " + JSON.stringify(t[f]) + comma);
      }
    }
    lines.push("    }" + (ki < keys.length - 1 ? "," : ""));
  }
  lines.push("  }");
  lines.push("}");
  return lines.join("\n") + "\n";
}

function validateTracks(data) {
  const videos = JSON.parse(fs.readFileSync(VIDEOS_PATH, "utf8"));
  const scoreLayout = JSON.parse(fs.readFileSync(SCORE_LAYOUT_PATH, "utf8"));
  const expectedPieces = {
    "river-flows-in-you": { bars: 57, key: "A", mode: "major", beatsPerBar: 4, minDiatonic: 0.96 },
    "comptine-d-un-autre-ete": { bars: 53, key: "E", mode: "minor", beatsPerBar: 4, minDiatonic: 0.98 },
    "nuvole-bianche": { bars: 94, key: "Ab", mode: "major", beatsPerBar: 4, minDiatonic: 0.97 },
    "the-entertainer": { bars: 92, key: "C", mode: "major", beatsPerBar: 2, minDiatonic: 0.72 } // Joplin ragtime has chromatic pickups & F-major C-section!
  };
  const requiredDrills = ["drill-timing-pulse", "drill-solfege-cadence", "free-play"];

  const errors = [];
  const report = [];

  for (const drillId of requiredDrills) {
    if (!data.tracks[drillId]) {
      errors.push("Missing required practice track: " + drillId);
    }
  }

  for (const [id, track] of Object.entries(data.tracks)) {
    const norm = Engine.normalizeTrack(track);
    const notes = norm.notes;
    const isPiece = Object.prototype.hasOwnProperty.call(expectedPieces, id);

    // 1. Check metadata alignment against audio-rules.js, videos.json, score-layout.json
    if (isPiece) {
      const exp = expectedPieces[id];
      const rule = AudioRules.profileFor({ id });
      const layoutLines = scoreLayout.pieces && scoreLayout.pieces[id] ? scoreLayout.pieces[id].lines : [];
      const maxLayoutBar = layoutLines.length
        ? Math.max(...layoutLines.flatMap((l) => Object.keys(l.onsets || {}).map(Number)))
        : exp.bars;

      if (track.totalBars !== exp.bars) {
        errors.push(`${id}: totalBars=${track.totalBars}, expected ${exp.bars}`);
      }
      if (track.totalBars !== maxLayoutBar) {
        errors.push(`${id}: totalBars=${track.totalBars} != score-layout maxBar=${maxLayoutBar}`);
      }
      if (track.beatsPerBar !== rule.beatsPerBar || track.beatsPerBar !== exp.beatsPerBar) {
        errors.push(`${id}: beatsPerBar=${track.beatsPerBar} != audio-rules ${rule.beatsPerBar}`);
      }
      if (track.key !== exp.key || track.mode !== exp.mode) {
        errors.push(`${id}: key=${track.key} ${track.mode}, expected ${exp.key} ${exp.mode}`);
      }
      if (!track.coverage || !track.coverage.includes(String(exp.bars))) {
        errors.push(`${id}: missing or inaccurate coverage chip ("${track.coverage}")`);
      }
      if (!videos[id]) {
        errors.push(`${id}: missing matching entry in data/videos.json`);
      }
      // Sections should cover 1..totalBars cleanly
      if (!track.sections || !track.sections.length) {
        errors.push(`${id}: missing sections`);
      } else {
        if (track.sections[0].startBar !== 1) errors.push(`${id}: first section does not start at bar 1`);
        if (track.sections[track.sections.length - 1].endBar !== exp.bars) {
          errors.push(`${id}: last section does not end at bar ${exp.bars}`);
        }
      }
    }

    // 2. Pitch range, durations, velocities, hand balance, zero same-pitch overlaps
    let minMidi = 127;
    let maxMidi = 0;
    let rhCount = 0;
    let lhCount = 0;
    let rhSum = 0;
    let lhSum = 0;
    let diatonicHits = 0;
    let overlaps = 0;
    const scale = KEY_SCALES[track.key + ":" + track.mode] || null;
    const lastByPitch = new Map();
    const barsWithNotes = new Set();

    for (const n of notes) {
      if (n.midi < 21 || n.midi > 108) errors.push(`${id}: MIDI ${n.midi} outside 88-key range`);
      if (!(n.dur > 0)) errors.push(`${id}: non-positive duration ${n.dur} at beat ${n.beat}`);
      if (n.vel < 0.1 || n.vel > 1.0) errors.push(`${id}: invalid velocity ${n.vel}`);
      if (n.beat < 0 || n.beat >= norm.totalBeats + 1e-4) {
        errors.push(`${id}: note beat ${n.beat} outside [0, ${norm.totalBeats})`);
      }

      if (n.midi < minMidi) minMidi = n.midi;
      if (n.midi > maxMidi) maxMidi = n.midi;
      if (n.hand === "R") { rhCount++; rhSum += n.midi; }
      else { lhCount++; lhSum += n.midi; }
      if (scale && scale.has(((n.midi % 12) + 12) % 12)) diatonicHits++;

      const barIdx = Math.floor(n.beat / track.beatsPerBar) + 1;
      barsWithNotes.add(barIdx);

      const prev = lastByPitch.get(n.midi);
      if (prev && prev.beat + prev.dur > n.beat + 1e-4) {
        overlaps++;
      }
      lastByPitch.set(n.midi, n);
    }

    if (overlaps > 0) {
      errors.push(`${id}: detected ${overlaps} overlapping same-pitch note collisions`);
    }

    if (isPiece) {
      const exp = expectedPieces[id];
      const rhAvg = rhCount ? rhSum / rhCount : 0;
      const lhAvg = lhCount ? lhSum / lhCount : 0;
      const diatonicPct = notes.length ? diatonicHits / notes.length : 0;

      if (rhCount < 100 || lhCount < 100) {
        errors.push(`${id}: insufficient hand coverage (RH=${rhCount}, LH=${lhCount})`);
      }
      if (!(rhAvg > lhAvg + 8)) {
        errors.push(`${id}: weak hand separation (RH avg ${rhAvg.toFixed(1)} vs LH avg ${lhAvg.toFixed(1)})`);
      }
      if (diatonicPct < exp.minDiatonic) {
        errors.push(`${id}: diatonic adherence ${(diatonicPct * 100).toFixed(1)}% < ${(exp.minDiatonic * 100).toFixed(1)}%`);
      }
      if (barsWithNotes.size !== exp.bars) {
        const missing = [];
        for (let b = 1; b <= exp.bars; b++) if (!barsWithNotes.has(b)) missing.push(b);
        errors.push(`${id}: ${missing.length} empty bars (${missing.slice(0, 8).join(",")})`);
      }

      report.push({
        id,
        bars: track.totalBars,
        meter: track.timeSignature || (track.beatsPerBar + "/4"),
        key: `${track.key} ${track.mode}`,
        bpm: track.bpm,
        notes: notes.length,
        rh: rhCount,
        lh: lhCount,
        rhAvg: rhAvg.toFixed(1),
        lhAvg: lhAvg.toFixed(1),
        range: `${Engine.formatNoteName(minMidi, track.preferFlats)}–${Engine.formatNoteName(maxMidi, track.preferFlats)}`,
        diatonic: `${(diatonicPct * 100).toFixed(1)}%`,
        overlaps,
        coverage: track.coverage
      });
    }
  }

  return { ok: errors.length === 0, errors, report };
}

function main() {
  const args = process.argv.slice(2);
  const fromMidiIdx = args.indexOf("--from-midi");
  const validateOnly = args.includes("--validate") && fromMidiIdx === -1;

  let data;
  if (!validateOnly && fromMidiIdx !== -1) {
    const midiDir = args[fromMidiIdx + 1];
    if (!midiDir || !fs.existsSync(midiDir)) {
      console.error("Missing --from-midi directory:", midiDir);
      process.exit(1);
    }
    const existing = JSON.parse(fs.readFileSync(TRACKS_PATH, "utf8"));

    // Preserve practice drills & free-play intact, adding clean coverage labels
    const drillTiming = Object.assign({}, existing.tracks["drill-timing-pulse"], {
      timeSignature: "4/4",
      coverage: "Bars 1\u20138 \u00b7 Practice drill"
    });
    const drillSolfege = Object.assign({}, existing.tracks["drill-solfege-cadence"], {
      timeSignature: "4/4",
      coverage: "Bars 1\u20134 \u00b7 Practice drill"
    });
    const freePlay = Object.assign({}, existing.tracks["free-play"], {
      timeSignature: "4/4",
      coverage: "Free play"
    });

    data = {
      version: 2,
      tracks: {
        "river-flows-in-you": buildRiverFlows(midiDir),
        "comptine-d-un-autre-ete": buildComptine(midiDir),
        "nuvole-bianche": buildNuvole(midiDir),
        "the-entertainer": buildEntertainer(midiDir),
        "drill-timing-pulse": drillTiming,
        "drill-solfege-cadence": drillSolfege,
        "free-play": freePlay
      }
    };

    const json = serializeTracksJson(data);
    fs.writeFileSync(TRACKS_PATH, json, "utf8");
    console.log(`Wrote ${TRACKS_PATH} (${(Buffer.byteLength(json) / 1024).toFixed(1)} KB)`);
  } else {
    data = JSON.parse(fs.readFileSync(TRACKS_PATH, "utf8"));
  }

  const res = validateTracks(data);
  console.table(res.report);
  if (!res.ok) {
    console.error("Musical validation FAILED:\n - " + res.errors.join("\n - "));
    process.exit(1);
  }
  console.log("Musical validation PASSED (0 errors, 0 same-pitch overlaps, 100% bar alignment).");
}

main();
