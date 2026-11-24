import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHarness, cacheSettings } from "./fixtures.mjs";

const { youtubeApi: api, context, transport, storage } = createHarness();
const plain = (value) => JSON.parse(JSON.stringify(value));
const settings = api.cleanSettings({ ...cacheSettings, apiFormat: "chat-completions", apiKey: "synthetic-subtitle-secret" });
const json3 = (events) => JSON.stringify({ events });
const event = (start, duration, text, extra = {}) => ({ tStartMs: start, dDurationMs: duration, segs: [{ utf8: text }], ...extra });
const replySegmentation = (options, cues) => options.onload({
  status: 200,
  responseText: JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ cues }) } }] }),
});
const replyTranslations = (options, translations) => options.onload({
  status: 200,
  responseText: JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ translations }) } }] }),
});

// 1. Route & Video ID detection (desktop, m.youtube.com, and Shorts).
assert.equal(api.youtubeVideoId("https://www.youtube.com/watch?v=abcdefghijk"), "abcdefghijk");
assert.equal(api.youtubeVideoId("https://m.youtube.com/watch?v=abcdefghijk"), "abcdefghijk");
assert.equal(api.youtubeVideoId("https://www.youtube.com/shorts/abcdefghijk"), "abcdefghijk");
assert.equal(api.youtubeVideoId("https://m.youtube.com/shorts/abcdefghijk"), "abcdefghijk");
assert.equal(api.youtubeRouteInfo("https://m.youtube.com/watch?v=abcdefghijk").mode, "mobile-watch");
assert.equal(api.youtubeRouteInfo("https://www.youtube.com/shorts/abcdefghijk").mode, "shorts");
assert.equal(api.youtubeVideoId("https://vimeo.com/watch?v=abcdefghijk"), null);

// 2. Format-aware caption parsing (ASR offsets, scrolling-asr, karaoke, noise filter).
const raw = api.parseYoutubeCaptions(json3([
  event(0, 0, "Zero duration"),
  event(500, 300, "[Music]"),
  { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: "When", tOffsetMs: 0 }, { utf8: " we", tOffsetMs: 500 }, { utf8: " arrived", tOffsetMs: 1000 }] },
  event(3000, 1800, "we sat down."),
  event(7000, 1500, "Again."),
]));
assert.deepEqual(plain(raw), [
  { start: 1000, end: 1500, text: "When" },
  { start: 1500, end: 2000, text: "we" },
  { start: 2000, end: 3000, text: "arrived" },
  { start: 3000, end: 4800, text: "we sat down." },
  { start: 7000, end: 8500, text: "Again." },
]);
assert.equal(api.parseYoutubeCaptions(json3([event(1000, 2000, "- Really?\n- Yes!")]), false)[0].text, "- Really?\n- Yes!");
assert.equal(api.joinCaptionText(raw.slice(0, 4)), "When we arrived we sat down.");
assert.equal(api.joinCaptionText([{ text: "你好" }, { text: "世界" }]), "你好世界");
assert.throws(() => api.parseYoutubeCaptions("<html>error</html>"));

const karaokeTrack = api.parseYoutubeCaptionTrack(json3([
  { tStartMs: 1000, dDurationMs: 2000, wpWinPosId: 1, segs: [{ utf8: "furigana" }] },
  { tStartMs: 1000, dDurationMs: 2000, wpWinPosId: 3, segs: [{ utf8: "漢字" }] },
  { tStartMs: 3000, dDurationMs: 1500, wpWinPosId: 3, segs: [{ utf8: "漢字" }] },
]), false);
assert.equal(karaokeTrack.format, "karaoke");
assert.deepEqual(plain(karaokeTrack.fragments), [{ start: 1000, end: 4500, text: "漢字" }]);

