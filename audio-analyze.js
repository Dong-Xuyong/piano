/**
 * Spectral-flux onset detection and per-bar tempo, pure JS.
 * The worker and the node tests both load this file. Thresholds stay in audio-rules.js.
 */
(function (factory) {
  var api = factory(loadRules());
  if (typeof module === "object" && module && module.exports) module.exports = api;
  if (typeof self !== "undefined") self.AudioAnalyze = api;
})(function (Rules) {
  function isNum(n) {
    return typeof n === "number" && isFinite(n);
  }

  function fft(re, im) {
    var n = re.length;
    var i;
    var j = 0;
    for (i = 0; i < n - 1; i++) {
      if (i < j) {
        var swap = re[i];
        re[i] = re[j];
        re[j] = swap;
        swap = im[i];
        im[i] = im[j];
        im[j] = swap;
      }
      var k = n >> 1;
      while (k <= j) {
        j -= k;
        k >>= 1;
      }
      j += k;
    }
    var len = 1;
    while (len < n) {
      var half = len << 1;
      var ang = Math.PI / len;
      for (j = 0; j < len; j++) {
        var c = Math.cos(ang * j);
        var s = -Math.sin(ang * j);
        for (i = j; i < n; i += half) {
          var p = i + len;
          var t1 = c * re[p] - s * im[p];
          var t2 = s * re[p] + c * im[p];
          re[p] = re[i] - t1;
          im[p] = im[i] - t2;
          re[i] += t1;
          im[i] += t2;
        }
      }
      len = half;
    }
  }

  function hann(i, n) {
    return 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  }

  function frameFlux(samples, sampleRate) {
    var cfg = Rules.ONSET;
    var size = cfg.fftSize;
    var hop = cfg.hop;
    var frames = [];
    var prev = null;
    var start;
    for (start = 0; start + size <= samples.length; start += hop) {
      var re = new Float64Array(size);
      var im = new Float64Array(size);
      var i;
      for (i = 0; i < size; i++) re[i] = samples[start + i] * hann(i, size);
      fft(re, im);
      var bins = size / 2;
      var mag = new Float64Array(bins);
      for (i = 0; i < bins; i++) {
        mag[i] = Math.log(1 + Math.sqrt(re[i] * re[i] + im[i] * im[i]));
      }
      if (prev) {
        var flux = 0;
        for (i = 1; i < bins; i++) {
          var d = mag[i] - prev[i];
          if (d > 0) flux += d;
        }
        var arrived = start + size - hop;
        frames.push({
          index: frames.length,
          sample: arrived,
          time: arrived / sampleRate,
          flux: flux
        });
      }
      prev = mag;
    }
    return frames;
  }

  function median(sortedOrNot) {
    if (!sortedOrNot.length) return 0;
    var copy = sortedOrNot.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(copy.length / 2);
    if (copy.length % 2) return copy[mid];
    return (copy[mid - 1] + copy[mid]) / 2;
  }

  function refineTime(samples, sampleRate, roughSample) {
    var hop = Rules.ONSET.hop;
    var i0 = Math.max(1, Math.round(roughSample) - 8);
    var i1 = Math.min(samples.length - 2, Math.round(roughSample) + hop + 8);
    var peak = 0;
    var i;
    for (i = i0; i <= i1; i++) {
      var a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    if (!(peak > 0)) return roughSample / sampleRate;
    var gate = peak * 0.35;
    for (i = i0; i <= i1; i++) {
      if (Math.abs(samples[i]) >= gate && Math.abs(samples[i]) >= Math.abs(samples[i - 1])) {
        return i / sampleRate;
      }
    }
    return roughSample / sampleRate;
  }

  function detectOnsets(samples, sampleRate) {
    if (!samples || samples.length < Rules.ONSET.fftSize * 2 || !(sampleRate > 0)) return [];
    var frames = frameFlux(samples, sampleRate);
    if (frames.length < 3) return [];
    var cfg = Rules.ONSET;
    var win = Math.max(3, Math.round((cfg.medianWindowSec * sampleRate) / cfg.hop));
    var scale = 0;
    var i;
    for (i = 0; i < frames.length; i++) {
      if (frames[i].flux > scale) scale = frames[i].flux;
    }
    if (!(scale > 1e-6)) return [];
    var peaks = [];
    for (i = 1; i < frames.length - 1; i++) {
      var from = Math.max(0, i - win);
      var to = Math.min(frames.length, i + win);
      var window = [];
      var j;
      for (j = from; j < to; j++) if (j !== i) window.push(frames[j].flux);
      var thresh = median(window) * cfg.lambda + scale * cfg.floorRatio;
      var flux = frames[i].flux;
      if (flux < thresh) continue;
      if (flux < frames[i - 1].flux || flux < frames[i + 1].flux) continue;
      var a = frames[i - 1].flux;
      var b = flux;
      var c = frames[i + 1].flux;
      var denom = a - 2 * b + c;
      var shift = denom ? 0.5 * (a - c) / denom : 0;
      if (shift > 0.5) shift = 0.5;
      if (shift < -0.5) shift = -0.5;
      var sample = frames[i].sample + shift * cfg.hop;
      peaks.push({ sample: sample, flux: flux, time: 0 });
    }
    var onsets = [];
    for (i = 0; i < peaks.length; i++) {
      var time = refineTime(samples, sampleRate, peaks[i].sample);
      var last = onsets.length ? onsets[onsets.length - 1] : null;
      if (last && time - last.time < cfg.minGapSec) {
        if (peaks[i].flux > last.flux) {
          last.time = time;
          last.flux = peaks[i].flux;
        }
        continue;
      }
      onsets.push({ time: time, flux: peaks[i].flux });
    }
    return onsets;
  }

  function firstStrongOnset(samples, sampleRate) {
    var onsets = detectOnsets(samples, sampleRate);
    if (!onsets.length) return 0;
    var max = 0;
    var i;
    for (i = 0; i < onsets.length; i++) if (onsets[i].flux > max) max = onsets[i].flux;
    var gate = max * 0.45;
    for (i = 0; i < onsets.length; i++) {
      if (onsets[i].flux >= gate) return onsets[i].time;
    }
    return onsets[0].time;
  }

  function beatFitScore(times, period) {
    if (!(period > 0) || times.length < 2) return Infinity;
    var t0 = times[0];
    var last = times[times.length - 1];
    var beats = Math.round((last - t0) / period);
    if (beats < 1) return Infinity;
    var err = 0;
    var hits = 0;
    var k;
    var i;
    for (k = 0; k <= beats; k++) {
      var expected = t0 + k * period;
      var best = Infinity;
      for (i = 0; i < times.length; i++) {
        var d = Math.abs(times[i] - expected);
        if (d < best) best = d;
      }
      var limit = period * 0.35;
      if (best <= limit) {
        err += best * best;
        hits += 1;
      } else {
        err += limit * limit;
      }
    }
    if (hits < 2) return Infinity;
    return err / (beats + 1);
  }

  function fitPeriod(times, hintPeriod) {
    var lo = hintPeriod * 0.6;
    var hi = hintPeriod * 1.6;
    var step = hintPeriod * 0.002;
    var bestP = hintPeriod;
    var best = Infinity;
    var p;
    for (p = lo; p <= hi; p += step) {
      var score = beatFitScore(times, p);
      if (score < best) {
        best = score;
        bestP = p;
      }
    }
    var fine = hintPeriod * 0.00025;
    var from = Math.max(lo, bestP - step);
    var to = Math.min(hi, bestP + step);
    for (p = from; p <= to; p += fine) {
      var fineScore = beatFitScore(times, p);
      if (fineScore < best) {
        best = fineScore;
        bestP = p;
      }
    }
    return bestP;
  }

  function intervals(times) {
    var out = [];
    var i;
    for (i = 1; i < times.length; i++) {
      var d = times[i] - times[i - 1];
      var minGap = 60 / Rules.ONSET.maxBpm;
      var maxGap = 60 / Rules.ONSET.minBpm;
      if (d >= minGap && d <= maxGap) out.push(d);
    }
    return out;
  }

  function estimateBpm(times, hintBpm) {
    if (!times || times.length < 2) return null;
    if (isNum(hintBpm) && hintBpm > 0) {
      var period = fitPeriod(times, 60 / hintBpm);
      if (!(period > 0) || !isFinite(beatFitScore(times, period))) return null;
      return 60 / period;
    }
    var iois = intervals(times);
    if (!iois.length) return null;
    var mid = median(iois);
    var kept = [];
    var i;
    for (i = 0; i < iois.length; i++) {
      if (iois[i] > mid * 0.75 && iois[i] < mid * 1.25) kept.push(iois[i]);
    }
    var periodOnly = median(kept.length ? kept : iois);
    if (!(periodOnly > 0)) return null;
    return 60 / periodOnly;
  }

  function nearestOffset(times, expected, period) {
    var best = null;
    var dist = Infinity;
    var i;
    for (i = 0; i < times.length; i++) {
      var d = Math.abs(times[i] - expected);
      if (d < dist) {
        dist = d;
        best = times[i];
      }
    }
    if (best === null || dist > period * 0.45) return null;
    return (best - expected) * 1000;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function analyzeTake(samples, sampleRate, options) {
    var opts = options || {};
    var piece = {
      id: opts.pieceId || "",
      title: opts.title || "",
      beatUnit: opts.beatUnit,
      timeSignature: opts.timeSignature,
      beatsPerBar: opts.beatsPerBar
    };
    var profile = Rules.profileFor(piece, null);
    var target = isNum(opts.targetBpm) && opts.targetBpm > 0 ? opts.targetBpm : null;
    var beatsPerBar = isNum(opts.beatsPerBar) && opts.beatsPerBar > 0 ? opts.beatsPerBar : profile.beatsPerBar;
    var beatUnit = opts.beatUnit || profile.beatUnit;
    var barStart = isNum(opts.barStart) && opts.barStart >= 1 ? Math.round(opts.barStart) : 1;
    var barCount = isNum(opts.barCount) && opts.barCount > 0 ? Math.round(opts.barCount) : 1;
    var detected = detectOnsets(samples, sampleRate);
    var origin = isNum(opts.startTime) && opts.startTime > 0 ? opts.startTime : 0;
    if (opts.autoStart && detected.length) {
      var loudest = 0;
      for (i = 0; i < detected.length; i++) if (detected[i].flux > loudest) loudest = detected[i].flux;
      var gate = loudest * 0.45;
      for (i = 0; i < detected.length; i++) {
        if (detected[i].flux >= gate) {
          origin = detected[i].time;
          break;
        }
      }
    }
    var times = [];
    var i;
    for (i = 0; i < detected.length; i++) times.push(detected[i].time);

    var targetPeriod = target ? 60 / target : null;
    var spanGuess = targetPeriod ? origin + barCount * beatsPerBar * targetPeriod + 1 : samples.length / sampleRate;
    var inSpan = [];
    for (i = 0; i < times.length; i++) {
      if (times[i] >= origin - 0.05 && times[i] < spanGuess) inSpan.push(times[i]);
    }
    var playedRaw = estimateBpm(inSpan.length >= 2 ? inSpan : times, target);
    var fittedPeriod = playedRaw ? 60 / playedRaw : targetPeriod;

    var bars = [];
    for (i = 0; i < barCount; i++) {
      var barNumber = barStart + i;
      var band = Rules.bandFor(profile, barNumber);
      var period = band.grid ? targetPeriod : fittedPeriod;
      if (!period) period = targetPeriod || fittedPeriod;
      var barDur = period ? beatsPerBar * period : 0;
      var t0 = origin + (period ? i * barDur : 0);
      var t1 = t0 + barDur;
      var inBar = [];
      var j;
      for (j = 0; j < times.length; j++) {
        if (times[j] >= t0 - 0.03 && times[j] < t1 - 0.03) inBar.push(times[j]);
      }
      var iois = intervals(inBar);
      var bpm = null;
      var verdict = "none";
      var direction = null;
      var offsetMs = null;
      if (inBar.length >= Rules.MIN_ONSETS) {
        var local = estimateBpm(inBar, target || playedRaw);
        if (isNum(local)) bpm = round2(local);
        if (band.bpm && target) {
          var judged = Rules.bpmVerdict(bpm, target, band);
          verdict = judged.verdict;
          direction = judged.direction;
        }
        if (band.grid && targetPeriod) {
          var offsets = [];
          var beatCount = beatsPerBar;
          var k;
          for (k = 0; k < beatCount - 1e-6; k += 1) {
            var off = nearestOffset(inBar, t0 + k * targetPeriod, targetPeriod);
            if (off !== null) offsets.push(off);
          }
          if (offsets.length) offsetMs = Math.round(median(offsets));
        }
      }
      var steady = inBar.length >= Rules.MIN_ONSETS ? Rules.steadinessFromIois(iois, !band.grid) : null;
      bars.push({
        bar: barNumber,
        bpm: bpm,
        verdict: verdict,
        direction: direction,
        offsetMs: offsetMs,
        steadiness: steady
      });
    }

    var played = isNum(playedRaw) ? round2(playedRaw) : null;
    var headlineBand = null;
    for (i = 0; i < bars.length; i++) {
      var candidate = Rules.bandFor(profile, bars[i].bar);
      if (candidate.bpm) {
        headlineBand = candidate;
        break;
      }
    }
    var headline = Rules.bpmVerdict(played, target, headlineBand || { bpm: false });
    var steadiness = Rules.mean(bars.map(function (bar) { return bar.steadiness; }).filter(isNum));
    if (isNum(steadiness)) steadiness = Math.round(steadiness);
    else steadiness = null;
    var beatSec = targetPeriod || fittedPeriod || null;

    return {
      playedBpm: played,
      targetBpm: target,
      beatUnit: beatUnit,
      timeSignature: profile.timeSignature,
      beatsPerBar: beatsPerBar,
      steadiness: steadiness,
      cleanHold: Rules.cleanHold(bars),
      verdict: headline.verdict,
      direction: headline.direction,
      bars: bars,
      onsetCount: times.length,
      startTime: origin,
      beatSec: beatSec
    };
  }

  function readAscii(bytes, offset, length) {
    var out = "";
    var i;
    for (i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i]);
    return out;
  }

  function u16(bytes, offset) {
    return bytes[offset] | (bytes[offset + 1] << 8);
  }

  function u32(bytes, offset) {
    return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
  }

  function decodeWav(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes.length < 44) throw new Error("Not a WAV file");
    if (readAscii(bytes, 0, 4) !== "RIFF" || readAscii(bytes, 8, 4) !== "WAVE") throw new Error("Not a WAV file");
    var offset = 12;
    var format = null;
    var dataOffset = -1;
    var dataSize = 0;
    while (offset + 8 <= bytes.length) {
      var id = readAscii(bytes, offset, 4);
      var size = u32(bytes, offset + 4);
      var start = offset + 8;
      if (id === "fmt ") {
        format = {
          audioFormat: u16(bytes, start),
          channels: u16(bytes, start + 2),
          sampleRate: u32(bytes, start + 4),
          bits: u16(bytes, start + 14)
        };
      } else if (id === "data") {
        dataOffset = start;
        dataSize = size;
        break;
      }
      offset = start + size + (size % 2);
    }
    if (!format || dataOffset < 0) throw new Error("WAV is missing audio");
    var channels = format.channels || 1;
    var block = channels * (format.bits / 8);
    var frames = Math.floor(dataSize / block);
    var out = new Float32Array(frames);
    var i;
    var c;
    if (format.audioFormat === 1 && format.bits === 16) {
      for (i = 0; i < frames; i++) {
        var sum = 0;
        for (c = 0; c < channels; c++) {
          var pos = dataOffset + i * block + c * 2;
          var v = bytes[pos] | (bytes[pos + 1] << 8);
          if (v & 0x8000) v = v - 0x10000;
          sum += v / 32768;
        }
        out[i] = sum / channels;
      }
    } else if (format.audioFormat === 3 && format.bits === 32) {
      var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (i = 0; i < frames; i++) {
        var acc = 0;
        for (c = 0; c < channels; c++) {
          acc += view.getFloat32(dataOffset + i * block + c * 4, true);
        }
        out[i] = acc / channels;
      }
    } else {
      throw new Error("WAV must be 16-bit PCM or 32-bit float");
    }
    return { samples: out, sampleRate: format.sampleRate };
  }

  function encodeWav(samples, sampleRate) {
    var frames = samples.length;
    var buffer = new ArrayBuffer(44 + frames * 2);
    var view = new DataView(buffer);
    function str(offset, text) {
      var i;
      for (i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    }
    str(0, "RIFF");
    view.setUint32(4, 36 + frames * 2, true);
    str(8, "WAVE");
    str(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    str(36, "data");
    view.setUint32(40, frames * 2, true);
    var i;
    for (i = 0; i < frames; i++) {
      var s = samples[i];
      if (s > 1) s = 1;
      if (s < -1) s = -1;
      var v = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
      view.setInt16(44 + i * 2, v, true);
    }
    return new Uint8Array(buffer);
  }

  function clickTrack(bpm, sampleRate, beats, leadSeconds) {
    var period = 60 / bpm;
    var lead = leadSeconds || 0;
    var total = lead + Math.max(0, beats - 1) * period + 0.05;
    var n = Math.ceil(total * sampleRate);
    var samples = new Float32Array(n);
    var b;
    for (b = 0; b < beats; b++) {
      var t0 = Math.round((lead + b * period) * sampleRate);
      var len = Math.round(0.012 * sampleRate);
      var i;
      for (i = 0; i < len && t0 + i < n; i++) {
        var env = Math.exp(-i / (0.0018 * sampleRate));
        samples[t0 + i] += Math.sin((2 * Math.PI * 1400 * i) / sampleRate) * env * 0.9;
      }
    }
    return samples;
  }

  return {
    detectOnsets: detectOnsets,
    firstStrongOnset: firstStrongOnset,
    estimateBpm: estimateBpm,
    analyzeTake: analyzeTake,
    decodeWav: decodeWav,
    encodeWav: encodeWav,
    clickTrack: clickTrack
  };
});

function loadRules() {
  if (typeof module === "object" && module && module.exports) return require("./audio-rules.js");
  return self.AudioRules;
}
