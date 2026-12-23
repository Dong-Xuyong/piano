(function (root, factory) {
  if (typeof module === "object" && module && module.exports) {
    module.exports = factory();
  } else {
    root.MidiFileParser = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var MIN_MIDI = 21; // A0
  var MAX_MIDI = 108; // C8
  var MIDDLE_C = 60; // C4
  var PERCUSSION_CHANNEL = 9; // 0-indexed channel 9 == GM Channel 10
  var DEFAULT_US_PER_QUARTER = 500000; // 120 BPM

  var MAJOR_KEYS_BY_SF = {
    "-7": { key: "B",  preferFlats: true },
    "-6": { key: "Gb", preferFlats: true },
    "-5": { key: "Db", preferFlats: true },
    "-4": { key: "Ab", preferFlats: true },
    "-3": { key: "Eb", preferFlats: true },
    "-2": { key: "Bb", preferFlats: true },
    "-1": { key: "F",  preferFlats: true },
    "0":  { key: "C",  preferFlats: false },
    "1":  { key: "G",  preferFlats: false },
    "2":  { key: "D",  preferFlats: false },
    "3":  { key: "A",  preferFlats: false },
    "4":  { key: "E",  preferFlats: false },
    "5":  { key: "B",  preferFlats: false },
    "6":  { key: "F#", preferFlats: false },
    "7":  { key: "Db", preferFlats: false }
  };

  var MINOR_KEYS_BY_SF = {
    "-7": { key: "Ab", preferFlats: true },
    "-6": { key: "Eb", preferFlats: true },
    "-5": { key: "Bb", preferFlats: true },
    "-4": { key: "F",  preferFlats: true },
    "-3": { key: "C",  preferFlats: true },
    "-2": { key: "G",  preferFlats: true },
    "-1": { key: "D",  preferFlats: true },
    "0":  { key: "A",  preferFlats: false },
    "1":  { key: "E",  preferFlats: false },
    "2":  { key: "B",  preferFlats: false },
    "3":  { key: "F#", preferFlats: false },
    "4":  { key: "C#", preferFlats: false },
    "5":  { key: "G#", preferFlats: false },
    "6":  { key: "Eb", preferFlats: false },
    "7":  { key: "Bb", preferFlats: false }
  };

  function toUint8Array(input) {
    if (!input) throw new Error("Empty MIDI input");
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    if (Array.isArray(input)) return new Uint8Array(input);
    throw new Error("Unsupported MIDI input type (expected ArrayBuffer or Uint8Array)");
  }

  function readAscii(bytes, offset, length) {
    var s = "";
    var i;
    for (i = 0; i < length; i++) {
      s += String.fromCharCode(bytes[offset + i]);
    }
    return s;
  }

  function decodeText(bytes, offset, length) {
    var slice = bytes.subarray(offset, offset + length);
    if (typeof TextDecoder === "function") {
      try {
        return new TextDecoder("utf-8", { fatal: false }).decode(slice).replace(/\0+$/g, "").trim();
      } catch (err) {}
    }
    var out = "";
    var i;
    for (i = 0; i < slice.length; i++) {
      if (slice[i] !== 0) out += String.fromCharCode(slice[i]);
    }
    return out.trim();
  }

  function readUint16(bytes, offset) {
    return ((bytes[offset] << 8) | bytes[offset + 1]) >>> 0;
  }

  function readUint32(bytes, offset) {
    return (
      ((bytes[offset] << 24) |
        (bytes[offset + 1] << 16) |
        (bytes[offset + 2] << 8) |
        bytes[offset + 3]) >>> 0
    );
  }

  function readVLQ(bytes, pos, limit) {
    var value = 0;
    var count = 0;
    while (pos < limit) {
      var b = bytes[pos++];
      value = (value << 7) | (b & 0x7f);
      count += 1;
      if ((b & 0x80) === 0) {
        return { value: value >>> 0, pos: pos };
      }
      if (count >= 4) {
        throw new Error("Invalid MIDI variable-length quantity (exceeds 4 bytes)");
      }
    }
    throw new Error("Unexpected end of MIDI track while reading variable-length quantity");
  }

  function round4(n) {
    return Math.round(n * 10000) / 10000;
  }

  function roundBpm(bpm) {
    var nearest = Math.round(bpm);
    if (Math.abs(bpm - nearest) < 0.05) return nearest;
    return Math.round(bpm * 10) / 10;
  }

  function buildTempoMap(rawTempos, ticksPerQuarter) {
    var sorted = rawTempos.slice().sort(function (a, b) {
      if (a.tick !== b.tick) return a.tick - b.tick;
      return a.order - b.order;
    });

    // Deduplicate events at the exact same tick (last event wins)
    var dedup = [];
    var i;
    for (i = 0; i < sorted.length; i++) {
      var item = sorted[i];
      if (!item || !(item.usPerQuarter > 0)) continue;
      if (dedup.length && dedup[dedup.length - 1].tick === item.tick) {
        dedup[dedup.length - 1] = item;
      } else {
        dedup.push(item);
      }
    }

    if (!dedup.length || dedup[0].tick > 0) {
      dedup.unshift({ tick: 0, usPerQuarter: DEFAULT_US_PER_QUARTER, order: -1 });
    }

    var map = [];
    var cumSec = 0;
    for (i = 0; i < dedup.length; i++) {
      var cur = dedup[i];
      if (i > 0) {
        var prev = dedup[i - 1];
        cumSec += ((cur.tick - prev.tick) / ticksPerQuarter) * (prev.usPerQuarter / 1e6);
      }
      var bpm = 60000000 / cur.usPerQuarter;
      map.push({
        tick: cur.tick,
        beat: round4(cur.tick / ticksPerQuarter),
        timeSec: round4(cumSec),
        usPerQuarter: cur.usPerQuarter,
        bpm: roundBpm(bpm)
      });
    }
    return map;
  }

  function tickToSeconds(tick, tempoMap, ticksPerQuarter) {
    if (!tempoMap || !tempoMap.length) {
      return (tick / ticksPerQuarter) * (DEFAULT_US_PER_QUARTER / 1e6);
    }
    var seg = tempoMap[0];
    var i;
    for (i = 1; i < tempoMap.length; i++) {
      if (tempoMap[i].tick <= tick) seg = tempoMap[i];
      else break;
    }
    return seg.timeSec + ((tick - seg.tick) / ticksPerQuarter) * (seg.usPerQuarter / 1e6);
  }

  function beatToSeconds(beat, tempoMap) {
    if (!tempoMap || !tempoMap.length) return (beat / 120) * 60;
    var seg = tempoMap[0];
    var i;
    for (i = 1; i < tempoMap.length; i++) {
      if (tempoMap[i].beat <= beat) seg = tempoMap[i];
      else break;
    }
    return seg.timeSec + ((beat - seg.beat) * (seg.usPerQuarter / 1e6));
  }

  function buildTimeSigMap(rawSigs, ticksPerQuarter) {
    var sorted = rawSigs.slice().sort(function (a, b) {
      if (a.tick !== b.tick) return a.tick - b.tick;
      return a.order - b.order;
    });

    var dedup = [];
    var i;
    for (i = 0; i < sorted.length; i++) {
      var item = sorted[i];
      if (!item || !(item.numerator > 0) || !(item.denominator > 0)) continue;
      if (dedup.length && dedup[dedup.length - 1].tick === item.tick) {
        dedup[dedup.length - 1] = item;
      } else {
        dedup.push(item);
      }
    }

    if (!dedup.length || dedup[0].tick > 0) {
      dedup.unshift({ tick: 0, numerator: 4, denominator: 4, order: -1 });
    }

    var map = [];
    var barNum = 1;
    for (i = 0; i < dedup.length; i++) {
      var cur = dedup[i];
      var beat = cur.tick / ticksPerQuarter;
      if (i > 0) {
        var prev = map[i - 1];
        var deltaBeats = beat - prev.beat;
        barNum = prev.barStart + Math.ceil((deltaBeats - 1e-6) / prev.beatsPerBar);
      }
      var beatsPerBar = cur.numerator * (4 / cur.denominator);
      map.push({
        tick: cur.tick,
        beat: round4(beat),
        barStart: barNum,
        numerator: cur.numerator,
        denominator: cur.denominator,
        beatsPerBar: beatsPerBar,
        label: cur.numerator + "/" + cur.denominator
      });
    }
    return map;
  }

  function barAtBeat(beat, timeSigMap) {
    var safe = beat < 0 ? 0 : beat;
    if (!timeSigMap || !timeSigMap.length) {
      return Math.floor(safe / 4 + 1e-6) + 1;
    }
    var seg = timeSigMap[0];
    var i;
    for (i = 1; i < timeSigMap.length; i++) {
      if (timeSigMap[i].beat <= safe + 1e-6) seg = timeSigMap[i];
      else break;
    }
    var rel = Math.max(0, safe - seg.beat);
    return seg.barStart + Math.floor(rel / seg.beatsPerBar + 1e-6);
  }

  function parseMidi(input) {
    var bytes = toUint8Array(input);
    if (bytes.length < 14) {
      throw new Error("Invalid MIDI file: file is too short (" + bytes.length + " bytes)");
    }

    var headerMagic = readAscii(bytes, 0, 4);
    if (headerMagic !== "MThd") {
      throw new Error("Invalid MIDI file: missing MThd header");
    }

    var headerLen = readUint32(bytes, 4);
    if (headerLen < 6 || 8 + headerLen > bytes.length) {
      throw new Error("Invalid MIDI header length: " + headerLen);
    }

    var format = readUint16(bytes, 8);
    if (format !== 0 && format !== 1) {
      throw new Error("Unsupported MIDI format " + format + " (only SMF Format 0 and Format 1 are supported)");
    }

    var declaredTracks = readUint16(bytes, 10);
    var division = readUint16(bytes, 12);
    var smpte = null;
    var ticksPerQuarter = division;

    if (division & 0x8000) {
      var rawFps = (division >> 8) & 0xff;
      var signedFps = rawFps >= 128 ? rawFps - 256 : rawFps;
      var fps = signedFps === -29 ? 29.97 : Math.abs(signedFps);
      var ticksPerFrame = division & 0xff;
      if (!(fps > 0) || !(ticksPerFrame > 0)) {
        throw new Error("Invalid MIDI SMPTE time division");
      }
      smpte = { fps: fps, ticksPerFrame: ticksPerFrame };
      // Express SMPTE ticks at nominal 120 BPM (2 beats/sec) so beat timeline stays exact
      ticksPerQuarter = Math.round((fps * ticksPerFrame) / 2) || 480;
    } else if (ticksPerQuarter <= 0) {
      throw new Error("Invalid MIDI ticks-per-quarter-note division: " + ticksPerQuarter);
    }

    var pos = 8 + headerLen;
    var tracks = [];
    var rawTempos = [];
    var rawTimeSigs = [];
    var keySignatures = [];
    var allSustain = [];
    var globalOrder = 0;

    while (pos + 8 <= bytes.length) {
      var chunkType = readAscii(bytes, pos, 4);
      var chunkLen = readUint32(bytes, pos + 4);
      var chunkStart = pos + 8;
      var chunkEnd = Math.min(bytes.length, chunkStart + chunkLen);
      pos = chunkEnd;

      if (chunkType !== "MTrk") {
        continue;
      }

      var trackIndex = tracks.length;
      var tPos = chunkStart;
      var absTick = 0;
      var runningStatus = 0;
      var trackName = "";
      var openNotes = {}; // key: channel + ":" + midi -> array of open note objects
      var trackNotes = [];
      var trackSustain = [];
      var skippedPercussion = 0;

      function closeOpenNote(ch, midi, endTick) {
        var key = ch + ":" + midi;
        var queue = openNotes[key];
        if (!queue || !queue.length) return;
        var started = queue.shift();
        var endT = endTick > started.startTick ? endTick : started.startTick + Math.max(1, Math.round(ticksPerQuarter / 16));
        trackNotes.push({
          trackIndex: trackIndex,
          channel: ch,
          midi: midi,
          startTick: started.startTick,
          endTick: endT,
          velocity: started.velocity
        });
      }

      function closeAllChannelNotes(ch, endTick) {
        var k;
        for (k in openNotes) {
          if (!Object.prototype.hasOwnProperty.call(openNotes, k)) continue;
          if (k.indexOf(ch + ":") !== 0) continue;
          var q = openNotes[k];
          while (q && q.length) {
            var midiNum = Number(k.split(":")[1]);
            closeOpenNote(ch, midiNum, endTick);
          }
        }
      }

      while (tPos < chunkEnd) {
        var vlq = readVLQ(bytes, tPos, chunkEnd);
        absTick += vlq.value;
        tPos = vlq.pos;
        if (tPos >= chunkEnd) break;

        var statusByte = bytes[tPos];
        if (statusByte >= 0x80) {
          tPos += 1;
          if (statusByte < 0xf0) {
            runningStatus = statusByte;
          } else if (statusByte === 0xff) {
            runningStatus = 0;
            if (tPos >= chunkEnd) break;
            var metaType = bytes[tPos++];
            var metaLenInfo = readVLQ(bytes, tPos, chunkEnd);
            var metaLen = metaLenInfo.value;
            tPos = metaLenInfo.pos;
            var metaEnd = Math.min(chunkEnd, tPos + metaLen);

            if (metaType === 0x03 && !trackName) {
              trackName = decodeText(bytes, tPos, metaEnd - tPos);
            } else if (metaType === 0x51 && metaEnd - tPos >= 3) {
              var us = ((bytes[tPos] << 16) | (bytes[tPos + 1] << 8) | bytes[tPos + 2]) >>> 0;
              if (us > 0) {
                rawTempos.push({ tick: absTick, usPerQuarter: us, order: globalOrder++ });
              }
            } else if (metaType === 0x58 && metaEnd - tPos >= 2) {
              var nn = bytes[tPos];
              var dd = 1 << bytes[tPos + 1];
              if (nn > 0 && dd > 0) {
                rawTimeSigs.push({ tick: absTick, numerator: nn, denominator: dd, order: globalOrder++ });
              }
            } else if (metaType === 0x59 && metaEnd - tPos >= 2) {
              var rawSf = bytes[tPos];
              var sf = rawSf >= 128 ? rawSf - 256 : rawSf;
              var mi = bytes[tPos + 1];
              keySignatures.push({ tick: absTick, sf: sf, minor: mi === 1 });
            } else if (metaType === 0x2f) {
              tPos = metaEnd;
              break;
            }
            tPos = metaEnd;
            continue;
          } else if (statusByte === 0xf0 || statusByte === 0xf7) {
            runningStatus = 0;
            var sxInfo = readVLQ(bytes, tPos, chunkEnd);
            tPos = Math.min(chunkEnd, sxInfo.pos + sxInfo.value);
            continue;
          } else {
            runningStatus = 0;
            if (statusByte === 0xf1 || statusByte === 0xf3) tPos = Math.min(chunkEnd, tPos + 1);
            else if (statusByte === 0xf2) tPos = Math.min(chunkEnd, tPos + 2);
            continue;
          }
        } else {
          if (!runningStatus) {
            throw new Error("Invalid MIDI stream: data byte encountered before status byte");
          }
          statusByte = runningStatus;
        }

        var msgType = statusByte & 0xf0;
        var channel = statusByte & 0x0f;

        if (msgType === 0xc0 || msgType === 0xd0) {
          tPos = Math.min(chunkEnd, tPos + 1);
          continue;
        }

        if (tPos + 2 > chunkEnd) break;
        var d1 = bytes[tPos++] & 0x7f;
        var d2 = bytes[tPos++] & 0x7f;

        if (msgType === 0x90) {
          if (channel === PERCUSSION_CHANNEL) {
            if (d2 > 0) skippedPercussion += 1;
            continue;
          }
          if (d2 > 0) {
            var nKey = channel + ":" + d1;
            if (!openNotes[nKey]) openNotes[nKey] = [];
            // If same pitch is already active on same channel, close previous note cleanly to avoid collision
            if (openNotes[nKey].length) {
              closeOpenNote(channel, d1, absTick);
            }
            openNotes[nKey].push({
              startTick: absTick,
              velocity: Math.max(0.15, Math.min(1, d2 / 127))
            });
          } else {
            closeOpenNote(channel, d1, absTick);
          }
        } else if (msgType === 0x80) {
          if (channel === PERCUSSION_CHANNEL) continue;
          closeOpenNote(channel, d1, absTick);
        } else if (msgType === 0xb0) {
          if (d1 === 64 && channel !== PERCUSSION_CHANNEL) {
            var susEvt = {
              trackIndex: trackIndex,
              channel: channel,
              tick: absTick,
              value: d2,
              active: d2 >= 64
            };
            trackSustain.push(susEvt);
            allSustain.push(susEvt);
          } else if (d1 === 120 || d1 === 123) {
            closeAllChannelNotes(channel, absTick);
          }
        }
      }

      // Close any dangling notes left open at end of track
      var remKey;
      for (remKey in openNotes) {
        if (!Object.prototype.hasOwnProperty.call(openNotes, remKey)) continue;
        var remQ = openNotes[remKey];
        var parts = remKey.split(":");
        var remCh = Number(parts[0]);
        var remMidi = Number(parts[1]);
        while (remQ.length) {
          var endAt = Math.max(absTick, remQ[0].startTick + Math.round(ticksPerQuarter / 2));
          closeOpenNote(remCh, remMidi, endAt);
        }
      }

      trackNotes.sort(function (a, b) {
        if (a.startTick !== b.startTick) return a.startTick - b.startTick;
        return a.midi - b.midi;
      });

      tracks.push({
        index: trackIndex,
        name: trackName,
        notes: trackNotes,
        sustainEvents: trackSustain,
        skippedPercussion: skippedPercussion,
        endTick: absTick
      });
    }

    if (!tracks.length) {
      throw new Error("Invalid MIDI file: no MTrk track chunks found");
    }

    var tempoMap = buildTempoMap(rawTempos, ticksPerQuarter);
    var timeSignatures = buildTimeSigMap(rawTimeSigs, ticksPerQuarter);

    allSustain.sort(function (a, b) { return a.tick - b.tick; });
    var sustainEvents = allSustain.map(function (ev) {
      return {
        trackIndex: ev.trackIndex,
        channel: ev.channel,
        tick: ev.tick,
        beat: round4(ev.tick / ticksPerQuarter),
        timeSec: round4(tickToSeconds(ev.tick, tempoMap, ticksPerQuarter)),
        value: ev.value,
        active: ev.active
      };
    });

    return {
      format: format,
      declaredTracks: declaredTracks,
      trackCount: tracks.length,
      ticksPerQuarter: ticksPerQuarter,
      smpte: smpte,
      tracks: tracks,
      trackNames: tracks.map(function (t) { return t.name; }).filter(Boolean),
      tempoMap: tempoMap,
      timeSignatures: timeSignatures,
      keySignatures: keySignatures,
      sustainEvents: sustainEvents
    };
  }

  function applySustainToTrackNotes(notes, sustainEvents, ticksPerQuarter) {
    if (!notes.length || !sustainEvents || !sustainEvents.length) return notes;

    // Group sustain events by channel (and also allow channel-less track-wide sustain if only 1 channel)
    var byChannel = {};
    var i;
    for (i = 0; i < sustainEvents.length; i++) {
      var ev = sustainEvents[i];
      if (!byChannel[ev.channel]) byChannel[ev.channel] = [];
      byChannel[ev.channel].push(ev);
    }

    // Index next attack tick per (channel, midi) so sustained notes never overlap a re-strike of the same key
    var sorted = notes.slice().sort(function (a, b) {
      if (a.startTick !== b.startTick) return a.startTick - b.startTick;
      return a.midi - b.midi;
    });
    var nextAttackByIdx = new Array(sorted.length);
    var lastIndexForPitch = {};
    for (i = sorted.length - 1; i >= 0; i--) {
      var n = sorted[i];
      var pk = n.channel + ":" + n.midi;
      if (Object.prototype.hasOwnProperty.call(lastIndexForPitch, pk)) {
        nextAttackByIdx[i] = sorted[lastIndexForPitch[pk]].startTick;
      } else {
        nextAttackByIdx[i] = Infinity;
      }
      lastIndexForPitch[pk] = i;
    }

    var maxExtendTicks = ticksPerQuarter * 8;
    var out = [];
    for (i = 0; i < sorted.length; i++) {
      var note = sorted[i];
      var susList = byChannel[note.channel];
      var effectiveEnd = note.endTick;

      if (susList && susList.length) {
        var pedalDown = false;
        var pedalUpTick = null;
        var s;
        for (s = 0; s < susList.length; s++) {
          var sev = susList[s];
          if (sev.tick <= note.endTick) {
            pedalDown = sev.active;
          } else {
            if (pedalDown && !sev.active) {
              pedalUpTick = sev.tick;
              break;
            }
          }
        }
        if (pedalDown && pedalUpTick !== null) {
          var targetEnd = pedalUpTick;
          if (targetEnd > note.startTick + maxExtendTicks) {
            targetEnd = note.startTick + maxExtendTicks;
          }
          var nextStart = nextAttackByIdx[i];
          if (nextStart < Infinity) {
            var guardGap = Math.max(1, Math.round(ticksPerQuarter * 0.02));
            targetEnd = Math.min(targetEnd, Math.max(note.endTick, nextStart - guardGap));
          }
          if (targetEnd > effectiveEnd) effectiveEnd = targetEnd;
        }
      }

      out.push({
        trackIndex: note.trackIndex,
        channel: note.channel,
        midi: note.midi,
        startTick: note.startTick,
        endTick: effectiveEnd,
        keyEndTick: note.endTick,
        velocity: note.velocity
      });
    }
    return out;
  }

  function assignHands(parsedTracks) {
    // Filter playable 88-key notes per track
    var activeTracks = [];
    var i;
    for (i = 0; i < parsedTracks.length; i++) {
      var t = parsedTracks[i];
      var valid = t.notes.filter(function (n) {
        return n.midi >= MIN_MIDI && n.midi <= MAX_MIDI;
      });
      if (!valid.length) continue;
      var sum = 0;
      var j;
      for (j = 0; j < valid.length; j++) sum += valid[j].midi;
      activeTracks.push({
        trackIndex: t.index,
        name: t.name,
        notes: valid,
        avgMidi: sum / valid.length
      });
    }

    if (!activeTracks.length) {
      return { notes: [], splitMode: "none", rhCount: 0, lhCount: 0 };
    }

    var combined = [];
    var rhCount = 0;
    var lhCount = 0;
    var splitMode;

    if (activeTracks.length >= 2) {
      splitMode = "multi-track";
      var ordered = activeTracks.slice().sort(function (a, b) {
        if (b.avgMidi !== a.avgMidi) return b.avgMidi - a.avgMidi;
        return a.trackIndex - b.trackIndex;
      });
      var maxAvg = ordered[0].avgMidi;
      var minAvg = ordered[ordered.length - 1].avgMidi;
      var midpoint = (maxAvg + minAvg) / 2;

      for (i = 0; i < ordered.length; i++) {
        var tr = ordered[i];
        var hand;
        if (ordered.length === 2) {
          hand = i === 0 ? "R" : "L";
        } else if (i === 0) {
          hand = "R";
        } else if (i === ordered.length - 1) {
          hand = "L";
        } else {
          hand = tr.avgMidi >= midpoint ? "R" : "L";
        }

        for (var k = 0; k < tr.notes.length; k++) {
          var item = tr.notes[k];
          if (hand === "R") rhCount += 1;
          else lhCount += 1;
          combined.push({
            midi: item.midi,
            startTick: item.startTick,
            endTick: item.endTick,
            keyEndTick: item.keyEndTick || item.endTick,
            velocity: item.velocity,
            hand: hand,
            channel: item.channel,
            trackIndex: item.trackIndex
          });
        }
      }
    } else {
      splitMode = "middle-c";
      var single = activeTracks[0].notes;
      for (i = 0; i < single.length; i++) {
        var sn = single[i];
        var sh = sn.midi >= MIDDLE_C ? "R" : "L";
        if (sh === "R") rhCount += 1;
        else lhCount += 1;
        combined.push({
          midi: sn.midi,
          startTick: sn.startTick,
          endTick: sn.endTick,
          keyEndTick: sn.keyEndTick || sn.endTick,
          velocity: sn.velocity,
          hand: sh,
          channel: sn.channel,
          trackIndex: sn.trackIndex
        });
      }
    }

    combined.sort(function (a, b) {
      if (a.startTick !== b.startTick) return a.startTick - b.startTick;
      return a.midi - b.midi;
    });

    return {
      notes: combined,
      splitMode: splitMode,
      rhCount: rhCount,
      lhCount: lhCount
    };
  }

  function sanitizeTitle(fileName, trackNames) {
    if (typeof fileName === "string" && fileName.trim()) {
      return fileName
        .replace(/^.*[/\\]/, "")
        .replace(/\.(mid|midi)$/i, "")
        .replace(/[_-]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    }
    if (trackNames && trackNames.length && trackNames[0]) {
      return trackNames[0];
    }
    return "Custom MIDI";
  }

  function makeSlug(name) {
    var base = String(name || "custom")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    return "midi-" + (base || "track");
  }

  function inferKeyFromMeta(keySignatures) {
    if (keySignatures && keySignatures.length) {
      var ks = keySignatures[0];
      var table = ks.minor ? MINOR_KEYS_BY_SF : MAJOR_KEYS_BY_SF;
      var entry = table[String(ks.sf)];
      if (entry) {
        return {
          key: entry.key,
          mode: ks.minor ? "minor" : "major",
          preferFlats: entry.preferFlats
        };
      }
    }
    return { key: "C", mode: "major", preferFlats: false };
  }

  function buildSections(totalBars) {
    if (!(totalBars > 0)) return [];
    var step = totalBars <= 16 ? 4 : (totalBars <= 64 ? 8 : (totalBars <= 128 ? 16 : 32));
    var sections = [];
    var start = 1;
    while (start <= totalBars && sections.length < 10) {
      var end = Math.min(totalBars, start + step - 1);
      sections.push({
        label: "Bars " + start + "\u2013" + end,
        startBar: start,
        endBar: end
      });
      start = end + 1;
    }
    return sections;
  }

  function midiToTrack(input, opts) {
    var o = opts && typeof opts === "object" ? opts : {};
    var parsed = parseMidi(input);
    var tpq = parsed.ticksPerQuarter;
    var applySustain = o.applySustain !== false;

    // Optionally apply channel-scoped CC64 sustain extension before hand assignment
    var preparedTracks = parsed.tracks.map(function (t) {
      var notes = applySustain ? applySustainToTrackNotes(t.notes, parsed.sustainEvents, tpq) : t.notes;
      return {
        index: t.index,
        name: t.name,
        notes: notes,
        skippedPercussion: t.skippedPercussion
      };
    });

    var skippedPercussion = 0;
    var i;
    for (i = 0; i < preparedTracks.length; i++) {
      skippedPercussion += preparedTracks[i].skippedPercussion || 0;
    }

    var assigned = assignHands(preparedTracks);
    if (!assigned.notes.length) {
      throw new Error("No playable piano notes found in this MIDI file");
    }

    // Prevent same-pitch overlapping notes in the final timeline (e.g. if two tracks hit same pitch simultaneously)
    var notes = [];
    var maxBeat = 0;
    var maxSec = 0;
    var minMidi = MAX_MIDI;
    var maxMidi = MIN_MIDI;

    for (i = 0; i < assigned.notes.length; i++) {
      var n = assigned.notes[i];
      var beat = n.startTick / tpq;
      var endBeat = n.endTick / tpq;
      var dur = Math.max(0.0625, endBeat - beat);
      var timeSec = tickToSeconds(n.startTick, parsed.tempoMap, tpq);
      var endSec = tickToSeconds(n.endTick, parsed.tempoMap, tpq);
      var durSec = Math.max(0.03, endSec - timeSec);
      var bar = barAtBeat(beat, parsed.timeSignatures);

      if (beat + dur > maxBeat) maxBeat = beat + dur;
      if (timeSec + durSec > maxSec) maxSec = timeSec + durSec;
      if (n.midi < minMidi) minMidi = n.midi;
      if (n.midi > maxMidi) maxMidi = n.midi;

      notes.push({
        midi: n.midi,
        beat: round4(beat),
        dur: round4(dur),
        hand: n.hand,
        vel: Math.round(n.velocity * 100) / 100,
        timeSec: round4(timeSec),
        durSec: round4(durSec),
        bar: bar
      });
    }

    // Trim any accidental same-pitch overlap across tracks so PianoStudioEngine stays collision-free
    var lastByPitch = {};
    for (i = 0; i < notes.length; i++) {
      var cur = notes[i];
      var prev = lastByPitch[cur.midi];
      if (prev && prev.beat + prev.dur > cur.beat) {
        if (Math.abs(cur.beat - prev.beat) < 0.005) {
          // Exact duplicate attack at same beat & pitch across tracks: keep higher velocity
          if (cur.vel > prev.vel) {
            prev.vel = cur.vel;
            prev.dur = Math.max(prev.dur, cur.dur);
          }
          notes.splice(i, 1);
          i -= 1;
          continue;
        }
        prev.dur = round4(Math.max(0.03, cur.beat - prev.beat - 0.005));
      }
      lastByPitch[cur.midi] = cur;
    }

    var primarySig = parsed.timeSignatures[0] || { numerator: 4, denominator: 4, beatsPerBar: 4, label: "4/4" };
    var beatsPerBar = primarySig.beatsPerBar >= 1 ? primarySig.beatsPerBar : 4;
    var barBySig = barAtBeat(Math.max(0, maxBeat - 1e-4), parsed.timeSignatures);
    var totalBars = Math.max(1, barBySig);
    var totalBeats = round4(parsed.timeSignatures.length > 1 ? maxBeat : Math.max(maxBeat, totalBars * beatsPerBar));

    var finalRh = 0;
    var finalLh = 0;
    for (i = 0; i < notes.length; i++) {
      if (notes[i].hand === "R") finalRh += 1;
      else finalLh += 1;
    }

    var firstTempo = parsed.tempoMap[0] || { bpm: 120 };
    var keyInfo = inferKeyFromMeta(parsed.keySignatures);
    var cleanName = sanitizeTitle(o.fileName, parsed.trackNames);
    var title = o.title || ("MIDI: " + cleanName);
    var id = o.id || makeSlug(cleanName);

    return {
      id: id,
      title: title,
      composer: o.composer || "Custom MIDI",
      category: "custom",
      source: "midi",
      fileName: o.fileName || "",
      key: keyInfo.key,
      mode: keyInfo.mode,
      preferFlats: keyInfo.preferFlats,
      bpm: firstTempo.bpm,
      timeSignature: primarySig.label,
      beatsPerBar: beatsPerBar,
      totalBars: totalBars,
      totalBeats: totalBeats,
      durationSec: round4(maxSec),
      coverage: "Custom MIDI \u00b7 " + totalBars + (totalBars === 1 ? " bar" : " bars"),
      tempoMap: parsed.tempoMap,
      timeSignatures: parsed.timeSignatures,
      sustainEvents: parsed.sustainEvents,
      sections: buildSections(totalBars),
      notes: notes,
      stats: {
        format: parsed.format,
        ticksPerQuarter: tpq,
        trackCount: parsed.trackCount,
        totalNotes: notes.length,
        rhCount: finalRh,
        lhCount: finalLh,
        skippedPercussion: skippedPercussion,
        trackSplitMode: assigned.splitMode,
        minMidi: minMidi,
        maxMidi: maxMidi
      }
    };
  }

  return {
    parseMidi: parseMidi,
    midiToTrack: midiToTrack,
    tickToSeconds: tickToSeconds,
    beatToSeconds: beatToSeconds,
    barAtBeat: barAtBeat
  };
});
