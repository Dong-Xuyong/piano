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

assert.deepStrictEqual(Video.supportedRates([0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]), [0.5, 0.75, 1]);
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
assert.deepStrictEqual(ids, ["comptine-d-un-autre-ete", "river-flows-in-you"]);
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
assert.strictEqual(piece.cues[14].end, 128.4);
assert.deepStrictEqual(Video.loopBounds(piece.cues, 1, 200), { start: 13.6, end: 23.2 });
assert.strictEqual(Video.entryFor(live, "nuvole-bianche"), null);
assert.strictEqual(Video.entryFor(live, "the-entertainer"), null);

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

console.log("video.test.js ok");