// ASR display duration caps preserve inter-event pauses without breaking continuous speech.
const pausedAsr = api.parseYoutubeCaptions(json3([
  { tStartMs: 0, dDurationMs: 5000, segs: [{ utf8: "hello", tOffsetMs: 0 }, { utf8: " world", tOffsetMs: 400 }, { utf8: " today", tOffsetMs: 800 }] },
  { tStartMs: 3200, dDurationMs: 2000, segs: [{ utf8: "next", tOffsetMs: 0 }, { utf8: " one", tOffsetMs: 300 }] },
  { tStartMs: 4000, dDurationMs: 1500, segs: [{ utf8: "more", tOffsetMs: 0 }] },
]));
assert.ok(pausedAsr[2].end <= 1600);
assert.ok(pausedAsr[3].start - pausedAsr[2].end >= 1000);
assert.equal(pausedAsr[5].start - pausedAsr[4].end, 0);

// 3. Deterministic subtitle optimization & segmentation windows.
const optimized = api.optimizeSubtitles(raw, "en");
assert.deepEqual(plain(optimized), [
  { start: 1000, end: 4800, text: "When we arrived we sat down." },
  { start: 7000, end: 8500, text: "Again." },
]);

const longStream = Array.from({ length: 80 }, (_, i) => ({
  start: i * 1000 + (i >= 45 ? 1200 : 0),
  end: i * 1000 + 800 + (i >= 45 ? 1200 : 0),
  text: i === 44 ? "done." : `w${i}`,
}));
const windows = api.buildSegmentationWindows(longStream);
assert.equal(windows.length, 2);
assert.equal(windows[0].fragments.at(-1).text, "done.");

// 4. Reconcile AI segmentation: clamps, handles >1000ms pauses, balances long cues, rejects hallucinations.
const reconciled = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { s: 1000, e: 4800, t: "When we arrived, we sat down." },
      { s: 7000, e: 8500, t: "Again." },
    ],
  }),
  raw,
  "en",
);
assert.equal(reconciled.length, 2);
assert.equal(reconciled[0].text, "When we arrived, we sat down.");
assert.equal(reconciled[1].start, 7000);

// Cue erroneously spanning >1000ms silence splits cleanly using underlying spoken pauses rather than failing.
const pauseSpanReconciled = api.reconcileSegmentedCues(
  JSON.stringify({ cues: [{ s: 1000, e: 8500, t: "When we arrived we sat down. Again." }] }),
  raw,
  "en",
);
assert.equal(pauseSpanReconciled.length, 2);
assert.ok(pauseSpanReconciled[0].end <= 4800);
assert.ok(pauseSpanReconciled[1].start >= 7000);

// Hallucinated / wildly diverged text is rejected cleanly.
assert.throws(
  () => api.reconcileSegmentedCues(JSON.stringify({ cues: [{ s: 1000, e: 4800, t: "x" }] }), raw, "en"),
  /diverged/,
);

