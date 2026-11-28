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

const longStream = Array.from({ length: 46 }, (_, i) => ({
  start: i * 1000 + (i >= 22 ? 1200 : 0),
  end: i * 1000 + 800 + (i >= 22 ? 1200 : 0),
  text: i === 21 ? "done." : `w${i}`,
}));
const windows = api.buildSegmentationWindows(longStream);
assert.equal(windows.length, 2);
assert.equal(windows[0].fragments.at(-1).text, "done.");

// Spoken aAppend:1, single-piece multi-word ASR silence cap, and standalone punctuation attachment.
const appendAndCap = api.parseYoutubeCaptions(json3([
  { tStartMs: 0, dDurationMs: 5000, segs: [{ utf8: "thank you", tOffsetMs: 0 }] },
  { tStartMs: 1000, dDurationMs: 500, aAppend: 1, segs: [{ utf8: "\n" }] },
  { tStartMs: 3000, dDurationMs: 1200, aAppend: 1, segs: [{ utf8: "next", tOffsetMs: 0 }, { utf8: ".", tOffsetMs: 500 }] },
]));
assert.deepEqual(plain(appendAndCap), [
  { start: 0, end: 1000, text: "thank you" },
  { start: 3000, end: 4200, text: "next." },
]);

// Prosodic baseline splits at breath pause & clause starters without leaving dangling articles.
const prosodic = api.optimizeSubtitles([
  { start: 0, end: 400, text: "We" },
  { start: 400, end: 800, text: "went" },
  { start: 800, end: 1200, text: "to" },
  { start: 1200, end: 1500, text: "the" },
  { start: 1500, end: 1900, text: "park" },
  { start: 2350, end: 2700, text: "and" },
  { start: 2700, end: 3100, text: "saw" },
  { start: 3100, end: 3500, text: "a" },
  { start: 3500, end: 3900, text: "dog" },
], "en");
assert.deepEqual(plain(prosodic), [
  { start: 0, end: 1900, text: "We went to the park" },
  { start: 2350, end: 3900, text: "and saw a dog" },
]);

// Reading-tail smoothing, sustained vowel preservation (rawEnd), and 2-slot crosstalk hold are bounded and idempotent.
const smoothedOnce = api.finalizeSubtitleCues([
  { start: 1000, end: 2000, text: "First." },
  { start: 2300, end: 3000, text: "Second." },
  { start: 4500, end: 5200, text: "Third." },
]);
const smoothedTwice = api.finalizeSubtitleCues(smoothedOnce);
assert.equal(smoothedOnce[0].end, 2300);
assert.equal(smoothedOnce[1].end, 3850);
assert.equal(smoothedTwice[1].end, 3850);

// Sustained vowel (長音): tight speech end still detects inter-event silence, while finalized cue holds across dDurationMs.
const sustainedFrags = api.parseYoutubeCaptions(json3([
  {
    tStartMs: 10000,
    dDurationMs: 4000,
    segs: [
      { utf8: "Wait", tOffsetMs: 0 },
      { utf8: " a", tOffsetMs: 250 },
      { utf8: " second", tOffsetMs: 450 },
      { utf8: " what", tOffsetMs: 800 },
    ],
  },
  { tStartMs: 11000, dDurationMs: 3000, aAppend: 1, segs: [{ utf8: "\n" }] },
  { tStartMs: 16500, dDurationMs: 1500, segs: [{ utf8: "Next", tOffsetMs: 0 }] },
]));
assert.ok(sustainedFrags[4].start - sustainedFrags[3].end > 1000);
const sustainedAligned = api.reconcileSegmentedCues(
  JSON.stringify({ cues: ["Wait a second, what?!", "Next."] }),
  sustainedFrags,
  "en",
);
const sustainedFinal = api.finalizeSubtitleCues(sustainedAligned);
assert.equal(sustainedFinal.length, 2);
assert.ok(sustainedFinal[0].end >= 13800 && sustainedFinal[0].end <= 14000);
assert.equal(sustainedFinal[1].start, 16500);

