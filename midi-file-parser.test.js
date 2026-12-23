"use strict";

var assert = require("assert");
var MidiParser = require("./midi-file-parser.js");
var Engine = require("./piano-engine.js");

function writeUint16(arr, val) {
  arr.push((val >> 8) & 0xff, val & 0xff);
}

function writeUint32(arr, val) {
  arr.push((val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff);
}

function writeAscii(arr, str) {
  var i;
  for (i = 0; i < str.length; i++) arr.push(str.charCodeAt(i) & 0xff);
}

function writeVLQ(arr, value) {
  var bytes = [value & 0x7f];
  var v = value >>> 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  var i;
  for (i = 0; i < bytes.length; i++) arr.push(bytes[i]);
}

function buildTrackChunk(events) {
  var body = [];
  var i;
  for (i = 0; i < events.length; i++) {
    var ev = events[i];
    writeVLQ(body, ev.delta || 0);
    var j;
    for (j = 0; j < ev.bytes.length; j++) body.push(ev.bytes[j] & 0xff);
  }
  // End of track meta event
  writeVLQ(body, 0);
  body.push(0xff, 0x2f, 0x00);

  var chunk = [];
  writeAscii(chunk, "MTrk");
  writeUint32(chunk, body.length);
  return chunk.concat(body);
}

function buildMidiFile(format, ticksPerQuarter, trackByteArrays) {
  var out = [];
  writeAscii(out, "MThd");
  writeUint32(out, 6);
  writeUint16(out, format);
  writeUint16(out, trackByteArrays.length);
  writeUint16(out, ticksPerQuarter);
  var i;
  for (i = 0; i < trackByteArrays.length; i++) {
    var tb = trackByteArrays[i];
    for (var j = 0; j < tb.length; j++) out.push(tb[j]);
  }
  return new Uint8Array(out);
}

function metaTempo(bpm) {
  var us = Math.round(60000000 / bpm);
  return [0xff, 0x51, 0x03, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff];
}

function metaTimeSig(num, denomPow2) {
  return [0xff, 0x58, 0x04, num, denomPow2, 24, 8];
}

function metaKeySig(sf, minor) {
  return [0xff, 0x59, 0x02, sf & 0xff, minor ? 1 : 0];
}

function metaTrackName(name) {
  var arr = [0xff, 0x03, name.length];
  writeAscii(arr, name);
  return arr;
}

function testFormat0MiddleCSplitRunningStatusAndChords() {
  // Format 0, 480 TPQ, 120 BPM, 4/4, running status for chords, noteOn vel=0 as noteOff, multi-byte VLQ
  var track = buildTrackChunk([
    { delta: 0, bytes: metaTrackName("Format0 Piano") },
    { delta: 0, bytes: metaTempo(120) },
    { delta: 0, bytes: metaTimeSig(4, 2) },
    { delta: 0, bytes: metaKeySig(0, false) },
    // Chord at beat 0: LH C3 (48), G3 (55) + RH C4 (60), E4 (64), G4 (67) using running status!
    { delta: 0, bytes: [0x90, 48, 90] },
    { delta: 0, bytes: [55, 85] },       // running status 0x90
    { delta: 0, bytes: [60, 100] },      // running status 0x90
    { delta: 0, bytes: [64, 100] },
    { delta: 0, bytes: [67, 100] },
    // Release all after 1 quarter note (480 ticks -> 2-byte VLQ) using noteOn vel=0 + running status
    { delta: 480, bytes: [48, 0] },
    { delta: 0, bytes: [55, 0] },
    { delta: 0, bytes: [60, 0] },
    { delta: 0, bytes: [64, 0] },
    { delta: 0, bytes: [67, 0] },
    // Bar 2 beat 1 (delta = 3 * 480 = 1440 ticks): RH A4 (69) for 2 beats (960 ticks)
    { delta: 1440, bytes: [69, 96] },
    { delta: 960, bytes: [0x80, 69, 64] }
  ]);

  var bytes = buildMidiFile(0, 480, [track]);
  var trackObj = MidiParser.midiToTrack(bytes, { fileName: "my_song.mid" });

  assert.strictEqual(trackObj.title, "MIDI: my song");
  assert.strictEqual(trackObj.bpm, 120);
  assert.strictEqual(trackObj.timeSignature, "4/4");
  assert.strictEqual(trackObj.beatsPerBar, 4);
  assert.strictEqual(trackObj.totalBars, 2);
  assert.strictEqual(trackObj.stats.format, 0);
  assert.strictEqual(trackObj.stats.trackSplitMode, "middle-c");
  assert.strictEqual(trackObj.notes.length, 6);
  assert.strictEqual(trackObj.stats.lhCount, 2, "C3 and G3 assigned to LH (< 60)");
  assert.strictEqual(trackObj.stats.rhCount, 4, "C4, E4, G4, A4 assigned to RH (>= 60)");

  var c3 = trackObj.notes.find(function (n) { return n.midi === 48; });
  var c4 = trackObj.notes.find(function (n) { return n.midi === 60; });
  var a4 = trackObj.notes.find(function (n) { return n.midi === 69; });
  assert.strictEqual(c3.hand, "L");
  assert.strictEqual(c4.hand, "R");
  assert.strictEqual(c4.beat, 0);
  assert.strictEqual(c4.dur, 1);
  assert.strictEqual(c4.bar, 1);
  assert.strictEqual(c4.timeSec, 0);
  assert.strictEqual(c4.durSec, 0.5);
  assert.strictEqual(a4.beat, 4);
  assert.strictEqual(a4.bar, 2);
  assert.strictEqual(a4.timeSec, 2);
  assert.strictEqual(a4.durSec, 1);
}

function testFormat1MultiTrackSplitPercussionSkipAndMultiTempo() {
  // Track 0: tempo & meter map (60 BPM bars 1-1, then 120 BPM at bar 2), 2/4 time, key of A major (3 sharps)
  var conductor = buildTrackChunk([
    { delta: 0, bytes: metaTrackName("Conductor") },
    { delta: 0, bytes: metaTimeSig(2, 2) },
    { delta: 0, bytes: metaKeySig(3, false) },
    { delta: 0, bytes: metaTempo(60) },
    { delta: 960, bytes: metaTempo(120) } // at beat 2 (bar 2 beat 1), tempo doubles from 60 to 120 BPM
  ]);

  // Track 1: Right hand melody (high avg pitch, even dipping briefly to B3=59!)
  var rhTrack = buildTrackChunk([
    { delta: 0, bytes: metaTrackName("Right Hand") },
    { delta: 0, bytes: [0x90, 81, 100] },    // A5 at beat 0 (bar 1, t=0s)
    { delta: 480, bytes: [0x80, 81, 0] },    // dur=1 beat = 1.0s at 60 BPM
    { delta: 0, bytes: [0x90, 59, 90] },     // B3 at beat 1 (stays RH because track avg is high!)
    { delta: 480, bytes: [0x80, 59, 0] },
    { delta: 0, bytes: [0x90, 76, 100] },    // E5 at beat 2 (bar 2, t=2.0s; 120 BPM -> dur=1 beat = 0.5s)
    { delta: 480, bytes: [0x80, 76, 0] }
  ]);

  // Track 2: Left hand accompaniment (low avg pitch, rising up to C4=60)
  var lhTrack = buildTrackChunk([
    { delta: 0, bytes: metaTrackName("Left Hand") },
    { delta: 0, bytes: [0x91, 45, 80] },     // A2 at beat 0
    { delta: 480, bytes: [0x81, 45, 0] },
    { delta: 0, bytes: [0x91, 60, 80] },     // C4 at beat 1 (stays LH because track avg is low!)
    { delta: 480, bytes: [0x81, 60, 0] },
    { delta: 0, bytes: [0x91, 40, 80] },     // E2 at beat 2
    { delta: 480, bytes: [0x81, 40, 0] }
  ]);

  // Track 3: GM Percussion on Channel 10 (0-indexed channel 9 -> status 0x99 / 0x89) — MUST BE SKIPPED!
  var drumTrack = buildTrackChunk([
    { delta: 0, bytes: metaTrackName("Drums") },
    { delta: 0, bytes: [0x99, 36, 110] },
    { delta: 240, bytes: [0x89, 36, 0] },
    { delta: 240, bytes: [0x99, 38, 105] },
    { delta: 240, bytes: [0x89, 38, 0] }
  ]);

  var bytes = buildMidiFile(1, 480, [conductor, rhTrack, lhTrack, drumTrack]);
  var trackObj = MidiParser.midiToTrack(bytes, { fileName: "River_Test.midi" });

  assert.strictEqual(trackObj.stats.format, 1);
  assert.strictEqual(trackObj.stats.trackSplitMode, "multi-track");
  assert.strictEqual(trackObj.stats.skippedPercussion, 2, "Channel 10 drum notes skipped");
  assert.strictEqual(trackObj.notes.length, 6, "Only the 6 piano notes kept");
  assert.strictEqual(trackObj.key, "A");
  assert.strictEqual(trackObj.mode, "major");
  assert.strictEqual(trackObj.preferFlats, false);
  assert.strictEqual(trackObj.timeSignature, "2/4");
  assert.strictEqual(trackObj.beatsPerBar, 2);
  assert.strictEqual(trackObj.totalBars, 2);
  assert.strictEqual(trackObj.bpm, 60);
  assert.strictEqual(trackObj.tempoMap.length, 2);
  assert.strictEqual(trackObj.tempoMap[0].bpm, 60);
  assert.strictEqual(trackObj.tempoMap[1].bpm, 120);
  assert.strictEqual(trackObj.tempoMap[1].beat, 2);
  assert.strictEqual(trackObj.tempoMap[1].timeSec, 2);

  // Verify multi-track hand assignment overrides Middle C cleanly
  var rhLow = trackObj.notes.find(function (n) { return n.midi === 59; });
  var lhHigh = trackObj.notes.find(function (n) { return n.midi === 60; });
  assert.strictEqual(rhLow.hand, "R", "RH track note B3 stays R");
  assert.strictEqual(lhHigh.hand, "L", "LH track note C4 stays L");

  // Verify multi-tempo seconds math
  var e5 = trackObj.notes.find(function (n) { return n.midi === 76; });
  assert.strictEqual(e5.bar, 2);
  assert.strictEqual(e5.timeSec, 2);
  assert.strictEqual(e5.durSec, 0.5);
}

function testSustainPedalCC64Handling() {
  // Note C4 played beat 0..0.5 with sustain pedal down beat 0..2.0,
  // and E4 played beat 0.5..1.0 then re-struck at beat 1.5..2.0 while pedal is still down!
  var track = buildTrackChunk([
    { delta: 0, bytes: metaTempo(120) },
    { delta: 0, bytes: [0xb0, 64, 127] },   // Pedal DOWN at beat 0
    { delta: 0, bytes: [0x90, 60, 90] },    // C4 ON at beat 0
    { delta: 240, bytes: [0x80, 60, 0] },   // C4 OFF at beat 0.5 (should sustain to beat 2.0!)
    { delta: 0, bytes: [0x90, 64, 90] },    // E4 ON at beat 0.5
    { delta: 240, bytes: [0x80, 64, 0] },   // E4 OFF at beat 1.0 (sustains until re-strike at beat 1.5!)
    { delta: 240, bytes: [0x90, 64, 95] },  // E4 re-struck at beat 1.5
    { delta: 240, bytes: [0x80, 64, 0] },   // E4 OFF at beat 2.0
    { delta: 0, bytes: [0xb0, 64, 0] }      // Pedal UP at beat 2.0
  ]);

  var bytes = buildMidiFile(0, 480, [track]);
  var trackObj = MidiParser.midiToTrack(bytes, { fileName: "pedal.mid" });

  assert.strictEqual(trackObj.sustainEvents.length, 2);
  assert.strictEqual(trackObj.sustainEvents[0].active, true);
  assert.strictEqual(trackObj.sustainEvents[1].active, false);
  assert.strictEqual(trackObj.sustainEvents[1].beat, 2);

  var c4 = trackObj.notes.find(function (n) { return n.midi === 60; });
  assert.strictEqual(c4.dur, 2, "C4 sustains cleanly to CC64 pedal release at beat 2");

  var e4s = trackObj.notes.filter(function (n) { return n.midi === 64; });
  assert.strictEqual(e4s.length, 2);
  assert.ok(e4s[0].beat + e4s[0].dur < e4s[1].beat, "Sustained E4 trims strictly before re-strike (zero overlap collision)");
  assert.ok(e4s[0].dur > 0.9 && e4s[0].dur < 1.0, "First E4 extends from 0.5 to just before 1.5");

  // Stuck CC64=127 without matching CC64=0 must NOT bloat note durations
  var stuckTrack = buildTrackChunk([
    { delta: 0, bytes: metaTempo(120) },
    { delta: 0, bytes: [0xb0, 64, 127] },
    { delta: 0, bytes: [0x90, 60, 90] },
    { delta: 240, bytes: [0x80, 60, 0] }
  ]);
  var stuckObj = MidiParser.midiToTrack(buildMidiFile(0, 480, [stuckTrack]), { fileName: "stuck.mid" });
  assert.strictEqual(stuckObj.notes[0].dur, 0.5, "Unclosed CC64 pedal down does not bloat note duration");
}

function testErrorHandlingForCorruptedAndInvalidFiles() {
  assert.throws(function () { MidiParser.parseMidi(new Uint8Array([])); }, /too short/i);
  assert.throws(function () { MidiParser.parseMidi(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])); }, /MThd/);
  // Format 2 unsupported
  var fmt2 = buildMidiFile(2, 480, [buildTrackChunk([])]);
  assert.throws(function () { MidiParser.parseMidi(fmt2); }, /Unsupported MIDI format/);
  // Zero ticks-per-quarter
  var zeroTpq = buildMidiFile(0, 0, [buildTrackChunk([])]);
  assert.throws(function () { MidiParser.parseMidi(zeroTpq); }, /ticks-per-quarter/i);
  // Header with no MTrk chunks
  var noTracks = buildMidiFile(0, 480, []);
  assert.throws(function () { MidiParser.parseMidi(noTracks); }, /no MTrk/i);
  // Percussion-only file throws clear error in midiToTrack
  var onlyDrums = buildMidiFile(0, 480, [buildTrackChunk([
    { delta: 0, bytes: [0x99, 36, 100] },
    { delta: 240, bytes: [0x89, 36, 0] }
  ])]);
  assert.throws(function () { MidiParser.midiToTrack(onlyDrums); }, /No playable piano notes/i);
}

