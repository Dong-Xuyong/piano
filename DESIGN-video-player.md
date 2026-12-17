# Piece page video player

Phone first (412×915). On iPad the sheet matches the page column, up to 720px wide.

## Panel

A bar fixed to the bottom of `#/piece/…`. Mini: a 112×63 video, the title, a 46px play button, and a 46px expand button. Expand slides the sheet up: 16:9 video, title, a one-line timing note when the catalog has one, seek row (current and total time), then −5s, play/pause, +5s, speed, and collapse. Buttons are 46px circles with 24px SVG icons.

One YouTube IFrame API player (`#yt-player`) is created once and never moved or rebuilt. Re-rendering the piece page only updates cards. A new piece calls `cueVideoById`; a section tap calls `seekTo` and `playVideo`.

## Sections and time

`data/videos.json` is static app data. It is not written into `piano.json` and does not change CONTRACT.md.

A cue matches a line by its label (`Bars 1-5`, dash style ignored) or, if that misses, by the bar range (`1-5`). The card shows that start time. Tapping the card or its ▶ seeks there and plays. The line under the playhead is highlighted and shows a loop button. Loop runs from that start to the cue's `end`, or to the next cue's start when `end` is omitted, then seeks back. The status button, Record, and Upload are unchanged.

With a video, the sheet image sits in a collapsed Sheet disclosure so the player leads. The expanded player also shows the current line, and full screen is the sheet only: the iframe stays mounted and playing, visually parked, unless Show video is on. With no video, the bar says "No video yet", the iframe stays hidden and paused, and the sheet images stay open as they do today.

The highlight follows the current note. `data/score-layout.json` stores each system's printed barline and notehead x positions (fractions of the line image), measured by `tools/extract-score-layout.py`. Within a bar the playhead moves from barline to barline in time with that bar's span in `videos.json`, and the cursor sits on the last notehead it has reached. The first note of a bar is active as soon as the bar starts. A repeated bar is its own pass, so the cursor starts again at the first note. The current bar keeps a light frame. With no layout, bars fall back to equal columns.

## Speeds

The speed control lists only 0.5×, 0.75×, and 1× that `getAvailablePlaybackRates()` actually returns, and sets them with `setPlaybackRate`. Before that list arrives, only 1× is shown.

## Videos

Entries are added only when a tutorial is confirmed. Comptine uses Brook's pick, Epreme 02's Synthesia tutorial (`NN_oQPjZ_bk`), still `provisional: true`. `bars` is `{ "firstBarStart": 1.62, "secondsPerBar": 2.393 }`. River Flows in You uses Atlantic Notes (`O7-2q-7a7N8`) with an explicit `starts` list for bars 1–57 and `end: 207`. Nuvole Bianche uses Rousseau (`4VR-6AS0-l4`) with a `timeline` of `[bar, start]` pairs in playback order, because bars 43–46 and 76–79 are repeated, and `end: 372`. The Entertainer uses Falling Notes Piano (`MRAtFS8lMYk`) the same way: 1st and 2nd endings skip bars, the D-section repeat is not played, and `end` is 239. Optional `rects` map a bar number to `{x,y,w,h}` fractions of its line image.
