import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHarness, cacheSettings } from "./fixtures.mjs";

const { youtubeApi: api, context, transport, storage } = createHarness();
const plain = (value) => JSON.parse(JSON.stringify(value));
const settings = api.cleanSettings({ ...cacheSettings, apiFormat: "chat-completions", apiKey: "synthetic-subtitle-secret" });
const json3 = (events) => JSON.stringify({ events });
const event = (start, duration, text, extra = {}) => ({ tStartMs: start, dDurationMs: duration, segs: [{ utf8: text }], ...extra });
const replyVtt = (options, cues) => options.onload({
  status: 200,
  responseText: JSON.stringify({
    choices: [{
      finish_reason: "stop",
      message: { content: `WEBVTT\n\n${cues.map((c) => `${c.s} --> ${c.e}\n${c.t}`).join("\n\n")}` },
    }],
  }),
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

// 2. Pre-timing inline noise filtering + format-aware parsing (trailing ♪ / [Music] never truncate spoken dDurationMs).
const raw = api.parseYoutubeCaptions(json3([
  event(0, 0, "Zero duration"),
  event(500, 300, "[Music]"),
  {
    tStartMs: 1000,
    dDurationMs: 2000,
    segs: [
      { utf8: "[Speaker 1] When", tOffsetMs: 0 },
      { utf8: " we (laughs)", tOffsetMs: 420 },
      { utf8: " arrived", tOffsetMs: 840 },
      { utf8: " ♪", tOffsetMs: 1100 },
    ],
  },
  event(2500, 1800, "we sat down."),
  event(7000, 1500, "Again."),
]));
assert.deepEqual(plain(raw), [
  { start: 1000, end: 1420, text: "When" },
  { start: 1420, end: 1840, text: "we" },
  { start: 1840, end: 2500, text: "arrived" },
  { start: 2500, end: 4300, text: "we sat down." },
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

const scrollingTrack = api.parseYoutubeCaptionTrack(json3([
  { tStartMs: 0, dDurationMs: 2000, wWinId: 1, segs: [{ utf8: "Hello", tOffsetMs: 0 }, { utf8: " world.", tOffsetMs: 500 }] },
  { tStartMs: 1800, dDurationMs: 900, wWinId: 1, aAppend: 1, segs: [{ utf8: "\n" }] },
  { tStartMs: 3000, dDurationMs: 1200, wWinId: 1, segs: [{ utf8: "Next", tOffsetMs: 0 }] },
  { tStartMs: 4200, dDurationMs: 1500, wWinId: 1, aAppend: 1, segs: [{ utf8: " line.", tOffsetMs: 0 }] },
]), true, "en");
assert.equal(scrollingTrack.format, "scrolling-asr");
assert.deepEqual(plain(scrollingTrack.scrollingCues), [
  { start: 0, end: 2700, text: "Hello world." },
  { start: 3000, end: 5700, text: "Next line." },
]);

// 3. 2-pass Read Frog-style optimizer: rebalances consecutive short sentences (<11 words) smoothly without crossing >1000ms silences.
const optimized = api.optimizeSubtitles(raw, "en");
assert.deepEqual(plain(optimized), [
  { start: 1000, end: 4300, text: "When we arrived we sat down." },
  { start: 7000, end: 8500, text: "Again." },
]);

const rebalancedShortSentences = api.optimizeSubtitles([
  { start: 1000, end: 2100, text: "Moses had died." },
  { start: 2100, end: 3800, text: "I thought the story was about him." },
  { start: 5500, end: 7000, text: "After the long pause." },
], "en");
assert.deepEqual(plain(rebalancedShortSentences), [
  { start: 1000, end: 3800, text: "Moses had died. I thought the story was about him." },
  { start: 5500, end: 7000, text: "After the long pause." },
]);

const hugeRun = Array.from({ length: 22 }, (_, i) => ({
  start: i * 1000,
  end: i * 1000 + 950,
  text: i === 8 ? "because" : "supercalifragilisticexpialidociousword",
}));
assert.ok(api.optimizeSubtitles(hugeRun, "en").length >= 2);

// 4. Simplified-VTT AI segmentation (plainText mode, mid-fragment split tolerance, out-of-window rejection).
const segHandle = api.requestAiSegmentation(
  [{ start: 1000, end: 2500, text: "hello world" }],
  "en",
  settings,
);
const segReqPayload = JSON.parse(transport.options.data);
assert.equal("response_format" in segReqPayload, false);
segHandle.abort();
await assert.rejects(segHandle.promise, { name: "AbortError" });

const aiSegFrags = [
  { start: 10000, end: 14500, text: "first long multiword clause and then second long multiword clause" },
  { start: 16000, end: 18000, text: "after a clear silence" },
];
// Splitting inside a multi-word fragment (12200 is not an exact start/end) is accepted cleanly instead of silently failing!
const midSplitVtt = api.reconcileSegmentedCues(
  "WEBVTT\n\n10000 --> 12200\nFirst long multiword clause, and then second long multiword clause?\n\n12200 --> 14500\nWait let me add enough words so rebalance keeps them separate right here!\n\n16000 --> 18000\nAfter a clear silence.",
  [
    { start: 10000, end: 14500, text: "first long multiword clause and then second long multiword clause wait let me add enough words so rebalance keeps them separate right here" },
    { start: 16000, end: 18000, text: "after a clear silence" },
  ],
  "en",
);
assert.equal(midSplitVtt.length, 3);
assert.equal(midSplitVtt[0].start, 10000);
assert.equal(midSplitVtt[0].end, 12200);
assert.equal(midSplitVtt[1].start, 12200);
assert.equal(midSplitVtt[1].end, 14500);
assert.equal(midSplitVtt[2].start, 16000);

// Out-of-window hallucinated timestamps and wildly diverged text are rejected cleanly.
assert.throws(
  () => api.reconcileSegmentedCues("WEBVTT\n\n90000 --> 95000\nHello world.", aiSegFrags, "en"),
  /outside the window/,
);
assert.throws(
  () => api.reconcileSegmentedCues("WEBVTT\n\n10000 --> 18000\nx", aiSegFrags, "en"),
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
  { start: 1000, end: 2500, text: "當我們到達時，" },
  { start: 2500, end: 4300, text: "便坐了下來。" },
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

// 7. Concurrent segmentation + parallel 5-cue translation batches + initial-only playback hold (never pauses mid-video).
const makeSession = (frags, { currentTime = 1.2, paused = true, smart = true, smartContext = false } = {}) => {
  const video = {
    currentTime,
    playbackRate: 1,
    paused,
    ended: false,
    pauseCount: 0,
    playCount: 0,
    pause() { this.paused = true; this.pauseCount += 1; },
    play() { this.paused = false; this.playCount += 1; return Promise.resolve(); },
  };
  return {
    video,
    player: { classList: { contains: () => false } },
    rawFragments: frags,
    scrollingFragments: frags,
    cues: api.optimizeSubtitles(frags, "en").map((c) => ({ ...c, done: false, failed: false })),
    segmentedStarts: new Set(),
    failedSegmentStarts: new Set(),
    translatePromises: new Set(),
    activeRequests: new Set(),
    segmentPromise: null,
    automatic: true,
    preSegmented: false,
    sourceLanguage: "en",
    videoTitle: "My Talk",
    videoSummary: "",
    transcriptHash: smartContext ? "stable-transcript-hash" : "",
    summaryAttempted: false,
    pauseWaitTimer: null,
    pausedForTranslation: false,
    resumingForTranslation: false,
    settings,
    preferences: { smart, smartContext },
    generation: 0,
    running: false,
    controller: new AbortController(),
  };
};

delete storage["youtube-cache-v1"];
const twoStageSession = makeSession(raw.slice(0, 4), { currentTime: 1.2, paused: false, smart: true });
api.setSession(twoStageSession);
const runPromise = api.pumpSubtitleQueue(twoStageSession);
assert.equal(twoStageSession.video.paused, true);
assert.ok(transport.options.data.includes("Re-segment these subtitles"));
replyVtt(transport.options, [{ s: 1000, e: 4300, t: "When we arrived, we sat down." }]);
for (let i = 0; i < 15; i++) await Promise.resolve();
assert.equal(twoStageSession.video.paused, true);
replyTranslations(transport.options, ["我們到達後便坐下。"]);
await runPromise;
assert.equal(twoStageSession.cues[0].translation, "我們到達後便坐下。");
assert.equal(twoStageSession.video.paused, false);
assert.equal(twoStageSession.video.playCount, 1);
assert.equal(twoStageSession.awaitingInitialReady, false);

// Subsequent mid-playback cues NEVER re-pause the video once initial buffer gate cleared!
twoStageSession.cues.push({ start: 10000, end: 12000, text: "Mid-video uncached cue.", done: false, failed: false });
twoStageSession.segmentedStarts.add(10000);
twoStageSession.video.currentTime = 9.8;
const midPlayRun = api.pumpSubtitleQueue(twoStageSession);
assert.equal(twoStageSession.video.paused, false);
assert.equal(twoStageSession.video.pauseCount, 1);
replyTranslations(transport.options, ["播放途中不暫停的字幕。"]);
await midPlayRun;
assert.equal(twoStageSession.cues[1].translation, "播放途中不暫停的字幕。");

// Parallel 5-cue batch dispatch: 8 cues within 30s lookahead fire 2 concurrent batches simultaneously!
delete storage["youtube-cache-v1"];
const eightCues = Array.from({ length: 8 }, (_, i) => ({
  start: 1000 + i * 2500,
  end: 3000 + i * 2500,
  text: `Independent long sentence number ${i} with plenty of words so optimizer keeps each cue distinct.`,
}));
const parallelSession = makeSession(eightCues, { currentTime: 0.5, paused: true, smart: false });
api.setSession(parallelSession);
const beforeCount = transport.history.length;
const parallelRun = api.pumpSubtitleQueue(parallelSession);
const inFlightBatches = transport.history.slice(beforeCount);
assert.equal(inFlightBatches.length, 2);
replyTranslations(inFlightBatches[0], ["譯1", "譯2", "譯3", "譯4", "譯5"]);
replyTranslations(inFlightBatches[1], ["譯6", "譯7", "譯8"]);
await parallelRun;
assert.equal(parallelSession.cues[0].translation, "譯1");
assert.equal(parallelSession.cues[7].translation, "譯8");

// Invalid AI segmentation falls back cleanly to local baseline and still translates & resumes.
delete storage["youtube-cache-v1"];
const fbFrags = raw.slice(0, 4).map((f) => ({ ...f, start: f.start + 200, end: f.end + 200 }));
const fallbackSession = makeSession(fbFrags, { currentTime: 1.4, paused: false, smart: true });
api.setSession(fallbackSession);
const fbRun = api.pumpSubtitleQueue(fallbackSession);
transport.options.onload({
  status: 200,
  responseText: JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "not valid vtt at all" } }] }),
});
for (let i = 0; i < 15; i++) await Promise.resolve();
assert.ok(fallbackSession.failedSegmentStarts.has(fbFrags[0].start));
replyTranslations(transport.options, ["基線譯文。"]);
await fbRun;
assert.equal(fallbackSession.cues[0].translation, "基線譯文。");
assert.equal(fallbackSession.video.paused, false);

