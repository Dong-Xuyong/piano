/**
 * Record or upload a take, analyse it in a worker, and log the tempo.
 * Audio stays in IndexedDB. piano.json gets the summary only.
 */
(function () {
  var DEVICE_KEY = "piano-audio-input";
  var DB_NAME = "piano-audio";
  var DB_STORE = "takes";
  var MAX_TAKES = 5;
  var bridge = null;
  var selectedKey = "";
  var openPieceId = "";
  var live = null;
  var held = null;
  var memory = {};

  function install(next) {
    bridge = next || null;
    layerNode();
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") closeSheet(true);
    });
  }

  function layerNode() {
    var host = document.getElementById("piece");
    if (!host) return null;
    var layer = document.getElementById("audio-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "audio-layer";
      host.appendChild(layer);
    }
    var file = document.getElementById("audio-file");
    if (!file) {
      file = document.createElement("input");
      file.id = "audio-file";
      file.type = "file";
      file.accept = "audio/wav,audio/wave,audio/mpeg,audio/mp3,.wav,.mp3,audio/*";
      file.hidden = true;
      file.addEventListener("change", onFile);
      layer.appendChild(file);
    }
    return layer;
  }

  function sheetNode() {
    var layer = layerNode();
    if (!layer) return null;
    var sheet = document.getElementById("audio-sheet");
    if (!sheet) {
      sheet = document.createElement("div");
      sheet.id = "audio-sheet";
      sheet.className = "audio-sheet";
      sheet.hidden = true;
      layer.appendChild(sheet);
    }
    return sheet;
  }

  function el(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function isNum(n) {
    return typeof n === "number" && isFinite(n);
  }

  function formatBpm(n) {
    if (!isNum(n)) return "—";
    var rounded = Math.round(n * 10) / 10;
    if (Math.abs(rounded - Math.round(rounded)) < 0.05) return String(Math.round(rounded));
    return rounded.toFixed(1);
  }

  function beatName(unit) {
    if (unit === "dotted-quarter") return "dotted quarter";
    if (unit === "dotted-eighth") return "dotted eighth";
    if (unit === "dotted-half") return "dotted half";
    if (!unit) return "beat";
    return String(unit).replace(/-/g, " ");
  }

  function spansOf(piece) {
    if (!window.AudioRules || typeof AudioRules.spans !== "function") return [];
    return AudioRules.spans(piece);
  }

  function findSpan(piece, key) {
    var spans = spansOf(piece);
    var i;
    for (i = 0; i < spans.length; i++) if (spans[i].key === key) return spans[i];
    return spans.length ? spans[0] : null;
  }

  function sync(piece) {
    if (!piece) {
      openPieceId = "";
      selectedKey = "";
      closeSheet(true);
      return;
    }
    if (openPieceId && openPieceId !== piece.id) {
      selectedKey = "";
      closeSheet(true);
    }
    openPieceId = piece.id;
  }

  function launchCard(piece) {
    var card = el("div", "ui-card audio-launch");
    if (!window.AudioRules || !window.AudioAnalyze) {
      card.appendChild(text("Audio analysis did not load."));
      return card;
    }
    var head = el("div", "audio-launch-head");
    var title = el("p", "audio-launch-title");
    title.textContent = "Tempo check";
    head.appendChild(title);
    var spans = spansOf(piece);
    var select = document.createElement("select");
    select.id = "audio-span";
    select.setAttribute("aria-label", "Section or line for tempo check");
    var i;
    for (i = 0; i < spans.length; i++) {
      var option = document.createElement("option");
      option.value = spans[i].key;
      var bpm = isNum(spans[i].targetBpm) ? " \u00b7 " + formatBpm(spans[i].targetBpm) + " BPM" : "";
      option.textContent = spans[i].label + " \u00b7 bars " + spans[i].bars + bpm;
      select.appendChild(option);
    }
    if (selectedKey) select.value = selectedKey;
    if (select.value) selectedKey = select.value;
    select.addEventListener("change", function () { selectedKey = select.value; });
    var current = findSpan(piece, select.value);
    if (current) {
      var meta = el("p", "muted audio-meta");
      meta.textContent = beatName(current.beatUnit) + " \u00b7 " + (current.timeSignature || "") + " \u00b7 " + current.beatsPerBar + "/bar";
      head.appendChild(meta);
    }
    card.appendChild(head);
    var label = document.createElement("label");
    label.className = "audio-span-label";
    label.appendChild(select);
    card.appendChild(label);
    var row = el("div", "audio-actions");
    var record = document.createElement("button");
    record.type = "button";
    record.className = "ui-btn audio-record";
    record.textContent = "Record";
    record.addEventListener("click", function () {
      selectedKey = select.value;
      openRecorder(piece, findSpan(piece, select.value));
    });
    var upload = document.createElement("button");
    upload.type = "button";
    upload.className = "ui-btn ui-btn-ghost audio-upload";
    upload.textContent = "Upload";
    upload.addEventListener("click", function () {
      selectedKey = select.value;
      layerNode();
      var input = document.getElementById("audio-file");
      if (!input) return;
      input.value = "";
      input.click();
    });
    row.appendChild(record);
    row.appendChild(upload);
    card.appendChild(row);
    return card;
  }

  function markForLine(piece, line) {
    var take = latestTake(piece && piece.id);
    if (!take || !window.AudioRules) return null;
    var marks = AudioRules.lineMarks(take.bars, [line]);
    if (!marks.length) return null;
    var node = el("p", "line-audio");
    var bpm = isNum(marks[0].bpm) ? " " + formatBpm(marks[0].bpm) + " BPM" : "";
    node.textContent = marks[0].emoji + bpm;
    return node;
  }

  function latestTake(pieceId) {
    var doc = bridge && bridge.getDoc ? bridge.getDoc() : null;
    var rows = doc && Array.isArray(doc.recordings) ? doc.recordings : [];
    var found = null;
    var i;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || row.pieceId !== pieceId || !Array.isArray(row.bars)) continue;
      found = row;
    }
    if (found) return found;
    return memory[pieceId] || null;
  }

  function text(value) {
    var node = el("p", "muted");
    node.textContent = value;
    return node;
  }

  function closeSheet(stop) {
    if (stop) teardown();
    var sheet = document.getElementById("audio-sheet");
    if (sheet) {
      sheet.hidden = true;
      clear(sheet);
    }
  }

  function teardown() {
    var current = live;
    live = null;
    if (!current) return;
    current.closed = true;
    if (current.raf) cancelAnimationFrame(current.raf);
    if (current.timers) {
      var i;
      for (i = 0; i < current.timers.length; i++) clearTimeout(current.timers[i]);
    }
    if (current.clickTimer) clearInterval(current.clickTimer);
    if (current.recorder && current.recorder.state === "recording") {
      try { current.recorder.stop(); } catch (err) {}
    }
    if (current.stream) {
      current.stream.getTracks().forEach(function (track) { track.stop(); });
    }
    if (current.ctx && current.ctx.close) {
      try { current.ctx.close(); } catch (err) {}
    }
  }

  function openSheet() {
    var sheet = sheetNode();
    if (!sheet) return null;
    clear(sheet);
    sheet.hidden = false;
    return sheet;
  }

  function sheetHeader(title, onClose) {
    var row = el("div", "audio-sheet-top");
    var close = document.createElement("button");
    close.type = "button";
    close.className = "audio-close";
    close.textContent = "Back";
    close.addEventListener("click", onClose);
    var heading = el("h2", "audio-sheet-title");
    heading.textContent = title;
    row.appendChild(close);
    row.appendChild(heading);
    return row;
  }

  function savedDevice() {
    try { return localStorage.getItem(DEVICE_KEY) || ""; } catch (err) { return ""; }
  }

  function rememberDevice(id) {
    try {
      if (id) localStorage.setItem(DEVICE_KEY, id);
      else localStorage.removeItem(DEVICE_KEY);
    } catch (err) {}
  }

  function micConstraints(deviceId, channelCount) {
    var audio = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    };
    if (channelCount) audio.channelCount = { ideal: 1 };
    if (deviceId) audio.deviceId = { exact: deviceId };
    return { audio: audio, video: false };
  }

  function openMic(deviceId) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error("This browser has no microphone API. Upload a WAV or MP3 instead."));
    }
    var tries = [
      micConstraints(deviceId, true),
      micConstraints(deviceId, false),
      micConstraints("", true),
      { audio: true, video: false }
    ];
    function next(i) {
      if (i >= tries.length) return Promise.reject(new Error("Microphone permission was blocked."));
      return navigator.mediaDevices.getUserMedia(tries[i]).catch(function () { return next(i + 1); });
    }
    return next(0);
  }

  function openRecorder(piece, span) {
    if (!span) return;
    teardown();
    held = null;
    var sheet = openSheet();
    if (!sheet) return;
    sheet.appendChild(sheetHeader(span.label, function () { closeSheet(true); }));
    var status = el("p", "audio-status");
    status.setAttribute("aria-live", "polite");
    status.textContent = "Asking for the microphone…";
    sheet.appendChild(status);
    var meter = el("div", "audio-meter");
    meter.setAttribute("role", "meter");
    meter.setAttribute("aria-label", "Input level");
    meter.setAttribute("aria-valuemin", "0");
    meter.setAttribute("aria-valuemax", "100");
    var bar = el("div", "audio-meter-bar");
    meter.appendChild(bar);
    sheet.appendChild(meter);
    var deviceLabel = document.createElement("label");
    deviceLabel.className = "audio-span-label";
    deviceLabel.textContent = "Microphone";
    var device = document.createElement("select");
    device.disabled = true;
    deviceLabel.appendChild(device);
    sheet.appendChild(deviceLabel);
    var hint = el("p", "muted");
    var countBpm = isNum(span.targetBpm) ? span.targetBpm : 60;
    hint.textContent = "One-bar count-in at " + formatBpm(countBpm) + " BPM (" + beatName(span.beatUnit) + "). Pick the Focusrite Scarlett if it is listed.";
    sheet.appendChild(hint);
    var clickLabel = document.createElement("label");
    clickLabel.className = "audio-check";
    var click = document.createElement("input");
    click.type = "checkbox";
    click.id = "audio-click";
    clickLabel.appendChild(click);
    clickLabel.appendChild(document.createTextNode(" Click during the take"));
    sheet.appendChild(clickLabel);
    var actions = el("div", "audio-actions");
    var start = document.createElement("button");
    start.type = "button";
    start.className = "audio-record";
    start.textContent = "Start";
    start.disabled = true;
    var stop = document.createElement("button");
    stop.type = "button";
    stop.className = "audio-stop";
    stop.textContent = "Stop";
    stop.disabled = true;
    actions.appendChild(start);
    actions.appendChild(stop);
    sheet.appendChild(actions);

    var session = { closed: false, timers: [], stream: null, analyser: null, raf: 0 };
    live = session;

    function fail(err) {
      status.textContent = err && err.message ? err.message : "Microphone failed.";
    }

    openMic(savedDevice()).then(function (stream) {
      if (session.closed) {
        stream.getTracks().forEach(function (track) { track.stop(); });
        return;
      }
      session.stream = stream;
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      session.ctx = ctx;
      if (ctx.resume) ctx.resume();
      var source = ctx.createMediaStreamSource(stream);
      var analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      session.analyser = analyser;
      pumpMeter(session, meter, bar);
      return listDevices(device, stream).then(function () {
        if (session.closed) return;
        device.disabled = false;
        start.disabled = false;
        status.textContent = "Ready.";
        device.addEventListener("change", function () {
          rememberDevice(device.value);
          if (session.recording) return;
          swapMic(session, device.value, meter, bar).then(function () {
            status.textContent = "Ready.";
          }, fail);
        });
      });
    }, fail);

    start.addEventListener("click", function () {
      if (!session.ctx || !session.stream || session.recording) return;
      start.disabled = true;
      stop.disabled = false;
      device.disabled = true;
      beginTake(session, piece, span, click.checked, status, start, stop);
    });
    stop.addEventListener("click", function () {
      finishTake(session, piece, span, status);
    });
  }

  function listDevices(select, stream) {
    var current = stream.getAudioTracks()[0];
    var currentId = current && current.getSettings ? current.getSettings().deviceId : "";
    return navigator.mediaDevices.enumerateDevices().then(function (devices) {
      var inputs = [];
      var i;
      for (i = 0; i < devices.length; i++) if (devices[i].kind === "audioinput") inputs.push(devices[i]);
      clear(select);
      var saved = savedDevice();
      var scarlett = "";
      for (i = 0; i < inputs.length; i++) {
        var item = inputs[i];
        var option = document.createElement("option");
        option.value = item.deviceId;
        option.textContent = item.label || ("Microphone " + (i + 1));
        select.appendChild(option);
        if (/focusrite|scarlett/i.test(item.label || "")) scarlett = item.deviceId;
      }
      var pick = "";
      if (saved && hasOption(select, saved)) pick = saved;
      else if (scarlett) pick = scarlett;
      else if (currentId && hasOption(select, currentId)) pick = currentId;
      else if (select.options.length) pick = select.options[0].value;
      if (pick) {
        select.value = pick;
        rememberDevice(pick);
      }
    });
  }

  function hasOption(select, value) {
    var i;
    for (i = 0; i < select.options.length; i++) if (select.options[i].value === value) return true;
    return false;
  }

  function swapMic(session, deviceId, meter, bar) {
    return openMic(deviceId).then(function (stream) {
      if (session.closed) {
        stream.getTracks().forEach(function (track) { track.stop(); });
        return;
      }
      if (session.stream) session.stream.getTracks().forEach(function (track) { track.stop(); });
      session.stream = stream;
      var source = session.ctx.createMediaStreamSource(stream);
      var analyser = session.ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      session.analyser = analyser;
      if (session.raf) cancelAnimationFrame(session.raf);
      pumpMeter(session, meter, bar);
    });
  }

  function pumpMeter(session, meter, bar) {
    var buf = new Uint8Array(session.analyser.fftSize);
    function frame() {
      if (session.closed || !session.analyser) return;
      session.analyser.getByteTimeDomainData(buf);
      var acc = 0;
      var i;
      for (i = 0; i < buf.length; i++) {
        var v = (buf[i] - 128) / 128;
        acc += v * v;
      }
      var level = Math.sqrt(acc / buf.length);
      var pct = Math.max(0, Math.min(100, Math.round(level * 280)));
      bar.style.width = pct + "%";
      meter.setAttribute("aria-valuenow", String(pct));
      session.raf = requestAnimationFrame(frame);
    }
    session.raf = requestAnimationFrame(frame);
  }

  function clickAt(ctx, when, downbeat) {
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(downbeat ? 1760 : 1320, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.3, when + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(when);
    osc.stop(when + 0.05);
  }

  function beginTake(session, piece, span, withClick, status, start, stop) {
    var ctx = session.ctx;
    var countBpm = isNum(span.targetBpm) ? span.targetBpm : 60;
    var beats = Math.max(1, Math.round(span.beatsPerBar || 4));
    var beat = 60 / countBpm;
    var t0 = ctx.currentTime + 0.12;
    var i;
    for (i = 0; i < beats; i++) clickAt(ctx, t0 + i * beat, i === 0);
    var recordAt = t0 + beats * beat;
    status.textContent = "Count-in…";
    session.recording = true;
    if (withClick) {
      var next = recordAt;
      session.clickTimer = setInterval(function () {
        if (session.closed || !session.ctx) return;
        var now = session.ctx.currentTime;
        var n = 0;
        while (next < now + 0.25 && n < 8) {
          clickAt(session.ctx, next, false);
          next += beat;
          n += 1;
        }
      }, 60);
    }
    var timer = setTimeout(function () {
      if (session.closed || !session.recording) return;
      startRecorder(session, piece, span, status, start, stop);
    }, Math.max(0, (recordAt - ctx.currentTime) * 1000));
    session.timers.push(timer);
    session.recordTimer = timer;
  }

  function startRecorder(session, piece, span, status, start, stop) {
    if (typeof MediaRecorder !== "function") {
      status.textContent = "This browser can't record. Upload a WAV or MP3 instead.";
      session.recording = false;
      start.disabled = false;
      stop.disabled = true;
      return;
    }
    var chunks = [];
    var recorder;
    try {
      recorder = new MediaRecorder(session.stream);
    } catch (err) {
      status.textContent = "This browser can't record. Upload a WAV or MP3 instead.";
      session.recording = false;
      start.disabled = false;
      stop.disabled = true;
      return;
    }
    session.recorder = recorder;
    session.chunks = chunks;
    recorder.ondataavailable = function (ev) {
      if (ev.data && ev.data.size) chunks.push(ev.data);
    };
    recorder.onstop = function () {
      if (session.closed) return;
      var blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
      status.textContent = "Analysing…";
      decodeBlob(blob, session.ctx).then(function (audio) {
        return analyse(audio.samples, audio.sampleRate, piece, span, 0).then(function (result) {
          return commit(piece, span, "mic", result, blob, audio);
        });
      }).catch(function (err) {
        status.textContent = err && err.message ? err.message : "Analysis failed.";
      });
    };
    recorder.start();
    status.textContent = "Recording…";
    stop.disabled = false;
  }

  function finishTake(session, piece, span, status) {
    if (!session) return;
    session.recording = false;
    if (session.clickTimer) {
      clearInterval(session.clickTimer);
      session.clickTimer = 0;
    }
    if (session.recordTimer) {
      clearTimeout(session.recordTimer);
      session.recordTimer = 0;
    }
    if (session.recorder && session.recorder.state === "recording") {
      status.textContent = "Stopping…";
      try { session.recorder.stop(); } catch (err) { status.textContent = "Could not stop the recording."; }
      return;
    }
    status.textContent = "Stopped before the count-in finished.";
    var sheet = document.getElementById("audio-sheet");
    var start = sheet ? sheet.querySelector(".audio-record") : null;
    var stop = sheet ? sheet.querySelector(".audio-stop") : null;
    if (start) start.disabled = false;
    if (stop) stop.disabled = true;
    var device = sheet ? sheet.querySelector("select") : null;
    if (device) device.disabled = false;
  }

  function onFile() {
    var input = document.getElementById("audio-file");
    var file = input && input.files && input.files[0];
    if (!file || !openPieceId) return;
    var piece = currentPiece();
    if (!piece) return;
    var span = findSpan(piece, selectedKey);
    if (!span) return;
    var sheet = openSheet();
    if (!sheet) return;
    sheet.appendChild(sheetHeader(file.name, function () { closeSheet(true); }));
    var status = el("p", "audio-status");
    status.setAttribute("aria-live", "polite");
    status.textContent = "Reading…";
    sheet.appendChild(status);
    var ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.resume) ctx.resume();
    file.arrayBuffer().then(function (buf) {
      return ctx.decodeAudioData(buf.slice(0));
    }).then(function (buffer) {
      var audio = mixdown(buffer);
      if (ctx.close) ctx.close();
      held = {
        samples: audio.samples,
        sampleRate: audio.sampleRate,
        piece: piece,
        span: span,
        source: "upload",
        startTime: 0,
        blob: file
      };
      return analyse(audio.samples, audio.sampleRate, piece, span, 0, true).then(function (result) {
        return commit(piece, span, "upload", result, file, audio);
      });
    }).catch(function (err) {
      status.textContent = err && err.message ? err.message : "Could not read that file.";
    });
  }

  function currentPiece() {
    var doc = bridge && bridge.getDoc ? bridge.getDoc() : null;
    if (!doc || !window.PianoCore || !openPieceId) return null;
    var view = PianoCore.derive(doc, bridge.today ? bridge.today() : "");
    var list = view && view.pieces ? view.pieces : [];
    var i;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].id === openPieceId) return list[i];
    return null;
  }

  function mixdown(buffer) {
    var n = buffer.length;
    var channels = buffer.numberOfChannels || 1;
    var out = new Float32Array(n);
    var c;
    var i;
    for (c = 0; c < channels; c++) {
      var data = buffer.getChannelData(c);
      for (i = 0; i < n; i++) out[i] += data[i];
    }
    if (channels > 1) for (i = 0; i < n; i++) out[i] /= channels;
    return { samples: out, sampleRate: buffer.sampleRate };
  }

  function decodeBlob(blob, ctx) {
    return blob.arrayBuffer().then(function (buf) {
      return ctx.decodeAudioData(buf.slice(0));
    }).then(mixdown);
  }

  function analyse(samples, sampleRate, piece, span, startTime, autoStart) {
    var options = {
      pieceId: piece.id,
      title: piece.title || "",
      targetBpm: span.targetBpm,
      beatUnit: span.beatUnit,
      timeSignature: span.timeSignature,
      beatsPerBar: span.beatsPerBar,
      barStart: span.barStart,
      barCount: span.barCount,
      startTime: startTime || 0,
      autoStart: !!autoStart
    };
    return runWorker(samples, sampleRate, options).catch(function () {
      return AudioAnalyze.analyzeTake(samples, sampleRate, options);
    });
  }

  function runWorker(samples, sampleRate, options) {
    return new Promise(function (resolve, reject) {
      var worker;
      try {
        worker = new Worker("audio-worker.js");
      } catch (err) {
        reject(err);
        return;
      }
      var timer = setTimeout(function () {
        worker.terminate();
        reject(new Error("Analysis took too long"));
      }, 20000);
      worker.onmessage = function (ev) {
        clearTimeout(timer);
        worker.terminate();
        if (!ev.data || !ev.data.ok) reject(new Error((ev.data && ev.data.error) || "Analysis failed"));
        else resolve(ev.data.result);
      };
      worker.onerror = function () {
        clearTimeout(timer);
        worker.terminate();
        reject(new Error("Worker failed"));
      };
      worker.postMessage({ samples: samples, sampleRate: sampleRate, options: options });
    });
  }

  function buildLogs(piece, span, result) {
    var date = bridge && bridge.today ? bridge.today() : "";
    var marks = AudioRules.lineMarks(result.bars, piece.lines || []);
    var logs = [];
    var i;
    for (i = 0; i < marks.length; i++) {
      if (!isNum(marks[i].bpm)) continue;
      var bpm = Math.round(marks[i].bpm);
      if (bpm < 1 || bpm > 400) continue;
      logs.push({ date: date, bpm: bpm, line: marks[i].n });
    }
    if (span.kind === "section" && isNum(result.playedBpm)) {
      var overall = Math.round(result.playedBpm);
      if (overall >= 1 && overall <= 400 && span.sectionId) {
        logs.push({ date: date, bpm: overall, sectionId: span.sectionId });
      }
    }
    return logs;
  }

  function freshId() {
    var alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
    var id = "rc_";
    var i;
    for (i = 0; i < 6; i++) id += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    return id;
  }

  function commit(piece, span, source, result, blob, audio) {
    var id = freshId();
    memory[piece.id] = {
      id: id,
      pieceId: piece.id,
      sectionId: span.sectionId,
      bars: result.bars,
      playedBpm: result.playedBpm
    };
    var note = "Not saved.";
    if (bridge && bridge.canSave && bridge.canSave() && window.PianoCore && typeof PianoCore.appendAudioTake === "function") {
      var now = new Date().toISOString();
      var at = PianoCore.lisbonStamp(new Date());
      bridge.setDoc(PianoCore.appendAudioTake(bridge.getDoc(), {
        id: id,
        pieceId: piece.id,
        sectionId: span.sectionId,
        at: at,
        source: source,
        targetBpm: span.targetBpm,
        playedBpm: result.playedBpm,
        beatUnit: result.beatUnit || span.beatUnit,
        steadiness: result.steadiness,
        cleanHold: result.cleanHold === true,
        bars: result.bars,
        logs: buildLogs(piece, span, result)
      }, now));
      bridge.markDirty();
      note = "Logged to the BPM list.";
    } else if (bridge && bridge.isDemo && bridge.isDemo()) {
      note = "Demo — not saved.";
    }
    if (audio) {
      held = {
        samples: audio.samples,
        sampleRate: audio.sampleRate,
        piece: piece,
        span: span,
        source: source,
        startTime: isNum(result.startTime) ? result.startTime : 0,
        blob: blob || (held && held.blob) || null
      };
    }
    storeTake({ id: id, pieceId: piece.id, sectionId: span.sectionId, at: new Date().toISOString(), blob: blob });
    teardown();
    showResult(piece, span, result, note);
    if (bridge && bridge.paint && note === "Logged to the BPM list.") bridge.paint();
  }

  function storeTake(record) {
    if (!window.indexedDB || !record || !record.blob) return;
    var request;
    try { request = indexedDB.open(DB_NAME, 1); } catch (err) { return; }
    request.onupgradeneeded = function () {
      var db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: "id" });
    };
    request.onsuccess = function () {
      var db = request.result;
      try {
        var tx = db.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).put(record);
        tx.oncomplete = function () { trimTakes(db); };
      } catch (err) {}
    };
  }

  function trimTakes(db) {
    try {
      var tx = db.transaction(DB_STORE, "readwrite");
      var store = tx.objectStore(DB_STORE);
      var all = store.getAll();
      all.onsuccess = function () {
        var rows = all.result || [];
        rows.sort(function (a, b) {
          if (a.at === b.at) return 0;
          return a.at < b.at ? 1 : -1;
        });
        var i;
        for (i = MAX_TAKES; i < rows.length; i++) store.delete(rows[i].id);
      };
    } catch (err) {}
  }

  function showResult(piece, span, result, note) {
    var sheet = openSheet();
    if (!sheet) return;
    sheet.appendChild(sheetHeader((piece.title || "Take") + " · " + span.label, function () { closeSheet(false); }));
    var headline = el("p", "audio-headline");
    var emoji = window.AudioRules ? AudioRules.emoji(result.verdict) : "";
    var line = emoji + " " + formatBpm(result.playedBpm) + " BPM vs " + formatBpm(result.targetBpm);
    if (result.direction) line += " · " + result.direction;
    if (result.verdict === "none") line += " · steadiness only";
    headline.textContent = line;
    sheet.appendChild(headline);
    var sub = el("p", "audio-sub");
    var steady = isNum(result.steadiness) ? "Steadiness " + result.steadiness : "No steadiness";
    sub.textContent = steady + " · " + (result.cleanHold ? "Clean hold" : "Not a clean hold");
    sheet.appendChild(sub);
    var unit = el("p", "muted");
    unit.textContent = beatName(result.beatUnit || span.beatUnit) + (note ? " · " + note : "");
    sheet.appendChild(unit);
    var strip = el("div", "audio-strip");
    strip.setAttribute("role", "group");
    strip.setAttribute("aria-label", "Bars");
    var detail = el("div", "audio-detail");
    detail.textContent = "Tap a bar.";
    var bars = result.bars || [];
    var i;
    for (i = 0; i < bars.length; i++) strip.appendChild(barButton(bars[i], result, detail, strip));
    sheet.appendChild(strip);
    sheet.appendChild(detail);
    if (bars.length) showBar(bars[0], result, detail);
    if (held && held.samples) {
      var adjust = document.createElement("button");
      adjust.type = "button";
      adjust.className = "audio-upload";
      adjust.textContent = "Adjust bar 1";
      adjust.addEventListener("click", function () { showWaveform(); });
      sheet.appendChild(adjust);
    }
  }

  function barButton(bar, result, detail, strip) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "bar-cell bar-" + (bar.verdict || "none");
    button.textContent = bar.bar + " " + (window.AudioRules ? AudioRules.emoji(bar.verdict) : "");
    button.addEventListener("click", function () {
      var nodes = strip.querySelectorAll("button");
      var n;
      for (n = 0; n < nodes.length; n++) nodes[n].setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      showBar(bar, result, detail);
    });
    return button;
  }

  function showBar(bar, result, detail) {
    clear(detail);
    var title = el("p", "audio-detail-title");
    title.textContent = "Bar " + bar.bar;
    detail.appendChild(title);
    var body = el("p");
    if (bar.verdict === "none") {
      body.textContent = "No verdict" + (isNum(bar.bpm) ? " · " + formatBpm(bar.bpm) + " BPM" : "");
    } else {
      body.textContent = formatBpm(bar.bpm) + " BPM" + (bar.direction ? " · " + bar.direction : "");
    }
    detail.appendChild(body);
    if (isNum(bar.offsetMs) && window.AudioRules) {
      var timing = AudioRules.timingOf(bar.offsetMs, result.beatSec);
      var when = el("p");
      var side = bar.offsetMs < -0.5 ? " early" : (bar.offsetMs > 0.5 ? " late" : "");
      when.textContent = Math.abs(Math.round(bar.offsetMs)) + " ms" + side + (timing ? " · " + timing.label : "");
      detail.appendChild(when);
    }
    if (isNum(bar.steadiness)) {
      var steady = el("p");
      steady.textContent = "Steadiness " + bar.steadiness;
      detail.appendChild(steady);
    }
  }

  function showWaveform() {
    if (!held) return;
    var sheet = openSheet();
    if (!sheet) return;
    var duration = held.samples.length / held.sampleRate;
    sheet.appendChild(sheetHeader("Bar 1", function () { closeSheet(false); }));
    var status = el("p", "audio-status");
    status.textContent = "Drag the line, or set the time, then analyse again.";
    sheet.appendChild(status);
    var canvas = document.createElement("canvas");
    canvas.className = "audio-wave";
    canvas.setAttribute("role", "slider");
    canvas.setAttribute("aria-label", "Start of bar 1");
    canvas.setAttribute("aria-valuemin", "0");
    canvas.setAttribute("aria-valuemax", String(Math.round(duration * 100) / 100));
    sheet.appendChild(canvas);
    var timeLabel = document.createElement("label");
    timeLabel.className = "audio-span-label";
    timeLabel.textContent = "Start of bar 1 (seconds)";
    var time = document.createElement("input");
    time.type = "number";
    time.min = "0";
    time.step = "0.01";
    time.max = String(duration);
    time.value = held.startTime.toFixed(2);
    timeLabel.appendChild(time);
    sheet.appendChild(timeLabel);
    function draw() {
      var width = Math.max(280, canvas.clientWidth || 320);
      var height = 140;
      var ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      var g = canvas.getContext("2d");
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      g.fillStyle = "#d6d3cd";
      var buckets = Math.max(40, Math.floor(width));
      var size = Math.ceil(held.samples.length / buckets);
      var b;
      for (b = 0; b < buckets; b++) {
        var from = b * size;
        var to = Math.min(held.samples.length, from + size);
        var min = 0;
        var max = 0;
        var i;
        for (i = from; i < to; i++) {
          var v = held.samples[i];
          if (v < min) min = v;
          if (v > max) max = v;
        }
        var x = (b / buckets) * width;
        var y1 = (1 - Math.max(-1, Math.min(1, max))) * 0.5 * height;
        var y2 = (1 - Math.max(-1, Math.min(1, min))) * 0.5 * height;
        g.fillRect(x, y1, Math.max(1, width / buckets), Math.max(1, y2 - y1));
      }
      var xMark = duration ? (held.startTime / duration) * width : 0;
      g.fillStyle = "#2563eb";
      g.fillRect(xMark - 1, 0, 2, height);
      canvas.setAttribute("aria-valuenow", held.startTime.toFixed(2));
    }
    function setStart(seconds) {
      var next = seconds;
      if (next < 0) next = 0;
      if (next > duration) next = duration;
      held.startTime = next;
      time.value = next.toFixed(2);
      draw();
    }
    function fromPointer(ev) {
      var rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      setStart(((ev.clientX - rect.left) / rect.width) * duration);
    }
    canvas.addEventListener("pointerdown", function (ev) {
      canvas.setPointerCapture(ev.pointerId);
      fromPointer(ev);
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (ev.buttons) fromPointer(ev);
    });
    time.addEventListener("input", function () {
      var n = Number(time.value);
      if (isNum(n)) setStart(n);
    });
    var detect = document.createElement("button");
    detect.type = "button";
    detect.className = "audio-upload";
    detect.textContent = "Find the first onset";
    detect.addEventListener("click", function () {
      setStart(AudioAnalyze.firstStrongOnset(held.samples, held.sampleRate));
    });
    var go = document.createElement("button");
    go.type = "button";
    go.className = "audio-record";
    go.textContent = "Analyse";
    go.addEventListener("click", function () {
      status.textContent = "Analysing…";
      var again = held;
      analyse(again.samples, again.sampleRate, again.piece, again.span, again.startTime).then(function (result) {
        commit(again.piece, again.span, again.source, result, again.blob || null, {
          samples: again.samples,
          sampleRate: again.sampleRate
        });
      }).catch(function (err) {
        status.textContent = err && err.message ? err.message : "Analysis failed.";
      });
    });
    var actions = el("div", "audio-actions");
    actions.appendChild(detect);
    actions.appendChild(go);
    sheet.appendChild(actions);
    requestAnimationFrame(draw);
  }

  window.AudioUi = {
    install: install,
    sync: sync,
    launchCard: launchCard,
    markForLine: markForLine
  };
})();
