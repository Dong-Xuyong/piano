#!/usr/bin/env python3
"""Extract printed barlines and notehead onsets from the line images.

The images live in Dong-Xuyong/progress-sync (scores/<piece>/lines/NN.png),
not in this repo. Pass that scores directory and piano.json:

  python3 tools/extract-score-layout.py \
    --scores /path/to/progress-sync/scores \
    --piano /path/to/progress-sync/piano.json \
    --out data/score-layout.json \
    --overlay /tmp/score-overlays

Requires numpy, Pillow, and opencv-python-headless.

Barlines are the thin verticals that cross the gap between the two staves
and run the full grand staff. Noteheads are the filled and open ovals left
after staff lines, beams, and stems are removed. Onsets are noteheads that
share an x (a chord or both hands). Playback walks those x positions in
proportion to each bar's time span.
"""

from __future__ import annotations

import argparse
import json
import os

import cv2
import numpy as np
from PIL import Image, ImageDraw

# River's first system opens with a two-note pickup before bar 1. The next
# system is numbered 5 and the app line is bars 1-4, so the pickup measure
# is stored separately and the four full measures keep the bar numbers.
PICKUP_LEAD = {("river-flows-in-you", 1)}


def peaks(frac, thr):
    raw = []
    h = len(frac)
    for y in range(2, h - 2):
        if frac[y] >= thr and frac[y] >= frac[y - 1] and frac[y] >= frac[y + 1]:
            raw.append(y)
    kept = []
    for y in raw:
        if kept and y - kept[-1] < 7:
            if frac[y] > frac[kept[-1]]:
                kept[-1] = y
        else:
            kept.append(y)
    return kept


def fit_side(ys, frac):
    gaps = [b - a for a, b in zip(ys, ys[1:]) if 8 <= b - a <= 18]
    if not gaps:
        return None
    space = float(np.median(gaps))
    best = None
    limit = len(frac) - 2
    for y in ys:
        for k in range(5):
            origin = y - k * space
            pred = [origin + j * space for j in range(5)]
            if pred[0] < 2 or pred[-1] >= limit:
                continue
            snapped = []
            score = 0.0
            for p in pred:
                lo = max(1, int(round(p - space * 0.4)))
                hi = min(limit, int(round(p + space * 0.4)))
                c = lo + int(np.argmax(frac[lo : hi + 1]))
                snapped.append(c)
                score += float(frac[c])
            sg = np.diff(snapped)
            if np.min(sg) < 8 or np.max(sg) > 18:
                score -= 5
            score -= float(np.std(sg)) * 0.8
            if best is None or score > best[0]:
                best = (score, snapped, space)
    return best


def vrun(col):
    best = cur = 0
    for v in col:
        if v:
            cur += 1
            best = max(best, cur)
        else:
            cur = 0
    return best


