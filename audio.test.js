var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Rules = require("./audio-rules.js");
var Analyze = require("./audio-analyze.js");

function withinOnePercent(actual, expected, label) {
  assert.ok(typeof actual === "number" && isFinite(actual), label + " detected a BPM");
  var err = Math.abs(actual - expected) / expected;
  assert.ok(err < 0.01, label + " BPM " + actual + " is within 1% of " + expected + " (err " + err + ")");
}

function clicks(bpm) {
  return Analyze.clickTrack(bpm, 44100, 16, 0.2);
}

[52, 60, 66].forEach(function (bpm) {
  var samples = clicks(bpm);
  var times = Analyze.detectOnsets(samples, 44100).map(function (row) { return row.time; });
  assert.ok(times.length >= 12, bpm + " BPM found onsets, got " + times.length);
  withinOnePercent(Analyze.estimateBpm(times, bpm), bpm, "hinted " + bpm);
  withinOnePercent(Analyze.estimateBpm(times, null), bpm, "free " + bpm);
});

var dotted = Analyze.clickTrack(40, 44100, 12, 0.25);
var dottedTimes = Analyze.detectOnsets(dotted, 44100).map(function (row) { return row.time; });
assert.ok(dottedTimes.length >= 8, "dotted-quarter clicks found, got " + dottedTimes.length);
withinOnePercent(Analyze.estimateBpm(dottedTimes, 40), 40, "dotted quarter 40");
withinOnePercent(Analyze.estimateBpm(dottedTimes, null), 40, "dotted quarter 40 free");

[22050, 48000].forEach(function (rate) {
  var samples = Analyze.clickTrack(60, rate, 10, 0.15);
  var times = Analyze.detectOnsets(samples, rate).map(function (row) { return row.time; });
  withinOnePercent(Analyze.estimateBpm(times, 60), 60, "60 BPM at " + rate);
});

var lead = 0.45;
var led = Analyze.clickTrack(60, 22050, 8, lead);
var foundLead = Analyze.firstStrongOnset(led, 22050);
assert.ok(Math.abs(foundLead - lead) < 0.03, "first onset " + foundLead + " near " + lead);

function take(pieceId, bpm, target, extra) {
  var opts = extra || {};
  var beats = opts.beats || 8;
  var samples = Analyze.clickTrack(bpm, 44100, beats, 0);
  return Analyze.analyzeTake(samples, 44100, {
    pieceId: pieceId,
    title: opts.title || "",
    targetBpm: target,
    barStart: opts.barStart || 1,
    barCount: opts.barCount || 2,
    startTime: 0,
    beatUnit: opts.beatUnit,
    timeSignature: opts.timeSignature,
    beatsPerBar: opts.beatsPerBar
  });
}

var onTime = take("melia", 60, 60, { barCount: 2, beats: 8 });
withinOnePercent(onTime.playedBpm, 60, "melia take");
assert.strictEqual(onTime.verdict, "ok");
assert.strictEqual(onTime.bars[0].verdict, "ok");
assert.strictEqual(onTime.bars[1].verdict, "ok");
assert.ok(onTime.bars[0].offsetMs !== null && Math.abs(onTime.bars[0].offsetMs) <= 40, "offset " + onTime.bars[0].offsetMs);
assert.strictEqual(Rules.timingOf(onTime.bars[0].offsetMs, 1).label, "on time");
assert.ok(onTime.steadiness >= 90, "even clicks are steady " + onTime.steadiness);
assert.strictEqual(onTime.cleanHold, true);

var rushed = take("melia", 72, 60, { barCount: 2, beats: 12 });
withinOnePercent(rushed.playedBpm, 72, "rushed");
assert.strictEqual(rushed.verdict, "bad");
assert.strictEqual(rushed.direction, "rushing");
assert.strictEqual(rushed.bars[0].direction, "rushing");
assert.strictEqual(rushed.cleanHold, false);

var drag = take("the-entertainer", 56, 60, { barCount: 2, beats: 8, beatsPerBar: 4, timeSignature: "4/4" });
assert.strictEqual(drag.bars[0].verdict, "warn", "about 6.7% is a warning on a strict piece");
assert.strictEqual(drag.bars[0].direction, "dragging");

var riverOk = take("river-flows-in-you", 64, 60, { barCount: 2, beats: 8, barStart: 1 });
assert.strictEqual(riverOk.bars[0].verdict, "ok", "under 8% on the river opening");
assert.strictEqual(riverOk.bars[0].offsetMs, null, "rubato skips the grid");

var riverWarn = take("river-flows-in-you", 68, 60, { barCount: 1, beats: 6, barStart: 9 });
assert.strictEqual(riverWarn.bars[0].verdict, "warn");

var riverBad = take("river-flows-in-you", 48, 60, { barCount: 1, beats: 8, barStart: 30 });
assert.strictEqual(riverBad.bars[0].verdict, "bad", "b section allows 18%");
assert.strictEqual(riverBad.direction, "dragging");

