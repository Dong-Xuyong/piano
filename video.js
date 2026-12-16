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
    return entry;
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
    normLabel: normLabel
  };
});
