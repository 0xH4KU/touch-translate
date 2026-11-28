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

// 2. Format-aware caption parsing & scrolling-ASR accumulation (exact YouTube timestamps).
const raw = api.parseYoutubeCaptions(json3([
  event(0, 0, "Zero duration"),
  event(500, 300, "[Music]"),
  { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: "When", tOffsetMs: 0 }, { utf8: " we", tOffsetMs: 420 }, { utf8: " arrived", tOffsetMs: 840 }] },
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

// Scrolling-ASR parser accumulates across events and extends end with aAppend:1 instead of truncating early.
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

// Auto-synced non-ASR tracks (automatic=false) with per-word tOffsetMs preserve word onset times.
const autoSyncedNonAsr = api.parseYoutubeCaptions(json3([
  { tStartMs: 1000, dDurationMs: 4000, segs: [{ utf8: "Hello", tOffsetMs: 0 }, { utf8: " world", tOffsetMs: 2200 }] },
]), false);
assert.equal(autoSyncedNonAsr.length, 2);
assert.equal(autoSyncedNonAsr[0].start, 1000);
assert.equal(autoSyncedNonAsr[1].start, 3200);

// 3. 2-pass local optimizer (1000ms silence hard boundary + target range rebalancing + exact timestamps).
const optimized = api.optimizeSubtitles(raw, "en");
assert.deepEqual(plain(optimized), [
  { start: 1000, end: 4300, text: "When we arrived we sat down." },
  { start: 7000, end: 8500, text: "Again." },
]);

// Rebalancing merges brief fragments (<11 words) without crossing >1000ms silences.
const rebalanced = api.optimizeSubtitles([
  { start: 0, end: 600, text: "We went" },
  { start: 600, end: 1300, text: "to the park" },
  { start: 1300, end: 2100, text: "and saw a dog." },
  { start: 3500, end: 4800, text: "After the silence." },
], "en");
assert.deepEqual(plain(rebalanced), [
  { start: 0, end: 2100, text: "We went to the park and saw a dog." },
  { start: 3500, end: 4800, text: "After the silence." },
]);

// Complete sentences >= 1000ms stay separate even when under 11 words.
const separateSentences = api.optimizeSubtitles([
  { start: 1000, end: 2500, text: "Moses had died." },
  { start: 2500, end: 4200, text: "I thought so." },
], "en");
assert.equal(separateSentences.length, 2);

// Quality check triggers pause-word split when >20% of cues exceed 250 chars.
const hugeRun = Array.from({ length: 22 }, (_, i) => ({
  start: i * 1000,
  end: i * 1000 + 950,
  text: i === 8 ? "because" : "supercalifragilisticexpialidociousword",
}));
const qualitySplit = api.optimizeSubtitles(hugeRun, "en");
assert.ok(qualitySplit.length >= 2);

// 4. Timestamp-locked AI segmentation reconciliation (JSON [{s,e,t}], VTT fallback, 250ms snap, hallucination rejection).
const aiSegFrags = [
  { start: 134200, end: 134760, text: "Moses" },
  { start: 134760, end: 136160, text: "had died" },
  { start: 136160, end: 136270, text: "I" },
  { start: 136280, end: 138160, text: "thought so" },
];
const reconciledJson = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { s: 134200, e: 136160, t: "Moses had died." },
      { s: 136160, e: 138160, t: "I thought so." },
    ],
  }),
  aiSegFrags,
  "en",
);
assert.deepEqual(plain(reconciledJson), [
  { start: 134200, end: 136160, text: "Moses had died." },
  { start: 136160, end: 138160, text: "I thought so." },
]);

// Minor <=250ms drift snaps strictly to YouTube's real start/end; simplified VTT fallback also works.
const reconciledVtt = api.reconcileSegmentedCues(
  "WEBVTT\n\n134240 --> 136100\nMoses had died.\n\n136180 --> 138150\nI thought so.",
  aiSegFrags,
  "en",
);
assert.deepEqual(plain(reconciledVtt), [
  { start: 134200, end: 136160, text: "Moses had died." },
  { start: 136160, end: 138160, text: "I thought so." },
]);

