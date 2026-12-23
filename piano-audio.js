(function (root) {
  "use strict";

  var ctx = null;
  var masterGain = null;
  var compressor = null;
  var noiseBuffer = null;
  var sustainActive = false;
  var muted = false;
  var volume = 0.85;

  // Map<midi, Array<Voice>>
  var voices = {};
  var MAX_POLYPHONY = 36;
  var allVoices = [];

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function ensureContext() {
    if (ctx) return ctx;
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : volume;
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      // Build reusable short filtered hammer-strike noise buffer (~24ms)
      var len = Math.floor(ctx.sampleRate * 0.024);
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = noiseBuffer.getChannelData(0);
      var i;
      for (i = 0; i < len; i++) {
        var env = Math.pow(1 - i / len, 2.2);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    } catch (err) {
      ctx = null;
    }
    return ctx;
  }

  function unlock() {
    var ac = ensureContext();
    if (!ac) return false;
    if (ac.state === "suspended" && typeof ac.resume === "function") {
      try {
        ac.resume().catch(function () {});
      } catch (err) {}
    }
    return true;
  }

  function pruneVoice(voice) {
    var idx = allVoices.indexOf(voice);
    if (idx >= 0) allVoices.splice(idx, 1);
    var list = voices[voice.midi];
    if (list) {
      var j = list.indexOf(voice);
      if (j >= 0) list.splice(j, 1);
      if (!list.length) delete voices[voice.midi];
    }
  }

  function stopVoice(voice, releaseSeconds) {
    if (!voice || voice.stopped) return;
    voice.stopped = true;
    var ac = ctx;
    if (!ac) {
      pruneVoice(voice);
      return;
    }
    var now = ac.currentTime;
    var rel = typeof releaseSeconds === "number" ? releaseSeconds : 0.18;
    try {
      voice.env.gain.cancelScheduledValues(now);
      var currentVal = Math.max(0.0001, voice.env.gain.value);
      voice.env.gain.setValueAtTime(currentVal, now);
      voice.env.gain.exponentialRampToValueAtTime(0.0001, now + rel);
      var stopAt = now + rel + 0.03;
      var i;
      for (i = 0; i < voice.nodes.length; i++) {
        try { voice.nodes[i].stop(stopAt); } catch (e) {}
      }
      setTimeout(function () {
        try { voice.env.disconnect(); } catch (e) {}
        try { if (voice.panner) voice.panner.disconnect(); } catch (e) {}
      }, Math.ceil((rel + 0.08) * 1000));
    } catch (err) {}
    pruneVoice(voice);
  }

  function noteOn(midi, velocity, source) {
    if (muted) return;
    var ac = ensureContext();
    if (!ac) return;
    if (ac.state === "suspended") unlock();

    var vel = typeof velocity === "number" && isFinite(velocity) ? Math.max(0.1, Math.min(1, velocity)) : 0.78;
    var freq = midiToFreq(midi);
    var now = ac.currentTime;

    // Gentle voice stealing if exceeding polyphony cap
    while (allVoices.length >= MAX_POLYPHONY) {
      stopVoice(allVoices[0], 0.05);
    }

    // Re-trigger same note cleanly by shortening any existing voice on the same pitch
    if (voices[midi] && voices[midi].length > 1) {
      stopVoice(voices[midi][0], 0.06);
    }

    var env = ac.createGain();
    var filter = ac.createBiquadFilter();
    filter.type = "lowpass";

    // Brightness scales with velocity and relaxes gently during sustain
    var pitchNorm = Math.max(0, Math.min(1, (midi - 21) / 87));
    var peakCutoff = Math.min(11500, freq * (3.2 + vel * 5.8) + 950);
    var warmCutoff = Math.min(6000, freq * (1.8 + vel * 1.4) + 320);
    filter.frequency.setValueAtTime(peakCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, warmCutoff), now + 0.42 + (1 - pitchNorm) * 0.6);
    filter.Q.value = 0.7;

    // Subtle stereo spread across the 88-key keyboard
    var outputNode = filter;
    var panner = null;
    if (typeof ac.createStereoPanner === "function") {
      panner = ac.createStereoPanner();
      panner.pan.value = (pitchNorm - 0.5) * 0.65;
      filter.connect(panner);
      outputNode = panner;
    }

    outputNode.connect(env);
    env.connect(compressor);

    // Grand piano amplitude envelope: fast percussive attack + pitch-dependent resonant decay
    var peakGain = (0.20 + vel * 0.24) * (1.05 - pitchNorm * 0.28);
    var decayTime = 3.8 - pitchNorm * 2.4; // Bass ~3.8s, upper treble ~1.4s
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.006);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.36, now + 0.24 + (1 - pitchNorm) * 0.3);
    env.gain.exponentialRampToValueAtTime(0.0008, now + decayTime);

    var nodes = [];

    // Layered harmonic partials with subtle string unison detune & piano inharmonicity
    var partials = [
      { mult: 1.0,    gain: 1.0,  type: "triangle", detune: -1.1 },
      { mult: 1.0,    gain: 0.58, type: "sine",     detune: 1.2 },
      { mult: 2.0004, gain: 0.40 * (1 - pitchNorm * 0.38), type: "sine", detune: 0.4 },
      { mult: 3.0014, gain: 0.17 * (1 - pitchNorm * 0.45), type: "sine", detune: -0.5 },
      { mult: 4.0032, gain: 0.08 * vel * (1 - pitchNorm * 0.55), type: "sine", detune: 0.3 }
    ];

    var i;
    for (i = 0; i < partials.length; i++) {
      var p = partials[i];
      if (freq * p.mult > ac.sampleRate * 0.44 || p.gain < 0.015) continue;
      var osc = ac.createOscillator();
      var g = ac.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(freq * p.mult, now);
      osc.detune.setValueAtTime(p.detune, now);
      g.gain.setValueAtTime(p.gain, now);
      // Higher partials decay faster than the fundamental, like real struck steel strings
      if (p.mult > 1.5) {
        g.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.28, decayTime / (p.mult * 0.85)));
      }
      osc.connect(g);
      g.connect(filter);
      osc.start(now);
      osc.stop(now + decayTime + 0.35);
      nodes.push(osc);
    }

    // Subtle wooden hammer strike transient
    if (noiseBuffer) {
      var strike = ac.createBufferSource();
      strike.buffer = noiseBuffer;
      var bp = ac.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(Math.min(4800, 900 + freq * 1.4), now);
      bp.Q.value = 1.4;
      var sg = ac.createGain();
      sg.gain.setValueAtTime(0.11 * vel, now);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
      strike.connect(bp);
      bp.connect(sg);
      sg.connect(env);
      strike.start(now);
      nodes.push(strike);
    }

    var voice = {
      midi: midi,
      source: source || "user",
      env: env,
      panner: panner,
      nodes: nodes,
      sustained: false,
      stopped: false
    };

    if (!voices[midi]) voices[midi] = [];
    voices[midi].push(voice);
    allVoices.push(voice);

    // Auto-cleanup after natural decay completes
    setTimeout(function () {
      if (!voice.stopped) {
        voice.stopped = true;
        pruneVoice(voice);
        try { env.disconnect(); } catch (e) {}
        try { if (panner) panner.disconnect(); } catch (e) {}
      }
    }, Math.ceil((decayTime + 0.4) * 1000));
  }

  function noteOff(midi, source) {
    var list = voices[midi];
    if (!list || !list.length) return;
    var i;
    for (i = list.length - 1; i >= 0; i--) {
      var v = list[i];
      if (source && v.source !== source) continue;
      if (sustainActive && v.source !== "track") {
        v.sustained = true;
      } else {
        // Uppermost piano notes (above F6 / MIDI 89) have no dampers on an acoustic grand
        var rel = midi >= 89 ? 0.55 : 0.17;
        stopVoice(v, rel);
      }
    }
  }

  function setSustain(active) {
    var next = !!active;
    if (sustainActive === next) return;
    sustainActive = next;
    if (!sustainActive) {
      var copy = allVoices.slice();
      var i;
      for (i = 0; i < copy.length; i++) {
        if (copy[i].sustained) {
          copy[i].sustained = false;
          stopVoice(copy[i], 0.19);
        }
      }
    }
  }

  function isSustainActive() {
    return sustainActive;
  }

  function stopAll(source) {
    var copy = allVoices.slice();
    var i;
    for (i = 0; i < copy.length; i++) {
      if (source && copy[i].source !== source) continue;
      stopVoice(copy[i], 0.06);
    }
  }

  function playMetronomeClick(isDownbeat) {
    var ac = ensureContext();
    if (!ac) return;
    if (ac.state === "suspended") unlock();
    var now = ac.currentTime;
    var osc = ac.createOscillator();
    var g = ac.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isDownbeat ? 1320 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(isDownbeat ? 660 : 440, now + 0.028);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(isDownbeat ? 0.24 : 0.14, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  function setMuted(flag) {
    muted = !!flag;
    if (masterGain && ctx) {
      masterGain.gain.setValueAtTime(muted ? 0 : volume, ctx.currentTime);
    }
  }

  function isMuted() {
    return muted;
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (masterGain && ctx && !muted) {
      masterGain.gain.setValueAtTime(volume, ctx.currentTime);
    }
  }

  root.PianoAudio = {
    unlock: unlock,
    noteOn: noteOn,
    noteOff: noteOff,
    setSustain: setSustain,
    isSustainActive: isSustainActive,
    stopAll: stopAll,
    playMetronomeClick: playMetronomeClick,
    setMuted: setMuted,
    isMuted: isMuted,
    setVolume: setVolume
  };
})(typeof window !== "undefined" ? window : globalThis);
