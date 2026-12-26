var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Video = require("./video.js");

var lines = [
  { n: 1, bars: "1-5" },
  { n: 2, bars: "6-9" },
  { n: 3, bars: "10-13" },
  { n: 4, bars: "14-17" }
];

var entry = Video.parseCatalog({
  comptine: {
    videoId: "0kjsyGOa8to",
    title: "Comptine",
    channel: "Nocturno Piano",
    provisional: true,
    sections: [
      { label: "Bars 10–13", start: 22.5, end: 32.5 },
      { label: "Bars 1-5", start: 0, end: 12.5 },
      { label: "Intro", bars: "6-9", start: 12.5 }
    ]
  },
  bad: { videoId: "nope", sections: [{ label: "Bars 1-5", start: 0 }] },
  "river-flows-in-you": {
    videoId: "abcdefghijk",
    sections: [{ label: "Bars 1-4", start: 3 }]
  }
}).comptine;

assert.ok(entry, "catalog keeps a real video id");
assert.strictEqual(entry.provisional, true);
assert.strictEqual(entry.sections[0].label, "Bars 1-5", "sections sort by start");
assert.strictEqual(Video.parseCatalog({ x: { videoId: "short", sections: [] } }).x, undefined);

var mapped = Video.mapLines(lines, entry);
assert.strictEqual(mapped.cues.length, 3, "three lines match");
assert.strictEqual(mapped.cues[0].lineIndex, 0);
assert.strictEqual(mapped.cues[0].start, 0);
assert.strictEqual(mapped.cues[1].lineIndex, 1, "bar range matches when the label does not");
assert.strictEqual(mapped.cues[1].start, 12.5);
assert.strictEqual(mapped.cues[1].end, undefined, "omitted end stays omitted");
assert.strictEqual(mapped.cues[2].lineIndex, 2, "en dash label matches Bars 10-13");
assert.strictEqual(mapped.cues[2].start, 22.5);
assert.strictEqual(mapped.byLine[3], null, "Bars 14-17 has no cue");
assert.strictEqual(Video.cueOnLine(mapped, 2).playIndex, 2);

assert.deepStrictEqual(Video.loopBounds(mapped.cues, 0, 180), { start: 0, end: 12.5 }, "explicit end wins");
assert.deepStrictEqual(
  Video.loopBounds(mapped.cues, 1, 180),
  { start: 12.5, end: 22.5 },
  "missing end uses the next start"
);
var open = [{ start: 10 }, { start: 40 }];
assert.deepStrictEqual(Video.loopBounds(open, 1, 90), { start: 40, end: 90 }, "last cue uses duration");
assert.deepStrictEqual(Video.loopBounds(open, 1, 0), { start: 40, end: 40 }, "no duration stays put");

assert.strictEqual(Video.indexAtTime(mapped.cues, -1), -1);
assert.strictEqual(Video.indexAtTime(mapped.cues, 0), 0);
assert.strictEqual(Video.indexAtTime(mapped.cues, 12.49), 0);
assert.strictEqual(Video.indexAtTime(mapped.cues, 12.5), 1, "the boundary belongs to the next section");
assert.strictEqual(Video.indexAtTime(mapped.cues, 30), 2);
assert.strictEqual(Video.shouldLoop(mapped.cues, 0, 12.5, 180), true);
assert.strictEqual(Video.shouldLoop(mapped.cues, 0, 12.4, 180), false);
assert.strictEqual(Video.loopCatch(mapped.cues, 12.5, 180), null, "a seek onto the next start stays there");
assert.deepStrictEqual(
  { start: Video.loopCatch(mapped.cues, 12.7, 180).start, end: Video.loopCatch(mapped.cues, 12.7, 180).end },
  { start: 0, end: 12.5 },
  "just past the end loops back"
);
assert.strictEqual(Video.loopCatch(mapped.cues, 30, 180), null, "deep inside a later section does not rewind");
assert.strictEqual(Video.loopCatch(mapped.cues, 22.6, 180).start, 12.5);

