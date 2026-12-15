# Piano writer contract

Write the user's piano practice log into the private GitHub repo `Dong-Xuyong/progress-sync`, file `piano.json`, with the GitHub Contents API. The website reads this file itself. The dashboard does not edit the plan. The Log practice screen writes practice entries. The piece screen writes line status, tempo logs, an edited target BPM, and audio-take summaries. Brook is the bot writer of every other field. See "Practice entries", "Lines and tempo", and "Audio takes".

## File shape

Version 1. This is the starting file. Do not invent a weekly goal, a tempo, a section split, or an ear or sight score. Ask the user. Sheet music has one slot: the optional `scorePath` on a piece (see Fields). Omit it when there is no PDF. Do not invent a path.

```json
{
  "version": 1,
  "profile": {
    "weeklyMinutesGoal": null,
    "minimumSessionMinutes": 10
  },
  "pieces": {
    "river-flows-in-you": {
      "title": "River Flows in You",
      "composer": "Yiruma",
      "status": "learning",
      "targetBpm": null,
      "sections": []
    }
  },
  "sessions": {},
  "recordings": [],
  "plan": {
    "updatedAt": null,
    "next": [
      "Tell Grok your target tempo for River Flows in You",
      "Tell Grok how you want the piece split into sections",
      "Log one short practice, even 10 minutes"
    ],
    "coachNote": "Short sessions count. Consistency beats long irregular ones."
  }
}
```

## Fields

- `profile.weeklyMinutesGoal` is a number (minutes per week) or `null`. Do not invent it. Ask the user. Leave it `null` until they name one.
- `profile.minimumSessionMinutes` stays `10` unless the user changes it. A day counts toward the streak only when `minutes` is at least this value. The site computes the streak. You store `minutes`.
- `pieces` is a map. The key is a kebab-case id. `status` is exactly one of `learning`, `polished`, `maintaining`, `planned`.
- `pieces.<id>.scorePath` is an optional string path relative to the `Dong-Xuyong/progress-sync` repo root. It points at a PDF under `scores/` (for example `scores/river-flows-in-you.pdf`). Omit the field when the piece has no sheet. Brook is the only writer. The site reads the path and opens that PDF; it never writes `scorePath`.
- `targetBpm` is a number or `null`. Never invent a tempo. Ask the user for the piece target and for each section target.
- `sections` items: `{ "id": kebab-case, "bars": "1-8", "label": short name, "targetBpm": number or null }`. Do not invent section splits. Ask how the user wants the piece split, then write those sections.
- `sessions` keys are local dates `YYYY-MM-DD`. Value: `{ "updatedAt": ISO-8601 UTC, "minutes": number, "pieces": [ { "pieceId", "sectionId", "cleanBpm": number, "hands": "left"|"right"|"together" } ], "ear": [ { "app", "drill", "correct", "total" } ], "sight": [ { "app", "level", "correct", "total" } ], "note": string }`.
- `cleanBpm` is the fastest tempo the user played that section cleanly. `hands` is exactly `left`, `right`, or `together`.
- `ear` and `sight` numbers come from the user reporting an app score (Tenuto, musictheory.net, Perfect Ear, Sight Reading Factory, or whatever they used). Never invent scores. `correct` and `total` are integers, `total` > 0. Leave the array empty when the user reported no score.
- `note` is a string. Use the user's words. Use `""` when they gave none. Do not put the coach plan in `note`.
- `recordings` items: `{ "date": YYYY-MM-DD, "pieceId", "sectionId", "bpm": number or null, "url": string, "note": string }`. Append. Do not delete old recordings. Measured takes use a second row shape in the same array; see "Audio takes". Do not put audio bytes in this file.
- `plan`: `{ "updatedAt": ISO-8601 UTC or null, "next": array of exactly 3 short task strings, "coachNote": one sentence }`. Rewrite `plan.next` and `coachNote` whenever you log a session, from the data, not from guesses about tempos the user has not given.
- The user practices irregularly, about early-intermediate, currently learning River Flows in You (Yiruma). They use apps that give scores and tell you the score. Priorities: ear training, sheet reading, tempo. The site computes insights. You only store facts and the next-session plan.

