/**
 * Section times for the piece-page tutorial player.
 * videos.json is static. It is not part of piano.json.
 */
(function (factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.PianoVideo = api;
})(function () {
  var WANTED_RATES = [0.5, 0.75, 1];

  function isNum(n) {
    return typeof n === "number" && isFinite(n);
  }

  function normLabel(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[–—]/g, "-")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }

  function barKey(text) {
    var m = String(text || "").replace(/[–—]/g, "-").match(/(\d+)\s*-\s*(\d+)/);
    if (!m) return "";
    return String(Number(m[1])) + "-" + String(Number(m[2]));
  }

  function lineLabel(line) {
    if (!line || typeof line !== "object") return "";
    if (typeof line.label === "string" && line.label) return line.label;
    if (line.bars) return "Bars " + line.bars;
    return "";
  }

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function formatClock(seconds) {
    var s = isNum(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var r = s % 60;
    if (h > 0) return h + ":" + pad2(m) + ":" + pad2(r);
    return m + ":" + pad2(r);
  }

  function videoIdOk(id) {
    return typeof id === "string" && /^[A-Za-z0-9_-]{11}$/.test(id);
  }

  function parseSection(raw, index) {
    if (!raw || typeof raw !== "object") return null;
    var start = Number(raw.start);
    if (!isNum(start) || start < 0) return null;
    var cue = {
      label: typeof raw.label === "string" ? raw.label : "",
      bars: typeof raw.bars === "string" ? raw.bars : "",
      start: start,
      order: index
    };
    if (raw.end !== undefined && raw.end !== null && raw.end !== "") {
      var end = Number(raw.end);
      if (isNum(end) && end > start) cue.end = end;
    }
    return cue;
  }

  function parseEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (!videoIdOk(raw.videoId)) return null;
    var sections = [];
    var list = Array.isArray(raw.sections) ? raw.sections : [];
    var i;
    for (i = 0; i < list.length; i++) {
      var cue = parseSection(list[i], i);
      if (cue) sections.push(cue);
    }
    sections.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return a.order - b.order;
    });
    var entry = {
      videoId: raw.videoId,
      title: typeof raw.title === "string" ? raw.title : "",
      channel: typeof raw.channel === "string" ? raw.channel : "",
      provisional: raw.provisional === true,
      sections: sections
    };
    if (typeof raw.timingNote === "string" && raw.timingNote) entry.timingNote = raw.timingNote;
    var bars = parseBarMap(raw.bars);
    if (bars) entry.bars = bars;
    return entry;
  }

  function clamp01(n) {
    if (n < 0) return 0;
    if (n > 1) return 1;
    return n;
  }

  function parseRects(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var out = {};
    var keys = Object.keys(raw);
    var i;
    for (i = 0; i < keys.length; i++) {
      var bar = Number(keys[i]);
      if (!isNum(bar) || bar < 1) continue;
      var box = raw[keys[i]];
      if (!box || typeof box !== "object") continue;
      var x = Number(box.x);
      var y = Number(box.y);
      var w = Number(box.w);
      var h = Number(box.h);
      if (!isNum(x) || !isNum(y) || !isNum(w) || !isNum(h) || w <= 0 || h <= 0) continue;
      x = clamp01(x);
      y = clamp01(y);
      if (x + w > 1) w = 1 - x;
      if (y + h > 1) h = 1 - y;
      if (w <= 0 || h <= 0) continue;
      out[String(Math.round(bar))] = { x: x, y: y, w: w, h: h };
    }
    return Object.keys(out).length ? out : null;
  }

  // Playback order. A repeated bar appears twice. Each row is [bar, startSeconds].
  function parseTimeline(raw) {
    if (!Array.isArray(raw)) return null;
    var out = [];
    var i;
    for (i = 0; i < raw.length; i++) {
      var row = raw[i];
      if (!Array.isArray(row) || row.length < 2) continue;
      var bar = Number(row[0]);
      var start = Number(row[1]);
      if (!isNum(bar) || bar < 1 || !isNum(start) || start < 0) continue;
      out.push([Math.round(bar), start]);
    }
    return out.length ? out : null;
  }

  // bars is a timeline, a starts list, or { firstBarStart, secondsPerBar }.
  // end is optional, the time the last bar finishes. rects are optional fractions.
  function parseBarMap(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var map = {};
    var timeline = parseTimeline(raw.timeline);
    if (timeline) map.timeline = timeline;
    var starts = [];
    if (Array.isArray(raw.starts)) {
      var i;
      for (i = 0; i < raw.starts.length; i++) {
        var n = Number(raw.starts[i]);
        if (isNum(n) && n >= 0) starts.push(n);
      }
    }
    if (starts.length) map.starts = starts;
    var first = Number(raw.firstBarStart);
    var step = Number(raw.secondsPerBar);
    if (isNum(first) && first >= 0 && isNum(step) && step > 0) {
      map.firstBarStart = first;
      map.secondsPerBar = step;
    }
    var rects = parseRects(raw.rects);
    if (rects) map.rects = rects;
    var end = Number(raw.end);
    if (isNum(end) && end > 0) map.end = end;
    if (!map.timeline && !map.starts && !isNum(map.firstBarStart)) return null;
    return map;
  }

  function barSpan(line) {
    var key = barKey(line && (line.bars || line.label || ""));
    if (!key) return null;
    var parts = key.split("-");
    var first = Number(parts[0]);
    var last = Number(parts[1]);
    if (!isNum(first) || !isNum(last) || last < first) return null;
    return { first: first, last: last };
  }

  function barAtTime(map, time) {
    if (!map || !isNum(time)) return null;
    if (isNum(map.end) && time >= map.end) return null;
    if (Array.isArray(map.timeline) && map.timeline.length) {
      if (time + 0.001 < map.timeline[0][1]) return null;
      var bar = null;
      var t;
      for (t = 0; t < map.timeline.length; t++) {
        if (map.timeline[t][1] <= time + 0.001) bar = map.timeline[t][0];
        else break;
      }
      return bar;
    }
    if (Array.isArray(map.starts) && map.starts.length) {
      if (time + 0.001 < map.starts[0]) return null;
      var found = 1;
      var i;
      for (i = 1; i < map.starts.length; i++) {
        if (map.starts[i] <= time + 0.001) found = i + 1;
        else break;
      }
      return found;
    }
    if (!isNum(map.firstBarStart) || !isNum(map.secondsPerBar) || map.secondsPerBar <= 0) return null;
    if (time + 0.001 < map.firstBarStart) return null;
    var index = Math.floor((time - map.firstBarStart) / map.secondsPerBar + 1e-4);
    if (index < 0) index = 0;
    return index + 1;
  }

  function columnsForLine(line, map) {
    var span = barSpan(line);
    if (!span) return [];
    var count = span.last - span.first + 1;
    var cols = [];
    var b;
    for (b = span.first; b <= span.last; b++) {
      var rect = map && map.rects ? map.rects[String(b)] : null;
      if (rect) {
        cols.push({ bar: b, x: rect.x, y: rect.y, w: rect.w, h: rect.h, placed: "rect" });
      } else {
        var at = b - span.first;
        cols.push({ bar: b, x: at / count, y: 0, w: 1 / count, h: 1, placed: "even" });
      }
    }
    return cols;
  }

  function followAt(lines, map, time) {
    var list = Array.isArray(lines) ? lines : [];
    var bar = barAtTime(map, time);
    var empty = { bar: bar, lineIndex: -1, columns: [], label: "" };
    if (!bar) return empty;
    var i;
    for (i = 0; i < list.length; i++) {
      var span = barSpan(list[i]);
      if (!span || bar < span.first || bar > span.last) continue;
      return {
        bar: bar,
        lineIndex: i,
        columns: columnsForLine(list[i], map),
        label: lineLabel(list[i])
      };
    }
    return empty;
  }

  function parseCatalog(raw) {
    var src = raw;
    if (typeof raw === "string") {
      try { src = JSON.parse(raw); } catch (err) { return {}; }
    }
    if (!src || typeof src !== "object" || Array.isArray(src)) return {};
    var out = {};
    var ids = Object.keys(src);
    var i;
    for (i = 0; i < ids.length; i++) {
      var entry = parseEntry(src[ids[i]]);
      if (entry) out[ids[i]] = entry;
    }
    return out;
  }

  function entryFor(catalog, pieceId) {
    if (!catalog || typeof pieceId !== "string" || !pieceId) return null;
    var entry = catalog[pieceId];
    return entry && entry.videoId ? entry : null;
  }

  function findSection(line, sections, used) {
    var label = normLabel(lineLabel(line));
    var bars = barKey(line && (line.bars || line.label));
    var i;
    var sec;
    if (label) {
      for (i = 0; i < sections.length; i++) {
        if (used[i]) continue;
        sec = sections[i];
        if (normLabel(sec.label) === label) return i;
      }
    }
    if (bars) {
      for (i = 0; i < sections.length; i++) {
        if (used[i]) continue;
        sec = sections[i];
        if (barKey(sec.bars || sec.label) === bars) return i;
      }
    }
    return -1;
  }

  // byLine aligns with the piece lines. cues is those matches in time order.
  function mapLines(lines, entry) {
    var list = Array.isArray(lines) ? lines : [];
    var sections = entry && Array.isArray(entry.sections) ? entry.sections : [];
    var byLine = [];
    var used = {};
    var i;
    for (i = 0; i < list.length; i++) {
      var at = findSection(list[i], sections, used);
      if (at < 0) {
        byLine.push(null);
        continue;
      }
      used[at] = true;
      byLine.push(sections[at]);
    }
    var cues = [];
    for (i = 0; i < byLine.length; i++) {
      if (!byLine[i]) continue;
      cues.push({
        lineIndex: i,
        label: lineLabel(list[i]),
        start: byLine[i].start,
        end: byLine[i].end,
        order: byLine[i].order
      });
    }
    cues.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return a.lineIndex - b.lineIndex;
    });
    for (i = 0; i < cues.length; i++) cues[i].playIndex = i;
    return { byLine: byLine, cues: cues };
  }

  function cueOnLine(mapped, lineIndex) {
    if (!mapped || !mapped.cues) return null;
    var i;
    for (i = 0; i < mapped.cues.length; i++) {
      if (mapped.cues[i].lineIndex === lineIndex) return mapped.cues[i];
    }
    return null;
  }

  function loopBounds(cues, index, duration) {
    var list = Array.isArray(cues) ? cues : [];
    var cue = list[index];
    if (!cue || !isNum(cue.start)) return null;
    var start = cue.start;
    var end = null;
    if (isNum(cue.end) && cue.end > start) end = cue.end;
    else if (list[index + 1] && isNum(list[index + 1].start) && list[index + 1].start > start) {
      end = list[index + 1].start;
    } else if (isNum(duration) && duration > start) end = duration;
    else end = start;
    return { start: start, end: end };
  }

  function indexAtTime(cues, time) {
    var list = Array.isArray(cues) ? cues : [];
    if (!isNum(time)) return -1;
    var found = -1;
    var i;
    for (i = 0; i < list.length; i++) {
      if (!isNum(list[i].start)) continue;
      if (list[i].start <= time + 0.001) found = i;
      else break;
    }
    return found;
  }

  function shouldLoop(cues, index, time, duration) {
    var bounds = loopBounds(cues, index, duration);
    if (!bounds || !isNum(time)) return false;
    return time >= bounds.end - 0.001;
  }

  // Past a cue's end, but not already inside the next cue. Seeking onto a
  // start (time === next start === this end) does not count.
  function loopCatch(cues, time, duration) {
    var list = Array.isArray(cues) ? cues : [];
    if (!isNum(time)) return null;
    var i;
    for (i = 0; i < list.length; i++) {
      var bounds = loopBounds(list, i, duration);
      if (!bounds || time <= bounds.end) continue;
      var next = list[i + 1];
      if (next && isNum(next.start) && time > next.start + 0.35) continue;
      return bounds;
    }
    return null;
  }

  function supportedRates(available) {
    var have = Array.isArray(available) ? available : [];
    if (!have.length) return [1];
    var out = [];
    var i;
    var j;
    for (i = 0; i < WANTED_RATES.length; i++) {
      for (j = 0; j < have.length; j++) {
        if (Math.abs(Number(have[j]) - WANTED_RATES[i]) < 0.001) {
          out.push(WANTED_RATES[i]);
          break;
        }
      }
    }
    return out.length ? out : [1];
  }

  function clampTime(time, duration) {
    var t = isNum(time) ? time : 0;
    if (t < 0) t = 0;
    if (isNum(duration) && duration > 0 && t > duration) t = duration;
    return t;
  }

  return {
    WANTED_RATES: WANTED_RATES,
    formatClock: formatClock,
    parseCatalog: parseCatalog,
    entryFor: entryFor,
    mapLines: mapLines,
    cueOnLine: cueOnLine,
    loopBounds: loopBounds,
    indexAtTime: indexAtTime,
    shouldLoop: shouldLoop,
    loopCatch: loopCatch,
    supportedRates: supportedRates,
    clampTime: clampTime,
    barKey: barKey,
    normLabel: normLabel,
    parseBarMap: parseBarMap,
    barSpan: barSpan,
    barAtTime: barAtTime,
    columnsForLine: columnsForLine,
    followAt: followAt
  };
});