assert.deepStrictEqual(Video.supportedRates([0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]), [0.5, 0.75, 0.85, 1]);
assert.deepStrictEqual(Video.supportedRates([0.5, 0.75, 0.85, 1]), [0.5, 0.75, 0.85, 1]);
assert.deepStrictEqual(Video.supportedRates([1, 1.25, 1.5]), [1], "hide rates the video does not offer");
assert.deepStrictEqual(Video.supportedRates([0.5, 1]), [0.5, 1]);
assert.deepStrictEqual(Video.supportedRates([]), [1], "before metadata, only 1x");
assert.deepStrictEqual(Video.supportedRates([2]), [1]);

assert.strictEqual(Video.clampTime(-3, 10), 0);
assert.strictEqual(Video.clampTime(4, 10), 4);
assert.strictEqual(Video.clampTime(40, 10), 10);
assert.strictEqual(Video.formatClock(0), "0:00");
assert.strictEqual(Video.formatClock(12.5), "0:12");
assert.strictEqual(Video.formatClock(125), "2:05");
assert.strictEqual(Video.formatClock(3725), "1:02:05");

var file = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "videos.json"), "utf8"));
var live = Video.parseCatalog(file);
var ids = Object.keys(live);
assert.deepStrictEqual(ids, ["comptine-d-un-autre-ete", "river-flows-in-you", "nuvole-bianche", "the-entertainer"]);
assert.strictEqual(live["comptine-d-un-autre-ete"].provisional, true);
assert.strictEqual(live["comptine-d-un-autre-ete"].videoId, "NN_oQPjZ_bk");
assert.strictEqual(live["comptine-d-un-autre-ete"].channel, "Epreme 02");
assert.strictEqual(
  live["comptine-d-un-autre-ete"].title,
  "Comptine d'un autre été - Amélie (Synthesia) [Piano Tutorial]"
);
assert.ok(
  live["comptine-d-un-autre-ete"].timingNote.indexOf("Original key") === 0,
  "timing note is kept"
);

var comptineLines = [
  { n: 1, bars: "1-5" },
  { n: 2, bars: "6-9" },
  { n: 3, bars: "10-13" },
  { n: 4, bars: "14-17" },
  { n: 5, bars: "18-21" },
  { n: 6, bars: "22-24" },
  { n: 7, bars: "25-27" },
  { n: 8, bars: "28-31" },
  { n: 9, bars: "32-35" },
  { n: 10, bars: "36-39" },
  { n: 11, bars: "40-43" },
  { n: 12, bars: "44-46" },
  { n: 13, bars: "47-48" },
  { n: 14, bars: "49-50" },
  { n: 15, bars: "51-53" }
];
var piece = Video.mapLines(comptineLines, Video.entryFor(live, "comptine-d-un-autre-ete"));
assert.strictEqual(piece.cues.length, comptineLines.length, "every Comptine line has a start");
var unmatched = [];
var ci;
for (ci = 0; ci < comptineLines.length; ci++) {
  if (!piece.byLine[ci]) unmatched.push("Bars " + comptineLines[ci].bars);
}
assert.deepStrictEqual(unmatched, [], "every app bar range gets a time");
assert.strictEqual(piece.cues[1].label, "Bars 6-9");
assert.strictEqual(piece.cues[1].start, 13.6);
assert.strictEqual(piece.cues[1].end, 23.2);
assert.strictEqual(piece.cues[0].start, 1.6);
assert.strictEqual(piece.cues[14].end, 133);
assert.deepStrictEqual(Video.loopBounds(piece.cues, 1, 200), { start: 13.6, end: 23.2 });
assert.strictEqual(Video.entryFor(live, "missing-piece"), null);