## Write rules

- Set `updatedAt` to the current UTC ISO-8601 time on each session day you change, and on `plan` when you change the plan.
- Read the file first, modify it, then PUT with the `sha` from the GET so two writes do not clobber each other. On 409, GET again and retry once.
- Never delete a day, piece, recording, or key you did not intend to change. Preserve every other key.
- Repo: `Dong-Xuyong/progress-sync`. Path: `piano.json`. API: `PUT https://api.github.com/repos/Dong-Xuyong/progress-sync/contents/piano.json` with `Authorization: Bearer <token>`, `message` `"Save piano log"`, `content` as base64 of the full JSON, and `sha`.
- Token: a fine-grained PAT with Contents read and write on `Dong-Xuyong/progress-sync` only. Do not put the token in the repo.
- The dashboard is not editable. The Log practice screen writes practice entries; see "Practice entries" at the end of this file. Brook is the bot writer of every other field.

## Practice entries (schemaVersion 2, added 2026-10)

You are Brook, the only bot writer of `piano.json`. Every v1 rule above still holds, with one exception: the website is no longer read-only. The "Log practice" screen at https://dong-xuyong.github.io/piano/#/log writes practice entries, and it merges by id before every save.

Top level: add `"schemaVersion": 2`, `"owner": "brook"`, and `"updatedAt"` (ISO-8601, set on every write). Keep `"version": 1` and every existing key.

Each day in `sessions[YYYY-MM-DD]` may have `entries`, an array of practice blocks:

- `id`: `ps_` plus 6 characters from `a-z` and `0-9`, or `ps_legacy` (see below).
- `at`: ISO-8601 time the block started, or `null`.
- `minutes`: a number greater than 0.
- `pieceId`: a key in `pieces`, or `null`.
- `pieceTitle`: free text when `pieceId` is `null`. Use `""` when `pieceId` is set.
- `note`: Dong's words, or `""`.
- `source`: `app`, `brook`, or `legacy`.
- `updatedAt`: ISO-8601.
- `deleted`: optional `true`. Never remove an entry.

Rules:

- The day's `minutes` stays the day total, because the hub's Today check and the streak read it. When a day has at least one entry without `deleted`, set `minutes` to the sum of those entries' `minutes`. Recompute it after every change and after every merge.
- Converting a legacy day. If a day has `minutes` greater than 0 and no `entries`, the first writer that adds an entry first inserts `{ "id": "ps_legacy", "at": null, "minutes": <old minutes>, "pieceId": null, "pieceTitle": "", "note": "", "source": "legacy", "updatedAt": <now> }`, then appends the new entry. The day-level `note`, `pieces`, `ear`, and `sight` are never changed by this conversion.
- When Dong tells you the piece for a legacy block, edit `ps_legacy`: set `pieceId` and bump `updatedAt`.
- On 409, GET again. Union `entries` by `id` per day, and the newer `updatedAt` wins. Recompute `minutes`. For every other key, keep the v1 rule: re-apply only your own change. Then PUT once more. If that PUT also returns 409, stop and report the error.
- `plan`, `profile`, and the v1 day fields are still written only by you. The app writes line status, `tempoLog`, an edited `targetBpm`, and audio-take rows in `recordings`. See "Lines and tempo" and "Audio takes". Legacy recording rows with a `url` stay yours.

## Lines and tempo (added 2026-12)

A line is one system of the score. Brook writes the list. The site writes the status, the session BPM log, and an edited piece target. Keep the 8-bar `sections` and every existing key. `schemaVersion` stays `2`.

`pieces.<id>.lines` items:

- `n`: line number, from 1.
- `bars`: bar range, for example `"1-4"`.
- `image`: `scores/<id>/lines/NN.png` (or webp) in `Dong-Xuyong/progress-sync`. The site loads it with the token, the same way it loads `scorePath`. It does not write `image`.
- `status`: `not_started`, `in_progress`, or `done`. Start at `not_started`.
- `updatedAt`: ISO-8601 once the status changes.

On 409, keep `n`, `bars`, and `image` from the file. The newer `updatedAt` wins for `status`.