// 5. Track selection, caption URLs, and native bilingual synthesis.
const videoId = "abcdefghijk";
const baseUrl = `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr`;
const track = { baseUrl, languageCode: "en", kind: "asr", vssId: "a.en" };
const zhTwTrack = { baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=zh-TW`, languageCode: "zh-TW", kind: "", vssId: ".zh-TW" };
const snapshot = { videoId, tracks: [track, zhTwTrack], audioUrls: [`${baseUrl}&pot=tok1`], observedUrls: [] };

assert.equal(api.selectYoutubeTrack(snapshot, "zh-TW"), track);
assert.equal(api.selectTargetYoutubeTrack(snapshot, track, "zh-TW"), zhTwTrack);
assert.equal(api.selectTargetYoutubeTrack(snapshot, track, "zh-TW", true), null);
assert.equal(new URL(api.youtubeCaptionUrl(track, snapshot)).searchParams.get("pot"), "tok1");
assert.throws(() => api.youtubeCaptionUrl({ ...track, baseUrl: `${baseUrl}&tlang=fr` }, snapshot), /Invalid/);

const merged = api.mergeBilingualCaptions(raw.slice(0, 4), [
  { start: 1000, end: 2900, text: "當我們到達時，" },
  { start: 2900, end: 4800, text: "便坐了下來。" },
], true, "en");
assert.equal(merged[0].text, "When we arrived we sat down.");
assert.equal(merged[0].translation, "當我們到達時， 便坐了下來。");

// 6. Smart Context default OFF & privacy check.
delete storage["youtube-preferences-v1"];
assert.equal(api.loadSubtitlePreferences().smartContext, false);

const noCtxHandle = api.requestSubtitleTranslation({
  cues: ["Hello world."],
  contextBefore: ["Intro"],
  contextAfter: ["Next"],
  videoTitle: "Secret Video Title",
  videoSummary: "Secret Summary",
  smartContext: false,
}, settings);
const noCtxReq = JSON.parse(transport.options.data);
assert.ok(!noCtxReq.messages[0].content.includes("Secret Video Title"));
assert.ok(!noCtxReq.messages[0].content.includes("Secret Summary"));
assert.ok(noCtxReq.messages[1].content.includes("contextBefore"));
noCtxHandle.abort();
await assert.rejects(noCtxHandle.promise, { name: "AbortError" });

const withCtxHandle = api.requestSubtitleTranslation({
  cues: ["Hello world."],
  videoTitle: "Physics Lecture",
  videoSummary: "Quantum entanglement overview.",
  smartContext: true,
}, settings);
const withCtxReq = JSON.parse(transport.options.data);
assert.ok(withCtxReq.messages[0].content.includes("Physics Lecture"));
assert.ok(withCtxReq.messages[0].content.includes("Quantum entanglement overview."));
withCtxHandle.abort();
await assert.rejects(withCtxHandle.promise, { name: "AbortError" });

// 7. Decoupled 2-stage queue: AI segmentation -> small-batch translation, invalid segmentation fallback, caching, seek cancel, error retry.
const makeSession = (frags, smart = true, smartContext = false) => ({
  video: { currentTime: 1.5, playbackRate: 1 },
  player: { classList: { contains: () => false } },
  rawFragments: frags,
  cues: api.optimizeSubtitles(frags, "en").map((c) => ({ ...c, done: false, failed: false })),
  windows: api.buildSegmentationWindows(frags),
  automatic: true,
  preSegmented: false,
  sourceLanguage: "en",
  videoTitle: "My Talk",
  videoSummary: "",
  summaryAttempted: false,
  settings,
  preferences: { smart, smartContext },
  generation: 0,
  running: false,
  controller: new AbortController(),
});

delete storage["youtube-cache-v1"];
const twoStageSession = makeSession(raw.slice(0, 4), true, false);
api.setSession(twoStageSession);
const runPromise = api.pumpSubtitleQueue(twoStageSession);
// Stage A: AI segmentation request arrives first
assert.ok(transport.options.data.includes("segmentation"));
replySegmentation(transport.options, [{ s: 1000, e: 4800, t: "When we arrived, we sat down." }]);
for (let i = 0; i < 15; i++) await Promise.resolve();
// Stage B: Cue translation arrives next
const transReq = JSON.parse(transport.options.data);
assert.ok(transReq.messages[1].content.includes("When we arrived, we sat down."));
replyTranslations(transport.options, ["我們到達後便坐下。"]);
await runPromise;
assert.equal(twoStageSession.windows[0].done, true);
assert.equal(twoStageSession.cues[0].done, true);
assert.equal(twoStageSession.cues[0].translation, "我們到達後便坐下。");

// Replaying cached session hits both segmentation & translation caches without calling API.
const reqCountAfter = transport.history.length;
const cachedSession = makeSession(raw.slice(0, 4), true, false);
api.setSession(cachedSession);
await api.pumpSubtitleQueue(cachedSession);
assert.equal(transport.history.length, reqCountAfter);
assert.equal(cachedSession.cues[0].translation, "我們到達後便坐下。");

// Invalid segmentation falls back gracefully to baseline cues and still translates!
delete storage["youtube-cache-v1"];
const fbFrags = raw.slice(0, 4).map((f) => ({ ...f, start: f.start + 100, end: f.end + 100 }));
const fallbackSession = makeSession(fbFrags, true, false);
api.setSession(fallbackSession);
const fbRun = api.pumpSubtitleQueue(fallbackSession);
replySegmentation(transport.options, [{ s: 1100, e: 4900, t: "x" }]); // fails coverage check -> marks win.failed
for (let i = 0; i < 15; i++) await Promise.resolve();
assert.equal(fallbackSession.windows[0].failed, true);
replyTranslations(transport.options, ["我們到達後便坐下（基線）。"]);
await fbRun;
assert.equal(fallbackSession.cues[0].done, true);
assert.equal(fallbackSession.cues[0].translation, "我們到達後便坐下（基線）。");

// Cancelled seek drops late response.
delete storage["youtube-cache-v1"];
const seeking = makeSession(raw.slice(0, 4), false, false);
api.setSession(seeking);
const inFlight = api.pumpSubtitleQueue(seeking);
const late = transport.options;
api.cancelSubtitleRequest(seeking);
seeking.video.currentTime = 1000;
replyTranslations(late, ["不應套用的舊譯文"]);
await inFlight;
assert.equal(seeking.cues[0].done, false);

// Provider error schedules backoff retry and redacts secrets.
delete storage["youtube-cache-v1"];
const failing = { ...makeSession(raw.slice(0, 3), false, false), retryBaseMs: 20 };
api.setSession(failing);
const failRun = api.pumpSubtitleQueue(failing);
transport.options.onload({ status: 401, responseText: '{"error":{"message":"bad synthetic-subtitle-secret"}}' });
await failRun;
assert.equal(failing.cues[0].failed, true);
assert.equal(failing.retryCount, 1);
assert.doesNotMatch(failing.error.message, /synthetic-subtitle-secret/);

// 8. Auto-start skips same-language Chinese videos unless forceAi is enabled.
{
  const zhSnapshot = { videoId, tracks: [{ baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=zh-CN`, languageCode: "zh-CN", kind: "", vssId: ".zh-CN" }] };
  const autoCalls = [];
  const sandbox = vm.runInNewContext(
    `${readFileSync(new URL("../src/shared/utils.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/config.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/jobs.js", import.meta.url), "utf8")}
    ({ startYoutubeSubtitles, getSession: () => subtitleSession, setView: (v) => { subtitleView = v; } })`,
    {
      AbortController, URL, clearTimeout, setTimeout,
      GM_getValue: (_k, d) => d,
      loadSettings: () => settings,
      requireReadySettings: (s) => s,
      youtubeVideoId: () => videoId,
      youtubeRouteInfo: () => ({ videoId, mode: "watch" }),
      captionBridgeRequest: async (action) => action === "snapshot" ? zhSnapshot : null,
      selectYoutubeTrack: api.selectYoutubeTrack,
      selectTargetYoutubeTrack: api.selectTargetYoutubeTrack,
      sameLanguage: api.sameLanguage,
      setSubtitleStatus() {},
      cancelledError: () => Object.assign(new Error("cancelled"), { name: "AbortError" }),
      requestSubtitleTranslation: () => { autoCalls.push(1); return { promise: Promise.resolve([]), abort() {} }; },
    },
  );
  sandbox.setView({
    player: { classList: { add() {}, remove() {}, contains: () => false }, style: {} },
    video: { currentTime: 0, playbackRate: 1, paused: true, addEventListener() {}, removeEventListener() {} },
    trigger: { dataset: {} }, toggle: { textContent: "", setAttribute() {} }, status: { dataset: {} },
    retry: {}, captions: {}, source: {}, translation: {}, host: { dataset: {} },
    preferences: { enabled: true, smart: true, smartContext: false, forceAi: false, translationOnly: false },
  });
  await sandbox.startYoutubeSubtitles(true);
  assert.equal(sandbox.getSession(), null);
  assert.equal(autoCalls.length, 0);
}

api.setSession(null);
void context;
console.log("YouTube subtitle checks passed");