var grid = live["comptine-d-un-autre-ete"].bars;
assert.strictEqual(grid.firstBarStart, 1.62);
assert.strictEqual(grid.secondsPerBar, 2.393);
assert.strictEqual(Video.barAtTime(grid, 1.61), null, "before the first downbeat");
assert.strictEqual(Video.barAtTime(grid, 1.62), 1);
assert.strictEqual(Video.barAtTime(grid, 1.62 + 2.393 - 0.02), 1);
assert.strictEqual(Video.barAtTime(grid, 1.62 + 2.393), 2);
assert.strictEqual(Video.barAtTime(grid, 13.6), 6);

var atSix = Video.followAt(comptineLines, grid, 13.6);
assert.strictEqual(atSix.bar, 6);
assert.strictEqual(atSix.lineIndex, 1);
assert.strictEqual(atSix.label, "Bars 6-9");
assert.strictEqual(atSix.columns.length, 4);
assert.strictEqual(atSix.columns[0].bar, 6);
assert.strictEqual(atSix.columns[0].placed, "even");
assert.ok(Math.abs(atSix.columns[0].w - 0.25) < 1e-9);
assert.strictEqual(Video.followAt(comptineLines, grid, 1.62).lineIndex, 0);
assert.strictEqual(Video.followAt(comptineLines, grid, 0).bar, null);
assert.strictEqual(Video.followAt(comptineLines, grid, 121.3).bar, 51);
assert.strictEqual(Video.followAt(comptineLines, grid, 121.3).lineIndex, 14);
assert.strictEqual(grid.end, 133);
assert.strictEqual(Video.followAt(comptineLines, grid, 130).bar, 53, "the final fermata stays on bar 53");
assert.strictEqual(Video.followAt(comptineLines, grid, 132.9).bar, 53);
assert.strictEqual(Video.followAt(comptineLines, grid, 133).bar, null);

var measured = Video.columnsForLine({ bars: "6-9" }, {
  firstBarStart: 1.62,
  secondsPerBar: 2.393,
  rects: { "6": { x: 0.12, y: 0.05, w: 0.2, h: 0.9 } }
});
assert.strictEqual(measured[0].placed, "rect");
assert.strictEqual(measured[0].x, 0.12);
assert.strictEqual(measured[1].placed, "even");
assert.strictEqual(Video.barAtTime({ starts: [2, 5, 9] }, 1.9), null);
assert.strictEqual(Video.barAtTime({ starts: [2, 5, 9] }, 5), 2);
assert.strictEqual(Video.barAtTime({ starts: [2, 5, 9] }, 9), 3);
assert.strictEqual(Video.parseBarMap({ rects: { "1": { x: 0, y: 0, w: 1, h: 1 } } }), null);

var river = live["river-flows-in-you"];
var riverRanges = ["1-4", "5-8", "9-11", "12-13", "14-15", "16-17", "18-19", "20-22", "23-25", "26-27", "28-29", "30-31", "32-35", "36-38", "39-41", "42-43", "44-45", "46-47", "48-50", "51-53", "54-57"];
var riverLines = riverRanges.map(function (range, i) { return { n: i + 1, bars: range }; });
assert.strictEqual(river.videoId, "O7-2q-7a7N8");
assert.strictEqual(river.channel, "Atlantic Notes");
assert.strictEqual(river.provisional, true);
assert.strictEqual(river.bars.starts.length, 57);
assert.strictEqual(river.bars.pickupStart, 4.92);
assert.strictEqual(river.bars.end, 207);
assert.strictEqual(Video.barAtTime(river.bars, 70), 18);
assert.strictEqual(Video.barAtTime(river.bars, 67.42), 18);
assert.strictEqual(Video.barAtTime(river.bars, 71.02), 19);
assert.strictEqual(Video.barAtTime(river.bars, 5.82), null);
assert.strictEqual(Video.barAtTime(river.bars, 206.9), 57);
assert.strictEqual(Video.barAtTime(river.bars, 207), null);
var riverMapped = Video.mapLines(riverLines, river);
var riverMiss = [];
for (ci = 0; ci < riverLines.length; ci++) {
  if (!riverMapped.byLine[ci]) riverMiss.push("Bars " + riverLines[ci].bars);
}
assert.deepStrictEqual(riverMiss, [], "every River Flows line gets a time");
assert.strictEqual(riverMapped.cues.length, 21);
assert.strictEqual(riverMapped.cues[0].label, "Bars 1-4");
assert.strictEqual(riverMapped.cues[0].start, 5.83);
assert.strictEqual(riverMapped.cues[0].end, 20.36);
var line20 = Video.cueOnLine(riverMapped, 7);
assert.strictEqual(line20.label, "Bars 20-22");
assert.strictEqual(line20.start, 74.68);
assert.strictEqual(line20.end, 86);
assert.strictEqual(riverMapped.cues[20].label, "Bars 54-57");
assert.strictEqual(riverMapped.cues[20].start, 195.2);
assert.strictEqual(riverMapped.cues[20].end, 207);
var at70 = Video.followAt(riverLines, river.bars, 70);
assert.strictEqual(at70.bar, 18);
assert.strictEqual(at70.label, "Bars 18-19");
assert.strictEqual(at70.lineIndex, 6);
assert.strictEqual(at70.columns[0].bar, 18);
assert.strictEqual(at70.columns[0].placed, "even");

