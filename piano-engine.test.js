"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Engine = require("./piano-engine.js");

function testKeyboardLayout88() {
  var layout = Engine.buildKeyboardLayout();
  assert.strictEqual(layout.keys.length, 88, "Must have 88 keys");
  assert.strictEqual(layout.whiteCount, 52, "Must have 52 white keys");
  var blackCount = layout.keys.filter(function (k) { return k.isBlack; }).length;
  assert.strictEqual(blackCount, 36, "Must have 36 black keys");
  assert.strictEqual(layout.keys[0].midi, 21, "Lowest key is A0 (21)");
  assert.strictEqual(layout.keys[0].noteSharp, "A0");
  assert.strictEqual(layout.keys[87].midi, 108, "Highest key is C8 (108)");
  assert.strictEqual(layout.keys[87].noteSharp, "C8");
  assert.strictEqual(layout.byMidi[60].noteSharp, "C4");
  assert.strictEqual(layout.byMidi[60].isBlack, false);
  assert.strictEqual(layout.byMidi[61].isBlack, true);

  // White keys strictly increasing in X
  var prevX = -Infinity;
  layout.keys.forEach(function (k) {
    if (!k.isBlack) {
      assert.ok(k.x > prevX, "White key X must strictly increase: " + k.noteSharp);
      prevX = k.x;
    }
  });
  // Black keys sit between their adjacent white keys
  layout.keys.forEach(function (k) {
    if (k.isBlack) {
      var leftW = layout.byMidi[k.midi - 1];
      var rightW = layout.byMidi[k.midi + 1];
      assert.ok(k.x > leftW.x && k.x < rightW.x, "Black key sits between adjacent white keys: " + k.noteSharp);
    }
  });
}

function testOctaveWindowing() {
  assert.strictEqual(Engine.defaultRangeForWidth(390), "2oct", "Mobile defaults to 2-octave playable window");
  assert.strictEqual(Engine.defaultRangeForWidth(1280), "4oct", "Desktop defaults to 4-octave wide studio window");

  var mobWin = Engine.createOctaveWindow("2oct");
  assert.strictEqual(mobWin.startMidi, 48); // C3
  assert.strictEqual(mobWin.endMidi, 72);   // C5 (centered on C4=60)
  assert.strictEqual((mobWin.startMidi + mobWin.endMidi) / 2, 60, "Mobile 2oct window centered on C4");
  assert.strictEqual(mobWin.canShiftDown, true);
  assert.strictEqual(mobWin.canShiftUp, true);

  var deskWin = Engine.createOctaveWindow("4oct");
  assert.strictEqual(deskWin.startMidi, 36); // C2
  assert.strictEqual(deskWin.endMidi, 84);   // C6
  assert.strictEqual((deskWin.startMidi + deskWin.endMidi) / 2, 60, "Desktop 4oct window centered on C4");

  // Shift up & clamp to C8
  var shiftedUp = Engine.shiftOctaveWindow(mobWin, 1);
  assert.strictEqual(shiftedUp.startMidi, 60);
  assert.strictEqual(shiftedUp.endMidi, 84);
  var clampedTop = Engine.shiftOctaveWindow(mobWin, 10);
  assert.strictEqual(clampedTop.endMidi, 108);
  assert.strictEqual(clampedTop.startMidi, 84);
  assert.strictEqual(clampedTop.canShiftUp, false);

  // Shift down & clamp to A0
  var clampedBot = Engine.shiftOctaveWindow(mobWin, -10);
  assert.strictEqual(clampedBot.startMidi, 21);
  assert.strictEqual(clampedBot.endMidi, 45);
  assert.strictEqual(clampedBot.canShiftDown, false);

  // 88 keys
  var full = Engine.createOctaveWindow("88");
  assert.strictEqual(full.startMidi, 21);
  assert.strictEqual(full.endMidi, 108);
  assert.strictEqual(full.canShiftDown, false);
  assert.strictEqual(full.canShiftUp, false);

  var layout = Engine.buildKeyboardLayout();
  var bounds = Engine.windowBoundsX(layout, mobWin);
  assert.ok(bounds.span > 14 && bounds.span < 16.5, "2oct X span matches ~15 white keys");
}

