// Headless check for the piece-page player. Stub the YouTube IFrame API.
// node scripts/check-player.mjs [baseUrl]
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const base = process.argv[2] || "http://127.0.0.1:8765/";
const outDir = process.env.PLAYER_SHOTS || "/opt/cursor/artifacts";
fs.mkdirSync(outDir, { recursive: true });

function line(n, bars) {
  return {
    n: n,
    bars: bars,
    image: "scores/comptine-d-un-autre-ete/lines/" + String(n).padStart(2, "0") + ".png",
    status: "not_started"
  };
}

const bars = ["1-5", "6-9", "10-13", "14-17", "18-21", "22-24", "25-27", "28-31", "32-35", "36-39", "40-43", "44-46", "47-48", "49-50", "51-53"];
const doc = {
  version: 1,
  schemaVersion: 2,
  owner: "brook",
  updatedAt: "2026-12-16T00:00:00.000Z",
  profile: { weeklyMinutesGoal: null, minimumSessionMinutes: 10 },
  pieces: {
    "comptine-d-un-autre-ete": {
      title: "Comptine d'un autre été: L'Après-Midi",
      composer: "Yann Tiersen",
      status: "learning",
      targetBpm: 72,
      scoreBpm: 96,
      sections: [],
      lines: bars.map(function (range, i) { return line(i + 1, range); }),
      tempoLog: []
    },
    "preview-scale": {
      title: "Preview scale",
      composer: "Preview",
      status: "learning",
      targetBpm: null,
      sections: [],
      lines: [
        line(1, "1-4"),
        line(2, "5-8")
      ],
      tempoLog: []
    }
  },
  sessions: {},
  recordings: [],
  plan: { updatedAt: null, next: [], coachNote: "" }
};

function install(preview) {
  window.__PIANO_PREVIEW_DOC = preview;
  function Player(id, opts) {
    var self = this;
    self.time = 0;
    self.dur = 180;
    self.rate = 1;
    self.videoId = "";
    self.ready = false;
    self.seeks = [];
    self.state = -1;
    var host = document.getElementById(id);
    if (host && host.parentNode) {
      var frame = document.createElement("div");
      frame.id = id;
      frame.className = "yt-stub";
      frame.textContent = "Hands + falling notes";
      host.parentNode.replaceChild(frame, host);
    }
    window.__yt = self;
    self.getCurrentTime = function () { return self.time; };
    self.getDuration = function () { return self.dur; };
    self.getAvailablePlaybackRates = function () { return [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]; };
    self.getPlaybackRate = function () { return self.rate; };
    self.setPlaybackRate = function (rate) { self.rate = rate; };
    self.seekTo = function (t) { self.time = t; self.seeks.push(t); };
    self.playVideo = function () {
      self.state = 1;
      if (opts.events && opts.events.onStateChange) opts.events.onStateChange({ data: 1 });
    };
    self.pauseVideo = function () {
      self.state = 2;
      if (opts.events && opts.events.onStateChange) opts.events.onStateChange({ data: 2 });
    };
    self.cueVideoById = function (item) {
      self.videoId = item.videoId;
      self.time = item.startSeconds || 0;
    };
    self.loadVideoById = function (item) {
      self.videoId = item.videoId;
      self.time = item.startSeconds || 0;
      self.playVideo();
    };
    self.getIframe = function () { return document.getElementById(id); };
    setTimeout(function () {
      self.ready = true;
      if (opts.events && opts.events.onReady) opts.events.onReady({ target: self });
    }, 0);
  }
  window.YT = {
    Player: Player,
    PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, CUED: 5 }
  };
}

async function shot(page, name) {
  const file = path.join(outDir, name + ".png");
  await page.screenshot({ path: file, fullPage: false });
  console.log("shot", file);
}

async function openPiece(page, id) {
  await page.goto(base + "index.html#/piece/" + id, { waitUntil: "domcontentloaded" });
}

async function prepare(page, width, height) {
  const errors = [];
  page.on("pageerror", function (err) { errors.push(String(err)); });
  page.on("request", function (req) {
    if (/youtube\.com|ytimg\.com/.test(req.url())) errors.push("unexpected " + req.url());
  });
  await page.setViewportSize({ width: width, height: height });
  await page.addInitScript(install, doc);
  return errors;
}