var repeated = Video.parseBarMap({
  end: 20,
  timeline: [[1, 0], [2, 4], [1, 8], [2, 12]]
});
assert.strictEqual(Video.barAtTime(repeated, 3), 1);
assert.strictEqual(Video.barAtTime(repeated, 5), 2);
assert.strictEqual(Video.barAtTime(repeated, 8), 1, "the repeat is bar 1 again");
assert.strictEqual(Video.barAtTime(repeated, 11.9), 1);
assert.strictEqual(Video.barAtTime(repeated, 12), 2);
assert.strictEqual(Video.barAtTime(repeated, 20), null);
assert.strictEqual(Video.followAt([{ bars: "1-2" }], repeated, 9).bar, 1);

var nuvole = live["nuvole-bianche"];
var nuvoleRanges = ["1-4", "5-7", "8-10", "11-13", "14-16", "17-19", "20-22", "23-25", "26-28", "29-31", "32-34", "35-37", "38-40", "41-43", "44-46", "47-49", "50-52", "53-57", "58-61", "62-64", "65-67", "68-70", "71-73", "74-76", "77-79", "80-82", "83-85", "86-88", "89-91", "92-94"];
var nuvoleLines = nuvoleRanges.map(function (range, i) { return { n: i + 1, bars: range }; });
assert.strictEqual(nuvole.videoId, "4VR-6AS0-l4");
assert.strictEqual(nuvole.title, "Ludovico Einaudi - Nuvole Bianche");
assert.strictEqual(nuvole.channel, "Rousseau");
assert.strictEqual(nuvole.provisional, true);
assert.strictEqual(nuvole.bars.end, 372);
assert.strictEqual(nuvole.bars.timeline.length, 102);
var bar44s = nuvole.bars.timeline.filter(function (row) { return row[0] === 44; });
assert.strictEqual(bar44s.length, 2, "bar 44 is played twice");
assert.strictEqual(Video.barAtTime(nuvole.bars, 168), 44);
assert.strictEqual(Video.barAtTime(nuvole.bars, 156.62), 44);
assert.strictEqual(Video.barAtTime(nuvole.bars, 214), 55);
assert.strictEqual(Video.barAtTime(nuvole.bars, 372), null);
var nuvoleMapped = Video.mapLines(nuvoleLines, nuvole);
var nuvoleMiss = [];
for (ci = 0; ci < nuvoleLines.length; ci++) {
  if (!nuvoleMapped.byLine[ci]) nuvoleMiss.push("Bars " + nuvoleLines[ci].bars);
}
assert.deepStrictEqual(nuvoleMiss, [], "every Nuvole line gets a time");
assert.strictEqual(nuvoleMapped.cues[0].start, 5.07);
assert.strictEqual(nuvoleMapped.cues[0].end, 33.99);
var line44 = Video.cueOnLine(nuvoleMapped, 14);
assert.strictEqual(line44.label, "Bars 44-46");
assert.strictEqual(line44.start, 156.62);
assert.strictEqual(line44.end, 164.7, "loop stays on the first pass");
assert.strictEqual(nuvoleMapped.cues[nuvoleMapped.cues.length - 1].end, 372);
var atRepeat = Video.followAt(nuvoleLines, nuvole.bars, 168);
assert.strictEqual(atRepeat.bar, 44);
assert.strictEqual(atRepeat.label, "Bars 44-46");
var at55 = Video.followAt(nuvoleLines, nuvole.bars, 214);
assert.strictEqual(at55.bar, 55);
assert.strictEqual(at55.label, "Bars 53-57");