// Hallucinated timestamps (>250ms off real YouTube boundaries) and wildly diverged text are rejected.
assert.throws(
  () => api.reconcileSegmentedCues(JSON.stringify({ cues: [{ s: 135500, e: 138160, t: "Moses had died. I thought so." }] }), aiSegFrags, "en"),
  /timestamp/,
);
assert.throws(
  () => api.reconcileSegmentedCues(JSON.stringify({ cues: [{ s: 134200, e: 138160, t: "x" }] }), aiSegFrags, "en"),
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

// 7. 2-stage queue (AI [{s,e,t}] segmentation -> translation, playback pause/resume, fallback, caching, seek cancel, error retry).
const makeSession = (frags, { currentTime = 1.5, paused = true, smart = true, smartContext = false } = {}) => {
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

// Playing video pauses during urgent AI segmentation + urgent cue translation, then auto-resumes.
delete storage["youtube-cache-v1"];
const twoStageSession = makeSession(raw.slice(0, 4), { currentTime: 1.2, paused: false, smart: true });
api.setSession(twoStageSession);
const runPromise = api.pumpSubtitleQueue(twoStageSession);
assert.equal(twoStageSession.video.paused, true);
assert.ok(transport.options.data.includes("youtube_segmentation"));
replySegmentation(transport.options, [{ s: 1000, e: 4300, t: "When we arrived, we sat down." }]);
for (let i = 0; i < 15; i++) await Promise.resolve();
// Must still be paused while urgent segmented cue translates!
assert.equal(twoStageSession.video.paused, true);
const transReq = JSON.parse(transport.options.data);
assert.ok(transReq.messages[1].content.includes("When we arrived, we sat down."));
replyTranslations(transport.options, ["我們到達後便坐下。"]);
await runPromise;
assert.equal(twoStageSession.cues[0].done, true);
assert.equal(twoStageSession.cues[0].translation, "我們到達後便坐下。");
assert.equal(twoStageSession.video.paused, false);
assert.equal(twoStageSession.video.playCount, 1);

// Replaying cached session hits both segmentation & translation caches with zero API calls and zero pauses.
const reqCountAfter = transport.history.length;
const cachedSession = makeSession(raw.slice(0, 4), { currentTime: 1.2, paused: false, smart: true });
api.setSession(cachedSession);
await api.pumpSubtitleQueue(cachedSession);
assert.equal(transport.history.length, reqCountAfter);
assert.equal(cachedSession.cues[0].translation, "我們到達後便坐下。");
assert.equal(cachedSession.video.pauseCount, 0);

// Invalid AI segmentation falls back gracefully to local Read Frog baseline and still translates & resumes.
delete storage["youtube-cache-v1"];
const fbFrags = raw.slice(0, 4).map((f) => ({ ...f, start: f.start + 100, end: f.end + 100 }));
const fallbackSession = makeSession(fbFrags, { currentTime: 1.2, paused: false, smart: true });
api.setSession(fallbackSession);
const fbRun = api.pumpSubtitleQueue(fallbackSession);
replySegmentation(transport.options, [{ s: 999999, e: 9999999, t: "bad timestamp" }]);
for (let i = 0; i < 15; i++) await Promise.resolve();
assert.ok(fallbackSession.failedSegmentStarts.has(fbFrags[0].start));
replyTranslations(transport.options, ["我們到達後便坐下（基線）。"]);
await fbRun;
assert.equal(fallbackSession.cues[0].done, true);
assert.equal(fallbackSession.cues[0].translation, "我們到達後便坐下（基線）。");
assert.equal(fallbackSession.video.paused, false);

// Smart segmentation OFF skips AI segmentation and translates baseline directly.
delete storage["youtube-cache-v1"];
const directFrags = [{ start: 1000, end: 3000, text: "Direct baseline cue." }];
const directSession = makeSession(directFrags, { currentTime: 1.2, paused: false, smart: false });
api.setSession(directSession);
const directRun = api.pumpSubtitleQueue(directSession);
assert.ok(transport.options.data.includes("youtube_subtitle_translations"));
replyTranslations(transport.options, ["直接基線譯文。"]);
await directRun;
assert.equal(directSession.cues[0].translation, "直接基線譯文。");
assert.equal(directSession.video.paused, false);

// User-paused video stays paused; background prefetch (>1500ms ahead) never pauses playback.
delete storage["youtube-cache-v1"];
const prefetchSession = makeSession([{ start: 6000, end: 8000, text: "Future cue only." }], { currentTime: 0.5, paused: false, smart: false });
api.setSession(prefetchSession);
const prefetchRun = api.pumpSubtitleQueue(prefetchSession);
assert.equal(prefetchSession.video.paused, false);
assert.equal(prefetchSession.video.pauseCount, 0);
replyTranslations(transport.options, ["稍後出現。"]);
await prefetchRun;

delete storage["youtube-cache-v1"];
const userPaused = makeSession([{ start: 1000, end: 3000, text: "Paused by user." }], { currentTime: 1.2, paused: true, smart: false });
api.setSession(userPaused);
const pausedRun = api.pumpSubtitleQueue(userPaused);
replyTranslations(transport.options, ["手動暫停中。"]);
await pausedRun;
assert.equal(userPaused.video.paused, true);
assert.equal(userPaused.video.playCount, 0);

// Cancelled seek drops late response.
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

// Provider error schedules backoff retry, redacts secrets, and resumes paused playback.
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
