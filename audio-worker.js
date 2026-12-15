/* Spectral-flux analysis off the main thread. The page posts samples and a plain options object. */
importScripts("audio-rules.js", "audio-analyze.js");

onmessage = function (event) {
  var data = event.data || {};
  try {
    var result = AudioAnalyze.analyzeTake(data.samples, data.sampleRate, data.options || {});
    postMessage({ ok: true, result: result });
  } catch (err) {
    postMessage({ ok: false, error: err && err.message ? err.message : "Analysis failed" });
  }
};
