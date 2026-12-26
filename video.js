/**
 * Section times for the piece-page tutorial player.
 * videos.json is static. It is not part of piano.json.
 */
(function (factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.PianoVideo = api;
})(function () {
  var WANTED_RATES = [0.5, 0.75, 0.85, 1];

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
    var pickupStart = Number(raw.pickupStart);
    if (isNum(pickupStart) && pickupStart >= 0) map.pickupStart = pickupStart;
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

  function lastDeclaredBar(lines) {
    var last = 0;
    var list = Array.isArray(lines) ? lines : [];
    var i;
    for (i = 0; i < list.length; i++) {
      var span = barSpan(list[i]);
      if (span && span.last > last) last = span.last;
    }
    return last;
  }

  function clampBar(bar, lastBar) {
    if (!bar) return null;
    if (isNum(lastBar) && lastBar >= 1 && bar > lastBar) return Math.round(lastBar);
    return bar;
  }

  function barAtTime(map, time, lastBar) {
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
      return clampBar(bar, lastBar);
    }
    if (Array.isArray(map.starts) && map.starts.length) {
      if (time + 0.001 < map.starts[0]) return null;
      var found = 1;
      var i;
      for (i = 1; i < map.starts.length; i++) {
        if (map.starts[i] <= time + 0.001) found = i + 1;
        else break;
      }
      return clampBar(found, lastBar);
    }
    if (!isNum(map.firstBarStart) || !isNum(map.secondsPerBar) || map.secondsPerBar <= 0) return null;
    if (time + 0.001 < map.firstBarStart) return null;
    var index = Math.floor((time - map.firstBarStart) / map.secondsPerBar + 1e-4);
    if (index < 0) index = 0;
    return clampBar(index + 1, lastBar);
  }

  function layoutLineFor(layout, line) {
    if (!layout || !line || !Array.isArray(layout.lines)) return null;
    var i;
    for (i = 0; i < layout.lines.length; i++) {
      var item = layout.lines[i];
      if (line.n != null && item.n === line.n) return item;
      if (line.bars && item.bars === line.bars) return item;
    }
    return null;
  }

  function columnsForLine(line, map, layoutLine) {
    var span = barSpan(line);
    if (!span) return [];
    var count = span.last - span.first + 1;
    var cols = [];
    var marks = layoutLine && Array.isArray(layoutLine.barlines) ? layoutLine.barlines : null;
    var useLayout = !!(marks && marks.length === count + 1);
    var top = useLayout && isNum(layoutLine.staffTop) ? layoutLine.staffTop : 0;
    var bottom = useLayout && isNum(layoutLine.staffBottom) ? layoutLine.staffBottom : 1;
    if (bottom <= top) bottom = top + 0.5;
    var b;
    for (b = span.first; b <= span.last; b++) {
      var rect = map && map.rects ? map.rects[String(b)] : null;
      var at = b - span.first;
      if (rect) {
        cols.push({ bar: b, x: rect.x, y: rect.y, w: rect.w, h: rect.h, placed: "rect" });
      } else if (useLayout) {
        cols.push({
          bar: b,
          x: marks[at],
          y: top,
          w: marks[at + 1] - marks[at],
          h: bottom - top,
          placed: "layout"
        });
      } else {
        cols.push({ bar: b, x: at / count, y: 0, w: 1 / count, h: 1, placed: "even" });
      }
    }
    return cols;
  }

  // The pass that contains time, so a repeated bar starts its notes over.
  function passAt(map, time, lastBar) {
    var bar = barAtTime(map, time, lastBar);
    if (!bar) return null;
    var start;
    var end;
    var index = bar - 1;
    var passNumber = 1;
    var passCount = 1;
    if (Array.isArray(map.timeline) && map.timeline.length) {
      index = 0;
      var t;
      for (t = 0; t < map.timeline.length; t++) {
        if (map.timeline[t][1] <= time + 0.001) index = t;
        else break;
      }
      bar = map.timeline[index][0];
      start = map.timeline[index][1];
      end = index + 1 < map.timeline.length ? map.timeline[index + 1][1] : map.end;
      passNumber = 0;
      passCount = 0;
      for (t = 0; t < map.timeline.length; t++) {
        if (map.timeline[t][0] === bar) {
          passCount += 1;
          if (t <= index) passNumber += 1;
        }
      }
      if (passNumber < 1) passNumber = 1;
      if (passCount < 1) passCount = 1;
    } else if (Array.isArray(map.starts) && map.starts.length) {
      start = map.starts[bar - 1];
      end = bar < map.starts.length ? map.starts[bar] : map.end;
    } else {
      start = map.firstBarStart + (bar - 1) * map.secondsPerBar;
      end = start + map.secondsPerBar;
      if (isNum(map.end) && end > map.end) end = map.end;
    }
    if (!isNum(start) || !isNum(end) || end <= start) {
      return { bar: bar, start: time, end: time, index: index, passNumber: passNumber, passCount: passCount };
    }
    return { bar: bar, start: start, end: end, index: index, passNumber: passNumber, passCount: passCount };
  }

  function barPasses(map, bar) {
    if (!map || !isNum(bar) || bar < 1) return [];
    var target = Math.round(bar);
    var out = [];
    if (Array.isArray(map.timeline) && map.timeline.length) {
      var indices = [];
      var t;
      for (t = 0; t < map.timeline.length; t++) {
        if (map.timeline[t][0] === target) indices.push(t);
      }
      var count = indices.length;
      for (t = 0; t < count; t++) {
        var idx = indices[t];
        var start = map.timeline[idx][1];
        var end = idx + 1 < map.timeline.length ? map.timeline[idx + 1][1] : map.end;
        if (!isNum(end) || end <= start) end = start;
        out.push({ bar: target, start: start, end: end, index: idx, passNumber: t + 1, passCount: count });
      }
      return out;
    }
    if (Array.isArray(map.starts) && map.starts.length) {
      if (target > map.starts.length) return [];
      var s = map.starts[target - 1];
      var e = target < map.starts.length ? map.starts[target] : map.end;
      if (!isNum(e) || e <= s) e = s;
      return [{ bar: target, start: s, end: e, index: target - 1, passNumber: 1, passCount: 1 }];
    }
    if (isNum(map.firstBarStart) && isNum(map.secondsPerBar) && map.secondsPerBar > 0) {
      var st = map.firstBarStart + (target - 1) * map.secondsPerBar;
      var en = st + map.secondsPerBar;
      if (isNum(map.end) && en > map.end) en = map.end;
      if (isNum(map.end) && st >= map.end) return [];
      return [{ bar: target, start: st, end: en, index: target - 1, passNumber: 1, passCount: 1 }];
    }
    return [];
  }

  function barTimeBounds(map, bar, passNumber) {
    var passes = barPasses(map, bar);
    if (!passes.length) return null;
    var want = isNum(passNumber) && passNumber >= 1 ? Math.round(passNumber) : 1;
    if (want > passes.length) want = passes.length;
    return passes[want - 1];
  }

  function linePasses(line, map, cue) {
    var span = barSpan(line);
    if (!span || !map) {
      if (cue && isNum(cue.start)) {
        return [{
          start: cue.start,
          end: isNum(cue.end) && cue.end > cue.start ? cue.end : cue.start,
          passNumber: 1,
          passCount: 1
        }];
      }
      return [];
    }
    var firstPasses = barPasses(map, span.first);
    if (!firstPasses.length) {
      if (cue && isNum(cue.start)) {
        return [{
          start: cue.start,
          end: isNum(cue.end) && cue.end > cue.start ? cue.end : cue.start,
          passNumber: 1,
          passCount: 1
        }];
      }
      return [];
    }
    var out = [];
    var i;
    for (i = 0; i < firstPasses.length; i++) {
      var startPass = firstPasses[i];
      var endTime = startPass.end;
      if (Array.isArray(map.timeline) && map.timeline.length) {
        var idx = startPass.index;
        while (idx < map.timeline.length) {
          var b = map.timeline[idx][0];
          if (b < span.first || b > span.last) break;
          endTime = idx + 1 < map.timeline.length ? map.timeline[idx + 1][1] : (isNum(map.end) ? map.end : map.timeline[idx][1]);
          idx += 1;
        }
      } else {
        var lastBound = barTimeBounds(map, span.last, i + 1);
        if (lastBound && lastBound.end > startPass.start) endTime = lastBound.end;
      }
      out.push({
        start: startPass.start,
        end: endTime > startPass.start ? endTime : startPass.end,
        passNumber: i + 1,
        passCount: firstPasses.length
      });
    }
    return out;
  }

  function abLoopBounds(pointA, pointB, duration) {
    if (!pointA || !pointB || !isNum(pointA.start) || !isNum(pointB.start)) return null;
    var aStart = pointA.start;
    var aEnd = isNum(pointA.end) && pointA.end > aStart ? pointA.end : aStart;
    var bStart = pointB.start;
    var bEnd = isNum(pointB.end) && pointB.end > bStart ? pointB.end : bStart;
    var start = Math.min(aStart, bStart);
    var end = Math.max(aEnd, bEnd);
    if (isNum(duration) && duration > 0) {
      start = clampTime(start, duration);
      end = clampTime(end, duration);
    }
    if (end <= start + 0.05) return null;
    var startBar = null;
    var endBar = null;
    if (isNum(pointA.bar) && isNum(pointB.bar)) {
      startBar = Math.min(pointA.bar, pointB.bar);
      endBar = Math.max(pointA.bar, pointB.bar);
    } else if (isNum(pointA.bar)) {
      startBar = pointA.bar;
      endBar = pointA.bar;
    } else if (isNum(pointB.bar)) {
      startBar = pointB.bar;
      endBar = pointB.bar;
    }
    var label = startBar && endBar
      ? (startBar === endBar ? "Bar " + startBar : "Bars " + startBar + "\u2013" + endBar)
      : formatClock(start) + "\u2013" + formatClock(end);
    return { start: start, end: end, startBar: startBar, endBar: endBar, label: label };
  }

  function shouldAbLoop(ab, time) {
    if (!ab || !isNum(ab.start) || !isNum(ab.end) || ab.end <= ab.start || !isNum(time)) return false;
    return time >= ab.end - 0.05;
  }

  function beatOnsets(x0, x1, beats) {
    var count = beats >= 2 ? beats : 4;
    var span = x1 - x0;
    var inset = span * 0.14;
    var out = [];
    var i;
    for (i = 0; i < count; i++) out.push(x0 + inset + (span - inset * 1.6) * (i / count));
    return out;
  }

  function placeNote(layoutLine, bar, start, end, time, beats) {
    if (!layoutLine || !isNum(bar) || !isNum(start) || !isNum(end) || end <= start) return null;
    var span = barSpan(layoutLine);
    var marks = layoutLine.barlines;
    if (!span || !Array.isArray(marks) || bar < span.first || bar > span.last) return null;
    var at = bar - span.first;
    if (at + 1 >= marks.length) return null;
    var x0 = marks[at];
    var x1 = marks[at + 1];
    var listed = layoutLine.onsets && layoutLine.onsets[String(bar)];
    var onsets = Array.isArray(listed) && listed.length ? listed : beatOnsets(x0, x1, beats);
    var p = (time - start) / (end - start);
    if (p < 0) p = 0;
    if (p > 1) p = 1;
    var playhead = x0 + (x1 - x0) * p;
    var index = 0;
    var i;
    for (i = 0; i < onsets.length; i++) {
      if (onsets[i] <= playhead + 0.0001) index = i;
      else break;
    }
    var top = isNum(layoutLine.staffTop) ? layoutLine.staffTop : 0.2;
    var bottom = isNum(layoutLine.staffBottom) ? layoutLine.staffBottom : 0.9;
    return {
      bar: bar,
      x: onsets[index],
      playhead: playhead,
      index: index,
      x0: x0,
      x1: x1,
      count: onsets.length,
      staffTop: top,
      staffBottom: bottom,
      head: isNum(layoutLine.head) ? layoutLine.head : 0.012
    };
  }

  function firstBarStart(map) {
    if (!map) return null;
    if (Array.isArray(map.timeline) && map.timeline.length) return map.timeline[0][1];
    if (Array.isArray(map.starts) && map.starts.length) return map.starts[0];
    if (isNum(map.firstBarStart)) return map.firstBarStart;
    return null;
  }

  function placePickup(layoutLine, start, end, time) {
    if (!layoutLine || !layoutLine.pickup || !isNum(start) || !isNum(end) || end <= start) return null;
    var marks = layoutLine.pickup.barlines;
    var onsets = layoutLine.pickup.onsets;
    if (!Array.isArray(marks) || marks.length < 2 || !Array.isArray(onsets) || !onsets.length) return null;
    var x0 = marks[0];
    var x1 = marks[1];
    var p = (time - start) / (end - start);
    if (p < 0) p = 0;
    if (p > 1) p = 1;
    var playhead = x0 + (x1 - x0) * p;
    var index = 0;
    var i;
    for (i = 0; i < onsets.length; i++) {
      if (onsets[i] <= playhead + 0.0001) index = i;
      else break;
    }
    var top = isNum(layoutLine.staffTop) ? layoutLine.staffTop : 0.2;
    var bottom = isNum(layoutLine.staffBottom) ? layoutLine.staffBottom : 0.9;
    return {
      bar: 0,
      x: onsets[index],
      playhead: playhead,
      index: index,
      x0: x0,
      x1: x1,
      count: onsets.length,
      staffTop: top,
      staffBottom: bottom,
      head: isNum(layoutLine.head) ? layoutLine.head : 0.012
    };
  }

  function followPickup(lines, map, time, layout) {
    var start = firstBarStart(map);
    if (!map || !isNum(map.pickupStart) || !isNum(start) || !isNum(time)) return null;
    if (time + 0.001 < map.pickupStart || time + 0.001 >= start) return null;
    var line = lines && lines[0];
    var drawn = layoutLineFor(layout, line);
    var note = placePickup(drawn, map.pickupStart, start, time);
    if (!note) return null;
    return {
      bar: null,
      pickup: true,
      lineIndex: 0,
      columns: [{
        bar: 0,
        x: note.x0,
        y: note.staffTop,
        w: note.x1 - note.x0,
        h: note.staffBottom - note.staffTop,
        placed: "layout"
      }],
      label: lineLabel(line),
      note: note,
      pass: { bar: 0, start: map.pickupStart, end: start, index: -1, passNumber: 1, passCount: 1 }
    };
  }

  function followAt(lines, map, time, layout) {
    var list = Array.isArray(lines) ? lines : [];
    var lastBar = lastDeclaredBar(list);
    var pass = passAt(map, time, lastBar);
    var bar = pass ? pass.bar : null;
    var empty = { bar: bar, lineIndex: -1, columns: [], label: "", note: null, pass: pass };
    if (!bar) {
      var pickup = followPickup(list, map, time, layout);
      return pickup || empty;
    }
    var i;
    for (i = 0; i < list.length; i++) {
      var span = barSpan(list[i]);
      if (!span || bar < span.first || bar > span.last) continue;
      var drawn = layoutLineFor(layout, list[i]);
      var beats = layout && isNum(layout.beats) ? layout.beats : 4;
      return {
        bar: bar,
        lineIndex: i,
        columns: columnsForLine(list[i], map, drawn),
        label: lineLabel(list[i]),
        note: placeNote(drawn, bar, pass.start, pass.end, time, beats),
        pass: pass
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

  function hasRate(list, target) {
    var j;
    for (j = 0; j < list.length; j++) {
      if (Math.abs(Number(list[j]) - target) < 0.001) return true;
    }
    return false;
  }

  function supportedRates(available) {
    var have = Array.isArray(available) ? available : [];
    if (!have.length) return [1];
    var out = [];
    var i;
    var canInterpolate085 = hasRate(have, 0.75) && hasRate(have, 1);
    for (i = 0; i < WANTED_RATES.length; i++) {
      var rate = WANTED_RATES[i];
      if (hasRate(have, rate) || (Math.abs(rate - 0.85) < 0.001 && canInterpolate085)) {
        out.push(rate);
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
    passAt: passAt,
    barPasses: barPasses,
    barTimeBounds: barTimeBounds,
    linePasses: linePasses,
    abLoopBounds: abLoopBounds,
    shouldAbLoop: shouldAbLoop,
    placeNote: placeNote,
    columnsForLine: columnsForLine,
    followAt: followAt
  };
});