var entertainer = live["the-entertainer"];
var entertainerRanges = ["1-4", "5-8", "9-12", "13-16", "17-21", "22-25", "26-29", "30-33", "34-38", "39-42", "43-46", "47-50", "51-54", "55-58", "59-62", "63-66", "67-71", "72-75", "76-79", "80-83", "84-87", "88-92"];
var entertainerLines = entertainerRanges.map(function (range, i) { return { n: i + 1, bars: range }; });
var entertainerExpected = {
  "1-4": [4.08, 10.86],
  "5-8": [10.86, 16.76],
  "9-12": [16.76, 23.08],
  "13-16": [23.08, 29.43],
  "17-21": [29.43, 36.1],
  "22-25": [61.05, 67.36],
  "26-29": [67.36, 73.68],
  "30-33": [73.68, 79.85],
  "34-38": [79.85, 85.59],
  "39-42": [110.31, 116.63],
  "43-46": [116.63, 122.93],
  "47-50": [122.93, 129.27],
  "51-54": [129.27, 135.17],
  "55-58": [135.17, 141.66],
  "59-62": [141.66, 147.92],
  "63-66": [147.92, 154.41],
  "67-71": [154.41, 159.29],
  "72-75": [184.45, 190.58],
  "76-79": [190.58, 196.61],
  "80-83": [196.61, 202.95],
  "84-87": [202.95, 209.17],
  "88-92": [209.17, 214.6]
};
assert.strictEqual(entertainer.videoId, "MRAtFS8lMYk");
assert.strictEqual(entertainer.channel, "Falling Notes Piano");
assert.strictEqual(entertainer.provisional, true);
assert.ok(entertainer.title.indexOf("The Entertainer") >= 0);
assert.strictEqual(entertainer.bars.end, 239);
assert.strictEqual(entertainer.bars.timeline.length, 152);
assert.strictEqual(Video.barAtTime(entertainer.bars, 37), 5);
assert.strictEqual(Video.barAtTime(entertainer.bars, 36.1), 5);
assert.strictEqual(Video.barAtTime(entertainer.bars, 60), 21);
assert.strictEqual(Video.barAtTime(entertainer.bars, 239), null);
var entertainerMapped = Video.mapLines(entertainerLines, entertainer);
var entertainerMiss = [];
for (ci = 0; ci < entertainerLines.length; ci++) {
  if (!entertainerMapped.byLine[ci]) entertainerMiss.push("Bars " + entertainerLines[ci].bars);
}
assert.deepStrictEqual(entertainerMiss, [], "every Entertainer line gets a time");
for (ci = 0; ci < entertainerRanges.length; ci++) {
  var want = entertainerExpected[entertainerRanges[ci]];
  assert.strictEqual(entertainerMapped.cues[ci].start, want[0], entertainerRanges[ci] + " start");
  assert.strictEqual(entertainerMapped.cues[ci].end, want[1], entertainerRanges[ci] + " end");
}
var atFive = Video.followAt(entertainerLines, entertainer.bars, 37);
assert.strictEqual(atFive.bar, 5);
assert.strictEqual(atFive.label, "Bars 5-8");
var at21 = Video.followAt(entertainerLines, entertainer.bars, 60);
assert.strictEqual(at21.bar, 21);
assert.strictEqual(at21.label, "Bars 17-21");