def gap_centers(gray, treble, bass, space):
    ink = gray < 185
    g0 = int(treble[-1] + max(3, space * 0.65))
    g1 = int(bass[0] - max(3, space * 0.65))
    if g1 <= g0 + 4:
        g0, g1 = int(treble[-1] + 2), int(bass[0] - 2)
    gap = ink[g0:g1]
    gh = gap.shape[0]
    xs = []
    width = gray.shape[1]
    for x in range(width):
        if vrun(gap[:, x]) >= gh * 0.75:
            xs.append(x)
    groups = []
    if xs:
        s = p = xs[0]
        for x in xs[1:]:
            if x <= p + 2:
                p = x
            else:
                groups.append((s, p))
                s = p = x
        groups.append((s, p))
    centers = []
    for s, p in groups:
        if p - s + 1 <= 6:
            centers.append((s + p) // 2)
    merged = []
    for x in centers:
        if merged and x - merged[-1] <= 18:
            merged[-1] = (merged[-1] + x) // 2
        else:
            merged.append(x)
    return merged


def right_barline(gray, treble, bass, existing):
    """A closing barline the gap missed, usually under a watermark."""
    y0, y1 = int(treble[0]), int(bass[-1])
    span = gray[y0 : y1 + 1]
    w = gray.shape[1]
    for x in range(w - 8, int(w * 0.9), -1):
        if any(abs(x - e) < 12 for e in existing):
            continue
        col = span[:, x]
        if (col < 190).mean() > 0.65 and np.median(col) < 170:
            if (span[:, max(0, x - 3)] < 190).mean() < 0.45:
                return x
    return None


def full_span_score(gray, treble, bass, x):
    col = gray[int(treble[0]) : int(bass[-1]) + 1, x]
    return float((col < 175).mean())


def repair_barlines(xs, n_bars, width, gray, treble, bass):
    xs = list(xs)
    # Start-repeat: a system line, then the clef, then the repeat barline.
    if len(xs) == n_bars + 2 and len(xs) >= 2 and xs[1] - xs[0] < 90 and xs[1] < width * 0.14:
        xs = xs[1:]
    if len(xs) == n_bars and (not xs or xs[-1] < width * 0.96):
        extra = right_barline(gray, treble, bass, xs)
        if extra is not None:
            xs = sorted(xs + [extra])
    if len(xs) == n_bars + 2:
        scores = [full_span_score(gray, treble, bass, x) for x in xs]
        med = float(np.median(scores))
        weak = int(np.argmin(scores))
        if scores[weak] < med - 0.08:
            xs = xs[:weak] + xs[weak + 1 :]
    return xs


def detect_staff(gray):
    ink = gray < 185
    frac = ink.mean(axis=1)
    ys = peaks(frac, 0.55)
    if len(ys) < 6:
        ys = peaks(frac, 0.42)
    if len(ys) < 6:
        return None
    gaps = np.diff(ys)
    gi = int(np.argmax(gaps))
    if gaps[gi] < 26:
        return None
    top = fit_side(ys[: gi + 1], frac)
    bot = fit_side(ys[gi + 1 :], frac)
    if not top or not bot:
        return None
    treble, bass = top[1], bot[1]
    space = float(np.median(list(np.diff(treble)) + list(np.diff(bass))))
    return treble, bass, space


def noteheads(gray, treble, bass, space):
    ink = (gray < 165).astype(np.uint8) * 255
    h, w = ink.shape
    vis = ink.copy()
    rad = max(2, int(round(space * 0.38)))
    binary = ink > 0
    for y in list(treble) + list(bass):
        for dy in (-1, 0):
            yy = y + dy
            if not (0 <= yy < h):
                continue
            above = binary[yy - rad] if yy - rad >= 0 else np.zeros(w, dtype=bool)
            below = binary[yy + rad] if yy + rad < h else np.zeros(w, dtype=bool)
            vis[yy, ~(above | below)] = 0
    beams = cv2.morphologyEx(
        vis, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(8, int(space * 2.2)), 1))
    )
    vis[beams > 0] = 0
    stems = cv2.morphologyEx(
        vis, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(6, int(space * 1.8))))
    )
    wide = cv2.morphologyEx(
        vis, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(4, int(space * 0.7)), 1))
    )
    stems[wide > 0] = 0
    vis[stems > 0] = 0
    count, _labels, stats, centroids = cv2.connectedComponentsWithStats((vis > 0).astype(np.uint8), 8)
    heads = []
    # Stay on the staves. The gap between them holds dynamics and words,
    # and the margin above the treble holds the tempo mark.
    def on_staff(cy):
        above = treble[0] - space * 2.4 <= cy <= treble[-1] + space * 0.85
        below = bass[0] - space * 0.85 <= cy <= bass[-1] + space * 2.4
        return above or below

    for i in range(1, count):
        bw = int(stats[i, cv2.CC_STAT_WIDTH])
        bh = int(stats[i, cv2.CC_STAT_HEIGHT])
        area = int(stats[i, cv2.CC_STAT_AREA])
        if not (space * 0.7 <= bw <= space * 2.35):
            continue
        if not (space * 0.45 <= bh <= space * 1.5):
            continue
        if area < space * space * 0.25 or area < 0.25 * bw * bh:
            continue
        cx, cy = float(centroids[i][0]), float(centroids[i][1])
        if not on_staff(cy):
            continue
        heads.append((cx, cy))
    heads.sort()
    return heads


def drop_preface(heads, left, space):
    """Drop the clef, which sits just left of the first barline."""
    return [h for h in heads if h[0] >= left - space * 0.3]


def _packed_prefix(xs, space, factor):
    i = 1
    while i < len(xs) and xs[i] - xs[i - 1] < factor * space:
        i += 1
    return i


