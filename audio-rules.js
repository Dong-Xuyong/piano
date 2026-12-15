/**
 * Tempo rules for one take. Every threshold Apoo signed off lives here
 * so it can be tuned without touching the detector.
 *
 * Beat unit: Nuvole Bianche and Comptine count a dotted quarter.
 * Nuvole bars 1–4 are written 4/4 at a quarter = 40, and the counted
 * pulse is still that dotted quarter: four clicks per bar. Practice
 * targets in piano.json are already that pulse, not a converted marking.
 * The Entertainer is 2/4, a quarter-note beat, two clicks per bar.
 * River Flows in You is 4/4, a quarter-note beat.
 * Melia is not in piano.json yet; it is strict 4/4 until a meter is stored.
 *
 * A piece or section may set timeSignature ("4/4"), beatUnit
 * ("quarter" or "dotted-quarter"), and beatsPerBar. Those override this table.
 * Bars 5–8 of Nuvole (the rest of blk-01) use the blk-02–blk-11 band.
 * Apoo exempted only bars 1–4 and blk-12.
 */
(function (factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) module.exports = api;
  if (typeof self !== "undefined") self.AudioRules = api;
})(function () {
  var ONSET = {
    fftSize: 1024,
    hop: 256,
    medianWindowSec: 0.18,
    lambda: 1.4,
    floorRatio: 0.18,
    minGapSec: 0.07,
    minBpm: 30,
    maxBpm: 240
  };

  var STEADINESS = {
    cvWeight: 0.6,
    driftWeight: 0.4,
    cvPerfect: 0.03,
    cvZero: 0.15,
    driftPerfect: 0.03,
    driftZero: 0.15
  };

  var TIMING = {
    onTimeMs: 40,
    onTimeBeat: 0.04,
    littleMs: 100,
    littleBeat: 0.10
  };

  var CLEAN = {
    okFraction: 0.8,
    minSteadiness: 75
  };

  var MIN_ONSETS = 3;

  function strictBand(from, to) {
    return { from: from, to: to, ok: 0.04, warn: 0.10, grid: true, bpm: true, name: "strict" };
  }

  function looseBand(from, to, ok, warn) {
    return { from: from, to: to, ok: ok, warn: warn, grid: false, bpm: true, name: "loose" };
  }

  function steadyBand(from, to) {
    return { from: from, to: to, ok: null, warn: null, grid: false, bpm: false, name: "steady" };
  }

  var PROFILES = [
    {
      id: "river-flows-in-you",
      title: /river flows/i,
      beatUnit: "quarter",
      timeSignature: "4/4",
      beatsPerBar: 4,
      bands: [
        looseBand(1, 24, 0.08, 0.15),
        looseBand(25, 48, 0.10, 0.18),
        steadyBand(49, 57)
      ]
    },
    {
      id: "nuvole-bianche",
      title: /nuvole/i,
      beatUnit: "dotted-quarter",
      timeSignature: "4/4",
      beatsPerBar: 4,
      bands: [
        steadyBand(1, 4),
        looseBand(5, 88, 0.08, 0.15),
        steadyBand(89, 94)
      ]
    },
    {
      id: "the-entertainer",
      title: /entertainer/i,
      beatUnit: "quarter",
      timeSignature: "2/4",
      beatsPerBar: 2,
      bands: [strictBand(1, 400)]
    },
    {
      id: "comptine-d-un-autre-ete",
      title: /comptine/i,
      beatUnit: "dotted-quarter",
      timeSignature: "4/4",
      beatsPerBar: 4,
      bands: [
        strictBand(1, 48),
        looseBand(49, 53, 0.08, 0.15)
      ]
    },
    {
      id: "melia",
      title: /melia/i,
      beatUnit: "quarter",
      timeSignature: "4/4",
      beatsPerBar: 4,
      bands: [strictBand(1, 400)]
    }
  ];

  var DEFAULT_PROFILE = {
    id: "default",
    beatUnit: "quarter",
    timeSignature: "4/4",
    beatsPerBar: 4,
    bands: [strictBand(1, 10000)]
  };

  var QUARTER_LENGTH = {
    "whole": 4,
    "half": 2,
    "dotted-half": 3,
    "quarter": 1,
    "dotted-quarter": 1.5,
    "eighth": 0.5,
    "dotted-eighth": 0.75,
    "sixteenth": 0.25
  };

  function isNum(n) {
    return typeof n === "number" && isFinite(n);
  }

  function findProfile(piece) {
    var id = piece && typeof piece.id === "string" ? piece.id : "";
    var title = piece && typeof piece.title === "string" ? piece.title : "";
    var i;
    for (i = 0; i < PROFILES.length; i++) {
      if (PROFILES[i].id === id) return PROFILES[i];
    }
    for (i = 0; i < PROFILES.length; i++) {
      if (PROFILES[i].title && PROFILES[i].title.test(title)) return PROFILES[i];
    }
    return DEFAULT_PROFILE;
  }

  function beatsInBar(timeSignature, beatUnit) {
    if (typeof timeSignature !== "string" || typeof beatUnit !== "string") return null;
    var m = /^(\d+)\s*\/\s*(\d+)$/.exec(timeSignature.replace(/^\s+|\s+$/g, ""));
    var q = QUARTER_LENGTH[beatUnit];
    if (!m || !q) return null;
    var n = ((+m[1]) * (4 / +m[2])) / q;
    if (!isFinite(n) || n <= 0) return null;
    return n;
  }

  function textOr(value, fallback) {
    return typeof value === "string" && value ? value : fallback;
  }

  function profileFor(piece, section) {
    var base = findProfile(piece);
    var src = piece && typeof piece === "object" ? piece : {};
    var sec = section && typeof section === "object" ? section : null;
    var beatUnit = textOr(sec && sec.beatUnit, textOr(src.beatUnit, base.beatUnit));
    var timeSignature = textOr(sec && sec.timeSignature, textOr(src.timeSignature, base.timeSignature));
    var explicit = null;
    if (sec && isNum(sec.beatsPerBar) && sec.beatsPerBar > 0) explicit = sec.beatsPerBar;
    else if (isNum(src.beatsPerBar) && src.beatsPerBar > 0) explicit = src.beatsPerBar;
    var overridden = !!((sec && (sec.beatUnit || sec.timeSignature)) || src.beatUnit || src.timeSignature);
    var beatsPerBar = explicit;
    if (beatsPerBar === null && overridden) beatsPerBar = beatsInBar(timeSignature, beatUnit);
    if (beatsPerBar === null) beatsPerBar = base.beatsPerBar;
    return {
      id: base.id,
      beatUnit: beatUnit,
      timeSignature: timeSignature,
      beatsPerBar: beatsPerBar,
      bands: base.bands
    };
  }

  function bandFor(profile, bar) {
    var bands = profile && profile.bands ? profile.bands : DEFAULT_PROFILE.bands;
    var n = isNum(bar) ? bar : 0;
    var i;
    for (i = 0; i < bands.length; i++) {
      if (n >= bands[i].from && n <= bands[i].to) return bands[i];
    }
    return strictBand(n, n);
  }

  function parseBarRange(text) {
    if (typeof text !== "string") return null;
    var normalized = text.replace(/\u2013|\u2014/g, "-");
    var m = /(\d+)\s*-\s*(\d+)/.exec(normalized);
    if (m) {
      var from = +m[1];
      var to = +m[2];
      if (to < from) return { from: to, to: from };
      return { from: from, to: to };
    }
    var one = /(\d+)/.exec(normalized);
    if (!one) return null;
    return { from: +one[1], to: +one[1] };
  }

  function bpmVerdict(played, target, band) {
    if (!band || !band.bpm || !isNum(played) || !isNum(target) || !(target > 0)) {
      return { verdict: "none", direction: null, ratio: null };
    }
    var ratio = (played - target) / target;
    var abs = Math.abs(ratio);
    var verdict;
    if (abs <= band.ok) verdict = "ok";
    else if (abs <= band.warn) verdict = "warn";
    else verdict = "bad";
    var direction = null;
    if (ratio > 0.005) direction = "rushing";
    else if (ratio < -0.005) direction = "dragging";
    return { verdict: verdict, direction: direction, ratio: ratio };
  }

  function timingOf(offsetMs, beatSec) {
    if (!isNum(offsetMs) || !isNum(beatSec) || !(beatSec > 0)) return null;
    var abs = Math.abs(offsetMs);
    var on = Math.max(TIMING.onTimeMs, TIMING.onTimeBeat * beatSec * 1000);
    var little = Math.max(TIMING.littleMs, TIMING.littleBeat * beatSec * 1000);
    if (abs <= on) return { band: "on-time", label: "on time" };
    if (abs <= little) return { band: "little", label: offsetMs < 0 ? "a little early" : "a little late" };
    return { band: "off", label: "off" };
  }

  function mean(xs) {
    var sum = 0;
    var n = 0;
    var i;
    for (i = 0; i < xs.length; i++) {
      if (!isNum(xs[i])) continue;
      sum += xs[i];
      n += 1;
    }
    if (!n) return null;
    return sum / n;
  }

  function variance(xs) {
    var m = mean(xs);
    if (m === null) return null;
    var acc = 0;
    var n = 0;
    var i;
    for (i = 0; i < xs.length; i++) {
      if (!isNum(xs[i])) continue;
      var d = xs[i] - m;
      acc += d * d;
      n += 1;
    }
    if (!n) return null;
    return acc / n;
  }

  function linearSlope(ys) {
    var n = ys.length;
    if (n < 2) return 0;
    var sx = 0;
    var sy = 0;
    var sxx = 0;
    var sxy = 0;
    var i;
    for (i = 0; i < n; i++) {
      sx += i;
      sy += ys[i];
      sxx += i * i;
      sxy += i * ys[i];
    }
    var den = n * sxx - sx * sx;
    if (!den) return 0;
    return (n * sxy - sx * sy) / den;
  }

  function residuals(ys) {
    var slope = linearSlope(ys);
    var m = mean(ys);
    var intercept = m - slope * (ys.length - 1) / 2;
    var out = [];
    var i;
    for (i = 0; i < ys.length; i++) out.push(ys[i] - (intercept + slope * i));
    return out;
  }

  function spreadScore(ratio, perfect, zero) {
    if (!isNum(ratio)) return null;
    var value = Math.abs(ratio);
    if (value <= perfect) return 100;
    if (value >= zero) return 0;
    return 100 * (zero - value) / (zero - perfect);
  }

  function positiveIntervals(iois) {
    var out = [];
    if (!iois) return out;
    var i;
    for (i = 0; i < iois.length; i++) {
      if (isNum(iois[i]) && iois[i] > 0) out.push(iois[i]);
    }
    return out;
  }

  function steadinessFromIois(iois, rubato) {
    var cleaned = positiveIntervals(iois);
    if (cleaned.length < 2) return null;
    var s = STEADINESS;
    if (rubato) {
      var resid = residuals(cleaned);
      var scale = mean(cleaned);
      var sd = Math.sqrt(variance(resid));
      return Math.round(spreadScore(sd / scale, s.cvPerfect, s.cvZero));
    }
    var cv = Math.sqrt(variance(cleaned)) / mean(cleaned);
    var cvPart = spreadScore(cv, s.cvPerfect, s.cvZero);
    var bpms = [];
    var i;
    for (i = 0; i < cleaned.length; i++) bpms.push(60 / cleaned[i]);
    var change = Math.abs(linearSlope(bpms)) * (bpms.length - 1);
    var rel = change / mean(bpms);
    var driftPart = spreadScore(rel, s.driftPerfect, s.driftZero);
    return Math.round(s.cvWeight * cvPart + s.driftWeight * driftPart);
  }

  function cleanHold(bars) {
    var list = bars || [];
    var scored = [];
    var stead = [];
    var i;
    for (i = 0; i < list.length; i++) {
      var row = list[i];
      if (!row) continue;
      if (row.verdict === "ok" || row.verdict === "warn" || row.verdict === "bad") {
        scored.push(row);
        if (isNum(row.steadiness)) stead.push(row.steadiness);
      }
    }
    if (!scored.length || !stead.length) return false;
    var oks = 0;
    for (i = 0; i < scored.length; i++) if (scored[i].verdict === "ok") oks += 1;
    if (oks / scored.length < CLEAN.okFraction) return false;
    return mean(stead) >= CLEAN.minSteadiness;
  }

  function emoji(verdict) {
    if (verdict === "ok") return "\u2705";
    if (verdict === "warn") return "\u26A0\uFE0F";
    if (verdict === "bad") return "\u274C";
    return "\u25FB\uFE0F";
  }

  var VERDICT_RANK = { none: 0, ok: 1, warn: 2, bad: 3 };

  function median(xs) {
    if (!xs.length) return null;
    var copy = xs.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(copy.length / 2);
    if (copy.length % 2) return copy[mid];
    return (copy[mid - 1] + copy[mid]) / 2;
  }

  function lineMarks(bars, lines) {
    var list = lines || [];
    var source = bars || [];
    var out = [];
    var i;
    for (i = 0; i < list.length; i++) {
      var line = list[i];
      if (!line) continue;
      var range = parseBarRange(line.bars);
      if (!range) continue;
      var mine = [];
      var j;
      for (j = 0; j < source.length; j++) {
        var bar = source[j];
        if (!bar || !isNum(bar.bar)) continue;
        if (bar.bar >= range.from && bar.bar <= range.to) mine.push(bar);
      }
      if (!mine.length) continue;
      var verdict = "none";
      var bpms = [];
      for (j = 0; j < mine.length; j++) {
        if (VERDICT_RANK[mine[j].verdict] > VERDICT_RANK[verdict]) verdict = mine[j].verdict;
        if (isNum(mine[j].bpm)) bpms.push(mine[j].bpm);
      }
      out.push({
        n: line.n,
        bars: line.bars,
        verdict: verdict,
        bpm: median(bpms),
        emoji: emoji(verdict)
      });
    }
    return out;
  }

  function sectionCovering(sections, bar) {
    var list = sections || [];
    var i;
    for (i = 0; i < list.length; i++) {
      var range = parseBarRange(list[i] && list[i].bars);
      if (range && bar >= range.from && bar <= range.to) return list[i];
    }
    return null;
  }

  function targetOf(piece, section) {
    if (section && isNum(section.targetBpm) && section.targetBpm > 0) return section.targetBpm;
    if (piece && isNum(piece.targetBpm) && piece.targetBpm > 0) return piece.targetBpm;
    return null;
  }

  function spans(piece) {
    var src = piece && typeof piece === "object" ? piece : {};
    var out = [];
    var sections = src.sections || [];
    var lines = src.lines || [];
    var i;
    for (i = 0; i < sections.length; i++) {
      var section = sections[i];
      var range = parseBarRange(section && section.bars);
      if (!range || !section.id) continue;
      var profile = profileFor(src, section);
      var target = targetOf(src, section);
      out.push({
        key: "section:" + section.id,
        kind: "section",
        sectionId: section.id,
        label: section.label || section.id,
        bars: section.bars,
        barStart: range.from,
        barCount: range.to - range.from + 1,
        targetBpm: target,
        beatUnit: profile.beatUnit,
        timeSignature: profile.timeSignature,
        beatsPerBar: profile.beatsPerBar
      });
    }
    for (i = 0; i < lines.length; i++) {
      var line = lines[i];
      var lineRange = parseBarRange(line && line.bars);
      if (!lineRange) continue;
      var owner = sectionCovering(sections, lineRange.from);
      var lineProfile = profileFor(src, owner);
      out.push({
        key: "line:" + line.n,
        kind: "line",
        sectionId: owner && owner.id ? owner.id : null,
        line: line.n,
        label: "Line " + line.n,
        bars: line.bars,
        barStart: lineRange.from,
        barCount: lineRange.to - lineRange.from + 1,
        targetBpm: targetOf(src, owner),
        beatUnit: lineProfile.beatUnit,
        timeSignature: lineProfile.timeSignature,
        beatsPerBar: lineProfile.beatsPerBar
      });
    }
    if (!out.length) {
      var fallback = profileFor(src, null);
      var fallbackTarget = targetOf(src, null);
      out.push({
        key: "piece",
        kind: "piece",
        sectionId: null,
        label: "This take",
        bars: "1-2",
        barStart: 1,
        barCount: 2,
        targetBpm: fallbackTarget || 60,
        beatUnit: fallback.beatUnit,
        timeSignature: fallback.timeSignature,
        beatsPerBar: fallback.beatsPerBar
      });
    }
    return out;
  }

  return {
    ONSET: ONSET,
    STEADINESS: STEADINESS,
    TIMING: TIMING,
    CLEAN: CLEAN,
    MIN_ONSETS: MIN_ONSETS,
    PROFILES: PROFILES,
    profileFor: profileFor,
    bandFor: bandFor,
    parseBarRange: parseBarRange,
    beatsInBar: beatsInBar,
    bpmVerdict: bpmVerdict,
    timingOf: timingOf,
    spreadScore: spreadScore,
    steadinessFromIois: steadinessFromIois,
    cleanHold: cleanHold,
    emoji: emoji,
    lineMarks: lineMarks,
    spans: spans,
    mean: mean
  };
});