var riverEdge = take("river-flows-in-you", 70, 60, { barCount: 1, beats: 8, barStart: 41 });
assert.strictEqual(riverEdge.bars[0].verdict, "warn", "16.7% is inside the b-section warning");

var coda = take("river-flows-in-you", 80, 60, { barCount: 2, beats: 8, barStart: 49 });
assert.strictEqual(coda.verdict, "none");
assert.strictEqual(coda.bars[0].verdict, "none");
assert.ok(coda.bars[0].bpm > 0, "coda still measures a tempo");
assert.strictEqual(coda.cleanHold, false);
assert.ok(coda.steadiness >= 75);

var nuvoleOpen = take("nuvole-bianche", 40, 40, { barCount: 1, beats: 4, barStart: 2 });
assert.strictEqual(nuvoleOpen.bars[0].verdict, "none");
assert.strictEqual(nuvoleOpen.beatUnit, "dotted-quarter");

var nuvoleBody = take("nuvole-bianche", 64, 56, { barCount: 1, beats: 6, barStart: 17 });
assert.strictEqual(nuvoleBody.bars[0].verdict, "warn", "about 14% on blk-02 to blk-11");

var nuvoleEnd = take("nuvole-bianche", 70, 60, { barCount: 1, beats: 4, barStart: 90 });
assert.strictEqual(nuvoleEnd.bars[0].verdict, "none");

var comptineStrict = take("comptine-d-un-autre-ete", 69, 66, { barCount: 1, beats: 6, barStart: 8 });
assert.strictEqual(comptineStrict.bars[0].verdict, "warn");
assert.ok(comptineStrict.bars[0].offsetMs !== null);

var comptineEnd = take("comptine-d-un-autre-ete", 63, 58, { barCount: 1, beats: 6, barStart: 49 });
assert.strictEqual(comptineEnd.bars[0].verdict, "warn", "blk-07 uses 8–15%");
assert.strictEqual(comptineEnd.bars[0].offsetMs, null);

var sparse = Analyze.analyzeTake(Analyze.clickTrack(60, 44100, 2, 0), 44100, {
  pieceId: "melia",
  targetBpm: 60,
  barStart: 1,
  barCount: 1,
  startTime: 0
});
assert.strictEqual(sparse.bars[0].verdict, "none", "fewer than 3 onsets is no verdict");

assert.strictEqual(Rules.bpmVerdict(61.2, 60, Rules.bandFor(Rules.profileFor({ id: "melia" }), 1)).verdict, "ok");
assert.strictEqual(Rules.bpmVerdict(64, 60, Rules.bandFor(Rules.profileFor({ id: "the-entertainer" }), 3)).verdict, "warn");
assert.strictEqual(Rules.bpmVerdict(70, 60, Rules.bandFor(Rules.profileFor({ id: "the-entertainer" }), 3)).verdict, "bad");
assert.strictEqual(Rules.bpmVerdict(70, 60, Rules.bandFor(Rules.profileFor({ id: "the-entertainer" }), 3)).direction, "rushing");
assert.strictEqual(Rules.bpmVerdict(50, 60, Rules.bandFor(Rules.profileFor({ id: "melia" }), 1)).direction, "dragging");

assert.strictEqual(Rules.spreadScore(0.03, 0.03, 0.15), 100);
assert.strictEqual(Rules.spreadScore(0.15, 0.03, 0.15), 0);
assert.strictEqual(Rules.spreadScore(0.09, 0.03, 0.15), 50);
assert.strictEqual(Rules.steadinessFromIois([1, 1, 1, 1], false), 100);
assert.strictEqual(Rules.steadinessFromIois([0.9, 0.95, 1, 1.05, 1.1], true), 100);
assert.ok(Rules.steadinessFromIois([0.9, 0.95, 1, 1.05, 1.1], false) < 100);
var wiggle = Rules.steadinessFromIois([1, 1.2, 1, 1.2, 1, 1.2], false);
assert.ok(wiggle > 50 && wiggle < 85, "alternating IOIs land mid-scale, got " + wiggle);
assert.ok(Rules.steadinessFromIois([1, 1.4, 0.7, 1.5, 0.6, 1.3], false) < 40);

assert.strictEqual(Rules.timingOf(20, 1).label, "on time");
assert.strictEqual(Rules.timingOf(-30, 1).label, "on time");
assert.strictEqual(Rules.timingOf(80, 1).label, "a little late");
assert.strictEqual(Rules.timingOf(-90, 1).label, "a little early");
assert.strictEqual(Rules.timingOf(150, 1).label, "off");
assert.strictEqual(Rules.timingOf(50, 1.5).label, "on time", "4% of a 1.5s beat is 60ms");
assert.strictEqual(Rules.timingOf(140, 1.5).label, "a little late", "10% of a 1.5s beat is 150ms");
assert.strictEqual(Rules.timingOf(180, 1.5).label, "off");

