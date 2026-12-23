/**
 * Practice-first helpers: piece mastery breakdown, Today's Focus selection,
 * and line filtering. Pure module — does not mutate piano.json.
 */
(function (factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.PianoPractice = api;
})(function () {
  function isNum(n) {
    return typeof n === "number" && isFinite(n);
  }

  function asArray(v) {
    return Array.isArray(v) ? v : [];
  }

  function pieceProgress(piece) {
    var lines = asArray(piece && piece.lines);
    var done = 0;
    var inProgress = 0;
    var notStarted = 0;
    var i;
    for (i = 0; i < lines.length; i++) {
      var st = lines[i] && lines[i].status;
      if (st === "done") done += 1;
      else if (st === "in_progress") inProgress += 1;
      else notStarted += 1;
    }
    var total = lines.length;
    var percent = total ? Math.round((done / total) * 100) : 0;
    var activePercent = total ? Math.round(((done + inProgress * 0.5) / total) * 100) : 0;
    return {
      done: done,
      inProgress: inProgress,
      notStarted: notStarted,
      total: total,
      percent: percent,
      activePercent: activePercent
    };
  }

  function nextFocusLine(piece) {
    var lines = asArray(piece && piece.lines);
    if (!lines.length) return { line: null, lineIndex: -1, reason: "No score lines yet" };
    var i;
    for (i = 0; i < lines.length; i++) {
      if (lines[i] && lines[i].status === "in_progress") {
        return { line: lines[i], lineIndex: i, reason: "Continue practicing" };
      }
    }
    for (i = 0; i < lines.length; i++) {
      if (lines[i] && lines[i].status !== "done") {
        return { line: lines[i], lineIndex: i, reason: "Up next" };
      }
    }
    return { line: lines[0], lineIndex: 0, reason: "All lines done \u2014 run-through" };
  }

  function weakestSection(piece) {
    var sections = asArray(piece && piece.sections);
    var best = null;
    var bestRatio = Infinity;
    var i;
    for (i = 0; i < sections.length; i++) {
      var sec = sections[i];
      if (!sec || typeof sec !== "object") continue;
      if (sec.latest && isNum(sec.latest.cleanBpm) && isNum(sec.targetBpm) && sec.targetBpm > 0) {
        var ratio = sec.latest.cleanBpm / sec.targetBpm;
        if (ratio < bestRatio) {
          bestRatio = ratio;
          best = sec;
        }
      } else if (!sec.latest && isNum(sec.targetBpm) && sec.targetBpm > 0 && bestRatio === Infinity && !best) {
        best = sec;
      }
    }
    return best;
  }

  function latestActivityStamp(piece) {
    var best = "";
    var lines = asArray(piece && piece.lines);
    var i;
    for (i = 0; i < lines.length; i++) {
      if (lines[i] && typeof lines[i].updatedAt === "string" && lines[i].updatedAt > best) {
        best = lines[i].updatedAt;
      }
    }
    var logs = asArray(piece && piece.tempoLog);
    for (i = 0; i < logs.length; i++) {
      if (logs[i] && logs[i].deleted !== true) {
        var stamp = logs[i].updatedAt || logs[i].date || "";
        if (stamp > best) best = stamp;
      }
    }
    var sections = asArray(piece && piece.sections);
    for (i = 0; i < sections.length; i++) {
      var d = sections[i] && sections[i].latest && sections[i].latest.date;
      if (typeof d === "string" && d > best) best = d;
    }
    return best;
  }

  function hasCatalogVideo(catalog, pieceId) {
    if (!catalog || typeof pieceId !== "string" || !pieceId) return false;
    var entry = catalog[pieceId];
    return !!(entry && entry.videoId);
  }

  function scoreCandidate(piece, catalog) {
    var progress = pieceProgress(piece);
    var focus = nextFocusLine(piece);
    var hasVideo = hasCatalogVideo(catalog, piece.id);
    var score = 0;
    if (piece.status === "learning") score += 1000;
    else if (piece.status === "maintaining") score += 400;
    else if (piece.status === "polished") score += 200;
    if (progress.inProgress > 0) score += 300;
    else if (progress.notStarted > 0 && progress.done > 0) score += 200;
    else if (progress.notStarted > 0) score += 120;
    if (hasVideo) score += 60;
    if (progress.total > 0 && progress.done < progress.total) score += 40;
    var stamp = latestActivityStamp(piece);
    return {
      piece: piece,
      progress: progress,
      focus: focus,
      hasVideo: hasVideo,
      score: score,
      stamp: stamp
    };
  }

  function pickFocus(pieces, catalog) {
    var list = asArray(pieces);
    if (!list.length) return null;
    var best = null;
    var i;
    for (i = 0; i < list.length; i++) {
      var piece = list[i];
      if (!piece || typeof piece !== "object") continue;
      var cand = scoreCandidate(piece, catalog);
      if (
        !best ||
        cand.score > best.score ||
        (cand.score === best.score && cand.stamp > best.stamp)
      ) {
        best = cand;
      }
    }
    if (!best) return null;
    return {
      piece: best.piece,
      line: best.focus.line,
      lineIndex: best.focus.lineIndex,
      reason: best.focus.reason,
      section: weakestSection(best.piece),
      progress: best.progress,
      hasVideo: best.hasVideo
    };
  }

  function filterLines(lines, mode) {
    var list = asArray(lines);
    var out = [];
    var i;
    for (i = 0; i < list.length; i++) {
      var line = list[i];
      if (!line) continue;
      var st = line.status || "not_started";
      var keep = true;
      if (mode === "todo") keep = st !== "done";
      else if (mode === "in_progress") keep = st === "in_progress";
      else if (mode === "done") keep = st === "done";
      if (keep) out.push({ line: line, index: i });
    }
    return out;
  }

  function formatMasterySummary(progress) {
    if (!progress || !progress.total) return "No lines yet";
    if (progress.done === progress.total) return "All " + progress.total + " lines mastered";
    return progress.done + "/" + progress.total + " lines (" + progress.percent + "%)";
  }

  return {
    pieceProgress: pieceProgress,
    nextFocusLine: nextFocusLine,
    weakestSection: weakestSection,
    pickFocus: pickFocus,
    filterLines: filterLines,
    formatMasterySummary: formatMasterySummary
  };
});
