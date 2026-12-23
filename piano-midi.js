(function (root) {
  "use strict";

  var midiAccess = null;
  var connected = false;
  var deviceNames = [];
  var listeners = {
    onNoteOn: null,
    onNoteOff: null,
    onSustain: null,
    onStatus: null
  };

  function isSupported() {
    return typeof navigator !== "undefined" && typeof navigator.requestMIDIAccess === "function";
  }

  function emitStatus(state, detail) {
    if (typeof listeners.onStatus === "function") {
      listeners.onStatus({
        supported: isSupported(),
        connected: connected,
        state: state,
        devices: deviceNames.slice(),
        detail: detail || ""
      });
    }
  }

  function handleMessage(ev) {
    var Engine = root.PianoStudioEngine;
    if (!Engine || typeof Engine.parseMidiMessage !== "function") return;
    var parsed = Engine.parseMidiMessage(ev && ev.data);
    if (!parsed) return;
    if (parsed.type === "noteon" && typeof listeners.onNoteOn === "function") {
      listeners.onNoteOn(parsed.midi, parsed.velocity);
    } else if (parsed.type === "noteoff" && typeof listeners.onNoteOff === "function") {
      listeners.onNoteOff(parsed.midi);
    } else if (parsed.type === "sustain" && typeof listeners.onSustain === "function") {
      listeners.onSustain(parsed.active);
    }
  }

  function bindInputs() {
    deviceNames = [];
    if (!midiAccess) return;
    midiAccess.inputs.forEach(function (input) {
      if (input.state === "connected") {
        deviceNames.push(input.name || "MIDI Keyboard");
      }
      input.onmidimessage = handleMessage;
    });
    connected = true;
    emitStatus(deviceNames.length ? "connected" : "ready", deviceNames[0] || "Waiting for MIDI device");
  }

  function connect() {
    if (!isSupported()) {
      emitStatus("unsupported", "Web MIDI unavailable");
      return Promise.resolve(false);
    }
    emitStatus("connecting", "Connecting MIDI\u2026");
    return navigator.requestMIDIAccess({ sysex: false }).then(
      function (access) {
        midiAccess = access;
        bindInputs();
        midiAccess.onstatechange = function () {
          bindInputs();
        };
        return true;
      },
      function (err) {
        connected = false;
        emitStatus("error", err && err.message ? err.message : "MIDI access denied");
        return false;
      }
    );
  }

  function configure(opts) {
    var o = opts && typeof opts === "object" ? opts : {};
    if (typeof o.onNoteOn === "function") listeners.onNoteOn = o.onNoteOn;
    if (typeof o.onNoteOff === "function") listeners.onNoteOff = o.onNoteOff;
    if (typeof o.onSustain === "function") listeners.onSustain = o.onSustain;
    if (typeof o.onStatus === "function") listeners.onStatus = o.onStatus;
  }

  function getStatus() {
    return {
      supported: isSupported(),
      connected: connected,
      devices: deviceNames.slice()
    };
  }

  root.PianoMidi = {
    isSupported: isSupported,
    configure: configure,
    connect: connect,
    getStatus: getStatus
  };
})(typeof window !== "undefined" ? window : globalThis);