function testMovableDoSiAndLabels() {
  // Tonic C: C=Do, D=Re, E=Mi, F=Fa, G=Sol, A=La, B=Si
  assert.strictEqual(Engine.solfegeForMidi(60, "C"), "Do");
  assert.strictEqual(Engine.solfegeForMidi(62, "C"), "Re");
  assert.strictEqual(Engine.solfegeForMidi(64, "C"), "Mi");
  assert.strictEqual(Engine.solfegeForMidi(65, "C"), "Fa");
  assert.strictEqual(Engine.solfegeForMidi(67, "C"), "Sol");
  assert.strictEqual(Engine.solfegeForMidi(69, "C"), "La");
  assert.strictEqual(Engine.solfegeForMidi(71, "C"), "Si");

  // Tonic A (River Flows in You): A=Do, B=Re, C#=Mi, D=Fa, E=Sol, F#=La, G#=Si
  assert.strictEqual(Engine.solfegeForMidi(69, "A"), "Do");
  assert.strictEqual(Engine.solfegeForMidi(71, "A"), "Re");
  assert.strictEqual(Engine.solfegeForMidi(73, "A"), "Mi");
  assert.strictEqual(Engine.solfegeForMidi(74, "A"), "Fa");
  assert.strictEqual(Engine.solfegeForMidi(76, "A"), "Sol");
  assert.strictEqual(Engine.solfegeForMidi(78, "A"), "La");
  assert.strictEqual(Engine.solfegeForMidi(80, "A"), "Si");

  // Tonic Ab (Nuvole Bianche): Ab=Do, Bb=Re, C=Mi, Db=Fa, Eb=Sol, F=La, G=Si
  assert.strictEqual(Engine.solfegeForMidi(68, "Ab"), "Do");
  assert.strictEqual(Engine.solfegeForMidi(60, "Ab"), "Mi");
  assert.strictEqual(Engine.solfegeForMidi(67, "Ab"), "Si");

  // Label modes
  assert.strictEqual(Engine.labelForKey(60, "off", "C", false), "");
  assert.strictEqual(Engine.labelForKey(60, "ag", "C", false), "C4");
  assert.strictEqual(Engine.labelForKey(61, "ag", "C", false), "C#");
  assert.strictEqual(Engine.labelForKey(61, "ag", "Ab", true), "Db");
  assert.strictEqual(Engine.labelForKey(69, "solfege", "A", false), "Do");
}

function testChordDetection() {
  var cMaj = Engine.detectChord([60, 64, 67], false, "C");
  assert.strictEqual(cMaj.chord, "C maj");
  assert.strictEqual(cMaj.solfege, "Do \u00b7 Mi \u00b7 Sol");

  var aMin = Engine.detectChord([57, 60, 64], false, "C");
  assert.strictEqual(aMin.chord, "Am");

  var fSharpMin = Engine.detectChord([54, 57, 61], false, "A");
  assert.strictEqual(fSharpMin.chord, "F#m");

  var g7 = Engine.detectChord([55, 59, 62, 65], false, "C");
  assert.strictEqual(g7.chord, "G7");

  // First inversion C/E
  var cOverE = Engine.detectChord([64, 67, 72], false, "C");
  assert.strictEqual(cOverE.chord, "C maj/E");

  // Single note
  var single = Engine.detectChord([69], false, "A");
  assert.strictEqual(single.chord, "A4");
  assert.strictEqual(single.solfege, "Do");

  // Empty
  var empty = Engine.detectChord([], false, "C");
  assert.strictEqual(empty.count, 0);
  assert.strictEqual(empty.chord, "");
}