var secondPass = Video.passAt(repeated, 9);
assert.strictEqual(secondPass.bar, 1);
assert.strictEqual(secondPass.start, 8);
assert.strictEqual(secondPass.end, 12);
assert.strictEqual(secondPass.passNumber, 2);
assert.strictEqual(secondPass.passCount, 2);
assert.strictEqual(Video.passAt(repeated, 3).start, 0);
assert.strictEqual(Video.passAt(repeated, 3).index, 0);
assert.strictEqual(Video.passAt(repeated, 3).passNumber, 1);
assert.strictEqual(Video.passAt(repeated, 3).passCount, 2);
assert.strictEqual(Video.passAt(repeated, 9).index, 2);

var passesBar1 = Video.barPasses(repeated, 1);
assert.strictEqual(passesBar1.length, 2);
assert.strictEqual(passesBar1[0].start, 0);
assert.strictEqual(passesBar1[1].start, 8);
assert.strictEqual(Video.barTimeBounds(repeated, 1, 2).start, 8);

var nuvoleLine44Passes = Video.linePasses({ n: 15, bars: "44-46" }, nuvole.bars);
assert.strictEqual(nuvoleLine44Passes.length, 2, "Nuvole bars 44-46 have 2 passes");
assert.strictEqual(nuvoleLine44Passes[0].passNumber, 1);
assert.strictEqual(nuvoleLine44Passes[1].passNumber, 2);
assert.ok(nuvoleLine44Passes[1].start > nuvoleLine44Passes[0].start);

var ab = Video.abLoopBounds({ start: 13.6, end: 16.0, bar: 6 }, { start: 20.8, end: 23.2, bar: 9 }, 180);
assert.strictEqual(ab.start, 13.6);
assert.strictEqual(ab.end, 23.2);
assert.strictEqual(ab.startBar, 6);
assert.strictEqual(ab.endBar, 9);
assert.strictEqual(ab.label, "Bars 6\u20139");
assert.strictEqual(Video.shouldAbLoop(ab, 20), false);
assert.strictEqual(Video.shouldAbLoop(ab, 23.16), true);
var abReversed = Video.abLoopBounds({ start: 20.8, end: 23.2, bar: 9 }, { start: 13.6, end: 16.0, bar: 6 }, 180);
assert.strictEqual(abReversed.start, 13.6);
assert.strictEqual(abReversed.end, 23.2);
assert.strictEqual(abReversed.label, "Bars 6\u20139");
var singleBarAb = Video.abLoopBounds({ start: 13.6, end: 16.0, bar: 6 }, { start: 13.6, end: 16.0, bar: 6 }, 180);
assert.strictEqual(singleBarAb.label, "Bar 6");

var noteLayout = {
  beats: 4,
  lines: [{
    n: 1,
    bars: "1-2",
    barlines: [0.1, 0.5, 0.9],
    staffTop: 0.2,
    staffBottom: 0.8,
    head: 0.02,
    onsets: { "1": [0.2, 0.35], "2": [0.6, 0.75] }
  }]
};
var noteLines = [{ n: 1, bars: "1-2" }];
var noteMap = { firstBarStart: 0, secondsPerBar: 4 };
var justIn = Video.followAt(noteLines, noteMap, 0.2, noteLayout);
assert.strictEqual(justIn.note.index, 0, "the first note is active from the barline");
assert.strictEqual(justIn.note.x, 0.2);
assert.strictEqual(justIn.columns[0].placed, "layout");
assert.ok(Math.abs(justIn.columns[0].x - 0.1) < 1e-9);
assert.ok(Math.abs(justIn.columns[0].w - 0.4) < 1e-9);
var later = Video.followAt(noteLines, noteMap, 2.8, noteLayout);
assert.strictEqual(later.note.bar, 1);
assert.strictEqual(later.note.index, 1, "past the second notehead");
assert.strictEqual(later.note.x, 0.35);
var repeatLayout = {
  beats: 4,
  lines: [{
    n: 1,
    bars: "1-1",
    barlines: [0, 1],
    staffTop: 0.2,
    staffBottom: 0.8,
    head: 0.02,
    onsets: { "1": [0.25, 0.7] }
  }]
};
var restarted = Video.followAt([{ n: 1, bars: "1-1" }], repeated, 8.1, repeatLayout);
assert.strictEqual(restarted.note.index, 0, "a repeat starts again at the first note");
assert.ok(restarted.note.playhead < 0.25);