// Crosstalk / rapid interruption (搶話): Speaker A stays visible in upper slot until minimum reading time, capped at 2 cues.
const crosstalkFinal = api.finalizeSubtitleCues([
  { start: 10000, end: 10450, text: "Wait, what do you mean?", translation: "等等，你什麼意思？" },
  { start: 10450, end: 11100, text: "No, listen to me!", translation: "不，先聽我說！" },
  { start: 11400, end: 13200, text: "Hold on both of you.", translation: "你們兩個先等等。" },
]);
assert.equal(crosstalkFinal[0].end, 10450);
assert.equal(crosstalkFinal[0].displayEnd, 11400); // Capped cleanly at cue[2].start so never >2 cues
assert.deepEqual(
  {
    prev: api.activeSubtitlesAtTime(crosstalkFinal, 10200).prev,
    cue: api.activeSubtitlesAtTime(crosstalkFinal, 10200).cue?.text,
  },
  { prev: null, cue: "Wait, what do you mean?" },
);
assert.deepEqual(
  {
    prev: api.activeSubtitlesAtTime(crosstalkFinal, 10600).prev?.text,
    cue: api.activeSubtitlesAtTime(crosstalkFinal, 10600).cue?.text,
  },
  { prev: "Wait, what do you mean?", cue: "No, listen to me!" },
);
assert.equal(api.nextSubtitleBoundaryMs(crosstalkFinal, 10600), 11400);
assert.deepEqual(
  {
    prev: api.activeSubtitlesAtTime(crosstalkFinal, 11500).prev?.text,
    cue: api.activeSubtitlesAtTime(crosstalkFinal, 11500).cue?.text,
  },
  { prev: "No, listen to me!", cue: "Hold on both of you." },
);
assert.deepEqual(
  {
    prev: api.activeSubtitlesAtTime(crosstalkFinal, 12800).prev,
    cue: api.activeSubtitlesAtTime(crosstalkFinal, 12800).cue?.text,
  },
  { prev: null, cue: "Hold on both of you." },
);

// 4. Forced alignment: locks exact timestamps despite punctuation, edits, repeated words, and coarse chunks; preserves natural short clauses.
const reconciled = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      "When we arrived, we sat down.",
      "Again.",
    ],
  }),
  raw,
  "en",
);
assert.equal(reconciled.length, 2);
assert.equal(reconciled[0].start, 1000);
assert.equal(reconciled[0].end, 4800);
assert.equal(reconciled[0].text, "When we arrived, we sat down.");
assert.equal(reconciled[1].start, 7000);
assert.equal(reconciled[1].end, 8500);

// Minor ASR edits ("gonna" -> "going to"), repeated words, and short comma clauses stay separate (never re-merged).
const editedFrags = [
  { start: 100, end: 350, text: "the" },
  { start: 350, end: 600, text: "cat" },
  { start: 600, end: 850, text: "was" },
  { start: 850, end: 1100, text: "gonna" },
  { start: 1100, end: 1400, text: "sleep" },
  { start: 1400, end: 1650, text: "and" },
  { start: 1650, end: 1900, text: "the" },
  { start: 1900, end: 2200, text: "dog" },
  { start: 2200, end: 2500, text: "ran" },
  { start: 2500, end: 2800, text: "away" },
  { start: 2900, end: 3300, text: "exactly" },
  { start: 3400, end: 3800, text: "now" },
];
const alignedClauses = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      "The cat was going to sleep,",
      "and the dog ran away.",
      "Exactly.",
      "Now.",
    ],
  }),
  editedFrags,
  "en",
);
assert.equal(alignedClauses.length, 4);
assert.equal(alignedClauses[0].start, 100);
assert.equal(alignedClauses[0].end, 1400);
assert.equal(alignedClauses[1].start, 1400);
assert.equal(alignedClauses[1].end, 2800);
assert.equal(alignedClauses[2].text, "Exactly.");
assert.equal(alignedClauses[2].start, 2900);
assert.equal(alignedClauses[2].end, 3300);
assert.equal(alignedClauses[3].text, "Now.");

// Coarse multi-word fragment splits proportionally inside the fragment when AI cuts mid-fragment.
const coarseAligned = api.reconcileSegmentedCues(
  JSON.stringify({ cues: ["Hello world.", "Goodbye friend."] }),
  [{ start: 1000, end: 3000, text: "hello world goodbye friend" }],
  "en",
);
assert.equal(coarseAligned.length, 2);
assert.equal(coarseAligned[0].start, 1000);
assert.ok(coarseAligned[0].end > 1500 && coarseAligned[0].end < 2300);
assert.equal(coarseAligned[1].start, coarseAligned[0].end);
assert.equal(coarseAligned[1].end, 3000);

// Cue erroneously spanning >1000ms silence splits cleanly at exact word boundary preserving AI punctuation.
const pauseSpanReconciled = api.reconcileSegmentedCues(
  JSON.stringify({ cues: ["When we arrived, we sat down. Again."] }),
  raw,
  "en",
);
assert.equal(pauseSpanReconciled.length, 2);
assert.equal(pauseSpanReconciled[0].text, "When we arrived, we sat down.");
assert.ok(pauseSpanReconciled[0].end <= 4800);
assert.equal(pauseSpanReconciled[1].text, "Again.");
assert.ok(pauseSpanReconciled[1].start >= 7000);

