var assert = require("assert");
var Practice = require("./practice.js");

var pieces = [
  {
    id: "river-flows-in-you",
    title: "River Flows in You",
    status: "learning",
    lines: [
      { n: 1, bars: "1-4", status: "done" },
      { n: 2, bars: "5-8", status: "not_started" },
      { n: 3, bars: "9-11", status: "not_started" }
    ],
    sections: [
      { id: "a", label: "Intro", targetBpm: 66, latest: { cleanBpm: 60 } },
      { id: "b", label: "Bridge", targetBpm: 66, latest: { cleanBpm: 44 } }
    ]
  },
  {
    id: "comptine-d-un-autre-ete",
    title: "Comptine",
    status: "learning",
    lines: [
      { n: 1, bars: "1-5", status: "done" },
      { n: 2, bars: "6-9", status: "in_progress", updatedAt: "2026-12-22T18:00:00Z" },
      { n: 3, bars: "10-13", status: "not_started" }
    ],
    sections: []
  },
  {
    id: "old-waltz",
    title: "Old Waltz",
    status: "polished",
    lines: [
      { n: 1, bars: "1-4", status: "done" }
    ],
    sections: []
  }
];

var prog = Practice.pieceProgress(pieces[1]);
assert.strictEqual(prog.done, 1);
assert.strictEqual(prog.inProgress, 1);
assert.strictEqual(prog.notStarted, 1);
assert.strictEqual(prog.total, 3);
assert.strictEqual(prog.percent, 33);

var next = Practice.nextFocusLine(pieces[1]);
assert.strictEqual(next.line.n, 2, "prefers in_progress line first");
assert.strictEqual(next.lineIndex, 1);
assert.strictEqual(next.reason, "Continue practicing");

var nextUnstarted = Practice.nextFocusLine(pieces[0]);
assert.strictEqual(nextUnstarted.line.n, 2, "falls back to first not_started line");
assert.strictEqual(nextUnstarted.reason, "Up next");

var nextDone = Practice.nextFocusLine(pieces[2]);
assert.strictEqual(nextDone.line.n, 1, "completed piece suggests run-through");
assert.ok(nextDone.reason.indexOf("All lines done") === 0);

var weak = Practice.weakestSection(pieces[0]);
assert.strictEqual(weak.id, "b", "picks lowest cleanBpm/targetBpm ratio");

var catalog = {
  "comptine-d-un-autre-ete": { videoId: "NN_oQPjZ_bk" },
  "river-flows-in-you": { videoId: "O7-2q-7a7N8" }
};
var focus = Practice.pickFocus(pieces, catalog);
assert.strictEqual(focus.piece.id, "comptine-d-un-autre-ete", "prefers learning piece with active in_progress line");
assert.strictEqual(focus.line.n, 2);
assert.strictEqual(focus.hasVideo, true);

assert.strictEqual(Practice.filterLines(pieces[1].lines, "all").length, 3);
assert.strictEqual(Practice.filterLines(pieces[1].lines, "todo").length, 2);
assert.strictEqual(Practice.filterLines(pieces[1].lines, "in_progress").length, 1);
assert.strictEqual(Practice.filterLines(pieces[1].lines, "done").length, 1);
assert.strictEqual(Practice.filterLines(pieces[1].lines, "in_progress")[0].index, 1);

assert.strictEqual(Practice.formatMasterySummary(prog), "1/3 lines (33%)");
assert.strictEqual(Practice.formatMasterySummary(Practice.pieceProgress(pieces[2])), "All 1 lines mastered");

console.log("practice.test.js ok");