var scoreLayout = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "score-layout.json"), "utf8"));
var pieceIds = ["comptine-d-un-autre-ete", "river-flows-in-you", "nuvole-bianche", "the-entertainer"];
for (ci = 0; ci < pieceIds.length; ci++) {
  var laid = scoreLayout.pieces[pieceIds[ci]];
  assert.ok(laid && laid.lines.length > 0, pieceIds[ci]);
  var li;
  for (li = 0; li < laid.lines.length; li++) {
    var sys = laid.lines[li];
    var sysSpan = Video.barSpan(sys);
    assert.ok(sysSpan, pieceIds[ci] + " " + sys.bars);
    assert.strictEqual(sys.barlines.length, sysSpan.last - sysSpan.first + 2, pieceIds[ci] + " line " + sys.n);
    var bi;
    for (bi = sysSpan.first; bi <= sysSpan.last; bi++) {
      assert.ok(Array.isArray(sys.onsets[String(bi)]) && sys.onsets[String(bi)].length > 0, pieceIds[ci] + " bar " + bi);
    }
  }
}
var riverLine1 = scoreLayout.pieces["river-flows-in-you"].lines[0];
assert.strictEqual(riverLine1.foldedExtraBarline, undefined);
assert.deepStrictEqual(riverLine1.barlines, [0.1911, 0.4252, 0.592, 0.8253, 0.9921]);
assert.deepStrictEqual(riverLine1.pickup.onsets, [0.1494, 0.1693]);
assert.ok(riverLine1.onsets["1"].length >= 8, "bar 1 is the opening theme, not the two-note pickup");
assert.ok(riverLine1.onsets["1"][0] > 0.2 && riverLine1.onsets["1"][0] < 0.23);
var riverLayout = scoreLayout.pieces["river-flows-in-you"];
var pickupSpot = Video.followAt(riverLines, river.bars, 5.2, riverLayout);
assert.strictEqual(pickupSpot.pickup, true);
assert.ok(pickupSpot.note.x < riverLine1.barlines[0], "pickup notes sit before bar 1");
var themeSpot = Video.followAt(riverLines, river.bars, 5.83, riverLayout);
assert.strictEqual(themeSpot.bar, 1);
assert.strictEqual(themeSpot.note.x, riverLine1.onsets["1"][0], "bar 1 starts on the opening theme");
assert.ok(themeSpot.note.x > riverLine1.barlines[0] && themeSpot.note.x < riverLine1.barlines[1]);
var earlyTheme = Video.followAt(riverLines, river.bars, 6.2, riverLayout);
assert.strictEqual(earlyTheme.bar, 1);
assert.ok(earlyTheme.note.x >= riverLine1.onsets["1"][0] && earlyTheme.note.x < riverLine1.barlines[1]);
var heldSpot = Video.followAt(riverLines, river.bars, 9.46, riverLayout);
assert.strictEqual(heldSpot.bar, 2);
assert.ok(heldSpot.note.x >= riverLine1.barlines[1] && heldSpot.note.x < riverLine1.barlines[2]);
assert.strictEqual(scoreLayout.pieces["the-entertainer"].beats, 2);

console.log("video.test.js ok");