function testQwertyAndMidiMapping() {
  // Lower octave (baseOctave 3 -> C3=48): Z..M + S,D,G,H,J
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyZ", 3), 48); // C3
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyS", 3), 49); // C#3
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyX", 3), 50); // D3
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyD", 3), 51); // D#3
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyG", 3), 54); // F#3
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyH", 3), 56); // G#3
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyJ", 3), 58); // A#3
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyM", 3), 59); // B3

  // Upper octave (C4=60): Q..P + 2,3,5,6,7
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyQ", 3), 60); // C4
  assert.strictEqual(Engine.qwertyCodeToMidi("Digit2", 3), 61); // C#4
  assert.strictEqual(Engine.qwertyCodeToMidi("Digit3", 3), 63); // D#4
  assert.strictEqual(Engine.qwertyCodeToMidi("Digit5", 3), 66); // F#4
  assert.strictEqual(Engine.qwertyCodeToMidi("Digit6", 3), 68); // G#4
  assert.strictEqual(Engine.qwertyCodeToMidi("Digit7", 3), 70); // A#4
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyP", 3), 76); // E5

  // Shifted octave up
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyZ", 4), 60);
  assert.strictEqual(Engine.qwertyCodeToMidi("KeyA", 3), null);

  // MIDI parser
  var on = Engine.parseMidiMessage([0x90, 60, 100]);
  assert.strictEqual(on.type, "noteon");
  assert.strictEqual(on.midi, 60);
  assert.ok(on.velocity > 0.75 && on.velocity < 0.85);

  var offZero = Engine.parseMidiMessage([0x90, 60, 0]);
  assert.strictEqual(offZero.type, "noteoff");
  assert.strictEqual(offZero.midi, 60);

  var off = Engine.parseMidiMessage([0x80, 64, 64]);
  assert.strictEqual(off.type, "noteoff");
  assert.strictEqual(off.midi, 64);

  var susOn = Engine.parseMidiMessage([0xb0, 64, 127]);
  assert.strictEqual(susOn.type, "sustain");
  assert.strictEqual(susOn.active, true);

  var susOff = Engine.parseMidiMessage([0xb0, 64, 0]);
  assert.strictEqual(susOff.type, "sustain");
  assert.strictEqual(susOff.active, false);

  assert.strictEqual(Engine.parseMidiMessage([0x90, 10, 100]), null, "Out-of-88-key range ignored");
}

function testTimelineLoopHandAndMetronome() {
  var track = Engine.normalizeTrack({
    id: "test-track",
    bpm: 120, // 2 beats per second
    beatsPerBar: 4,
    totalBars: 2,
    notes: [
      [60, 0, 1, "R", 0.8],
      [48, 0, 1, "L", 0.7],
      [64, 1, 1, "R", 0.8],
      [67, 4, 2, "R", 0.8]
    ]
  });

  var tl = Engine.createTimelineState(track, { speed: 1, handFilter: "both", metronome: true });
  tl.playing = true;

  // Step 0.05s at 120 BPM = 0.1 beats -> fires both beat-0 notes + downbeat metronome click
  var s1 = Engine.stepTimeline(tl, 0.05);
  assert.strictEqual(s1.noteOns.length, 2, "Both RH & LH beat-0 notes fire");
  assert.ok(s1.metronome && s1.metronome.isDownbeat && s1.metronome.bar === 1 && s1.metronome.beatInBar === 1);

  // Hand filter Right only
  Engine.seekTimeline(tl, 0);
  tl.handFilter = "right";
  var sRight = Engine.stepTimeline(tl, 0.05);
  assert.strictEqual(sRight.noteOns.length, 1);
  assert.strictEqual(sRight.noteOns[0].hand, "R");

  // Speed 0.5x advances half as fast
  var bBefore = tl.beat;
  tl.speed = 0.5;
  Engine.stepTimeline(tl, 0.1); // at 120 BPM * 0.5 = 60 BPM = 1 beat/s -> 0.1 beats
  assert.ok(Math.abs((tl.beat - bBefore) - 0.1) < 1e-6);

  // A-B Bar Loop (Bar 1 only: beats 0..4)
  tl.speed = 1;
  tl.handFilter = "both";
  Engine.setLoopRange(tl, true, 1, 1);
  Engine.seekTimeline(tl, 3.95);
  var sLoop = Engine.stepTimeline(tl, 0.05); // +0.1 beats -> crosses 4.0 -> loops to 0!
  assert.strictEqual(sLoop.looped, true);
  assert.ok(tl.beat < 0.2, "Beat wrapped cleanly to start of Bar 1");

  // Visible notes query
  var vis = Engine.getVisibleNotes(tl, 8, 0.1);
  assert.strictEqual(vis.length, 4);
}