def trim_opening(xs, left, right, space):
    """Remove clef fragments, the key signature, and the time signature.

    These sit in the first bar of every system. A signature is a short run of
    marks about one staff-space apart, then a gap before the notes. Sixteenth
    notes keep the same spacing across the bar, so only a short run that
    actually ends counts.
    """
    xs = list(xs)
    # A clef that the opening barline didn't clear: fragments start almost on
    # the barline and run into the signature. Notes never start that far left.
    if xs and xs[0] - left < 1.6 * space:
        while len(xs) >= 2 and xs[1] - xs[0] < 3.2 * space and xs[0] - left < 8.0 * space:
            xs = xs[1:]
    if len(xs) >= 2 and xs[0] - left < 2.8 * space and xs[1] - xs[0] > 2.0 * space:
        xs = xs[1:]
    # Clef fragments that survived as a tight pair just inside the barline.
    if len(xs) >= 2:
        i = _packed_prefix(xs, space, 1.5)
        if i >= 2 and xs[i - 1] - left < 3.6 * space:
            xs = xs[i:]
    if len(xs) < 2:
        return xs
    i = _packed_prefix(xs, space, 1.25)
    zone = left + 8.5 * space
    gap_after = xs[i] - xs[i - 1] if i < len(xs) else space * 99
    dropped_signature = 0
    if i >= 2 and xs[i - 1] <= zone and gap_after > 2.0 * space:
        dropped_signature = i
        xs = xs[i:]
        if i >= 3 and len(xs) >= 2 and xs[0] <= zone + 3.0 * space and xs[1] - xs[0] > 2.0 * space:
            xs = xs[1:]
    elif i == 1 and xs[0] <= left + 6.2 * space and gap_after > 2.2 * space:
        xs = xs[1:]
    # Four or more accidentals are spaced slightly wider than the 1.25 cut
    # above (Nuvole's four flats). A run this long is not a pair of sixteenths.
    if dropped_signature < 4 and len(xs) >= 4:
        j = _packed_prefix(xs, space, 1.45)
        if j >= 4 and xs[j - 1] <= left + 12.0 * space:
            follow = xs[j] - xs[j - 1] if j < len(xs) else space * 99
            if follow > 1.5 * space:
                xs = xs[j:]
                dropped_signature = j
    # The time signature printed after the key signature: a short packed
    # group of digits, then a real gap to the first note.
    if dropped_signature >= 3 and len(xs) >= 3:
        k = _packed_prefix(xs, space, 1.35)
        if 2 <= k <= 4 and xs[k - 1] <= left + 16.0 * space:
            follow = xs[k] - xs[k - 1] if k < len(xs) else space * 99
            if follow > 2.0 * space:
                xs = xs[k:]
    return xs


def trim_meter_change(xs, left, right, space):
    """Drop a 12/8-style pair printed at the end of a bar, clear of the notes."""
    if len(xs) >= 3 and xs[-1] - xs[-2] < 1.15 * space and xs[-2] - xs[-3] > 4.0 * space:
        if xs[-2] > left + (right - left) * 0.5:
            return xs[:-2]
    return xs


def cluster_onsets(xs, space):
    if not xs:
        return []
    groups = [[xs[0]]]
    for x in xs[1:]:
        if x - groups[-1][-1] <= space * 0.62:
            groups[-1].append(x)
        else:
            groups.append([x])
    return [round(float(np.median(g)), 2) for g in groups]


def frac(value, size):
    return round(float(value) / float(size), 4)


def analyze_line(gray, n_bars, piece_id, line_n):
    found = detect_staff(gray)
    if not found:
        return None
    treble, bass, space = found
    h, w = gray.shape
    xs = repair_barlines(gap_centers(gray, treble, bass, space), n_bars, w, gray, treble, bass)
    pickup = None
    if (piece_id, line_n) in PICKUP_LEAD and len(xs) == n_bars + 2:
        pickup = [xs[0], xs[1]]
        xs = xs[1:]
    heads = noteheads(gray, treble, bass, space)
    pickup_heads = []
    if pickup:
        pickup_heads = [h for h in heads if pickup[0] + space * 0.35 < h[0] < pickup[1] - space * 0.2]
    if len(xs) >= 2:
        heads = drop_preface(heads, xs[0], space)
        heads = [h for h in heads if xs[0] - space < h[0] < xs[-1] + space]
    return {
        "treble": treble,
        "bass": bass,
        "space": space,
        "barlines": xs,
        "heads": heads,
        "pickup": pickup,
        "pickupHeads": pickup_heads,
        "ok": len(xs) == n_bars + 1,
    }