// Audible breath pause (氣口 >=550ms via tightEnd) forces chunk split without sticking together, while mid-phrase hesitation after "the" stays intact.
const breathAsr = api.parseYoutubeCaptions(json3([
  { tStartMs: 0, dDurationMs: 4000, segs: [{ utf8: "I", tOffsetMs: 0 }, { utf8: " really", tOffsetMs: 250 }, { utf8: " liked", tOffsetMs: 500 }, { utf8: " it", tOffsetMs: 800 }] },
  { tStartMs: 1850, dDurationMs: 3000, segs: [{ utf8: "especially", tOffsetMs: 0 }, { utf8: " the", tOffsetMs: 350 }] },
  { tStartMs: 3150, dDurationMs: 2000, segs: [{ utf8: "ending", tOffsetMs: 0 }] },
]));
const breathOptimized = api.optimizeSubtitles(breathAsr, "en");
assert.deepEqual(plain(breathOptimized.map((c) => c.text)), [
  "I really liked it",
  "especially the ending",
]);
const breathReconciled = api.reconcileSegmentedCues(
  JSON.stringify({ cues: ["I really liked it, especially the ending."] }),
  breathAsr,
  "en",
);
assert.equal(breathReconciled.length, 2);
assert.equal(breathReconciled[0].text, "I really liked it,");
assert.equal(breathReconciled[1].text, "especially the ending.");
assert.equal(breathReconciled[1].start, 1850);

// Hallucinated / wildly diverged / translated text is rejected cleanly.
assert.throws(
  () => api.reconcileSegmentedCues(JSON.stringify({ cues: ["x"] }), raw, "en"),
  /diverged/,
);
assert.throws(
  () => api.reconcileSegmentedCues(JSON.stringify({ cues: ["當我們到達的時候就坐下來了"] }), raw, "en"),
  /did not match/,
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
// Stage A: AI segmentation request arrives first (plain text cues)
assert.ok(transport.options.data.includes("segmentation"));
replySegmentation(transport.options, ["When we arrived, we sat down."]);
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

// Multi-window priority: Window 0 cues translate immediately after Window 0 segmentation BEFORE Window 1 segmentation.
delete storage["youtube-cache-v1"];
const multiWinFrags = [
  { start: 0, end: 1800, text: "First window opening sentence." },
  { start: 22000, end: 24000, text: "Second window opening sentence." },
];
const multiSession = {
  ...makeSession(multiWinFrags, true, false),
  video: { currentTime: 0, playbackRate: 1 },
  windows: [
    { index: 0, start: 0, end: 1800, fragments: [multiWinFrags[0]], done: false, failed: false },
    { index: 1, start: 22000, end: 24000, fragments: [multiWinFrags[1]], done: false, failed: false },
  ],
};
api.setSession(multiSession);
const multiRun = api.pumpSubtitleQueue(multiSession);
assert.ok(transport.options.data.includes("segmentation"));
assert.ok(transport.options.data.includes("First window"));
replySegmentation(transport.options, ["First window opening sentence."]);
for (let i = 0; i < 15; i++) await Promise.resolve();
// Must translate Window 0 BEFORE prefetching Window 1 segmentation!
assert.ok(transport.options.data.includes("youtube_subtitle_translations"));
assert.ok(transport.options.data.includes("First window opening sentence."));
replyTranslations(transport.options, ["第一個視窗開場白。"]);
for (let i = 0; i < 15; i++) await Promise.resolve();
// Now Window 1 segmentation prefetches, then Window 1 translates
assert.ok(transport.options.data.includes("segmentation"));
assert.ok(transport.options.data.includes("Second window"));
replySegmentation(transport.options, ["Second window opening sentence."]);
for (let i = 0; i < 15; i++) await Promise.resolve();
assert.ok(transport.options.data.includes("youtube_subtitle_translations"));
replyTranslations(transport.options, ["第二個視窗開場白。"]);
await multiRun;
assert.equal(multiSession.cues[0].translation, "第一個視窗開場白。");
assert.equal(multiSession.cues[1].translation, "第二個視窗開場白。");

// Invalid segmentation falls back gracefully to baseline cues and still translates!
delete storage["youtube-cache-v1"];
const fbFrags = raw.slice(0, 4).map((f) => ({ ...f, start: f.start + 100, end: f.end + 100 }));
const fallbackSession = makeSession(fbFrags, true, false);
api.setSession(fallbackSession);
const fbRun = api.pumpSubtitleQueue(fallbackSession);
replySegmentation(transport.options, ["x"]); // fails coverage check -> marks win.failed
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