function testWaitModeMatching() {
  var track = Engine.normalizeTrack({
    id: "wait-test",
    bpm: 120,
    beatsPerBar: 4,
    totalBars: 1,
    notes: [
      [48, 0.5, 1, "L", 0.7], // Chord cluster at beat 0.5: C3 (L) + C4 (R) + E4 (R)
      [60, 0.5, 1, "R", 0.8],
      [64, 0.5, 1, "R", 0.8],
      [67, 2.0, 1, "R", 0.8]
    ]
  });

  var tl = Engine.createTimelineState(track, { speed: 1, handFilter: "both", waitMode: true });
  tl.playing = true;

  // Advance across beat 0.5 -> Wait Mode must freeze right at beat 0.5 requiring [48, 60, 64]
  Engine.seekTimeline(tl, 0.45);
  var step1 = Engine.stepTimeline(tl, 0.05); // tries to move 0.45 -> 0.55
  assert.strictEqual(tl.beat, 0.5, "Wait Mode pauses right on due beat");
  assert.deepStrictEqual(step1.waitingFor, [48, 60, 64]);

  // Further time ticks remain frozen until user plays all 3 keys
  var stepFrozen = Engine.stepTimeline(tl, 0.05);
  assert.strictEqual(tl.beat, 0.5);
  assert.deepStrictEqual(stepFrozen.waitingFor, [48, 60, 64]);

  // Wrong note does not clear Wait Mode
  var wrong = Engine.applyUserNoteToWait(tl, 62);
  assert.strictEqual(wrong.matched, false);
  assert.strictEqual(wrong.completed, false);
  assert.deepStrictEqual(wrong.remaining, [48, 60, 64]);

  // Play 2 of 3 chord notes -> still waiting for remaining note
  var p1 = Engine.applyUserNoteToWait(tl, 48);
  assert.strictEqual(p1.matched, true);
  assert.strictEqual(p1.completed, false);
  assert.deepStrictEqual(p1.remaining, [60, 64]);

  var p2 = Engine.applyUserNoteToWait(tl, 60);
  assert.strictEqual(p2.matched, true);
  assert.strictEqual(p2.completed, false);
  assert.deepStrictEqual(p2.remaining, [64]);

  // Play final note 64 -> cluster completes & playback resumes!
  var p3 = Engine.applyUserNoteToWait(tl, 64);
  assert.strictEqual(p3.matched, true);
  assert.strictEqual(p3.completed, true);
  assert.deepStrictEqual(p3.remaining, []);
  assert.strictEqual(tl.waitPending, null);

  // Hand filter Left only waits for Left-hand notes!
  Engine.seekTimeline(tl, 0.45);
  tl.handFilter = "left";
  var stepLeft = Engine.stepTimeline(tl, 0.05);
  assert.deepStrictEqual(stepLeft.waitingFor, [48]);
  var doneLeft = Engine.applyUserNoteToWait(tl, 48);
  assert.strictEqual(doneLeft.completed, true);
}

function testCuratedTracksJson() {
  var raw = JSON.parse(fs.readFileSync(path.join(__dirname, "data/tracks.json"), "utf8"));
  assert.ok(raw && raw.tracks, "tracks.json has tracks map");
  var requiredPieces = [
    "river-flows-in-you",
    "comptine-d-un-autre-ete",
    "nuvole-bianche",
    "the-entertainer"
  ];
  requiredPieces.forEach(function (id) {
    assert.ok(raw.tracks[id], "Missing curated track for piece: " + id);
    var norm = Engine.normalizeTrack(raw.tracks[id]);
    assert.ok(norm.notes.length >= 80, id + " has substantial musical notes (" + norm.notes.length + ")");
    assert.ok(norm.totalBars >= 8, id + " has multiple bars");
    var hasR = norm.notes.some(function (n) { return n.hand === "R"; });
    var hasL = norm.notes.some(function (n) { return n.hand === "L"; });
    assert.ok(hasR && hasL, id + " includes both Right and Left hand parts");
    norm.notes.forEach(function (n) {
      assert.ok(n.midi >= 21 && n.midi <= 108, "MIDI note in 88-key range");
      assert.ok(n.dur > 0, "Positive duration");
    });
  });

  // Also ensure drills + free play exist
  assert.ok(raw.tracks["drill-timing-pulse"], "Timing & pulse drill present");
  assert.ok(raw.tracks["drill-solfege-cadence"], "Solfege cadence drill present");
  assert.ok(raw.tracks["free-play"], "Free play studio track present");
}

testKeyboardLayout88();
testOctaveWindowing();
testMovableDoSiAndLabels();
testChordDetection();
testQwertyAndMidiMapping();
testTimelineLoopHandAndMetronome();
testWaitModeMatching();
testCuratedTracksJson();

console.log("piano-engine.test.js ok");