async function phone(browser) {
  const page = await browser.newPage();
  const errors = await prepare(page, 412, 915);
  await openPiece(page, "comptine-d-un-autre-ete");
  await page.waitForSelector(".line-card[data-cue-index='1'] .line-play");
  await page.waitForFunction(function () { return window.__yt && window.__yt.ready; });
  const record = page.getByRole("button", { name: "Record" });
  const upload = page.getByRole("button", { name: "Upload" });
  if (!(await record.isVisible()) || !(await upload.isVisible())) throw new Error("Record/Upload missing");
  const sheets = await page.locator("details.line-sheet[open]").count();
  if (sheets !== 0) throw new Error("sheet images should start collapsed");
  await shot(page, "player-phone-mini");

  await page.locator("#vp-toggle").click();
  await page.waitForSelector("#vp.is-open");
  await page.waitForSelector("#vp-note:not([hidden])");
  const timing = await page.locator("#vp-note").innerText();
  if (timing.indexOf("Original key") < 0) throw new Error("timing note missing: " + timing);
  await page.waitForTimeout(250);
  await shot(page, "player-phone-expanded");

  await page.evaluate(function () {
    document.querySelector(".line-card[data-cue-index='1']").scrollIntoView({ block: "start" });
  });
  await page.locator(".line-card[data-cue-index='1'] .line-bars").click();
  await page.waitForFunction(function () { return Math.abs(window.__yt.time - 13.6) < 0.05; });
  await page.waitForSelector(".line-card[data-cue-index='1'].is-playing");
  const playingText = await page.locator(".line-card.is-playing .line-bars").innerText();
  if (playingText.indexOf("6-9") < 0) throw new Error("highlighted " + playingText);
  await shot(page, "player-phone-section");

  await page.locator(".line-card.is-playing .line-loop").click();
  const pressed = await page.locator(".line-card.is-playing .line-loop").getAttribute("aria-pressed");
  if (pressed !== "true") throw new Error("loop did not turn on");
  await page.evaluate(function () { window.__yt.time = 23.4; });
  await page.waitForFunction(function () { return Math.abs(window.__yt.time - 13.6) < 0.05; });

  const beforeStatus = await page.evaluate(function () { return window.__yt.time; });
  await page.evaluate(function () {
    document.querySelector(".line-card[data-cue-index='0'] .line-status").scrollIntoView({ block: "start" });
  });
  await page.locator(".line-card[data-cue-index='0'] .line-status").click();
  await page.waitForFunction(function () {
    var btn = document.querySelector(".line-card[data-cue-index='0'] .line-status");
    return btn && btn.textContent.indexOf("In progress") >= 0;
  });
  const afterStatus = await page.evaluate(function () { return window.__yt.time; });
  if (Math.abs(afterStatus - beforeStatus) > 0.05) throw new Error("status click seeked the video");

  await page.evaluate(function () {
    var bar = document.getElementById("vp-bar");
    var rect = bar.getBoundingClientRect();
    var y = rect.top + rect.height / 2;
    var start = rect.left + 4;
    var end = rect.left + rect.width * 0.5;
    function fire(type, x) {
      bar.dispatchEvent(new PointerEvent(type, {
        clientX: x,
        clientY: y,
        pointerId: 7,
        pointerType: "touch",
        bubbles: true,
        cancelable: true
      }));
    }
    fire("pointerdown", start);
    fire("pointermove", end);
    fire("pointerup", end);
  });
  await page.waitForFunction(function () { return Math.abs(window.__yt.time - 90) < 4; });

  if (await page.locator("[data-rate='1.25']").count()) throw new Error("unsupported rate is shown");
  await page.locator("[data-rate='0.5']").click();
  await page.waitForFunction(function () { return window.__yt.rate === 0.5; });
  const ratePressed = await page.locator("[data-rate='0.5']").getAttribute("aria-pressed");
  if (ratePressed !== "true") throw new Error("0.5x not pressed");
  await shot(page, "player-phone-speed");

  await openPiece(page, "preview-scale");
  await page.waitForSelector("#vp.is-empty");
  const plays = await page.locator(".line-play").count();
  if (plays !== 0) throw new Error("no-video piece has play buttons");
  const loose = await page.locator("#piece .line-image").count();
  const tucked = await page.locator("#piece details.line-sheet img").count();
  if (loose < 1 || tucked !== 0) throw new Error("no-video sheets should stay open in the card");
  await page.locator("#vp-toggle").click();
  await page.waitForSelector("#vp-empty:not([hidden])");
  const note = await page.locator("#vp-empty").innerText();
  if (note.indexOf("No video yet") < 0) throw new Error("missing empty note: " + note);
  await page.locator(".line-status").first().click();
  await page.waitForFunction(function () {
    return document.querySelector(".line-status").textContent.indexOf("In progress") >= 0;
  });
  await shot(page, "player-phone-novideo");
  if (errors.length) throw new Error(errors.join("\n"));
  await page.close();
}

async function ipad(browser) {
  const page = await browser.newPage();
  const errors = await prepare(page, 820, 1180);
  await openPiece(page, "comptine-d-un-autre-ete");
  await page.addStyleTag({
    content: ".dx-main{width:min(720px,calc(100% - 24px));margin-left:auto;margin-right:auto;}"
  });
  await page.waitForSelector(".line-play");
  await page.waitForFunction(function () { return window.__yt && window.__yt.ready; });
  await page.locator("#vp-toggle").click();
  await page.waitForSelector("#vp.is-open");
  await page.evaluate(function () {
    document.querySelector(".line-card[data-cue-index='1']").scrollIntoView({ block: "start" });
  });
  await page.locator(".line-card[data-cue-index='1'] .line-play").click();
  await page.waitForFunction(function () { return Math.abs(window.__yt.time - 13.6) < 0.05; });
  await page.waitForSelector(".line-card.is-playing");
  await page.waitForTimeout(250);
  await shot(page, "player-ipad-expanded");
  if (errors.length) throw new Error(errors.join("\n"));
  await page.close();
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"]
});
try {
  await phone(browser);
  await ipad(browser);
  console.log("player check ok");
} finally {
  await browser.close();
}
