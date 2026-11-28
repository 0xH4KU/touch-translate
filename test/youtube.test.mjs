import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHarness, cacheSettings } from "./fixtures.mjs";

const { youtubeApi: api, context, transport, storage } = createHarness();
const plain = (value) => JSON.parse(JSON.stringify(value));
const settings = api.cleanSettings({ ...cacheSettings, apiFormat: "chat-completions", apiKey: "synthetic-subtitle-secret" });
const json3 = (events) => JSON.stringify({ events });
const event = (start, duration, text, extra = {}) => ({ tStartMs: start, dDurationMs: duration, segs: [{ utf8: text }], ...extra });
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

// 2. Format-aware caption parsing (uniform ASR word caps, intra-event pauses, karaoke, noise filter).
const raw = api.parseYoutubeCaptions(json3([
  event(0, 0, "Zero duration"),
  event(500, 300, "[Music]"),
  { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: "When", tOffsetMs: 0 }, { utf8: " we", tOffsetMs: 420 }, { utf8: " arrived", tOffsetMs: 840 }] },
  event(1400, 100, ""), // ignored empty
  { tStartMs: 1450, dDurationMs: 0, segs: [{ utf8: "ignored" }] },
  event(1500, 1800, "we sat down."),
  event(7000, 1500, "Again."),
].slice(0, 3).concat([
  event(2500, 1800, "we sat down."),
  event(7000, 1500, "Again."),
])));
assert.deepEqual(plain(raw), [
  { start: 1000, end: 1420, text: "When" },
  { start: 1420, end: 1840, text: "we" },
  { start: 1840, end: 2365, text: "arrived" },
  { start: 2500, end: 3760, text: "we sat down." },
  { start: 7000, end: 7450, text: "Again." },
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

// Intra-event pauses inside a single YouTube event are exposed instead of flattened to 0ms, while continuous speech merges cleanly.
const intraEventTrack = api.parseYoutubeCaptionTrack(json3([
  {
    tStartMs: 0,
    dDurationMs: 5000,
    segs: [
      { utf8: "Wait", tOffsetMs: 0 },
      { utf8: " a", tOffsetMs: 250 },
      { utf8: " second", tOffsetMs: 450 },
      { utf8: " Look", tOffsetMs: 2200 },
      { utf8: " over", tOffsetMs: 2550 },
      { utf8: " there", tOffsetMs: 2900 },
    ],
  },
  { tStartMs: 3350, dDurationMs: 2000, segs: [{ utf8: "right", tOffsetMs: 0 }, { utf8: " now", tOffsetMs: 300 }] },
]));
const intraGrouped = api.optimizeSubtitles(intraEventTrack.fragments, "en");
assert.deepEqual(plain(intraGrouped.map((c) => c.text)), [
  "Wait a second",
  "Look over there right now",
]);
assert.ok(intraGrouped[0].end <= 1050);
assert.equal(intraGrouped[1].start, 2200);

// Spoken aAppend:1, single-piece multi-word ASR cap, and standalone punctuation attachment.
const appendAndCap = api.parseYoutubeCaptions(json3([
  { tStartMs: 0, dDurationMs: 5000, segs: [{ utf8: "thank you", tOffsetMs: 0 }] },
  { tStartMs: 1000, dDurationMs: 500, aAppend: 1, segs: [{ utf8: "\n" }] },
  { tStartMs: 3000, dDurationMs: 1200, aAppend: 1, segs: [{ utf8: "next", tOffsetMs: 0 }, { utf8: ".", tOffsetMs: 450 }] },
]));
assert.deepEqual(plain(appendAndCap), [
  { start: 0, end: 840, text: "thank you" },
  { start: 3000, end: 3870, text: "next." },
]);

// Auto-synced non-ASR tracks (automatic=false) with per-word tOffsetMs preserve word onset times.
const autoSyncedNonAsr = api.parseYoutubeCaptions(json3([
  { tStartMs: 1000, dDurationMs: 4000, segs: [{ utf8: "Hello", tOffsetMs: 0 }, { utf8: " world", tOffsetMs: 2200 }] },
]), false);
assert.equal(autoSyncedNonAsr.length, 2);
assert.equal(autoSyncedNonAsr[0].start, 1000);
assert.equal(autoSyncedNonAsr[1].start, 3200);

// 3. Local acoustic breath-phrase segmentation & reading-tail smoothing.
const optimized = api.optimizeSubtitles(raw, "en");
assert.deepEqual(plain(optimized), [
  { start: 1000, end: 3760, text: "When we arrived we sat down." },
  { start: 7000, end: 7450, text: "Again." },
]);

// Hard pause (>=450ms) isolates 1-word exclamations instead of pulling the next sentence early; contiguous words (<=180ms) merge cleanly.
const pauseIsolated = api.optimizeSubtitles([
  { start: 0, end: 420, text: "Yeah" },
  { start: 1400, end: 1800, text: "let's" },
  { start: 1800, end: 2200, text: "go" },
  { start: 2200, end: 2600, text: "now" },
], "en");
assert.deepEqual(plain(pauseIsolated), [
  { start: 0, end: 420, text: "Yeah" },
  { start: 1400, end: 2600, text: "let's go now" },
]);

const contiguousSingle = api.optimizeSubtitles([
  { start: 1000, end: 1200, text: "I" },
  { start: 1320, end: 1650, text: "really" },
  { start: 1650, end: 2000, text: "think" },
  { start: 2000, end: 2350, text: "so" },
], "en");
assert.deepEqual(plain(contiguousSingle), [
  { start: 1000, end: 2350, text: "I really think so" },
]);

// Prosodic English split at breath pause & clause starter without dangling articles.
const prosodic = api.optimizeSubtitles([
  { start: 0, end: 400, text: "We" },
  { start: 400, end: 800, text: "went" },
  { start: 800, end: 1200, text: "to" },
  { start: 1200, end: 1500, text: "the" },
  { start: 1500, end: 1900, text: "park" },
  { start: 2200, end: 2550, text: "and" },
  { start: 2550, end: 2950, text: "saw" },
  { start: 2950, end: 3350, text: "a" },
  { start: 3350, end: 3750, text: "dog" },
], "en");
assert.deepEqual(plain(prosodic), [
  { start: 0, end: 1900, text: "We went to the park" },
  { start: 2200, end: 3750, text: "and saw a dog" },
]);

// Japanese bunsetsu particle splitting avoids breaking after の and breaks naturally on は/て/けど.
const jpFrags = [
  { start: 0, end: 500, text: "私の" },
  { start: 500, end: 1000, text: "友達は" },
  { start: 1000, end: 1500, text: "昨日" },
  { start: 1500, end: 2100, text: "東京に" },
  { start: 2100, end: 2700, text: "行って" },
  { start: 2700, end: 3300, text: "すごく" },
  { start: 3300, end: 3900, text: "楽しかった" },
  { start: 3900, end: 4400, text: "ですよ" },
];
const jpGrouped = api.optimizeSubtitles(jpFrags, "ja");
assert.ok(jpGrouped.length >= 2);
assert.ok(!jpGrouped[0].text.endsWith("の"));
assert.equal(jpGrouped[0].start, 0);
assert.equal(jpGrouped.at(-1).end, 4400);

// Long continuous stream splits within MAX_CUE_DURATION_MS and reading-tail smoothing stays non-overlapping & idempotent.
const longContinuous = Array.from({ length: 16 }, (_, i) => ({
  start: i * 500,
  end: i * 500 + 480,
  text: `word${i}`,
}));
const splitLong = api.optimizeSubtitles(longContinuous, "en");
assert.ok(splitLong.length >= 2);
assert.ok(splitLong.every((c) => c.end - c.start <= 4600));

const smoothedOnce = api.finalizeSubtitleCues([
  { start: 1000, end: 2000, text: "First." },
  { start: 2120, end: 3000, text: "Second." },
  { start: 4500, end: 5200, text: "Third." },
]);
const smoothedTwice = api.finalizeSubtitleCues(smoothedOnce);
assert.equal(smoothedOnce[0].end, 2120);
assert.equal(smoothedOnce[1].end, 3450);
assert.equal(smoothedTwice[1].end, 3450);
assert.equal("displayEnd" in smoothedOnce[0], false);

// Option A: Smart segmentation ON groups acoustic phrases; OFF keeps raw YouTube event lines 1-to-1.
const rawModeTrack = api.parseYoutubeCaptionTrack(json3([
  { tStartMs: 0, dDurationMs: 2500, segs: [{ utf8: "Hello", tOffsetMs: 0 }, { utf8: " world", tOffsetMs: 1200 }] },
  { tStartMs: 3000, dDurationMs: 2000, segs: [{ utf8: "Next", tOffsetMs: 0 }, { utf8: " line", tOffsetMs: 300 }] },
]), true, "en");
const smartOnCues = api.buildYoutubeCues({
  automatic: true, preSegmented: false, sourceLanguage: "en",
  preferences: { smart: true },
  rawFragments: rawModeTrack.fragments,
  rawEventCues: rawModeTrack.rawCues,
});
const smartOffCues = api.buildYoutubeCues({
  automatic: true, preSegmented: false, sourceLanguage: "en",
  preferences: { smart: false },
  rawFragments: rawModeTrack.fragments,
  rawEventCues: rawModeTrack.rawCues,
});
assert.deepEqual(plain(smartOnCues.map((c) => c.text)), ["Hello", "world", "Next line"]);
assert.deepEqual(plain(smartOffCues.map((c) => c.text)), ["Hello world", "Next line"]);

// 4. Track selection, caption URLs, and native bilingual synthesis.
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

// 5. Smart Context default OFF & privacy check.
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

// 6. Single-stage translation queue: cache hydration, expired cue skip, non-blocking smartContext, pause-to-translate & auto-resume.
const makeSession = (cues, { currentTime = 1.5, paused = true, smart = true, smartContext = false } = {}) => {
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
    rawFragments: cues,
    rawEventCues: cues,
    cues: cues.map((c) => ({ ...c, done: false, failed: false })),
    automatic: true,
    preSegmented: false,
    sourceLanguage: "en",
    videoTitle: "My Talk",
    videoSummary: "",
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

// Playing video pauses on urgent uncached cue and auto-resumes once nearby batch finishes.
delete storage["youtube-cache-v1"];
const playingSession = makeSession([
  { start: 0, end: 800, text: "Already passed line." },
  { start: 1000, end: 3000, text: "When we arrived we sat down." },
  { start: 10000, end: 12000, text: "Future prefetched line." },
], { currentTime: 1.2, paused: false });
api.setSession(playingSession);
const playQueueRun = api.pumpSubtitleQueue(playingSession);
assert.equal(playingSession.video.paused, true);
assert.equal(playingSession.video.pauseCount, 1);
assert.equal(playingSession.pausedForTranslation, true);
const firstReqPayload = JSON.parse(JSON.parse(transport.options.data).messages[1].content);
assert.deepEqual(firstReqPayload.cues, ["When we arrived we sat down.", "Future prefetched line."]);
replyTranslations(transport.options, ["我們到達後便坐下。", "未來的預取字幕。"]);
await playQueueRun;
assert.equal(playingSession.cues[1].translation, "我們到達後便坐下。");
assert.equal(playingSession.video.paused, false);
assert.equal(playingSession.video.playCount, 1);
assert.equal(playingSession.pausedForTranslation, false);

// Replaying cached cues hits cache with zero API calls and never pauses playback.
const reqCountAfter = transport.history.length;
const cachedSession = makeSession([
  { start: 1000, end: 3000, text: "When we arrived we sat down." },
], { currentTime: 1.2, paused: false });
api.setSession(cachedSession);
await api.pumpSubtitleQueue(cachedSession);
assert.equal(transport.history.length, reqCountAfter);
assert.equal(cachedSession.cues[0].translation, "我們到達後便坐下。");
assert.equal(cachedSession.video.pauseCount, 0);

// User-paused video stays paused after urgent translation completes (no surprise auto-play).
delete storage["youtube-cache-v1"];
const userPaused = makeSession([
  { start: 1000, end: 3000, text: "User paused line." },
], { currentTime: 1.2, paused: true });
api.setSession(userPaused);
const pausedRun = api.pumpSubtitleQueue(userPaused);
replyTranslations(transport.options, ["使用者暫停中。"]);
await pausedRun;
assert.equal(userPaused.video.paused, true);
assert.equal(userPaused.video.playCount, 0);

// Background prefetch (>1500ms ahead) never pauses playback.
delete storage["youtube-cache-v1"];
const prefetchOnly = makeSession([
  { start: 5000, end: 7000, text: "Upcoming later line." },
], { currentTime: 0.5, paused: false });
api.setSession(prefetchOnly);
const prefetchRun = api.pumpSubtitleQueue(prefetchOnly);
assert.equal(prefetchOnly.video.paused, false);
assert.equal(prefetchOnly.video.pauseCount, 0);
replyTranslations(transport.options, ["稍後出現的字幕。"]);
await prefetchRun;
assert.equal(prefetchOnly.cues[0].translation, "稍後出現的字幕。");

// smartContext summary runs in background without blocking immediate translation batch.
delete storage["youtube-cache-v1"];
const summarySession = makeSession([
  { start: 1000, end: 3000, text: "Immediate line with context." },
], { currentTime: 1.0, paused: false, smartContext: true });
summarySession.rawFragments = Array.from({ length: 20 }, (_, i) => ({ start: i * 1000, end: i * 1000 + 800, text: `Sentence ${i} in a long talk.` }));
api.setSession(summarySession);
const summaryBefore = transport.history.length;
const summaryRun = api.pumpSubtitleQueue(summarySession);
const newRequests = transport.history.slice(summaryBefore).map((opt) => JSON.parse(opt.data));
assert.ok(newRequests.some((r) => r.messages[0].content.includes("youtube_subtitle_translations") || r.messages[1].content.includes("Immediate line with context.")));
const transOpt = transport.history.slice(summaryBefore).find((opt) => opt.data.includes("Immediate line with context."));
const sumOpt = transport.history.slice(summaryBefore).find((opt) => opt.data.includes("Summarize the following video transcript"));
replyTranslations(transOpt, ["即時上下文譯文。"]);
if (sumOpt) {
  sumOpt.onload({ status: 200, responseText: JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ summary: "Talk summary." }) } }] }) });
}
await summaryRun;
assert.equal(summarySession.cues[0].translation, "即時上下文譯文。");

// Cancelled seek drops late response.
delete storage["youtube-cache-v1"];
const seeking = makeSession(raw.slice(0, 4), { currentTime: 1.5, paused: true });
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
const failing = { ...makeSession(raw.slice(0, 3), { currentTime: 1.0, paused: false }), retryBaseMs: 20 };
api.setSession(failing);
const failRun = api.pumpSubtitleQueue(failing);
assert.equal(failing.video.paused, true);
transport.options.onload({ status: 401, responseText: '{"error":{"message":"bad synthetic-subtitle-secret"}}' });
await failRun;
assert.equal(failing.cues[0].failed, true);
assert.equal(failing.retryCount, 1);
assert.equal(failing.video.paused, false);
assert.doesNotMatch(failing.error.message, /synthetic-subtitle-secret/);

// 7. Auto-start skips same-language Chinese videos unless forceAi is enabled.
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