assert.strictEqual(Rules.cleanHold([
  { verdict: "ok", steadiness: 90 },
  { verdict: "ok", steadiness: 80 },
  { verdict: "ok", steadiness: 80 },
  { verdict: "ok", steadiness: 76 },
  { verdict: "warn", steadiness: 70 }
]), true);
assert.strictEqual(Rules.cleanHold([
  { verdict: "ok", steadiness: 90 },
  { verdict: "ok", steadiness: 90 },
  { verdict: "ok", steadiness: 90 },
  { verdict: "warn", steadiness: 90 },
  { verdict: "bad", steadiness: 90 }
]), false, "three of five is under 80%");
assert.strictEqual(Rules.cleanHold([
  { verdict: "ok", steadiness: 70 },
  { verdict: "ok", steadiness: 70 }
]), false);
assert.strictEqual(Rules.cleanHold([
  { verdict: "none", steadiness: 90 },
  { verdict: "none", steadiness: 90 }
]), false);

var marks = Rules.lineMarks([
  { bar: 1, bpm: 60, verdict: "ok" },
  { bar: 2, bpm: 61, verdict: "ok" },
  { bar: 3, bpm: 70, verdict: "bad" },
  { bar: 4, bpm: 62, verdict: "warn" }
], [
  { n: 1, bars: "1-2" },
  { n: 2, bars: "3-4" }
]);
assert.strictEqual(marks[0].verdict, "ok");
assert.strictEqual(marks[0].emoji, "\u2705");
assert.strictEqual(marks[1].verdict, "bad");
assert.ok(Math.abs(marks[0].bpm - 60.5) < 0.01);

var river = Rules.profileFor({ id: "river-flows-in-you", title: "River Flows in You" });
assert.strictEqual(river.beatUnit, "quarter");
assert.strictEqual(river.beatsPerBar, 4);
var nuvole = Rules.profileFor({ id: "nuvole-bianche" });
assert.strictEqual(nuvole.beatUnit, "dotted-quarter");
assert.strictEqual(nuvole.beatsPerBar, 4);
var entertainer = Rules.profileFor({ title: "The Entertainer" });
assert.strictEqual(entertainer.beatsPerBar, 2);
assert.strictEqual(entertainer.timeSignature, "2/4");
var override = Rules.profileFor({ id: "river-flows-in-you", beatUnit: "eighth", timeSignature: "6/8" });
assert.strictEqual(override.beatUnit, "eighth");
assert.ok(Math.abs(override.beatsPerBar - 6) < 1e-9);
var compound = Rules.profileFor({ id: "river-flows-in-you", beatUnit: "dotted-quarter", timeSignature: "6/8" });
assert.ok(Math.abs(compound.beatsPerBar - 2) < 1e-9);

var autoLed = Analyze.analyzeTake(Analyze.clickTrack(60, 22050, 8, 0.45), 22050, {
  pieceId: "example-etude",
  targetBpm: 60,
  barStart: 1,
  barCount: 2,
  autoStart: true
});
assert.ok(Math.abs(autoLed.startTime - 0.45) < 0.03, "auto start " + autoLed.startTime);
assert.strictEqual(autoLed.verdict, "ok");
assert.strictEqual(autoLed.bars[0].verdict, "ok");
assert.strictEqual(autoLed.bars[1].verdict, "ok");

var fixturePath = path.join(__dirname, "tests", "fixtures", "click-60.wav");
if (!fs.existsSync(path.dirname(fixturePath))) fs.mkdirSync(path.dirname(fixturePath), { recursive: true });
var fixtureSamples = Analyze.clickTrack(60, 22050, 8, 0.4);
fs.writeFileSync(fixturePath, Buffer.from(Analyze.encodeWav(fixtureSamples, 22050)));
var decoded = Analyze.decodeWav(fs.readFileSync(fixturePath));
assert.strictEqual(decoded.sampleRate, 22050);
var decodedTimes = Analyze.detectOnsets(decoded.samples, decoded.sampleRate).map(function (row) { return row.time; });
withinOnePercent(Analyze.estimateBpm(decodedTimes, 60), 60, "fixture");
var start = Analyze.firstStrongOnset(decoded.samples, decoded.sampleRate);
var fixtureTake = Analyze.analyzeTake(decoded.samples, decoded.sampleRate, {
  pieceId: "example-etude",
  targetBpm: 60,
  barStart: 1,
  barCount: 2,
  startTime: start
});
withinOnePercent(fixtureTake.playedBpm, 60, "fixture take");
assert.strictEqual(fixtureTake.verdict, "ok");
assert.strictEqual(fixtureTake.bars[0].verdict, "ok");
assert.strictEqual(fixtureTake.bars[1].verdict, "ok");
assert.strictEqual(fixtureTake.cleanHold, true);

var workerSrc = fs.readFileSync(path.join(__dirname, "audio-worker.js"), "utf8");
assert.ok(workerSrc.indexOf("AudioAnalyze.analyzeTake") !== -1);
assert.ok(workerSrc.indexOf("importScripts") !== -1);

console.log("audio pass");