function testEndToEndCompatibilityWithPianoEngine() {
  var conductor = buildTrackChunk([
    { delta: 0, bytes: metaTimeSig(4, 2) },
    { delta: 0, bytes: metaTempo(60) },
    { delta: 1920, bytes: metaTempo(120) } // Bar 2 switches to 120 BPM
  ]);
  var rh = buildTrackChunk([
    { delta: 0, bytes: [0x90, 64, 100] },     // E4 beat 0
    { delta: 480, bytes: [0x80, 64, 0] },
    { delta: 0, bytes: [0x90, 67, 100] },     // G4 beat 1
    { delta: 480, bytes: [0x80, 67, 0] },
    { delta: 960, bytes: [0x90, 72, 100] },   // C5 beat 4 (bar 2)
    { delta: 480, bytes: [0x80, 72, 0] }
  ]);
  var lh = buildTrackChunk([
    { delta: 0, bytes: [0x90, 48, 90] },      // C3 beat 0
    { delta: 960, bytes: [0x80, 48, 0] },
    { delta: 960, bytes: [0x90, 55, 90] },    // G3 beat 4 (bar 2)
    { delta: 960, bytes: [0x80, 55, 0] }
  ]);

  var raw = buildMidiFile(1, 480, [conductor, rh, lh]);
  var parsedTrack = MidiParser.midiToTrack(raw, { fileName: "EngineCheck.mid" });
  var norm = Engine.normalizeTrack(parsedTrack);

  assert.strictEqual(norm.id, "midi-enginecheck");
  assert.strictEqual(norm.coverage, "Custom MIDI \u00b7 2 bars");
  assert.strictEqual(norm.totalBars, 2);
  assert.strictEqual(norm.totalBeats, 8);
  assert.ok(Array.isArray(norm.tempoMap) && norm.tempoMap.length === 2);

  // 1. Standard playback + metronome + chord readout
  var tl = Engine.createTimelineState(norm, { speed: 1, handFilter: "both", metronome: true });
  tl.playing = true;
  var s1 = Engine.stepTimeline(tl, 0.05); // 60 BPM -> +0.05 beats
  assert.strictEqual(s1.noteOns.length, 2, "Both C3 (LH) and E4 (RH) trigger at beat 0");
  assert.ok(s1.metronome && s1.metronome.isDownbeat);
  var chord = Engine.detectChord(s1.noteOns.map(function (n) { return n.midi; }), norm.preferFlats, norm.key);
  assert.ok(chord.count === 2);

  // 2. Multi-tempo step speed: at beat 4 (120 BPM), dt=0.05s advances 0.1 beats (2x faster than at 60 BPM!)
  Engine.seekTimeline(tl, 4.0);
  Engine.stepTimeline(tl, 0.05);
  assert.ok(Math.abs((tl.beat - 4.0) - 0.1) < 1e-6, "Multi-tempo playback advances at 120 BPM in bar 2");

  // 3. Hand filter (Right only / Left only)
  Engine.seekTimeline(tl, 0);
  tl.handFilter = "right";
  var sRight = Engine.stepTimeline(tl, 0.05);
  assert.strictEqual(sRight.noteOns.length, 1);
  assert.strictEqual(sRight.noteOns[0].hand, "R");

  Engine.seekTimeline(tl, 0);
  tl.handFilter = "left";
  var sLeft = Engine.stepTimeline(tl, 0.05);
  assert.strictEqual(sLeft.noteOns.length, 1);
  assert.strictEqual(sLeft.noteOns[0].hand, "L");

  // 4. Wait Mode
  tl.handFilter = "both";
  tl.waitMode = true;
  Engine.seekTimeline(tl, 0.98);
  var waitStep = Engine.stepTimeline(tl, 0.05);
  assert.deepStrictEqual(waitStep.waitingFor, [67]);
  var done = Engine.applyUserNoteToWait(tl, 67);
  assert.strictEqual(done.completed, true);

  // 5. A-B Bar Loop (Bar 1)
  tl.waitMode = false;
  Engine.setLoopRange(tl, true, 1, 1);
  Engine.seekTimeline(tl, 3.98);
  var looped = Engine.stepTimeline(tl, 0.05);
  assert.strictEqual(looped.looped, true);
  assert.ok(tl.beat < 0.2);

  // 6. Visible falling notes
  var vis = Engine.getVisibleNotes(tl, 8, 0.1);
  assert.strictEqual(vis.length, 5);
}

testFormat0MiddleCSplitRunningStatusAndChords();
testFormat1MultiTrackSplitPercussionSkipAndMultiTempo();
testSustainPedalCC64Handling();
testErrorHandlingForCorruptedAndInvalidFiles();
testEndToEndCompatibilityWithPianoEngine();

console.log("midi-file-parser.test.js ok");