`pieces.<id>.scoreBpm` is the opening printed metronome mark, a whole number, or omitted when the score has no single mark. Brook writes it. The app shows it and does not write it. Do not copy it over `targetBpm`. Nuvole Bianche is omitted because the score moves from 40 through 78, 80, 84, and 88.

`pieces.<id>.targetBpm` stays the practice target, including a value the timing coach already stored. The app sets `targetBpmUpdatedAt` when Dong edits it. On 409, the newer stamp wins. An unstamped target is left as stored.

`pieces.<id>.tempoLog` is what Dong logged. The app appends. Each item:

- `id`: `tm_` plus 6 characters from `a-z` and `0-9`.
- `date`: `YYYY-MM-DD`.
- `bpm`: a whole number from 1 to 400. Never a tempo word.
- `line`: a line `n`, or `null`.
- `sectionId`: an 8-bar block id, or `null`. `null` when `line` is set.
- `updatedAt`: ISO-8601.
- `deleted`: optional `true`. Never remove a log.
- `source`: optional. `"audio"` when the BPM was measured from a take. Omit it for a BPM Dong typed. Extra keys are kept.

On 409, union `tempoLog` by `id` and the newer `updatedAt` wins. The hint "try latest + 5 BPM, capped at the target" is computed by the site and is not stored. When nothing is logged, the hint starts from the lowest section `targetBpm`.

Optional meter, on a piece or a section. Omit both until someone sets them. The site's `audio-rules.js` table is the default.

- `timeSignature`: a string such as `"4/4"` or `"2/4"`.
- `beatUnit`: `"quarter"` or `"dotted-quarter"` (also `"half"`, `"eighth"`, `"dotted-eighth"`, `"dotted-half"`, `"sixteenth"`, `"whole"`).
- `beatsPerBar`: a number. Set it when the counted pulse does not divide the written metre evenly. Nuvole Bianche and Comptine count four dotted-quarter beats in a 4/4 bar, including Nuvole bars 1–4 written at quarter = 40.

## Audio takes (added 2026-12)

The piece screen can record the microphone or decode an uploaded WAV or MP3. It does not store the audio in git or in `piano.json`. The last few takes stay in IndexedDB on that device only.

`recordings` stays one array. Old rows `{ "date", "pieceId", "sectionId", "bpm", "url", "note" }` stay valid. Append; do not delete or rewrite them. A measured take is a different row, added by the app:

- `id`: `rc_` plus 6 characters from `a-z` and `0-9`.
- `pieceId`: a key in `pieces`.
- `sectionId`: a section id, or `null` when the take is not tagged to a section.
- `at`: Lisbon local time with a numeric offset and no `Z`, for example `2026-12-15T23:13:00+00:00`.
- `source`: `"mic"` or `"upload"`.
- `targetBpm`: the section target used for the take, a number or `null`.
- `playedBpm`: the measured tempo in the beat unit, a number or `null`.
- `beatUnit`: the unit the BPM is in, for example `"quarter"` or `"dotted-quarter"`.
- `steadiness`: 0–100, or `null`.
- `cleanHold`: `true` or `false`. True when at least 80% of scored bars are on tempo and the average steadiness is at least 75.
- `bars`: `{ "bar", "bpm", "verdict", "direction", "offsetMs", "steadiness" }`. `verdict` is `"ok"`, `"warn"`, `"bad"`, or `"none"`. `direction` is `"rushing"`, `"dragging"`, or `null`. `offsetMs` is early when negative, and `null` when the section does not use a fixed grid.
- `updatedAt`: ISO-8601. The app sets it so a 409 can tell which copy is newer.

On 409, keep every legacy row. Union rows that have an `id`; the newer `updatedAt` wins. The same take also appends one `tempoLog` row per overlapping line, then one row for the section, each with `source: "audio"`. The section row is stamped latest so the tempo hint uses the take's overall BPM.

Tom: mirror this section in `Dong-Xuyong/progress-sync` if that repo keeps its own copy of the contract. The piano repo is the copy the site follows. No audio files belong in `progress-sync`.