def build(scores_dir, piano_path):
    piano = json.load(open(piano_path, encoding="utf-8"))
    pieces_out = {}
    report = []
    for pid, piece in piano["pieces"].items():
        lines_out = []
        for ln in piece.get("lines") or []:
            a, b = ln["bars"].split("-")
            n_bars = int(b) - int(a) + 1
            path = os.path.join(os.path.dirname(scores_dir.rstrip("/")), ln["image"])
            if not os.path.isfile(path):
                # scores dir may be the scores/ folder itself
                alt = os.path.join(scores_dir, os.path.relpath(ln["image"], "scores"))
                path = alt if os.path.isfile(alt) else path
            gray = np.array(Image.open(path).convert("L"))
            hit = analyze_line(gray, n_bars, pid, ln["n"])
            h, w = gray.shape
            if not hit:
                report.append((pid, ln["n"], "no-staff"))
                continue
            first = int(a)
            onsets = {}
            empty = []
            bars_x = hit["barlines"]
            for i in range(max(0, len(bars_x) - 1)):
                bar = first + i
                x0, x1 = bars_x[i], bars_x[i + 1]
                inside = [hd[0] for hd in hit["heads"] if x0 + hit["space"] * 0.35 < hd[0] < x1 - hit["space"] * 0.2]
                clustered = cluster_onsets(inside, hit["space"])
                if i == 0 and not hit["pickup"]:
                    clustered = trim_opening(clustered, x0, x1, hit["space"])
                clustered = trim_meter_change(clustered, x0, x1, hit["space"])
                onsets[str(bar)] = [frac(x, w) for x in clustered]
                if not clustered:
                    empty.append(bar)
            entry = {
                "n": ln["n"],
                "bars": ln["bars"],
                "image": ln["image"],
                "width": int(w),
                "height": int(h),
                "staffTop": frac(hit["treble"][0] - hit["space"] * 0.8, h),
                "staffBottom": frac(hit["bass"][-1] + hit["space"] * 0.9, h),
                "head": frac(hit["space"] * 1.35, w),
                "barlines": [frac(x, w) for x in bars_x],
                "onsets": onsets,
            }
            if hit["pickup"]:
                px0, px1 = hit["pickup"]
                pickup_heads = [hd[0] for hd in hit["pickupHeads"]]
                pickup_onsets = trim_opening(cluster_onsets(pickup_heads, hit["space"]), px0, px1, hit["space"])
                entry["pickup"] = {
                    "barlines": [frac(px0, w), frac(px1, w)],
                    "onsets": [frac(x, w) for x in pickup_onsets],
                }
            lines_out.append(entry)
            status = "ok" if hit["ok"] else "barlines %d/%d" % (len(bars_x), n_bars + 1)
            if empty:
                status += " empty " + ",".join(str(b) for b in empty)
            report.append((pid, ln["n"], status, len(hit["heads"])))
        beats = {"the-entertainer": 2}.get(pid, 4)
        pieces_out[pid] = {"beats": beats, "lines": lines_out}
    return {"version": 1, "pieces": pieces_out}, report


def draw_overlay(gray, entry):
    im = Image.fromarray(gray).convert("RGB")
    d = ImageDraw.Draw(im)
    w, h = im.size
    for x in entry["barlines"]:
        px = int(round(x * w))
        d.line([(px, 0), (px, h)], fill=(220, 30, 30), width=1)
    top = int(entry["staffTop"] * h)
    bot = int(entry["staffBottom"] * h)
    for _bar, xs in entry["onsets"].items():
        for x in xs:
            px = int(round(x * w))
            d.line([(px, top), (px, bot)], fill=(0, 90, 220), width=1)
            r = max(3, int(entry["head"] * w * 0.35))
            cy = (top + bot) // 2
            d.ellipse((px - r, cy - r, px + r, cy + r), outline=(0, 90, 220))
    return im


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scores", required=True, help="progress-sync scores/ directory")
    parser.add_argument("--piano", required=True, help="progress-sync piano.json")
    parser.add_argument("--out", required=True, help="layout JSON to write")
    parser.add_argument("--overlay", help="directory for barline/onset overlay PNGs")
    args = parser.parse_args()
    doc, report = build(args.scores, args.piano)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)) or ".", exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, indent=2)
        fh.write("\n")
    bad = [row for row in report if not str(row[2]).startswith("ok")]
    empty = [row for row in report if "empty" in str(row[2])]
    print("lines", len(report), "barline mismatches", len(bad), "lines with an empty bar", len(empty))
    for row in report:
        if row[2] != "ok":
            print(" ", row)
    if args.overlay:
        os.makedirs(args.overlay, exist_ok=True)
        for pid, piece in doc["pieces"].items():
            for entry in piece["lines"]:
                path = os.path.join(args.scores, os.path.relpath(entry["image"], "scores"))
                gray = np.array(Image.open(path).convert("L"))
                img = draw_overlay(gray, entry)
                name = "%s-%02d.png" % (pid, entry["n"])
                img.save(os.path.join(args.overlay, name))
        print("overlays", args.overlay)


if __name__ == "__main__":
    main()