// Cancelled seek drops late response; provider error redacts secrets and resumes playback.
delete storage["youtube-cache-v1"];
const seeking = makeSession(raw.slice(0, 4), { currentTime: 1.5, paused: true, smart: false });
api.setSession(seeking);
const inFlight = api.pumpSubtitleQueue(seeking);
const late = transport.options;
api.cancelSubtitleRequest(seeking);
seeking.video.currentTime = 1000;
replyTranslations(late, ["不應套用的舊譯文"]);
await inFlight;
assert.equal(seeking.cues[0].done, false);

delete storage["youtube-cache-v1"];
const failing = { ...makeSession(raw.slice(0, 3), { currentTime: 1.0, paused: false, smart: false }), retryBaseMs: 20 };
api.setSession(failing);
const failRun = api.pumpSubtitleQueue(failing);
assert.equal(failing.video.paused, true);
transport.options.onload({ status: 401, responseText: '{"error":{"message":"bad synthetic-subtitle-secret"}}' });
await failRun;
assert.equal(failing.cues[0].failed, true);
assert.equal(failing.retryCount, 1);
assert.equal(failing.video.paused, false);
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
    retry: {}, captions: {}, source: {}, translation: { dataset: {} }, host: { dataset: {} },
    preferences: { enabled: true, smart: true, smartContext: false, forceAi: false, translationOnly: false },
  });
  await sandbox.startYoutubeSubtitles(true);
  assert.equal(sandbox.getSession(), null);
  assert.equal(autoCalls.length, 0);
}

api.setSession(null);
void context;
console.log("YouTube subtitle checks passed");
